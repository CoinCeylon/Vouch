import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ReceiptQueryError, releasesClaim } from '../src/index.js';
import { FAKE_CONTRACT_ADDRESS, createFakeReader } from '../fake/index.js';

const R = 'ab'.repeat(32);
const q = (o = {}) => ({ expectedReceipt: R, channel: 'email', network: 'preprod', contractAddress: FAKE_CONTRACT_ADDRESS, ...o });

test('unscripted receipt is pending', async () => {
  assert.deepEqual(await createFakeReader().check(q()), { status: 'pending' });
});

test('script plays in order and the last result repeats', async () => {
  const r = createFakeReader().script(R, [{ status: 'pending' }, { status: 'finalized', txId: 't', blockHeight: 7 }]);
  assert.equal((await r.check(q())).status, 'pending');
  const f = await r.check(q());
  assert.deepEqual(f, { status: 'finalized', txId: 't', blockHeight: 7 });
  assert.equal(releasesClaim(f), true);
  assert.deepEqual(await r.check(q()), f);
  assert.equal(r.calls.length, 3);
});

test('receipt finalized for another channel is pending, never finalized', async () => {
  const r = createFakeReader().finalize(R, { channel: 'email' });
  assert.deepEqual(await r.check(q({ channel: 'sms' })), { status: 'pending' });
  assert.equal((await r.check(q())).status, 'finalized');
});

test('wrong network / contract / outage are unavailable and never release a claim', async () => {
  const r = createFakeReader().finalize(R);
  const results = [await r.check(q({ network: 'mainnet' })), await r.check(q({ contractAddress: 'cd'.repeat(32) }))];
  r.setUnavailable('indexer_error');
  results.push(await r.check(q()));
  assert.deepEqual(results.map((x) => x.reason), ['wrong_network', 'contract_not_found', 'indexer_error']);
  for (const x of results) assert.equal(releasesClaim(x), false);
  assert.equal(releasesClaim({ status: 'pending' }), false);
});

test('malformed query throws', async () => {
  const r = createFakeReader();
  await assert.rejects(r.check(q({ expectedReceipt: 'AB'.repeat(32) })), ReceiptQueryError);
  await assert.rejects(r.check(q({ channel: 'push' })), ReceiptQueryError);
});
