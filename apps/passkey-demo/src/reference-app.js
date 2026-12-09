import * as oidc from 'openid-client';
import { consume, expireEntries, opaque, page, safeError, sameOrigin, site, ttl } from '@vouch/sso/http';

// Runs on the integrating app's server alongside its own session handling.
export async function createReferenceApp({ issuer, appOrigin, clientId, clientSecret, redirect }) {
  const transactions = new Map();
  const sessions = new Map();
  expireEntries(transactions, sessions);

  // Discover the provider from the integrating app's server. The future SDK
  // will do this from that same server using the configured issuer.
  // The upstream client requires HTTPS by default. This local walkthrough
  // uses a fixed loopback issuer and explicitly verifies the ID token signature.
  const client = await oidc.discovery(new URL(issuer), clientId, clientSecret, oidc.ClientSecretBasic(clientSecret), {
    execute: [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks],
  });

  // Runs on the integrating app's server. This reference app uses openid-client
  // directly. The future SDK will package the OIDC request and callback checks
  // below. The integrating app owns its routes, session store, and session cookie.
  const app = site(appOrigin);
  const cookie = { httpOnly: true, sameSite: 'lax', path: '/' };
  function readCookie(req, name) {
    return req.headers.cookie?.match(new RegExp('(?:^|; *)' + name + '=([A-Za-z0-9_-]{43})(?=;|$)'))?.[1];
  }

  app.get('/', (req, res) => {
    const session = sessions.get(readCookie(req, 'app_session'));
    if (session?.expires > Date.now()) {
      return page(res, 'Signed in', '<p>Pairwise account ID <code>' + session.subject + '</code></p>');
    }
    page(res, 'Reference app', '<form method="post" action="/login"><button>Sign in</button></form>');
  });

  // The app starts the OIDC request. State binds the callback to this login,
  // nonce binds the ID token to it, and PKCE binds code redemption to the
  // verifier that stays on the app server.
  app.post('/login', sameOrigin(appOrigin), async (_req, res) => {
    const verifier = oidc.randomPKCECodeVerifier();
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const browser = opaque();
    transactions.set(browser, { verifier, state, nonce, expires: Date.now() + ttl });
    res.cookie('app_login', browser, { ...cookie, maxAge: ttl });
    res.redirect(303, oidc.buildAuthorizationUrl(client, {
      redirect_uri: redirect, response_type: 'code', scope: 'openid',
      code_challenge_method: 'S256', code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      state, nonce,
    }).href);
  });

  // Exchange the authorization code server-to-server. Only after the callback
  // and ID token validate does the app create its own browser session.
  app.get('/callback', async (req, res) => {
    const pending = consume(transactions, readCookie(req, 'app_login'));
    res.clearCookie('app_login', cookie);
    if (!pending) return res.sendStatus(400);
    const result = await oidc.authorizationCodeGrant(client, new URL(req.originalUrl, appOrigin), {
      pkceCodeVerifier: pending.verifier, expectedState: pending.state, expectedNonce: pending.nonce, idTokenExpected: true,
    });
    const subject = result.claims()?.sub;
    if (!/^[A-Za-z0-9_-]{43}$/.test(subject)) return res.sendStatus(400);
    sessions.delete(readCookie(req, 'app_session'));
    const session = opaque();
    sessions.set(session, { subject, expires: Date.now() + 3600_000 });
    res.cookie('app_session', session, { ...cookie, maxAge: 3600_000 });
    res.redirect(303, '/');
  });
  app.use(safeError);
  return app;
}
