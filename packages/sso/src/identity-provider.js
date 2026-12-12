import { createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Provider } from 'oidc-provider';
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from '@simplewebauthn/server';

// Cookies are scoped to a host, regardless of port. Use different loopback
// hostnames so the provider and the reference app keep their cookies separate.
import { designDocument, designPage, opaque, page, safeError, sameOrigin, site, ttl } from './http.js';
import { createAdapter } from './postgres.js';
import { contactClaims, createContactVerification, learnsBlock, verificationFor } from './contact.js';

export function createIdentityProvider({ issuer, clients, signingKey, cookieSecret, subjectSecret, rpID, pool, trustProxy = false, contact }) {
  const origin = new URL(issuer).origin;
  const secure = origin.startsWith('https:');
  const verification = contact && createContactVerification({ ...contact, origin, pool });
  const contactScopes = [contactClaims.email, contactClaims.sms];
  if (contact?.domainIssuer) contactScopes.push(contactClaims.email_domain);
  const provider = new Provider(issuer, {
    adapter: createAdapter(pool),
    jwks: { keys: [signingKey] },
    cookies: { keys: [cookieSecret], short: { sameSite: 'lax', secure }, long: { sameSite: 'lax', secure } },
    clients: clients.map(({ id, name, secret, redirectUri, postLogoutRedirectUri }) => ({
      client_id: id, client_secret: secret, client_name: name, redirect_uris: [redirectUri],
      post_logout_redirect_uris: [postLogoutRedirectUri], require_auth_time: true,
      grant_types: ['authorization_code'], response_types: ['code'],
      token_endpoint_auth_method: 'client_secret_basic', subject_type: 'pairwise',
    })),
    subjectTypes: ['pairwise'],
    pairwiseIdentifier: (_ctx, account, client) => createHmac('sha256', subjectSecret)
      .update(JSON.stringify([client.sectorIdentifier, account])).digest('base64url'),
    scopes: verification ? ['openid', ...contactScopes] : ['openid'],
    ...(verification && {
      claims: Object.fromEntries(contactScopes.map((scope) => [scope, [scope]])),
      conformIdTokenClaims: false,
    }),
    pkce: { required: () => true },
    features: { devInteractions: { enabled: false }, rpInitiatedLogout: {
      enabled: true,
      async logoutSource(ctx, form) {
        ctx.type = 'html';
        ctx.body = designDocument('logout', { logoutState: 'confirm', intent: 'signin',
          logoutClient: ctx.oidc.client?.clientName ?? ctx.oidc.client?.clientId },
        'Vouch', form);
      },
      async postLogoutSuccessSource(ctx) {
        ctx.type = 'html';
        ctx.body = designDocument('logout', { logoutState: ctx.oidc.client ? 'kept' : 'complete',
          intent: 'signin' }, 'Vouch');
      },
    } },
    interactions: { url: (_ctx, { uid }) => '/interaction/' + uid, ...(verification && { policy: verification.policy }) },
    async findAccount(_ctx, accountId, token) {
      const { rowCount } = await pool.query('SELECT 1 FROM vouch_accounts WHERE id = $1', [accountId]);
      if (!rowCount) return undefined;
      return { accountId, async claims(use) {
        const channel = verification && use === 'id_token' && token instanceof provider.AuthorizationCode
          ? await verification.verifiedChannel(token.grantId, accountId, token.sessionUid, token.clientId)
          : undefined;
        return { sub: accountId, ...(channel && { [contactClaims[channel]]: true }) };
      } };
    },
  });
  provider.proxy = trustProxy;

  // Runs on our identity provider server. It serves the login and consent
  // pages and verifies WebAuthn responses sent from the user's browser.
  const formTargets = clients.flatMap(({ redirectUri, postLogoutRedirectUri }) => [redirectUri, postLogoutRedirectUri]);
  if (contact) formTargets.push(contact.walletOrigin);
  const idp = site(origin, formTargets);
  idp.get('/webauthn.js', (_req, res) => res.sendFile(fileURLToPath(new URL('../dist/bundle/index.umd.min.js', import.meta.resolve('@simplewebauthn/browser')))));
  idp.get('/passkey.js', (_req, res) => res.sendFile(fileURLToPath(new URL('./passkey.js', import.meta.url))));
  // P6: auto finish on the contact page (external file: the CSP allows only script-src 'self').
  idp.get('/contact-poll.js', (_req, res) => res.sendFile(fileURLToPath(new URL('../public/contact-poll.js', import.meta.url))));
  // P6: Docker healthcheck. Exempt from the Host check in site(); answers once the database answers.
  idp.get('/health', async (_req, res) => {
    try { await pool.query('SELECT 1'); res.json({ ok: true }); } catch { res.status(503).json({ ok: false }); }
  });

  const interaction = '/interaction/:uid';
  // Resolve the interaction from the provider's browser cookie and check
  // that the URL and expected step match. A URL alone cannot authorize an action.
  async function details(req, res, prompt) {
    const value = await provider.interactionDetails(req, res);
    if (value.uid !== req.params.uid || (prompt && value.prompt.name !== prompt)) {
      throw new Error('Invalid interaction');
    }
    return value;
  }

  verification?.mount(idp, provider, details);

  idp.get(interaction, async (req, res) => {
    const { uid, prompt, params } = await details(req, res);
    const kind = verificationFor(params.scope);
    if (contact?.designed && ['login','consent',verification?.promptName].includes(prompt.name)) {
      const client = clients.find(item => item.id === params.client_id);
      const intent = kind === 'sms' ? 'phone' : kind ?? 'signin';
      return designPage(res,'sso',{origin:prompt.name === 'login' ? 'passkey' : prompt.name === 'consent' ? 'consent' : 'launch',
        intent, siteOrigin:new URL(client.redirectUri).origin}, client.name);
    }
    if (verification && prompt.name === verification.promptName) {
      return verification.render(res, params.scope, uid);
    }
    if (prompt.name === 'login') {
      return page(res, 'Sign in with a passkey',
        '<button id="register">Create a passkey</button> <button id="authenticate">Use a passkey</button>'
        + '<p role="status"></p><script defer src="/webauthn.js"></script><script defer src="/passkey.js"></script>');
    }
    if (prompt.name === 'consent') {
      const name = clients.find(({ id }) => id === params.client_id)?.name ?? 'the requesting app';
      const escapedName = name.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      return page(res, 'Allow sign-in', '<p>' + escapedName + ' will receive an app-specific account ID.</p>' + learnsBlock(kind) + '<form method="post" action="./'
        + req.params.uid + '/consent"><button name="decision" value="allow">Allow</button> '
        + '<button name="decision" value="deny">Deny</button></form>');
    }
    res.sendStatus(400);
  });

  idp.post(interaction + '/consent', sameOrigin(origin), express.urlencoded({ extended: false, limit: '1kb' }), async (req, res) => {
    const { prompt, params, session, grantId } = await details(req, res, 'consent');
    if (req.body?.decision !== 'allow') {
      return provider.interactionFinished(req, res, { error: 'access_denied' }, { mergeWithLastSubmission: false });
    }
    // Record the scopes approved for this account and client, then return
    // control to the provider to continue the authorization request.
    const grant = grantId ? await provider.Grant.find(grantId)
      : new provider.Grant({ accountId: session.accountId, clientId: params.client_id });
    grant.addOIDCScope(prompt.details.missingOIDCScope.join(' '));
    return provider.interactionFinished(req, res, { consent: { grantId: await grant.save() } }, { mergeWithLastSubmission: true });
  });

  idp.post(interaction + '/:ceremony/options', sameOrigin(origin), async (req, res) => {
    const { uid } = await details(req, res, 'login');
    const { ceremony } = req.params;
    const account = opaque();
    let options;
    if (ceremony === 'register') {
      // A discoverable credential lets the authenticator find the account later
      // without a username. Its user handle is the randomly generated account ID.
      options = await generateRegistrationOptions({
        rpName: 'Local SSO', rpID, userID: Buffer.from(account, 'base64url'),
        userName: 'Local account ' + account.slice(0, 8), attestationType: 'none',
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      });
    } else if (ceremony === 'authenticate') {
      options = await generateAuthenticationOptions({ rpID, userVerification: 'required' });
    } else {
      return res.sendStatus(404);
    }
    await pool.query(
      `INSERT INTO vouch_ceremonies (interaction_id, ceremony, account_id, challenge, expires_at)
       VALUES ($1, $2, $3, $4, to_timestamp($5 / 1000.0))
       ON CONFLICT (interaction_id) DO UPDATE SET ceremony = excluded.ceremony,
       account_id = excluded.account_id, challenge = excluded.challenge, expires_at = excluded.expires_at`,
      [uid, ceremony, account, options.challenge, Date.now() + ttl],
    );
    res.json(options);
  });

  idp.post(interaction + '/:ceremony/verify', sameOrigin(origin), express.json({ limit: '32kb' }), async (req, res) => {
    const { uid } = await details(req, res, 'login');
    const { rows: [pending] } = await pool.query(
      `DELETE FROM vouch_ceremonies WHERE interaction_id = $1 AND ceremony = $2
       AND expires_at > now() RETURNING account_id, challenge`, [uid, req.params.ceremony],
    );
    if (!pending) return res.sendStatus(400);
    const checks = {
      response: req.body, expectedChallenge: pending.challenge, expectedOrigin: origin,
      expectedRPID: rpID, requireUserVerification: true,
    };
    // A separate assertion signs the user in after enrollment.
    if (req.params.ceremony === 'register') {
      const { verified, registrationInfo } = await verifyRegistrationResponse(checks);
      if (!verified) return res.sendStatus(400);
      const { id, publicKey, counter } = registrationInfo.credential;
      await pool.query(
        `WITH account AS (INSERT INTO vouch_accounts (id) VALUES ($1) RETURNING id)
         INSERT INTO vouch_passkeys (account_id, id, public_key, counter)
         SELECT id, $2, $3, $4 FROM account`,
        [pending.account_id, id, Buffer.from(publicKey), counter],
      );
      return res.sendStatus(204);
    }
    if (typeof req.body?.id !== 'string') return res.sendStatus(400);
    const { rows: [entry] } = await pool.query(
      'SELECT id, account_id, public_key, counter, revision FROM vouch_passkeys WHERE id = $1', [req.body.id],
    );
    if (!entry || req.body.response?.userHandle !== entry.account_id) return res.sendStatus(400);
    const result = await verifyAuthenticationResponse({
      ...checks, credential: { id: entry.id, publicKey: entry.public_key, counter: Number(entry.counter) },
    });
    if (!result.verified) return res.sendStatus(400);
    const { rowCount } = await pool.query(
      'UPDATE vouch_passkeys SET counter = $1, revision = revision + 1 WHERE id = $2 AND revision = $3',
      [result.authenticationInfo.newCounter, entry.id, entry.revision],
    );
    if (!rowCount) return res.sendStatus(400);
    // The browser called this route through fetch. Give it the provider's
    // resume URL so it can continue through a top-level navigation.
    const next = await provider.interactionResult(req, res, { login: { accountId: entry.account_id } }, { mergeWithLastSubmission: false });
    res.json({ next });
  });

  idp.use(provider.callback());
  idp.use(safeError);
  return idp;
}
