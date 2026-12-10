# 3. Persist the provider in PostgreSQL

In the previous lesson, restarting erased both the passkeys known to the provider and its OIDC sessions. This lesson keeps provider state in PostgreSQL and gives two independently registered apps access to the same sign-in. The apps still own their local sessions.

Stop the lesson 2 launcher, then create the directories for the new files.

```sh
mkdir -p packages/sso/migrations packages/sdk/src apps/passkey-demo/scripts
```

## Keep the provider’s identity stable

The local configuration script registers two OIDC clients with separate secrets and exact callback and logout URLs. It generates an RSA signing key for ID tokens, a secret for signing provider cookies, and a secret for deriving pairwise subjects. Keep the generated configuration across restarts. Changing the subject secret changes the app-facing IDs, while changing the RP ID requires enrollment for the new ID.

`loadConfig` validates the issuer and clients and allows local HTTP for the demo. Outside the local profile, the service expects HTTPS at the public origin. The provider binds to loopback so local demo services or a configured reverse proxy can reach it.

#### `apps/passkey-demo/scripts/configure.js`

```javascript
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const path = process.argv[2] ?? '.env.vouch.json';
const secret = () => randomBytes(32).toString('base64url');
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const config = {
  issuer: 'http://localhost:3000',
  cookieSecret: secret(),
  subjectSecret: secret(),
  signingKey: { ...privateKey.export({ format: 'jwk' }), kid: secret() },
  clients: [
    { id: 'passkey-sdk', name: 'SDK demo', origin: 'http://127.0.0.1:3001' },
    { id: 'passkey-direct', name: 'Direct OIDC demo', origin: 'http://direct.localhost:3002' },
  ].map(({ id, name, origin }) => ({
    id, name, secret: secret(), redirectUri: origin + '/callback', postLogoutRedirectUri: origin + '/signed-out',
  })),
};
await writeFile(path, JSON.stringify(config, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
console.log('Created ' + path);
```

#### `packages/sso/src/config.js`

```javascript
import { createPrivateKey } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export async function loadConfig(env = process.env) {
  if (!env.VOUCH_CONFIG) throw new Error('VOUCH_CONFIG must name the local provider configuration file');
  const config = JSON.parse(await readFile(env.VOUCH_CONFIG, 'utf8'));
  const issuer = new URL(config.issuer);
  const local = issuer.protocol === 'http:' && issuer.hostname === 'localhost';
  if ((!local && issuer.protocol !== 'https:') || issuer.href !== issuer.origin + '/') {
    throw new Error('Set issuer to an HTTPS origin or an explicit localhost HTTP origin');
  }
  if (!Array.isArray(config.clients) || !config.clients.length) throw new Error('Register at least one client');
  const ids = new Set();
  for (const client of config.clients) {
    if (typeof client.id !== 'string' || !client.id || ids.has(client.id)
        || typeof client.name !== 'string' || typeof client.secret !== 'string' || client.secret.length < 32) {
      throw new Error('Client IDs must be distinct and each client needs a name and strong secret');
    }
    ids.add(client.id);
    for (const value of [client.redirectUri, client.postLogoutRedirectUri]) {
      const url = new URL(value);
      const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost');
      if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:' && loopback))
        || url.search || url.hash || url.username || url.password || url.href !== value) {
        throw new Error('Use exact HTTPS client URLs or loopback HTTP URLs for local development');
      }
    }
  }
  if (typeof config.cookieSecret !== 'string' || typeof config.subjectSecret !== 'string'
      || config.cookieSecret.length < 32 || config.subjectSecret.length < 32
      || config.cookieSecret === config.subjectSecret) {
    throw new Error('Provide distinct cookie and pairwise-subject secrets of at least 32 characters');
  }
  const rpID = config.rpID ?? issuer.hostname;
  if (rpID !== issuer.hostname) throw new Error('rpID must match the issuer hostname');
  const privateKey = createPrivateKey({ key: config.signingKey, format: 'jwk' });
  if (privateKey.asymmetricKeyType !== 'rsa' || privateKey.asymmetricKeyDetails.modulusLength < 2048
      || typeof config.signingKey.kid !== 'string' || !config.signingKey.kid) {
    throw new Error('Configure an RSA signing key of at least 2048 bits with a stable kid');
  }
  return {
    issuer: issuer.origin, local, rpID, clients: config.clients, cookieSecret: config.cookieSecret,
    subjectSecret: config.subjectSecret, trustProxy: !local,
    signingKey: { ...privateKey.export({ format: 'jwk' }), kid: config.signingKey.kid, alg: 'RS256', use: 'sig' },
  };
}

export function listen(app, port) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1', () => resolve(server));
    server.once('error', reject);
  });
}
```

## Store accounts, public credentials, and OIDC state

The SQL gives accounts, passkeys, pending ceremonies, and OIDC objects separate tables. A pending ceremony has a deadline and belongs to one interaction. Public credential data and the assertion counter stay with the provider. The authenticator still holds the passkey’s private key.

The adapter lets `oidc-provider` persist its own models without the app interpreting their internal payloads. It qualifies stored objects by model and ID, filters expired values, and marks single-use grants consumed with one conditional SQL update. Startup runs the migration inside a transaction with an advisory lock so two processes cannot apply it simultaneously. The cleanup task deletes expired rows.

#### `packages/sso/migrations/001-initial.sql`

```sql
CREATE TABLE IF NOT EXISTS vouch_accounts (
  id text PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS vouch_passkeys (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES vouch_accounts(id),
  public_key bytea NOT NULL,
  counter bigint NOT NULL,
  revision bigint NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS vouch_ceremonies (
  interaction_id text PRIMARY KEY,
  ceremony text NOT NULL,
  account_id text NOT NULL,
  challenge text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS vouch_ceremonies_expiry ON vouch_ceremonies(expires_at);

CREATE TABLE IF NOT EXISTS vouch_oidc (
  model text NOT NULL,
  id text NOT NULL,
  payload jsonb NOT NULL,
  expires_at timestamptz,
  consumed_at bigint,
  PRIMARY KEY (model, id)
);
CREATE INDEX IF NOT EXISTS vouch_oidc_uid ON vouch_oidc(model, (payload->>'uid'));
CREATE INDEX IF NOT EXISTS vouch_oidc_user_code ON vouch_oidc(model, (payload->>'userCode'));
CREATE INDEX IF NOT EXISTS vouch_oidc_grant ON vouch_oidc((payload->>'grantId'));
CREATE INDEX IF NOT EXISTS vouch_oidc_expiry ON vouch_oidc(expires_at);
```

#### `packages/sso/src/postgres.js`

```javascript
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { errors } from 'oidc-provider';

export async function openDatabase(connectionString) {
  if (!connectionString) throw new Error('DATABASE_URL is required');
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 5_000 });
  pool.on('error', () => console.error('PostgreSQL idle connection failed'));
  try {
    const migration = await readFile(new URL('../migrations/001-initial.sql', import.meta.url), 'utf8');
    const connection = await pool.connect();
    try {
      await connection.query('BEGIN');
      await connection.query('SELECT pg_advisory_xact_lock(1903456001)');
      await connection.query(migration);
      await connection.query('COMMIT');
    } catch (error) {
      await connection.query('ROLLBACK');
      throw error;
    } finally {
      connection.release();
    }
    return pool;
  } catch (error) {
    await pool.end();
    throw error;
  }
}

const grantModels = ['AccessToken', 'AuthorizationCode', 'RefreshToken', 'DeviceCode',
  'BackchannelAuthenticationRequest', 'PreAuthorizedCode'];

export function createAdapter(pool) {
  return (model) => ({
    async upsert(id, payload, expiresIn) {
      await pool.query(
        `INSERT INTO vouch_oidc (model, id, payload, expires_at)
         VALUES ($1, $2, $3, now() + $4::double precision * interval '1 second')
         ON CONFLICT (model, id) DO UPDATE
         SET payload = excluded.payload, expires_at = excluded.expires_at`,
        [model, id, payload, expiresIn ?? null],
      );
    },
    async find(id) {
      const { rows } = await pool.query(
        `SELECT payload, consumed_at FROM vouch_oidc WHERE model = $1 AND id = $2
         AND (expires_at IS NULL OR expires_at > now())`, [model, id],
      );
      const row = rows[0];
      if (!row) return undefined;
      return row.consumed_at === null ? row.payload : { ...row.payload, consumed: Number(row.consumed_at) };
    },
    async findByUid(uid) {
      const { rows } = await pool.query(
        "SELECT payload FROM vouch_oidc WHERE model = $1 AND payload->>'uid' = $2 AND expires_at > now()",
        [model, uid],
      );
      return rows[0]?.payload;
    },
    async findByUserCode(userCode) {
      const { rows } = await pool.query(
        "SELECT id FROM vouch_oidc WHERE model = $1 AND payload->>'userCode' = $2 AND expires_at > now()",
        [model, userCode],
      );
      return rows[0] && this.find(rows[0].id);
    },
    async consume(id) {
      const { rowCount } = await pool.query(
        `UPDATE vouch_oidc SET consumed_at = extract(epoch from now())::bigint
         WHERE model = $1 AND id = $2 AND consumed_at IS NULL AND expires_at > now()`,
        [model, id],
      );
      if (!rowCount) throw new errors.InvalidGrant('Grant is expired or already consumed');
    },
    async destroy(id) {
      await pool.query('DELETE FROM vouch_oidc WHERE model = $1 AND id = $2', [model, id]);
    },
    async revokeByGrantId(grantId) {
      await pool.query("DELETE FROM vouch_oidc WHERE model = ANY($1) AND payload->>'grantId' = $2", [grantModels, grantId]);
    },
  });
}

export function startCleanup(pool) {
  const timer = setInterval(async () => {
    try {
      await pool.query('DELETE FROM vouch_ceremonies WHERE expires_at <= now()');
      await pool.query('DELETE FROM vouch_oidc WHERE expires_at <= now()');
    } catch {
      console.error('SSO expiry cleanup failed');
    }
  }, 60_000);
  timer.unref();
  return timer;
}
```

## Replace the in-memory provider

Replace `http.js` and `identity-provider.js` below. The provider now reads accounts and passkeys from PostgreSQL. Challenge verification claims the matching row before checking the browser response. The counter update checks the counter seen during verification, so simultaneous requests cannot overwrite a newer value. The app’s form actions can explicitly target the issuer, which is needed for the logout confirmation flow.

Each confidential client has exactly one registered callback. The provider derives a pairwise subject from the internal account ID and the client’s sector. The two demo callback hostnames differ, which gives the same account different subjects across the apps.

Add the runtime and standalone server so the same provider can be started on its own or by the demonstration launcher.

#### `packages/sso/src/http.js`

```javascript
import { randomBytes } from 'node:crypto';
import express from 'express';

export const ttl = 300_000;
export const opaque = () => randomBytes(32).toString('base64url');

export function site(origin, formTargets = []) {
  const formOrigins = [...new Set(formTargets.map((url) => new URL(url).origin))];
  const site = express();
  site.disable('x-powered-by');
  site.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'strict-origin',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': `default-src 'none'; script-src 'self'; connect-src 'self'; form-action 'self' ${formOrigins.join(' ')}; frame-ancestors 'none'; base-uri 'none'`,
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

#### `packages/sso/src/identity-provider.js`

```javascript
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
import { opaque, page, safeError, sameOrigin, site, ttl } from './http.js';
import { createAdapter } from './postgres.js';

export function createIdentityProvider({ issuer, clients, signingKey, cookieSecret, subjectSecret, rpID, pool, trustProxy = false }) {
  const origin = new URL(issuer).origin;
  const secure = origin.startsWith('https:');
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
    scopes: ['openid'],
    pkce: { required: () => true },
    features: { devInteractions: { enabled: false }, rpInitiatedLogout: { enabled: true } },
    interactions: { url: (_ctx, { uid }) => '/interaction/' + uid },
    async findAccount(_ctx, accountId) {
      const { rowCount } = await pool.query('SELECT 1 FROM vouch_accounts WHERE id = $1', [accountId]);
      return rowCount ? { accountId, claims: () => ({ sub: accountId }) } : undefined;
    },
  });
  provider.proxy = trustProxy;

  // Runs on our identity provider server. It serves the login and consent
  // pages and verifies WebAuthn responses sent from the user's browser.
  const idp = site(origin, clients.map(({ redirectUri, postLogoutRedirectUri }) => [redirectUri, postLogoutRedirectUri]).flat());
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
    const { prompt, params } = await details(req, res);
    if (prompt.name === 'login') {
      return page(res, 'Sign in with a passkey',
        '<button id="register">Create a passkey</button> <button id="authenticate">Use a passkey</button>'
        + '<p role="status"></p><script defer src="/webauthn.js"></script><script defer src="/passkey.js"></script>');
    }
    if (prompt.name === 'consent') {
      const name = clients.find(({ id }) => id === params.client_id)?.name ?? 'the requesting app';
      const escapedName = name.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      return page(res, 'Allow sign-in', '<p>' + escapedName + ' will receive an app-specific account ID.</p><form method="post" action="./'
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
```

#### `packages/sso/src/runtime.js`

```javascript
import { listen } from './config.js';
import { createIdentityProvider } from './identity-provider.js';
import { openDatabase, startCleanup } from './postgres.js';

export async function startProvider(config, port, connectionString) {
  const pool = await openDatabase(connectionString);
  try {
    const server = await listen(createIdentityProvider({ ...config, pool }), port);
    const cleanup = startCleanup(pool);
    server.once('close', () => {
      clearInterval(cleanup);
      void pool.end();
    });
    return server;
  } catch (error) {
    await pool.end();
    throw error;
  }
}
```

#### `packages/sso/src/server.js`

```javascript
import { loadConfig } from './config.js';
import { startProvider } from './runtime.js';

const config = await loadConfig();
const port = Number(process.env.PORT ?? (new URL(config.issuer).port || (config.local ? 80 : 3000)));
const server = await startProvider(config, port, process.env.DATABASE_URL);
console.log('Vouch OIDC provider is listening on loopback');
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => server.close());
}
```

The provider code is ready. In the next lesson you’ll update the workspaces, build the clients, and run both apps against this database-backed provider.

[Compare with the current PostgreSQL adapter](../src/postgres.js) · [Next lesson](04-two-apps.md)
