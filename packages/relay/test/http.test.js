// P6: relay HTTP layer: Host check (except /health), CORS for the wallet only, no secret echoed in errors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http, { createServer } from 'node:http';
import { once } from 'node:events';
import { createRelayApp } from '../src/http.js';

function req(port, { method = 'GET', path = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path, headers: { Host: 'relay.localhost:3006', ...headers } }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: d }));
    });
    r.on('error', reject); r.end(body);
  });
}

test('relay HTTP', async (t) => {
  const seen = [];
  const relay = {
    health: () => ({ status: 'ready', queue: 0 }),
    submit: async (b, ip) => { seen.push(ip); return { status: 202, body: { claimId: 'c', position: 1 } }; },
    get: (id) => (id === 'c' ? { status: 200, body: { state: 'queued', position: 1 } } : { status: 404, body: { error: 'unknown' } }),
  };
  const server = createServer(createRelayApp({ relay })).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const port = server.address().port;
  const W = 'http://localhost:5173';
  const json = { 'Content-Type': 'application/json' };

  assert.equal((await req(port, { path: '/health', headers: { Host: 'localhost:3006' } })).status, 200);
  assert.equal((await req(port, { path: '/v1/claims/c', headers: { Host: 'evil:1' } })).status, 400);
  const ok = await req(port, { method: 'POST', path: '/v1/claims', headers: { ...json, Origin: W }, body: '{}' });
  assert.equal(ok.status, 202); assert.equal(ok.headers['access-control-allow-origin'], W);
  assert.equal((await req(port, { method: 'POST', path: '/v1/claims', headers: { ...json, Origin: 'http://evil.test' }, body: '{}' })).status, 403);
  const pre = await req(port, { method: 'OPTIONS', path: '/v1/claims', headers: { Origin: W } });
  assert.equal(pre.status, 204); assert.match(pre.headers['access-control-allow-methods'], /POST/);
  assert.equal((await req(port, { path: '/v1/claims/zzz' })).status, 404);
  const secret = 'cc'.repeat(32);
  const bad = await req(port, { method: 'POST', path: '/v1/claims', headers: json, body: `{"walletSecret":"${secret}",` });
  assert.equal(bad.status, 400); assert.ok(!bad.body.includes(secret));
  assert.ok(seen.length === 1 && seen[0]);
});
