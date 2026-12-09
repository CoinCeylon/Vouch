import { createHmac, generateKeyPairSync } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Provider } from 'oidc-provider';
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from '@simplewebauthn/server';

// Cookies are scoped to a host, regardless of port. Use different loopback
// hostnames so the provider and the reference app keep their cookies separate.
import { consume, expireEntries, opaque, page, safeError, sameOrigin, site, ttl } from './http.js';

// Runs on our servers. Owns passkeys, consent, and token issuance.
export function createIdentityProvider({ issuer, clientId, clientSecret, redirect }) {
  const subjectSecret = opaque();
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const credentials = new Map();
  const accounts = new Set();
  const challenges = new Map();
  expireEntries(challenges);

  // Runs on our identity provider server. The provider owns its user records,
  // signing keys, login sessions, and decisions about what claims to issue.
  // oidc-provider handles discovery, authorization codes, token issuance, and
  // the protocol's cookies. The routes below supply login and consent decisions.
  const provider = new Provider(issuer, {
    // signing keys for tokens
    jwks: { keys: [{ ...privateKey.export({ format: 'jwk' }), kid: 'local', alg: 'RS256', use: 'sig' }] },
    // cookie options to send integrating apps
    cookies: { keys: [opaque()], short: { sameSite: 'lax' }, long: { sameSite: 'lax' } },
    // we are registering all the applications on our auth platform. THis is static definition.
    // there is a way to have it be dynamically loaded.
    clients: [{
      client_id: clientId, client_secret: clientSecret, redirect_uris: [redirect],
      grant_types: ['authorization_code'], response_types: ['code'],
      token_endpoint_auth_method: 'client_secret_basic', subject_type: 'pairwise',
    }],
    // Derive the app-facing subject from the private account ID and OIDC
    // sector. The same account gets a stable subject within a sector for this run.
    subjectTypes: ['pairwise'],
    // the function that generates the identifier to send the integrating application.
    pairwiseIdentifier: (_ctx, account, client) => createHmac('sha256', subjectSecret)
      .update(JSON.stringify([client.sectorIdentifier, account])).digest('base64url'),
    scopes: ['openid'],
    pkce: { required: () => true },
    features: { devInteractions: { enabled: false } },
    interactions: { url: (_ctx, { uid }) => '/interaction/' + uid },
    findAccount: (_ctx, accountId) => accounts.has(accountId)
      ? { accountId, claims: () => ({ sub: accountId }) }
      : undefined,
  });

  // Runs on our identity provider server. It serves the login and consent
  // pages and verifies WebAuthn responses sent from the user's browser.
  // we're providing the reference application with the webauthn and passkey
  // js files so that the reference application does not need to install these.
  // These should be bundled in with our sdk
  const idp = site(issuer);
  idp.get('/webauthn.js', (_req, res) => res.sendFile(fileURLToPath(new URL('../dist/bundle/index.umd.min.js', import.meta.resolve('@simplewebauthn/browser')))));
  idp.get('/passkey.js', (_req, res) => res.sendFile(fileURLToPath(new URL('./passkey.js', import.meta.url))));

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

  idp.get(interaction, async (req, res) => {
    const { prompt } = await details(req, res);
    if (prompt.name === 'login') {
      return page(res, 'Sign in with a passkey',
        '<button id="register">Create a passkey</button> <button id="authenticate">Use a passkey</button>'
        + '<p role="status"></p><script defer src="/webauthn.js"></script><script defer src="/passkey.js"></script>');
    }
    if (prompt.name === 'consent') {
      return page(res, 'Sign in to the reference app',
        '<p>The app will receive a unique account ID.</p><form method="post" action="./'
        + req.params.uid + '/consent"><button name="decision" value="allow">Allow</button> '
        + '<button name="decision" value="deny">Deny</button></form>');
    }
    res.sendStatus(400);
  });

  idp.post(interaction + '/consent', sameOrigin(issuer), express.urlencoded({ extended: false, limit: '1kb' }), async (req, res) => {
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

  const rpID = 'localhost';
  idp.post(interaction + '/:ceremony/options', sameOrigin(issuer), async (req, res) => {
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
    challenges.set(uid, { ceremony, account, challenge: options.challenge, expires: Date.now() + ttl });
    res.json(options);
  });

  idp.post(interaction + '/:ceremony/verify', sameOrigin(issuer), express.json({ limit: '32kb' }), async (req, res) => {
    const { uid } = await details(req, res, 'login');
    const pending = consume(challenges, uid);
    if (!pending || pending.ceremony !== req.params.ceremony) return res.sendStatus(400);
    const checks = {
      response: req.body, expectedChallenge: pending.challenge, expectedOrigin: issuer,
      expectedRPID: rpID, requireUserVerification: true,
    };
    // Enrollment stores the public credential. A separate assertion below
    // is what lets the provider complete the login interaction.
    if (pending.ceremony === 'register') {
      const { verified, registrationInfo } = await verifyRegistrationResponse(checks);
      if (!verified || credentials.has(registrationInfo.credential.id)) return res.sendStatus(400);
      accounts.add(pending.account);
      credentials.set(registrationInfo.credential.id, { account: pending.account, credential: registrationInfo.credential });
      return res.sendStatus(204);
    }
    const entry = credentials.get(req.body?.id);
    if (!entry || req.body.response?.userHandle !== entry.account) return res.sendStatus(400);
    // Verify against a snapshot. If another assertion advances the stored
    // counter while verification is pending, reject this stale update.
    const counter = entry.credential.counter;
    const result = await verifyAuthenticationResponse({ ...checks, credential: { ...entry.credential } });
    if (!result.verified || entry.credential.counter !== counter) return res.sendStatus(400);
    entry.credential.counter = result.authenticationInfo.newCounter;
    // The browser called this route through fetch. Give it the provider's
    // resume URL so it can continue through a top-level navigation.
    const next = await provider.interactionResult(req, res, { login: { accountId: entry.account } }, { mergeWithLastSubmission: false });
    res.json({ next });
  });

  idp.use(provider.callback());
  idp.use(safeError);
  return idp;
}
