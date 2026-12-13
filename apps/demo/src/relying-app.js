import * as oidc from 'openid-client';
import { createVouchClient } from '@vouch/sdk';
import { designPage, consume, expireEntries, opaque, page, safeError, sameOrigin, site } from '@vouch/sso/http';

const scopes = { email: 'verified_email_control', sms: 'verified_phone_control', email_domain: 'verified_email_domain' };

async function directClient({ issuer, clientId, clientSecret, redirectUri, transactions }) {
  const client = await oidc.discovery(issuer, clientId, clientSecret, oidc.ClientSecretBasic(clientSecret), {
    execute: [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks],
  });
  return {
    async beginSignIn({ browserBinding, verification }) {
      const state = oidc.randomState();
      const nonce = oidc.randomNonce();
      const verifier = oidc.randomPKCECodeVerifier();
      await transactions.save(state, browserBinding, { nonce, verifier, verification, expiresAt: Date.now() + 900_000 });
      return oidc.buildAuthorizationUrl(client, {
        redirect_uri: redirectUri.href, response_type: 'code', scope: verification ? 'openid ' + scopes[verification] : 'openid',
        code_challenge_method: 'S256', code_challenge: await oidc.calculatePKCECodeChallenge(verifier), nonce, state,
      });
    },
    async completeSignIn({ callbackUrl, browserBinding }) {
      const states = callbackUrl.searchParams.getAll('state');
      const transaction = states.length === 1 && await transactions.take(states[0], browserBinding);
      if (!transaction) throw new Error('Invalid callback');
      const token = await oidc.authorizationCodeGrant(client, callbackUrl, {
        expectedState: states[0], expectedNonce: transaction.nonce, pkceCodeVerifier: transaction.verifier,
        idTokenExpected: true,
      });
      const claims = token.claims();
      if (!claims?.sub || (transaction.verification && claims[scopes[transaction.verification]] !== true)) {
        throw new Error('Missing verification result');
      }
      return { subject: claims.sub, verification: transaction.verification };
    },
  };
}

export async function createContactDemoApp({ client, issuer, direct, designed = false, domainVerification = false }) {
  const redirectUri = new URL(client.redirectUri);
  const origin = redirectUri.origin;
  const app = site(origin, [issuer]);
  const pending = new Map();
  const sessions = new Map();
  expireEntries(pending, sessions);
  const cookies = { httpOnly: true, sameSite: 'lax', path: '/' };
  const readCookie = (req, name) => req.headers.cookie?.match(new RegExp('(?:^|; *)' + name + '=([A-Za-z0-9_-]{43})(?=;|$)'))?.[1];
  const oidcClient = await (direct ? directClient : createVouchClient)({
    issuer: new URL(issuer), clientId: client.id, clientSecret: client.secret, redirectUri,
    postLogoutRedirectUri: new URL(client.postLogoutRedirectUri), allowLoopbackHttp: true,
    transactions: {
      async save(state, binding, record) {
        pending.set(state, { binding, record, expires: record.expiresAt });
      },
      async take(state, binding) {
        if (!binding || pending.get(state)?.binding !== binding) return undefined;
        return consume(pending, state)?.record;
      },
    },
  });

  if (designed) {
    app.post('/logout', sameOrigin(origin), (req, res) => {
      const session = consume(sessions, readCookie(req, 'contact_session'));
      res.clearCookie('contact_session', cookies);
      res.redirect(303, session?.logoutHint ? oidcClient.logout({ logoutHint: session.logoutHint }).href : '/');
    });
    app.get('/signed-out', (_req, res) => res.redirect(303, '/'));
  }
  app.get('/', (req, res) => {
    const session = sessions.get(readCookie(req, 'contact_session'));
    const result = session?.expires > Date.now() ? session : undefined;
    if (designed) {
      const justVerified = Boolean(result?.justVerified);
      if (result) result.justVerified = false;
      return designPage(res, 'site', result ? { site:'signedIn', justVerified, subject:result.subject,
        signedInAs:result.verification === 'sms' ? 'phone' : result.verification || 'signin', verified: result.verified ?? [], domainVerification } : { domainVerification });
    }
    return page(res, direct ? 'Direct OIDC contact demo' : 'SDK contact demo',
      (result ? '<p>Signed in. Pairwise account ID <code>' + result.subject + '</code>.</p>'
        + (result.verification ? '<p id="verification">' + scopes[result.verification] + ': true</p>' : '') : '')
      + '<form method="post" action="/login"><button>Sign in</button></form>'
      + '<form method="post" action="/login/email"><button>Verify email</button></form>'
      + '<form method="post" action="/login/sms"><button>Verify phone</button></form>'
      + (domainVerification ? '<form method="post" action="/login/email_domain"><button>Verify approved email domain</button></form>' : ''));
  });
  app.post(['/login', '/login/email', '/login/sms', '/login/email_domain'], sameOrigin(origin), async (req, res) => {
    const verification = req.path.split('/')[2];
    if (verification === 'email_domain' && !domainVerification) return res.sendStatus(404);
    const browserBinding = readCookie(req, 'contact_login') ?? opaque();
    const target = await oidcClient.beginSignIn({ browserBinding, verification });
    res.cookie('contact_login', browserBinding, { ...cookies, maxAge: 900_000 });
    res.redirect(303, target.href);
  });
  app.get(redirectUri.pathname, async (req, res) => {
    try {
      const callbackUrl = new URL(redirectUri);
      callbackUrl.search = req.originalUrl.slice(req.path.length);
      const result = await oidcClient.completeSignIn({ callbackUrl, browserBinding: readCookie(req, 'contact_login') });
      if (!/^[A-Za-z0-9_-]{43}$/.test(result.subject)) throw new Error('Invalid subject');
      const previous = sessions.get(readCookie(req, 'contact_session'));
      sessions.delete(readCookie(req, 'contact_session'));
      // Keep earlier verifications for the same account, so a second check does not make the first disappear.
      const verified = new Set(previous?.subject === result.subject && previous.expires > Date.now() ? previous.verified : []);
      if (result.verification) verified.add(result.verification === 'sms' ? 'phone' : result.verification);
      const session = opaque();
      sessions.set(session, { justVerified:true, subject: result.subject, logoutHint: result.logoutHint, verification: result.verification, verified: [...verified], expires: Date.now() + 3_600_000 });
      res.cookie('contact_session', session, { ...cookies, maxAge: 3_600_000 });
      res.redirect(303, '/');
    } catch (error) {
      const denied = error.error === 'access_denied' || error.code === 'access_denied';
      if (designed) return designPage(res.status(denied ? 403 : 400), 'site', { site:'failed', failReason:denied ? 'denied' : 'passkey' });
      page(res.status(denied ? 403 : 400), denied ? 'Sign-in denied' : 'Sign-in failed', '<p><a href="/">Return to the app</a></p>');
    }
  });
  app.use(safeError);
  return app;
}
