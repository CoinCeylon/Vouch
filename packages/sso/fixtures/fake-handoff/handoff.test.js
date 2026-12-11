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
