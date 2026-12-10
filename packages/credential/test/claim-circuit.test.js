// P4-S3: the claim circuit's rules, run LOCALLY with compact-runtime (same asserts as the proof; no proving, no chain).
// A failed assert means no proof can be made, so the chain would never accept that claim.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as rt from '@midnight-ntwrk/compact-runtime';
import { Contract, ledger } from '../src/generated/vouch-claim.js';
import {
  decodeClaimState, hexToBytes, holderCommitmentOf, issuerKeyFromDecimal, nullifierOf, pointFromWire, receiptOf,
  signCredential, toClaimArgs,
} from '../src/index.js';

const keys = JSON.parse(readFileSync(new URL('../fixtures/test-issuer-keys.json', import.meta.url), 'utf8')); // TEST-ONLY
const SK = { email: issuerKeyFromDecimal(keys.email.secretKey_TEST_ONLY), sms: issuerKeyFromDecimal(keys.sms.secretKey_TEST_ONLY) };
const COIN = '00'.repeat(32);
const NOW = 1_900_000_000;          // simulated block time (unix seconds)
const DEADLINE = NOW + 300;         // a 5-minute request window
const EXPIRES = NOW + 600;          // issuer TTL (#12)
const WS = 'ab'.repeat(32), WS2 = 'ef'.repeat(32), NONCE = 'cd'.repeat(32);

const contract = new Contract({ walletSecret: ({ privateState }) => [privateState, hexToBytes(privateState.walletSecret)] });

// A fresh in-memory "deploy" with the TEST-ONLY keys pinned (or other keys for the wrong-issuer case).
async function deploy(pinned = { email: keys.email.publicKey, sms: keys.sms.publicKey }) {
  const init = await contract.initialState(rt.createConstructorContext({}, COIN), pointFromWire(pinned.email), pointFromWire(pinned.sms));
  return { address: rt.sampleContractAddress(), state: init.currentContractState };
}
const cred = ({ channel = 'email', walletSecret = WS, expiresAt = EXPIRES, signWith = channel } = {}) =>
  signCredential({ channel, holderCommitment: holderCommitmentOf(walletSecret), expiresAt }, SK[signWith]);

// Runs claim; returns the new chain state, or throws with the assert message. `over` changes raw circuit arguments.
async function claim(chain, c, { walletSecret = WS, requestedChannel = 0n, deadline = DEADLINE, nonce = NONCE, time = NOW, over = {} } = {}) {
  const a = { ...toClaimArgs(c), ...over };
  const ctx = rt.createCircuitContext({ circuitId: 'claim', contractAddress: chain.address, coinPublicKeyOrZswapState: COIN,
    contractState: chain.state, privateState: { walletSecret }, time });
  const res = await contract.circuits.claim(ctx, a.version, a.channel, a.serial, a.holderCommitment, a.expiresAt, a.sig,
    requestedChannel, BigInt(deadline), hexToBytes(nonce));
  return { address: chain.address, state: res.context.queryContexts[chain.address].state };
}
const rejects = (p, msg) => assert.rejects(p, (e) => { assert.match(String(e.message), new RegExp(`failed assert: ${msg}`)); return true; });
const L = (chain) => ledger(chain.state);
const has = (set, hex) => set.member(hexToBytes(hex));

test('valid claim: receipt published with its channel, nullifier recorded', async () => {
  const c = cred();
  const after = await claim(await deploy(), c);
  assert.equal(L(after).receipts.lookup(hexToBytes(receiptOf(WS, NONCE))), 0n);
  assert.ok(has(L(after).nullifiers, nullifierOf(c.serial, WS)));
  assert.equal(L(after).receipts.size(), 1n);
});

test('replay: the same credential is rejected the second time, even with a new nonce (new expectedReceipt)', async () => {
  const c = cred();
  const after = await claim(await deploy(), c);
  await rejects(claim(after, c), 'credential already used');
  await rejects(claim(after, c, { nonce: '99'.repeat(32) }), 'credential already used');
});

test('expiry: credential expiring before the request deadline is rejected', async () => {
  const chain = await deploy();
  await rejects(claim(chain, cred({ expiresAt: DEADLINE - 1 })), 'credential expired');
  await claim(chain, cred({ expiresAt: DEADLINE })); // expiresAt == deadline is allowed (>=)
});

test('deadline: block time at or after the deadline is rejected', async () => {
  const chain = await deploy();
  await rejects(claim(chain, cred(), { time: DEADLINE }), 'deadline passed');
  await rejects(claim(chain, cred(), { time: DEADLINE + 60 }), 'deadline passed');
  await claim(chain, cred(), { time: DEADLINE - 1 });
});

test('wrong channel: email credential for an sms request (and the reverse) is rejected', async () => {
  const chain = await deploy();
  await rejects(claim(chain, cred({ channel: 'email' }), { requestedChannel: 1n }), 'wrong channel');
  await rejects(claim(chain, cred({ channel: 'sms' }), { requestedChannel: 0n }), 'wrong channel');
  const after = await claim(chain, cred({ channel: 'sms' }), { requestedChannel: 1n });
  assert.equal(L(after).receipts.lookup(hexToBytes(receiptOf(WS, NONCE))), 1n);
});

test('tampered fields: changing any signed field breaks the signature', async () => {
  const chain = await deploy();
  const c = cred();
  await rejects(claim(chain, c, { over: { expiresAt: BigInt(EXPIRES + 3600) } }), 'bad signature');
  await rejects(claim(chain, c, { over: { serial: hexToBytes('77'.repeat(32)) } }), 'bad signature');
  await rejects(claim(chain, c, { walletSecret: WS2, over: { holderCommitment: hexToBytes(holderCommitmentOf(WS2)) } }), 'bad signature');
});

test('wrong issuer: a credential signed by a key that is not pinned for its channel is rejected', async () => {
  const chain = await deploy();
  await rejects(claim(chain, cred({ channel: 'email', signWith: 'sms' })), 'bad signature');
  const other = await deploy({ email: keys.sms.publicKey, sms: keys.sms.publicKey }); // email key not pinned at all
  await rejects(claim(other, cred()), 'bad signature');
});

test('wrong wallet: a valid credential cannot be used with another wallet secret', async () => {
  await rejects(claim(await deploy(), cred({ walletSecret: WS }), { walletSecret: WS2 }), 'credential not bound to this wallet');
});

test('unknown version or channel code is rejected', async () => {
  const chain = await deploy();
  await rejects(claim(chain, cred(), { over: { version: 2n } }), 'unsupported credential version');
  await rejects(claim(chain, cred(), { over: { channel: 2n } }), 'unknown channel');
});

test('fresh secret per request (#3): two credentials for the same wallet both claim, with different nullifiers', async () => {
  const c1 = cred(), c2 = cred();
  const after = await claim(await claim(await deploy(), c1), c2, { nonce: '99'.repeat(32) });
  assert.equal(L(after).nullifiers.size(), 2n);
  assert.equal(L(after).receipts.size(), 2n);
});

test('privacy: public state holds receipt + nullifier, never walletSecret, holderCommitment or serial', async () => {
  const c = cred();
  const after = await claim(await deploy(), c);
  const cs = new rt.ContractState();
  cs.data = after.state;
  const bytes = Buffer.from(cs.serialize()).toString('hex');
  const decoded = decodeClaimState(cs.serialize());
  assert.ok(decoded.receipts.has(receiptOf(WS, NONCE)));      // control: these ARE public
  assert.ok(decoded.nullifiers.has(nullifierOf(c.serial, WS)));
  assert.ok(bytes.includes(receiptOf(WS, NONCE)));             // control: search finds public values in the bytes
  for (const [name, v] of [['walletSecret', WS], ['holderCommitment', c.holderCommitment], ['serial', c.serial]]) {
    assert.ok(!bytes.includes(v), `${name} must not be in public state`);
  }
});
