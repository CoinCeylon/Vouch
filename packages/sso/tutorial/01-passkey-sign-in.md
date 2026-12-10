# 1. Sign in to one app with a passkey

Create an empty project. Use the same directory throughout the tutorial.

```sh
mkdir vouch-learn
cd vouch-learn
mkdir -p packages/sso/src
printf 'node_modules/\ndist/\n.env*\n' > .gitignore
node --version
```

## Put the identity provider and app on different hosts

The identity provider runs on `http://localhost:3000`. The app runs on `http://127.0.0.1:3001`. These addresses reach the same machine, but cookies are scoped by hostname, so the provider’s cookies and the app’s cookies stay separate. The server’s origin checks also include the scheme and port.

`oidc-provider` handles the OpenID Connect protocol, including issuing authorization codes and signing ID tokens. SimpleWebAuthn handles passkey options and response verification. `openid-client` handles the app’s side of the OIDC exchange. Express serves the browser pages and connects those libraries.

#### `packages/sso/package.json`

```json
{
  "name": "@vouch/sso",
  "private": true,
  "type": "module",
  "engines": {
    "node": ">=22"
  },
  "scripts": {
    "sso": "node src/main.js"
  },
  "dependencies": {
    "@simplewebauthn/browser": "13.3.0",
    "@simplewebauthn/server": "13.3.3",
    "express": "5.3.0",
    "oidc-provider": "9.16.1",
    "openid-client": "6.9.1"
  }
}
```

## Add the shared HTTP helpers

`site` checks the expected Host and sets a restrictive Content Security Policy. State-changing browser routes use `sameOrigin` to check where a request came from. `opaque` creates random, URL-safe values. Use `consume` for state that should be read only once and `expireEntries` to clear old records from the prototype’s maps.

#### `packages/sso/src/http.js`

```javascript
import { randomBytes } from 'node:crypto';
import express from 'express';

export const ttl = 300_000;
export const opaque = () => randomBytes(32).toString('base64url');

export function site(origin) {
  const site = express();
  site.disable('x-powered-by');
  site.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'strict-origin',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; connect-src 'self'; form-action 'self' http://localhost:3000 http://127.0.0.1:3001; frame-ancestors 'none'; base-uri 'none'",
    });
    if (req.get('host') !== new URL(origin).host) return res.sendStatus(400);
    next();
  });
  return site;
}

export function sameOrigin(origin) {
  return (req, res, next) => req.get('origin') === origin ? next() : res.sendStatus(403);
}

export function page(res, title, body) {
  res.type('html').send('<!doctype html><html lang="en"><meta charset="utf-8"><title>'
    + title + '</title><main><h1>' + title + '</h1>' + body + '</main></html>');
}

// Remove a challenge or transaction before any async verification. A retry
// needs fresh options or a new login, even if the previous attempt failed.
export function consume(store, key) {
  const value = store.get(key);
  store.delete(key);
  return value?.expires > Date.now() ? value : undefined;
}

export function expireEntries(...stores) {
  setInterval(() => {
    for (const store of stores) {
      for (const [key, value] of store) if (value.expires <= Date.now()) store.delete(key);
    }
  }, ttl).unref();
}

export function safeError(_error, _req, res, next) {
  if (res.headersSent) return next(_error);
  res.status(400).type('text').send('Sign-in could not complete. Return to the reference app and start again.');
}
```

## Connect OIDC interactions to a passkey

A relying party is the service the user authenticates to. Here the WebAuthn RP ID is `localhost`, the provider hostname. The expected WebAuthn origin is `http://localhost:3000`, including the scheme and port. Both checks matter when the provider verifies a response.

On enrollment, the authenticator creates a key pair and retains the private key. The provider saves the public credential under a random account ID. Selecting **Use a passkey** starts a separate challenge. The authenticator signs it after user verification, such as a PIN or biometric check. The provider requires that verification for both enrollment and authentication and consumes each challenge before checking the response.

The authorization interaction binds the login and consent decisions to the provider’s browser cookie. Consent lets the app receive an app-facing subject. The subject is derived from the account ID and the client’s OIDC sector so the app can recognize the account without getting the internal account ID.

#### `packages/sso/src/identity-provider.js`

```javascript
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
```

## Teach the browser to run the ceremony

The browser fetches its options from the provider, asks the authenticator to create a credential or sign a challenge, and posts the result back. After authentication the browser follows the provider’s resume URL. That top-level navigation lets OIDC continue through consent and the app callback.

#### `packages/sso/src/passkey.js`

```javascript
/* global SimpleWebAuthnBrowser */
// Our provider serves this script, and it runs in the user's browser on the
// provider's origin. The browser calls the user's authenticator, which keeps
// the private key and handles PIN or biometric verification.
const status = document.querySelector('[role="status"]');
const buttons = document.querySelectorAll('button');

// The provider creates and stores the challenge. The browser asks the
// authenticator to respond and sends that response back for verification.
async function post(path, body) {
  const response = await fetch(location.pathname + '/' + path, {
    method: 'POST',
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error('Passkey request failed');
  if (response.status !== 204) return response.json();
}

for (const button of buttons) {
  button.addEventListener('click', async () => {
    for (const item of buttons) item.disabled = true;
    status.textContent = '';
    try {
      const optionsJSON = await post(button.id + '/options');
      if (button.id === 'register') {
        const credential = await SimpleWebAuthnBrowser.startRegistration({ optionsJSON });
        await post('register/verify', credential);
        status.textContent = 'Passkey created. Choose Use a passkey to sign in.';
      } else {
        const credential = await SimpleWebAuthnBrowser.startAuthentication({ optionsJSON });
        const { next } = await post('authenticate/verify', credential);
        // Resume the provider flow in the browser so consent and the app
        // callback can happen through normal redirects.
        location.assign(next);
      }
    } catch {
      status.textContent = 'The passkey operation did not complete. Try again.';
    } finally {
      for (const item of buttons) item.disabled = false;
    }
  });
}
```

## Give the app its own login transaction and session

The app generates three fresh values for each login.

| Value | Why the app keeps it |
| --- | --- |
| State | Checks that the callback belongs to a login the browser started. |
| Nonce | Binds the signed ID token to that login. |
| PKCE verifier | Lets the app prove it started the authorization request when it redeems the code. The authorization URL carries its S256 challenge. |

The app binds the transaction to a random cookie and consumes it once. It redeems the code server-side and verifies the signed ID token before creating a separate app session. The browser cookie identifies that session. The pairwise subject stays on the server until the demo displays it.

```mermaid
sequenceDiagram
    participant Browser
    participant RelyingApp
    participant VouchSSO
    participant Authenticator
    Browser->>RelyingApp: Start sign-in
    RelyingApp-->>Browser: Redirect with state, nonce, and PKCE challenge
    Browser->>VouchSSO: Open authorization request
    VouchSSO-->>Browser: Send a fresh passkey challenge
    Browser->>Authenticator: Verify user and sign challenge
    Authenticator-->>Browser: Return assertion
    Browser->>VouchSSO: Submit assertion and approve consent
    VouchSSO-->>Browser: Redirect to app with code and state
    Browser->>RelyingApp: Follow callback
    RelyingApp->>VouchSSO: Redeem code with PKCE verifier
    VouchSSO-->>RelyingApp: Return signed ID token
    RelyingApp-->>Browser: Create app session
```

#### `packages/sso/src/reference-app.js`

```javascript
import * as oidc from 'openid-client';
import { consume, expireEntries, opaque, page, safeError, sameOrigin, site, ttl } from './http.js';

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
```

## Start the two servers

Register one confidential client with an exact redirect URI and a random secret. Start the provider first because the app loads the provider’s discovery document during startup.

#### `packages/sso/src/main.js`

```javascript
import { opaque } from './http.js';
import { createIdentityProvider } from './identity-provider.js';
import { createReferenceApp } from './reference-app.js';

// Local entry point. Both servers run in one process on separate loopback
// origins. Different hostnames keep browser cookies scoped to each server.
const issuer = 'http://localhost:3000';
const appOrigin = 'http://127.0.0.1:3001';
const registration = {
  issuer,
  clientId: 'reference-app',
  clientSecret: opaque(),
  redirect: appOrigin + '/callback',
};

async function listen(site, port) {
  await new Promise((resolve, reject) => {
    const server = site.listen(port, '127.0.0.1', resolve);
    server.once('error', reject);
  });
}

await listen(createIdentityProvider(registration), 3000);
await listen(await createReferenceApp({ ...registration, appOrigin }), 3001);
console.log('Open the reference app at ' + appOrigin);
```

## Checkpoint

From `vouch-learn`, install and run the prototype.

```sh
npm --prefix packages/sso install
npm --prefix packages/sso run sso
```

The terminal prints `Open the reference app at http://127.0.0.1:3001`. Open that exact address and choose **Sign in**, **Create a passkey**, **Use a passkey**, and **Allow**. The final page shows **Signed in** and a pairwise account ID. In another terminal, `curl -fsS http://localhost:3000/.well-known/openid-configuration` should return JSON for the same issuer.

If no authenticator is available, open Chromium DevTools for the demo tab, open the WebAuthn panel, and enable a CTAP2 virtual authenticator with resident keys and user verification. If discovery fails after startup, check that ports 3000 and 3001 are free and keep the guide’s hostnames. Restarting the prototype clears the provider’s accounts and sessions. Enroll a new passkey after a restart if the old credential is still offered.

Before continuing, trace where the PKCE verifier travels. It is created by the app, held in its server-side transaction, and sent to the token endpoint during code redemption.

[Compare with the current provider](../src/identity-provider.js) · [Next lesson](02-workspaces.md)
