// P6: hosted mode client (chain-hosted.js) against a scripted fake relay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimViaRelay, relayHealth } from '../src/chain-hosted.js';

const R = 'http://relay.localhost:3006';
const input = { handoff: { channel: 'email', deadline: 2e9, nonce: 'aa'.repeat(32), extra: 'dropped' }, expectedReceipt: 'bb'.repeat(32), walletSecret: 'cc'.repeat(32), credential: { v: 1 } };
const reply = (status, body) => ({ status, json: async () => body });
function fakeRelay(script) {
  const calls = [];
  const f = async (url, init = {}) => { calls.push({ url, method: init.method ?? 'GET', body: init.body }); const next = script.shift(); assert.ok(next, `unexpected call ${url}`); return next(url, init); };
  return { f, calls };
}
const opts = (f) => ({ fetch: f, sleep: async () => {} });

test('happy path: queued -> proving -> submitting -> finalized', async () => {
  const { f, calls } = fakeRelay([
    () => reply(202, { claimId: 'c1', position: 2 }),
    () => reply(200, { state: 'queued', position: 1 }),
    () => reply(200, { state: 'proving' }),
    () => reply(200, { state: 'submitting' }),
    () => reply(200, { state: 'finalized', txId: 't', blockHeight: 9 }),
  ]);
  const phases = [];
  const out = await claimViaRelay({ relayOrigin: R }, input, (p, d) => phases.push(d ? `${p}:${d.position}` : p), opts(f));
  assert.deepEqual(out, { txId: 't', blockHeight: 9 });
  assert.deepEqual(phases, ['queued:2', 'queued:1', 'proving', 'submitting']);
  const sent = JSON.parse(calls[0].body);
  assert.deepEqual(Object.keys(sent.handoff), ['channel', 'deadline', 'nonce']);
  assert.equal(calls[1].url, `${R}/v1/claims/c1`);
});

test('409 duplicate keeps polling the existing claim id', async () => {
  const { f, calls } = fakeRelay([
    () => reply(409, { error: 'duplicate', claimId: 'old' }),
    () => reply(200, { state: 'finalized', txId: 't' }),
  ]);
  await claimViaRelay({ relayOrigin: R }, input, () => {}, opts(f));
  assert.equal(calls[1].url, `${R}/v1/claims/old`);
});

test('404 while polling re-posts once, then a second 404 fails', async () => {
  const ok = fakeRelay([
    () => reply(202, { claimId: 'a' }), () => reply(404, {}),
    () => reply(202, { claimId: 'b' }), () => reply(200, { state: 'finalized', txId: 't' }),
  ]);
  await claimViaRelay({ relayOrigin: R }, input, () => {}, opts(ok.f));
  assert.equal(ok.calls[2].method, 'POST');
  const bad = fakeRelay([() => reply(202, { claimId: 'a' }), () => reply(404, {}), () => reply(202, { claimId: 'b' }), () => reply(404, {})]);
  await assert.rejects(claimViaRelay({ relayOrigin: R }, input, () => {}, opts(bad.f)), (e) => e.code === 'claim_failed');
});

test('relay errors map to wallet message keys', async () => {
  const cases = [
    [reply(429, { error: 'rate_limited', retryAfter: 5 }), 'relay_rate_limited'],
    [reply(503, { error: 'not_ready', status: 'syncing' }), 'relay_not_ready'],
    [reply(403, { error: 'receipt_not_live' }), 'receipt_rejected'],
    [reply(422, { error: 'credential_invalid' }), 'bad_credential'],
    [reply(410, { error: 'too_late' }), 'too_late'],
  ];
  for (const [r, key] of cases) {
    const { f } = fakeRelay([() => r]);
    await assert.rejects(claimViaRelay({ relayOrigin: R }, input, () => {}, opts(f)), (e) => e.code === key, key);
  }
  for (const [code, key] of [['already_claimed', 'already_used'], ['no_dust', 'relay_no_dust'], ['claim_deadline', 'claim_deadline'], ['weird', 'claim_failed']]) {
    const { f } = fakeRelay([() => reply(202, { claimId: 'x' }), () => reply(200, { state: 'failed', code })]);
    await assert.rejects(claimViaRelay({ relayOrigin: R }, input, () => {}, opts(f)), (e) => e.code === key, code);
  }
});

test('relayHealth reports unavailable when the relay cannot be reached', async () => {
  assert.deepEqual(await relayHealth(R, { fetch: async () => reply(200, { status: 'ready', queue: 1 }) }), { status: 'ready', queue: 1 });
  assert.equal((await relayHealth(R, { fetch: async () => { throw new Error('ECONNREFUSED'); } })).status, 'unavailable');
});
