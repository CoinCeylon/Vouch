import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RETRYABLE, classifyClaimError, requestCode } from '../src/flow.js';

test('classifyClaimError: contract asserts, Lace rejection, other errors', () => {
  const c = (m) => classifyClaimError(new Error(m));
  assert.equal(c('Error: failed assert: deadline passed').code, 'claim_deadline');
  assert.equal(c('failed assert: credential already used').code, 'already_used');
  const bad = c('failed assert: bad signature');
  assert.equal(bad.code, 'claim_rejected');
  assert.equal(bad.detail, 'bad signature');
  assert.equal(c('User rejected the transaction').code, 'lace_rejected');
  assert.equal(c('Request denied').code, 'lace_rejected');
  assert.equal(c("Remote API with channel 'midnight-authenticator' was shutdown: object can no longer be used").code, 'lace_locked');
  assert.equal(c('socket hang up').code, 'claim_failed');
  assert.equal(classifyClaimError('plain string').code, 'claim_failed');
});

test('retryable codes: Lace and network problems yes, contract rejections no', () => {
  for (const c of ['lace_rejected', 'lace_locked', 'claim_failed', 'network', 'no_dust']) assert.ok(RETRYABLE.has(c), c);
  for (const c of ['claim_rejected', 'claim_deadline', 'already_used', 'expired']) assert.ok(!RETRYABLE.has(c), c);
});

test('a request with no answer times out as a network error', async () => {
  // A server that never answers. The keep-alive timer stands in for the open socket (Node's timeout timer is unref'd).
  const hang = (url, init) => new Promise((_, reject) => {
    const keep = setTimeout(() => {}, 5000);
    init.signal.addEventListener('abort', () => { clearTimeout(keep); reject(init.signal.reason); });
  });
  const t0 = Date.now();
  await assert.rejects(requestCode('http://x', 'email', 'a@b.c', '1'.repeat(64), { fetch: hang, timeoutMs: 50 }),
    (e) => e.code === 'network' && /no answer/.test(e.detail));
  assert.ok(Date.now() - t0 < 5000);
});
