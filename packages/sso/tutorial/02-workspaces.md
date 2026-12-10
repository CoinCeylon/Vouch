# 2. Split the provider and app into workspaces

Stop both servers from lesson 1. Move the app-owned files into a separate package. From `vouch-learn`, run:

```sh
mkdir -p apps/passkey-demo/src
mv packages/sso/src/main.js apps/passkey-demo/src/main.js
mv packages/sso/src/reference-app.js apps/passkey-demo/src/reference-app.js
mv packages/sso/package-lock.json packages/sso/package-lock.lesson-1.json
mv packages/sso/node_modules packages/sso/node_modules.lesson-1
printf 'node_modules.lesson-1/\npackage-lock.lesson-1.json\n' >> .gitignore
```

The root workspace will own dependency installation and the lockfile. Moving the old install aside keeps it from shadowing the new workspace dependencies. The provider continues to own passkey verification and OIDC interactions. The app continues to own its callback, transaction store, and session. The workspace boundary lets those pieces have their own imports and entry points even though the local launcher still starts both in one process.

## Define the workspace and its exports

Create the top-level manifest, replace the provider manifest, and create the app manifest. `exports` identifies the provider’s public entry points. The app’s dependency on `@vouch/sso` resolves to the local workspace.

#### `package.json`

```json
{
  "name": "vouch",
  "private": true,
  "workspaces": [
    "packages/sso",
    "apps/passkey-demo"
  ],
  "scripts": {
    "passkey-demo": "npm start --workspace @vouch/passkey-demo"
  }
}
```

#### `packages/sso/package.json`

```json
{
  "name": "@vouch/sso",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/identity-provider.js",
    "./http": "./src/http.js"
  },
  "engines": {
    "node": ">=22"
  },
  "scripts": {
    "sso": "node ../../apps/passkey-demo/src/main.js"
  },
  "dependencies": {
    "@simplewebauthn/browser": "13.3.0",
    "@simplewebauthn/server": "13.3.3",
    "express": "5.3.0",
    "oidc-provider": "9.16.1"
  }
}
```

#### `apps/passkey-demo/package.json`

```json
{
  "name": "@vouch/passkey-demo",
  "private": true,
  "type": "module",
  "engines": {
    "node": ">=22"
  },
  "scripts": {
    "start": "node src/main.js"
  },
  "dependencies": {
    "@vouch/sso": "0.0.0",
    "openid-client": "6.9.1"
  }
}
```

## Use package imports

Replace the two moved files below. The implementation of the HTTP helpers and passkey routes stays in your provider package. The app now imports the helpers from `@vouch/sso/http`. The launcher uses the provider’s main export and the app’s local factory.

#### `apps/passkey-demo/src/main.js`

```javascript
import { createIdentityProvider } from '@vouch/sso';
import { opaque } from '@vouch/sso/http';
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

#### `apps/passkey-demo/src/reference-app.js`

```javascript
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
```

## Checkpoint

```sh
npm install
npm run passkey-demo
```

Run the same browser flow as in lesson 1. The browser should still visit the two origins and end with the app displaying its pairwise ID. Compare the initial authorization URL and the callback in DevTools. The authorization request includes a `code_challenge`. The verifier and client secret stay on the app server.

If npm can’t resolve `@vouch/sso`, run the install from `vouch-learn` and check that the provider manifest is version `0.0.0`, matching the app’s declared dependency.

[Compare with the current workspace manifest](../../../package.json) · [Next lesson](03-persistent-sso.md)
