# 5. Build and test a wallet handoff fixture

The previous lessons signed a user in. The next integration will let an authenticated user open a wallet to prove a contact claim. Here you’ll build the local stand-in that Engineer B’s wallet can use to exercise the handoff contract. It runs on its own process and needs neither the provider nor PostgreSQL.

```sh
mkdir -p packages/sso/fixtures/fake-handoff
```

## Hand a request to the wallet

A handoff token authorizes one receipt registration. The fixture generates it with a cryptographically random value and gives the wallet a separate 32-byte nonce encoded as lowercase hex. A five-minute deadline bounds the lifetime of the request. The printed wallet URL passes its token and SSO origin in the fragment, which the wallet’s JavaScript can read without sending it as part of the HTTP request for the wallet page.

The wallet checks the SSO origin against its allowlist. The fixture allows browser requests from the configured wallet origin and responds to its JSON preflight. Reading the request can be repeated. Registering an expected receipt consumes the token. The route checks and consumes it synchronously after parsing the body so two concurrent registrations cannot both succeed.

```mermaid
sequenceDiagram
    participant Developer
    participant HandoffFixture
    participant Wallet
    Developer->>HandoffFixture: Start the local fixture
    HandoffFixture-->>Developer: Print wallet URL with token and SSO origin
    Developer->>Wallet: Open handoff URL
    Wallet->>HandoffFixture: Read the handoff request
    HandoffFixture-->>Wallet: Return channel, nonce, and deadline
    Wallet->>HandoffFixture: Register the expected receipt
    HandoffFixture-->>Wallet: Return 204 and consume the token
    Wallet->>HandoffFixture: Retry with the consumed token
    HandoffFixture-->>Wallet: Return 410
```

#### `packages/sso/fixtures/fake-handoff/handoff.js`

```javascript
import { randomBytes } from 'node:crypto';
import express from 'express';
import { opaque, site } from '../../src/http.js';

const handoffPath = '/v1/handoff/:handoffToken';
const receiptPath = handoffPath + '/receipt';

export function createFakeHandoff({ ssoOrigin, walletOrigin, now = Date.now }) {
  const request = {
    version: 1,
    handoffToken: opaque(),
    channel: 'email',
    nonce: randomBytes(32).toString('hex'),
    deadline: Math.floor(now() / 1000) + 300,
    ssoOrigin,
  };
  const walletUrl = new URL('/handoff', walletOrigin);
  walletUrl.hash = new URLSearchParams({ token: request.handoffToken, sso: ssoOrigin }).toString();

  const app = site(ssoOrigin);
  app.set('etag', false);
  let registeredReceipt;

  function allowWallet(req, res, next) {
    res.vary('Origin');
    const origin = req.get('Origin');
    if (origin !== undefined && origin !== walletOrigin) return res.sendStatus(403);
    if (origin === walletOrigin) res.set('Access-Control-Allow-Origin', walletOrigin);
    next();
  }

  function checkToken(req, res, next) {
    if (req.params.handoffToken !== request.handoffToken) return res.sendStatus(404);
    if (registeredReceipt !== undefined || now() >= request.deadline * 1000) return res.sendStatus(410);
    next();
  }

  app.options([handoffPath, receiptPath], allowWallet, (_req, res) => {
    res.set('Access-Control-Allow-Methods', 'GET, POST');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.sendStatus(204);
  });
  app.get(handoffPath, allowWallet, checkToken, (_req, res) => res.json(request));

  // Parse before checking the token so validation and consumption run together,
  // even when two requests finish reading their bodies at the same time.
  app.post(receiptPath, allowWallet, express.json({ limit: '1kb' }), checkToken, (req, res) => {
    const expectedReceipt = req.body?.expectedReceipt;
    if (typeof expectedReceipt !== 'string' || !/^[a-f0-9]{64}$/.test(expectedReceipt)) {
      return res.sendStatus(400);
    }
    registeredReceipt = expectedReceipt;
    res.sendStatus(204);
  });
  app.use((_error, _req, res, _next) => res.sendStatus(400));

  return { app, walletUrl };
}
```

## Add a loopback entry point and exercise failure cases

The entry point binds an HTTP server to loopback and prints one handoff URL per launch. The tests open a fresh server per case and check the response to repeated reads, a successful registration, concurrent attempts, an expired token, and requests from another browser origin.

#### `packages/sso/fixtures/fake-handoff/main.js`

```javascript
import { listen } from '../../src/config.js';
import { createFakeHandoff } from './handoff.js';

const port = Number(process.env.FAKE_HANDOFF_PORT ?? 3003);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('FAKE_HANDOFF_PORT must be a TCP port between 1 and 65535');
}
const wallet = new URL(process.env.WALLET_ORIGIN ?? 'http://localhost:5173');
if (!['http:', 'https:'].includes(wallet.protocol) || wallet.username || wallet.password ||
    wallet.href !== wallet.origin + '/') {
  throw new Error('WALLET_ORIGIN must be an HTTP or HTTPS origin');
}
const ssoOrigin = 'http://127.0.0.1:' + port;
const { app, walletUrl } = createFakeHandoff({ ssoOrigin, walletOrigin: wallet.origin });
const server = await listen(app, port);
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close());
}
console.log('Fake handoff listening at ' + ssoOrigin);
console.log('Open this wallet URL within five minutes: ' + walletUrl.href);
```

#### `packages/sso/fixtures/fake-handoff/handoff.test.js`

```javascript
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createFakeHandoff } from './handoff.js';

const walletOrigin = 'http://localhost:5173';
const expectedReceipt = 'ab'.repeat(32);

async function fixture(t, now) {
  const server = createServer().listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const ssoOrigin = 'http://127.0.0.1:' + server.address().port;
  const { app, walletUrl } = createFakeHandoff({ ssoOrigin, walletOrigin, now });
  server.on('request', app);

  const fragment = new URLSearchParams(walletUrl.hash.slice(1));
  const token = fragment.get('token');
  const url = ssoOrigin + '/v1/handoff/' + token;
  const post = (receipt = expectedReceipt) => fetch(url + '/receipt', {
    method: 'POST',
    headers: { Origin: walletOrigin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedReceipt: receipt }),
  });
  return { url, walletUrl, token, fragment, ssoOrigin, post };
}

test('wallet can read twice and register a receipt once', async (t) => {
  const now = () => 1_800_000_000_000;
  const { url, walletUrl, token, fragment, ssoOrigin, post } = await fixture(t, now);
  assert.equal(walletUrl.origin, walletOrigin);
  assert.equal(walletUrl.pathname, '/handoff');
  assert.equal(walletUrl.search, '');
  assert.equal(fragment.get('sso'), ssoOrigin);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);

  const first = await fetch(url, { headers: { Origin: walletOrigin } });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('access-control-allow-origin'), walletOrigin);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  const request = await first.json();
  assert.match(request.nonce, /^[a-f0-9]{64}$/);
  assert.deepEqual(request, {
    version: 1, handoffToken: token, channel: 'email', nonce: request.nonce,
    deadline: 1_800_000_300, ssoOrigin,
  });
  assert.deepEqual(await (await fetch(url)).json(), request);
  assert.equal((await post('AB'.repeat(32))).status, 400);
  assert.equal((await post()).status, 204);
  assert.equal((await post()).status, 410);
  assert.equal((await fetch(url)).status, 410);
});

test('only one concurrent receipt registration succeeds', async (t) => {
  const { post } = await fixture(t);
  const responses = await Promise.all([post(), post('cd'.repeat(32))]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [204, 410]);
});

test('unknown and expired handoffs return different statuses', async (t) => {
  let now = 1_800_000_000_000;
  const { url, ssoOrigin, post } = await fixture(t, () => now);
  const unknown = ssoOrigin + '/v1/handoff/unknown';
  assert.equal((await fetch(unknown)).status, 404);
  assert.equal((await fetch(unknown + '/receipt', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedReceipt }),
  })).status, 404);
  now += 300_000;
  assert.equal((await fetch(url)).status, 410);
  assert.equal((await post()).status, 410);
});

test('browser preflight and API requests allow only the configured wallet origin', async (t) => {
  const { url } = await fixture(t);
  const preflight = (origin) => fetch(url + '/receipt', {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type',
    },
  });
  const allowed = await preflight(walletOrigin);
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), walletOrigin);
  assert.match(allowed.headers.get('access-control-allow-methods'), /\bPOST\b/);
  assert.match(allowed.headers.get('access-control-allow-headers'), /\bContent-Type\b/i);
  const otherOrigin = 'http://localhost:5174';
  const denied = await preflight(otherOrigin);
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
  assert.equal((await fetch(url, { headers: { Origin: otherOrigin } })).status, 403);
});
```

Replace the root manifest to add the fixture and test commands.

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
    "configure-passkey-demo": "node apps/passkey-demo/scripts/configure.js",
    "fake-handoff": "node packages/sso/fixtures/fake-handoff/main.js",
    "test:fake-handoff": "node --test packages/sso/fixtures/fake-handoff/handoff.test.js"
  }
}
```

## Checkpoint

From `vouch-learn`, run the tests and then start the fixture.

```sh
npm run test:fake-handoff
WALLET_ORIGIN=http://localhost:5173 npm run fake-handoff
```

Expect four passing tests and a wallet URL with a fresh token. In another terminal, paste that token at the prompt below. The receipt is a sample 32-byte hex value for development.

```sh
printf 'Handoff token: '
read -r token
handoff="http://127.0.0.1:3003/v1/handoff/$token"
curl -fsS "$handoff"
curl -i "$handoff/receipt" -H 'Content-Type: application/json' --data '{"expectedReceipt":"abababababababababababababababababababababababababababababababab"}'
curl -i "$handoff"
```

The first request returns the handoff JSON, the second returns `204`, and the last returns `410`. Restart the fixture to get a fresh token. If a browser request is rejected, compare the exact scheme, host, and port of the wallet page with `WALLET_ORIGIN`.

In the planned integration, the signed-in user’s authorization request supplies the context for the real handoff. The wallet registers its expected receipt before submitting a proof. Vouch checks that receipt through Engineer B’s reader and releases the verified-email claim only after a matching receipt finalizes on Preprod. The email issuer, authenticated handoff, and claim gate are future implementation work.

[Compare with the fixture in Vouch](../fixtures/fake-handoff/README.md) · [Read the draft integration interfaces](../../../SHARED.md)
