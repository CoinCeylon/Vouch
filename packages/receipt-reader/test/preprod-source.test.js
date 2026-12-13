// preprodSource.actionAt with a mocked indexer (no network): picks the right claim when several land in one block (#37).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { preprodSource } from '../src/preprod-source.js';

// Build real contract states with the credential package's OWN compact-runtime copy (one copy only, see state.js).
const credEntry = import.meta.resolve('@vouch/credential');
const credDir = new URL('..', credEntry);
const rt = await import(pathToFileURL(createRequire(credEntry).resolve('@midnight-ntwrk/compact-runtime')).href);
const { Contract } = await import(new URL('src/generated/vouch-claim.js', credDir).href);
const cred = await import(credEntry);
const keys = JSON.parse(readFileSync(new URL('fixtures/test-issuer-keys.json', credDir), 'utf8')); // TEST-ONLY
const sk = cred.issuerKeyFromDecimal(keys.email.secretKey_TEST_ONLY);
const C = 'c0'.repeat(32), COIN = '00'.repeat(32), NOW = 1_900_000_000;
const contract = new Contract({ walletSecret: ({ privateState }) => [privateState, cred.hexToBytes(privateState.ws)] });

async function claimStates() {
  const init = await contract.initialState(rt.createConstructorContext({}, COIN), cred.pointFromWire(keys.email.publicKey), cred.pointFromWire(keys.sms.publicKey));
  const addr = rt.sampleContractAddress();
  let state = init.currentContractState;
  const out = [];
  for (const [ws, nonce] of [['aa'.repeat(32), '01'.repeat(32)], ['bb'.repeat(32), '02'.repeat(32)]]) {
    const a = cred.toClaimArgs(cred.signCredential({ channel: 'email', holderCommitment: cred.holderCommitmentOf(ws), expiresAt: NOW + 600 }, sk));
    const ctx = rt.createCircuitContext({ circuitId: 'claim', contractAddress: addr, coinPublicKeyOrZswapState: COIN, contractState: state, privateState: { ws }, time: NOW });
    const res = await contract.circuits.claim(ctx, a.version, a.channel, a.serial, a.holderCommitment, a.expiresAt, a.sig, 0n, BigInt(NOW + 300), cred.hexToBytes(nonce));
    state = res.context.queryContexts[addr].state;
    const cs = new rt.ContractState(); cs.data = state;
    out.push({ receipt: cred.receiptOf(ws, nonce), hex: Buffer.from(cs.serialize()).toString('hex') });
  }
  return out;
}

const mockIndexer = (blockData, { blockFails = false } = {}) => {
  const seen = [];
  const f = async (_url, init) => {
    const { query } = JSON.parse(init.body);
    seen.push(query.includes('VOUCH_BLOCK_TXS') ? 'block' : 'action');
    if (query.includes('VOUCH_BLOCK_TXS')) {
      if (blockFails) return { ok: true, json: async () => ({ errors: [{ message: 'unknown field' }] }) };
      return { ok: true, json: async () => ({ data: { block: blockData } }) };
    }
    return { ok: true, json: async () => ({ data: { contractAction: { transaction: { block: { height: 50 }, contractActions: [{ address: C }], identifiers: ['tx-last-fallback'] } } } }) };
  };
  return { f, seen };
};
const src = (f, log = () => {}) => preprodSource({ contractAddress: C, queryURL: 'http://indexer.invalid/api', subscriptionURL: 'ws://indexer.invalid/ws', fetch: f, log });

test('two claims in one block: each receipt maps to its own transaction', async () => {
  const [s1, s2] = await claimStates();
  const block = { height: 50, transactions: [
    { contractActions: [{ address: 'ff'.repeat(32), state: '00' }], identifiers: ['tx-other-contract'] },
    { contractActions: [{ address: C, state: s1.hex }], identifiers: ['tx-first'] },
    { contractActions: [{ address: C, state: s2.hex }], identifiers: ['tx-second'] },
  ] };
  const { f } = mockIndexer(block);
  assert.deepEqual(await src(f).actionAt(50, s1.receipt), { txId: 'tx-first', blockHeight: 50 });
  assert.deepEqual(await src(f).actionAt(50, s2.receipt), { txId: 'tx-second', blockHeight: 50 });
});

test('one claim in the block: returned without decoding', async () => {
  const { f } = mockIndexer({ height: 50, transactions: [{ contractActions: [{ address: C, state: 'not-decodable' }], identifiers: ['tx-only'] }] });
  assert.deepEqual(await src(f).actionAt(50, 'ab'.repeat(32)), { txId: 'tx-only', blockHeight: 50 });
});

test('block query unsupported: falls back to the Preprod-verified contractAction query', async () => {
  const { f, seen } = mockIndexer(null, { blockFails: true });
  const logs = [];
  assert.deepEqual(await src(f, (l) => logs.push(l)).actionAt(50, 'ab'.repeat(32)), { txId: 'tx-last-fallback', blockHeight: 50 });
  assert.deepEqual(seen, ['block', 'action']);
  assert.match(logs[0], /falling back/);
});

test('several claims but states not decodable: last one, with a log line (never blocks the claim)', async () => {
  const logs = [];
  const { f } = mockIndexer({ height: 50, transactions: [
    { contractActions: [{ address: C, state: 'zz' }], identifiers: ['tx-a'] },
    { contractActions: [{ address: C, state: 'zz' }], identifiers: ['tx-b'] },
  ] });
  assert.deepEqual(await src(f, (l) => logs.push(l)).actionAt(50, 'ab'.repeat(32)), { txId: 'tx-b', blockHeight: 50 });
  assert.match(logs[0], /2 claims in block 50/);
});
