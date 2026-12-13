import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSsoClient } from '../src/sso-client.js';

test('sso client sends the bearer token and surfaces 401 clearly', async () => {
  let seen;
  const ok = createSsoClient({ url: 'http://sso:3100', token: 'ab'.repeat(32), fetch: async (u, init) => { seen = { u: String(u), init }; return { ok: true, status: 200, json: async () => ({ status: 'pending' }) }; } });
  assert.deepEqual(await ok.status('cd'.repeat(32)), { status: 'pending' });
  assert.equal(seen.u, 'http://sso:3100/internal/v1/receipts/status');
  assert.equal(seen.init.headers.Authorization, 'Bearer ' + 'ab'.repeat(32));
  const bad = createSsoClient({ url: 'http://sso:3100', token: 'x', fetch: async () => ({ ok: false, status: 401 }) });
  await assert.rejects(bad.status('cd'.repeat(32)), /same token/);
});
