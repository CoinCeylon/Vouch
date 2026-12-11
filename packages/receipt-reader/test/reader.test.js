// Reader logic against an in-memory chain: receipts appear at known heights; one claim tx per block.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SourceError, createReader, releasesClaim } from '../src/index.js';

const C = 'c0'.repeat(32);
const R1 = '11'.repeat(32), R2 = '22'.repeat(32), R3 = '33'.repeat(32);
const q = (o = {}) => ({ expectedReceipt: R1, channel: 'email', network: 'preprod', contractAddress: C, ...o });

function chain({ deploy = 100, tip = 200, claims = { [R1]: [150, 0n], [R2]: [170, 1n] } } = {}) {
  const calls = { receiptsAt: 0, actionAt: 0 };
  const src = {
    tip, fail: null,
    async tipHeight() { if (src.fail) throw src.fail; return src.tip; },
    async deployHeight() { return deploy; },
    async receiptsAt(h) {
      calls.receiptsAt++;
      if (src.fail) throw src.fail;
      const at = h ?? src.tip;
      return new Map(Object.entries(claims).filter(([, [hh]]) => hh <= at).map(([r, [, ch]]) => [r, ch]));
    },
    async actionAt(h) {
      calls.actionAt++;
      const hit = Object.entries(claims).filter(([, [hh]]) => hh <= h).sort((a, b) => b[1][0] - a[1][0])[0];
      return { txId: `tx-${hit[0].slice(0, 4)}`, blockHeight: hit[1][0] };
    },
  };
  return { src, calls };
}

test('finalized: exact receipt + channel, with the tx and the block it first appeared in', async () => {
  const { src } = chain();
  const r = await createReader({ source: src, contractAddress: C }).check(q());
  assert.deepEqual(r, { status: 'finalized', txId: 'tx-1111', blockHeight: 150 });
  assert.equal(releasesClaim(r), true);
});

test('second receipt finds its own tx (binary search lands on 170, not 150)', async () => {
  const { src } = chain();
  assert.deepEqual(await createReader({ source: src, contractAddress: C }).check(q({ expectedReceipt: R2, channel: 'sms' })),
    { status: 'finalized', txId: 'tx-2222', blockHeight: 170 });
});

test('absent receipt and wrong channel are pending, never finalized', async () => {
  const { src } = chain();
  const reader = createReader({ source: src, contractAddress: C });
  assert.deepEqual(await reader.check(q({ expectedReceipt: R3 })), { status: 'pending' });
  assert.deepEqual(await reader.check(q({ channel: 'sms' })), { status: 'pending' });
  assert.deepEqual(await reader.check(q({ expectedReceipt: R2, channel: 'email' })), { status: 'pending' });
});

test('minConfirmations: pending until the claim block is deep enough', async () => {
  const { src } = chain({ tip: 152 });
  const reader = createReader({ source: src, contractAddress: C, minConfirmations: 5 });
  assert.equal((await reader.check(q())).status, 'pending'); // 152 - 150 + 1 = 3 < 5
  src.tip = 154;
  assert.equal((await reader.check(q())).status, 'finalized'); // 5 deep
});

test('a found receipt is cached: no second binary search', async () => {
  const { src, calls } = chain();
  const reader = createReader({ source: src, contractAddress: C });
  await reader.check(q());
  const after1 = { ...calls };
  await reader.check(q());
  assert.equal(calls.actionAt, after1.actionAt);
  assert.equal(calls.receiptsAt, after1.receiptsAt + 1); // only the latest-state read
});

test('source failures are unavailable, never finalized; no contract is contract_not_found', async () => {
  const { src } = chain();
  const reader = createReader({ source: src, contractAddress: C });
  src.fail = new SourceError('network_error', 'fetch failed');
  assert.deepEqual(await reader.check(q()), { status: 'unavailable', reason: 'network_error' });
  src.fail = new Error('weird');
  assert.deepEqual(await reader.check(q()), { status: 'unavailable', reason: 'indexer_error' });
  src.fail = null;
  const none = { ...src, receiptsAt: async () => null };
  assert.deepEqual(await createReader({ source: none, contractAddress: C }).check(q()), { status: 'unavailable', reason: 'contract_not_found' });
});

test('timeout is unavailable/network_error', async () => {
  const slow = { ...chain().src, receiptsAt: () => new Promise(() => {}) };
  assert.deepEqual(await createReader({ source: slow, contractAddress: C, timeoutMs: 30 }).check(q()), { status: 'unavailable', reason: 'network_error' });
});

test('query checks still apply: wrong network / contract', async () => {
  const reader = createReader({ source: chain().src, contractAddress: C });
  assert.equal((await reader.check(q({ network: 'mainnet' }))).reason, 'wrong_network');
  assert.equal((await reader.check(q({ contractAddress: 'ab'.repeat(32) }))).reason, 'contract_not_found');
});
