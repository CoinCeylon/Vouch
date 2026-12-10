# 4. Share sign-in across two apps

Continue with the provider from lesson 3. You’ll first build the SDK and the second app, then run the provider and both apps against PostgreSQL.

## Wrap the relying-party protocol in a TypeScript SDK

The SDK wraps `openid-client` with three methods the app can call. `beginSignIn` builds the authorization URL. `completeSignIn` binds the callback to the browser’s transaction, verifies the ID token, and returns the app-facing identity. `logout` builds the provider logout URL.

The app supplies a transaction store. Its `take` operation must return and remove a transaction only when both state and browser binding match. The SDK distinguishes denied consent, invalid callbacks, and provider unavailability. A fresh sign-in sends `prompt=login` and `max_age=0`, then checks freshness during token validation. TypeScript compiles the SDK to JavaScript and emits declarations for integrating apps.

#### `packages/sdk/tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "rootDir": "src",
    "outDir": "dist",
    "strict": true,
    "declaration": true
  },
  "include": ["src"]
}
```

#### `packages/sdk/src/index.ts`

```typescript
import * as oidc from 'openid-client';

export interface LoginTransaction {
  verifier: string;
  nonce: string;
  forceReauth: boolean;
  expiresAt: number;
}

export interface TransactionStore {
  save(state: string, browserBinding: string, transaction: LoginTransaction): Promise<void>;
  /** Delete and return the transaction only if both state and browser binding match. */
  take(state: string, browserBinding: string): Promise<LoginTransaction | undefined>;
}

export interface VouchClientConfig {
  issuer: URL;
  clientId: string;
  clientSecret: string;
  redirectUri: URL;
  postLogoutRedirectUri: URL;
  transactions: TransactionStore;
  allowLoopbackHttp?: boolean;
}

export interface SignInResult {
  issuer: string;
  subject: string;
  authenticatedAt: number;
  logoutHint: string;
}

export class VouchError extends Error {
  constructor(public readonly code: 'access_denied' | 'invalid_callback' | 'provider_unavailable', cause?: unknown) {
    super(code, { cause });
    this.name = 'VouchError';
  }
}

export async function createVouchClient(options: VouchClientConfig) {
  const { issuer, clientId, clientSecret, transactions } = options;
  const redirectUri = options.redirectUri.href;
  const postLogoutRedirectUri = options.postLogoutRedirectUri.href;
  const loopback = (url: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || url.hostname.endsWith('.localhost');
  for (const url of [issuer, options.redirectUri, options.postLogoutRedirectUri]) {
    if (url.username || url.password || url.hash || (url.protocol !== 'https:'
      && !(options.allowLoopbackHttp && url.protocol === 'http:' && loopback(url)))) {
      throw new TypeError('OIDC URLs must use HTTPS or explicitly enabled loopback HTTP');
    }
  }
  if (options.redirectUri.search || options.postLogoutRedirectUri.search || issuer.search) {
    throw new TypeError('Configure OIDC URLs without query parameters');
  }

  let client: oidc.Configuration;
  try {
    client = await oidc.discovery(issuer, clientId, clientSecret, oidc.ClientSecretBasic(clientSecret), {
      execute: options.allowLoopbackHttp && issuer.protocol === 'http:'
        ? [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks]
        : [oidc.enableNonRepudiationChecks],
    });
  } catch (cause) {
    throw new VouchError('provider_unavailable', cause);
  }

  return {
    async beginSignIn({ browserBinding, forceReauth = false }: { browserBinding: string; forceReauth?: boolean }): Promise<URL> {
      if (!browserBinding) throw new TypeError('A browser binding is required');
      const state = oidc.randomState();
      const verifier = oidc.randomPKCECodeVerifier();
      const nonce = oidc.randomNonce();
      const codeChallenge = await oidc.calculatePKCECodeChallenge(verifier);
      await transactions.save(state, browserBinding, { verifier, nonce, forceReauth, expiresAt: Date.now() + 300_000 });
      return oidc.buildAuthorizationUrl(client, {
        redirect_uri: redirectUri, response_type: 'code', scope: 'openid',
        code_challenge_method: 'S256', code_challenge: codeChallenge, nonce, state,
        ...(forceReauth ? { prompt: 'login', max_age: '0' } : {}),
      });
    },

    async completeSignIn({ callbackUrl, browserBinding }: { callbackUrl: URL; browserBinding: string }): Promise<SignInResult> {
      const callback = new URL(callbackUrl);
      const states = callback.searchParams.getAll('state');
      callback.search = '';
      const state = states[0];
      if (callback.href !== redirectUri || !browserBinding || states.length !== 1 || !state) {
        throw new VouchError('invalid_callback');
      }
      const transaction = await transactions.take(state, browserBinding);
      if (!transaction || transaction.expiresAt <= Date.now()) throw new VouchError('invalid_callback');
      try {
        const tokens = await oidc.authorizationCodeGrant(client, callbackUrl, {
          expectedState: state, expectedNonce: transaction.nonce, pkceCodeVerifier: transaction.verifier,
          ...(transaction.forceReauth ? { maxAge: 0 } : {}),
        });
        const claims = tokens.claims();
        if (!tokens.id_token || !claims?.sub || !Number.isInteger(claims.auth_time) || claims.auth_time === undefined) {
          throw new VouchError('invalid_callback');
        }
        return { issuer: claims.iss, subject: claims.sub, authenticatedAt: claims.auth_time, logoutHint: tokens.id_token };
      } catch (cause) {
        if (cause instanceof VouchError) throw cause;
        if (cause instanceof oidc.AuthorizationResponseError && cause.error === 'access_denied') {
          throw new VouchError('access_denied', cause);
        }
        const code = cause instanceof oidc.ClientError ? cause.code : undefined;
        if (cause instanceof TypeError || code === 'OAUTH_TIMEOUT' || code === 'OAUTH_RESPONSE_IS_NOT_CONFORM') {
          throw new VouchError('provider_unavailable', cause);
        }
        throw new VouchError('invalid_callback', cause);
      }
    },

    logout({ logoutHint }: { logoutHint: string }): URL {
      return oidc.buildEndSessionUrl(client, { id_token_hint: logoutHint, post_logout_redirect_uri: postLogoutRedirectUri });
    },
  };
}
```

## Give the two apps the same UI and different clients

Replace the app factory and launcher, and add the direct OIDC client. The SDK app uses `createVouchClient`. The direct app handles the same steps with `openid-client`. Both store their own sessions in memory. For logout, the app clears its session first, then uses the ID token as a hint for the provider’s logout confirmation. The other app can keep using its existing local session until it expires.

#### `apps/passkey-demo/src/direct-oidc.js`

```javascript
import * as oidc from 'openid-client';

// This app uses OIDC discovery and the upstream client directly.
export async function createDirectClient({ issuer, clientId, clientSecret, redirectUri, postLogoutRedirectUri, transactions }) {
  const client = await oidc.discovery(issuer, clientId, clientSecret, oidc.ClientSecretBasic(clientSecret), {
    execute: [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks],
  });
  return {
    async beginSignIn({ browserBinding, forceReauth }) {
      const state = oidc.randomState();
      const nonce = oidc.randomNonce();
      const verifier = oidc.randomPKCECodeVerifier();
      await transactions.save(state, browserBinding, { verifier, nonce, forceReauth, expiresAt: Date.now() + 300_000 });
      return oidc.buildAuthorizationUrl(client, {
        response_type: 'code', scope: 'openid', redirect_uri: redirectUri.href, state, nonce,
        code_challenge_method: 'S256', code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        ...(forceReauth ? { prompt: 'login', max_age: '0' } : {}),
      });
    },
    async completeSignIn({ callbackUrl, browserBinding }) {
      const states = callbackUrl.searchParams.getAll('state');
      if (states.length !== 1 || !browserBinding) throw new Error('Invalid callback');
      const [state] = states;
      const pending = await transactions.take(state, browserBinding);
      if (!pending) throw new Error('Invalid callback');
      const tokens = await oidc.authorizationCodeGrant(client, callbackUrl, {
        expectedState: state, expectedNonce: pending.nonce, pkceCodeVerifier: pending.verifier,
        ...(pending.forceReauth ? { maxAge: 0 } : {}),
      });
      const claims = tokens.claims();
      if (!tokens.id_token || !claims?.sub || !Number.isInteger(claims.auth_time)) throw new Error('Missing claims');
      return { subject: claims.sub, authenticatedAt: claims.auth_time, logoutHint: tokens.id_token };
    },
    logout({ logoutHint }) {
      return oidc.buildEndSessionUrl(client, {
        id_token_hint: logoutHint, post_logout_redirect_uri: postLogoutRedirectUri.href,
      });
    },
  };
}
```

#### `apps/passkey-demo/src/reference-app.js`

```javascript
import { VouchError } from '@vouch/sdk';
import { consume, expireEntries, opaque, page, safeError, sameOrigin, site, ttl } from '@vouch/sso/http';

export async function createReferenceApp({ issuer, id, secret, redirectUri, postLogoutRedirectUri, createClient }) {
  const appOrigin = new URL(redirectUri).origin;
  const pending = new Map();
  const sessions = new Map();
  expireEntries(pending, sessions);

  const client = await createClient({
    issuer: new URL(issuer), clientId: id, clientSecret: secret, redirectUri: new URL(redirectUri),
    postLogoutRedirectUri: new URL(postLogoutRedirectUri), allowLoopbackHttp: true,
    transactions: {
      async save(state, browserBinding, record) {
        pending.set(state, { browserBinding, record, expires: record.expiresAt });
      },
      async take(state, browserBinding) {
        if (pending.get(state)?.browserBinding !== browserBinding) return undefined;
        return consume(pending, state)?.record;
      },
    },
  });

  const app = site(appOrigin, [issuer]);
  const cookie = { httpOnly: true, sameSite: 'lax', path: '/' };
  function readCookie(req, name) {
    return req.headers.cookie?.match(new RegExp('(?:^|; *)' + name + '=([A-Za-z0-9_-]{43})(?=;|$)'))?.[1];
  }

  app.get('/', (req, res) => {
    const session = sessions.get(readCookie(req, 'app_session'));
    if (session?.expires > Date.now()) {
      return page(res, 'Signed in', '<p>Pairwise account ID <code>' + session.subject + '</code></p>'
        + '<form method="post" action="/login/fresh"><button>Use a fresh passkey</button></form>'
        + '<form method="post" action="/logout"><button>Sign out</button></form>');
    }
    page(res, 'Reference app', '<form method="post" action="/login"><button>Sign in</button></form>');
  });

  app.post(['/login', '/login/fresh'], sameOrigin(appOrigin), async (req, res) => {
    const browserBinding = readCookie(req, 'app_login') ?? opaque();
    const target = await client.beginSignIn({ browserBinding, forceReauth: req.path === '/login/fresh' });
    res.cookie('app_login', browserBinding, { ...cookie, maxAge: ttl });
    res.redirect(303, target.href);
  });

  app.get('/callback', async (req, res) => {
    try {
      const callbackUrl = new URL(redirectUri);
      callbackUrl.search = req.originalUrl.slice(req.path.length);
      const result = await client.completeSignIn({ callbackUrl, browserBinding: readCookie(req, 'app_login') });
      if (!/^[A-Za-z0-9_-]{43}$/.test(result.subject)) throw new Error('Invalid subject');
      sessions.delete(readCookie(req, 'app_session'));
      const session = opaque();
      sessions.set(session, { ...result, expires: Date.now() + 3600_000 });
      res.cookie('app_session', session, { ...cookie, maxAge: 3600_000 });
      res.redirect(303, '/');
    } catch (error) {
      const denial = (error instanceof VouchError && error.code === 'access_denied') || error.error === 'access_denied';
      page(res.status(denial ? 403 : 400), denial ? 'Sign-in denied' : 'Sign-in failed',
        '<p><a href="/">Return to the app</a></p>');
    }
  });

  app.post('/logout', sameOrigin(appOrigin), (req, res) => {
    const session = consume(sessions, readCookie(req, 'app_session'));
    res.clearCookie('app_session', cookie);
    res.clearCookie('app_login', cookie);
    res.redirect(303, session ? client.logout({ logoutHint: session.logoutHint }).href : '/signed-out');
  });
  app.get('/signed-out', (_req, res) => page(res, 'Signed out', '<p><a href="/">Return to the app</a></p>'));
  app.use(safeError);
  return app;
}
```

#### `apps/passkey-demo/src/main.js`

```javascript
import { createVouchClient } from '@vouch/sdk';
import { listen, loadConfig } from '@vouch/sso/config';
import { startProvider } from '@vouch/sso/runtime';
import { createDirectClient } from './direct-oidc.js';
import { createReferenceApp } from './reference-app.js';

const config = await loadConfig();
if (!config.local) throw new Error('The passkey demo launcher is for localhost');
const demos = [
  { id: 'passkey-sdk', origin: 'http://127.0.0.1:3001', createClient: createVouchClient },
  { id: 'passkey-direct', origin: 'http://direct.localhost:3002', createClient: createDirectClient },
];
const servers = [];
try {
  if (!process.argv.includes('--external-provider')) {
    servers.push(await startProvider(config, Number(new URL(config.issuer).port || 80), process.env.DATABASE_URL));
  }
  for (const { id, origin, createClient } of demos) {
    const client = config.clients.find((entry) => entry.id === id);
    if (client?.redirectUri !== origin + '/callback' || client.postLogoutRedirectUri !== origin + '/signed-out') {
      throw new Error('Use the generated local configuration for the demo apps');
    }
    const app = await createReferenceApp({ ...client, issuer: config.issuer, createClient });
    servers.push(await listen(app, Number(new URL(origin).port)));
    console.log('Open ' + id + ' at ' + origin);
  }
} catch (error) {
  for (const server of servers) server.close();
  throw error;
}

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    for (const server of servers) server.close();
  });
}
```

## Declare dependencies and launch scripts

Replace the three manifests from lesson 2 and add the SDK manifest. This moves the client library to the SDK and the reference app, adds the database driver to the provider, and tells the root workspace how to build and launch the demo.

#### `package.json`

```json
{
  "name": "vouch",
  "private": true,
  "workspaces": [
    "packages/sso",
    "apps/passkey-demo",
    "packages/sdk"
  ],
  "scripts": {
    "passkey-demo": "npm run build && npm start --workspace @vouch/passkey-demo",
    "build": "npm run build --workspace @vouch/sdk",
    "sso": "npm start --workspace @vouch/sso",
    "configure-passkey-demo": "node apps/passkey-demo/scripts/configure.js"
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
    "./http": "./src/http.js",
    "./config": "./src/config.js",
    "./runtime": "./src/runtime.js"
  },
  "engines": {
    "node": ">=22"
  },
  "scripts": {
    "sso": "npm --prefix ../.. run passkey-demo",
    "start": "node src/server.js"
  },
  "dependencies": {
    "@simplewebauthn/browser": "13.3.0",
    "@simplewebauthn/server": "13.3.3",
    "express": "5.3.0",
    "oidc-provider": "9.16.1",
    "pg": "8.13.1"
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
    "@vouch/sdk": "0.0.0",
    "@vouch/sso": "0.0.0",
    "openid-client": "6.9.1"
  }
}
```

#### `packages/sdk/package.json`

```json
{
  "name": "@vouch/sdk",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "engines": {
    "node": ">=22"
  },
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "scripts": {
    "build": "tsc -p tsconfig.json"
  },
  "dependencies": {
    "openid-client": "6.9.1"
  },
  "devDependencies": {
    "typescript": "5.9.3"
  }
}
```

## Checkpoint

From `vouch-learn`, start a local PostgreSQL 17 container. The port is mapped to loopback. Keep the container running through the restart exercise.

```sh
docker run --rm --name vouch-learn-db -e POSTGRES_PASSWORD=vouch-local \
  -e POSTGRES_DB=vouch -p 127.0.0.1:55473:5432 -d postgres:17
docker exec vouch-learn-db pg_isready -h 127.0.0.1 -U postgres -d vouch
```

If PostgreSQL is still starting, repeat `pg_isready` until it accepts connections. If you already have PostgreSQL 17, create an empty database and use its connection string instead. Continue from `vouch-learn`.

```sh
npm install
npm run configure-passkey-demo
export VOUCH_CONFIG="$PWD/.env.vouch.json"
export DATABASE_URL="postgresql://postgres:vouch-local@127.0.0.1:55473/vouch"
npm run passkey-demo
```

The launcher builds the SDK and prints one URL for each app. The configuration command creates a private file and refuses to overwrite it. Run that command once and keep the same file for the restart exercise.

1. At `http://127.0.0.1:3001`, enroll a new passkey, use it to sign in, approve consent, and note the pairwise ID.
2. In the same browser profile, sign in at `http://direct.localhost:3002`. Approve consent for that app. Vouch should reuse its provider session without asking for a passkey. The app should show a different pairwise ID.
3. Stop and restart `npm run passkey-demo` with the same environment and database. Visit both apps and sign in again. They recreate app sessions using the existing provider session and show the same IDs as before the restart.
4. Choose **Use a fresh passkey** in the SDK app and use the existing passkey. This checks that the server retained the public credential across the restart.
5. Choose **Sign out** in the SDK app and confirm at Vouch. Open the direct app again and confirm its current app session still works. After that app session expires or you clear its `app_session` cookie, its next sign-in should prompt for a passkey.

If either app shows an invalid callback, check the hostname and port against the generated config. If startup reports a database connection failure, check readiness and the port in `DATABASE_URL`. If a passkey enrolled in lessons 1 or 2 still appears, enroll a new one in lesson 3 because the earlier provider kept its public credential in memory.

When finished, stop the launcher with Ctrl+C. If you started the disposable Docker database above, stop it with `docker stop vouch-learn-db`. The container removes its ephemeral storage on exit.

[Compare with the current SDK](../../sdk/src/index.ts) · [Next lesson](05-wallet-handoff.md)
