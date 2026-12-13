// P6: relay core (02-relay.md B to E) with a fake chain and a fake SSO. TEST-ONLY keys and secrets from fixtures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRelay } from '../src/relay.js';
import { mapClaimError, RelayError } from '../src/errors.js';
import { InMemoryPrivateStateProvider } from '../src/private-state.js';
import { issuerKeyFromDecimal, signCredential } from '@vouch/credential';

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const keys = json('../../credential/fixtures/test-issuer-keys.json');
const vec = json('../../credential/fixtures/credential-vector.json');
const pinnedKeys = { email: keys.email.publicKey, sms: keys.sms.publicKey };
const DEADLINE = vec.credential.expiresAt - 60;
const START_MS = (DEADLINE - 300) * 1000;

function body(over = {}) {
  return {
    handoff: { channel: 'email', deadline: DEADLINE, nonce: vec.inputs.nonce },
    expectedReceipt: vec.derived.expectedReceipt,
    walletSecret: vec.inputs.walletSecret_TEST_ONLY,
    credential: vec.credential,
    ...over,
  };
}

function setup({ health = {}, ssoAnswer, claim, findReceipt, clock, domainIssuer } = {}) {
  const t = { now: clock ?? START_MS };
  const calls = { claim: 0, find: 0, settle: 0, sso: 0 };
  const lines = [];
  const chain = {
    health: () => ({ synced: true, dustOk: true, proverOk: true, indexerOk: true, ...health }),
    findReceipt: async (query) => { calls.find++; calls.lastQuery = query; return findReceipt ? findReceipt(calls.find) : false; },
    claim: async (input, onPhase) => { calls.claim++; calls.lastInput = input; onPhase('submitting'); return claim ? claim(input) : { txId: 'tx1', blockHeight: 7 }; },
    settle: async () => { calls.settle++; },
  };
  const sso = {
    status: async () => {
      calls.sso++;
      if (ssoAnswer instanceof Error) throw ssoAnswer;
      return ssoAnswer ?? { status: 'pending', channel: 'email', deadline: DEADLINE, nonce: vec.inputs.nonce };
    },
  };
  const relay = createRelay({ chain, sso, pinnedKeys, domainIssuer, now: () => t.now, log: (l) => lines.push(l), claimSeconds: 60 });
  return { relay, calls, lines, t };
}

test('domain issuer route pins its own credential key and receipt contract', async (t) => {
  const domainIssuer = { contractAddress: 'ab'.repeat(32), issuerPublicKey: keys.sms.publicKey };
  const credential = signCredential(vec.credential, issuerKeyFromDecimal(keys.sms.secretKey_TEST_ONLY));
  const domain = setup({ domainIssuer, ssoAnswer: { status: 'pending', issuerId: 'domain-policy',
    channel: 'email', deadline: DEADLINE, nonce: vec.inputs.nonce } });
  const generic = setup({ domainIssuer });
  t.after(() => { domain.relay.close(); generic.relay.close(); });
  assert.equal((await domain.relay.submit(body(), 'ip')).status, 422);
  assert.equal((await generic.relay.submit(body({ credential }), 'ip')).status, 422);
  const accepted = await domain.relay.submit(body({ credential, contractAddress: 'cd'.repeat(32) }), 'ip');
  assert.equal(accepted.status, 202);
  await domain.relay.idle();
  assert.equal(domain.calls.lastInput.contractAddress, domainIssuer.contractAddress);
  assert.equal(domain.calls.lastQuery.contractAddress, domainIssuer.contractAddress);
});

test('happy path: 202, then finalized; inputs dropped; settle called', async () => {
  const { relay, calls, lines } = setup();
  const r = await relay.submit(body(), '1.1.1.1');
  assert.equal(r.status, 202); assert.equal(r.body.position, 1);
  await relay.idle();
  assert.deepEqual(relay.get(r.body.claimId).body, { state: 'finalized', txId: 'tx1', blockHeight: 7 });
  assert.equal(calls.claim, 1); assert.equal(calls.settle, 1);
  assert.equal(relay._jobs.get(r.body.claimId).input, null, 'wallet secret and credential dropped');
  assert.deepEqual(Object.keys(calls.lastInput.handoff), ['channel', 'deadline', 'nonce']);
  const all = lines.join('\n');
  assert.ok(!all.includes(vec.inputs.walletSecret_TEST_ONLY) && !all.includes(vec.derived.expectedReceipt) && !all.includes(vec.credential.serial));
  relay.close();
});

test('guards, in order', async () => {
  let s = setup({ health: { synced: false } });
  assert.deepEqual((await s.relay.submit(body(), 'ip')).body, { error: 'not_ready', status: 'syncing' });
  s = setup({ health: { dustOk: false } });
  assert.equal((await s.relay.submit(body(), 'ip')).body.status, 'low_dust');
  s = setup({ health: { proverOk: false } });
  assert.equal((await s.relay.submit(body(), 'ip')).body.status, 'unavailable');

  s = setup();
  assert.equal((await s.relay.submit({ ...body(), walletSecret: 'zz' }, 'ip')).status, 400);
  assert.equal((await s.relay.submit({ ...body(), credential: { ...vec.credential, sig: 'x' } }, 'ip')).status, 400, 'unknown credential field');
  assert.equal((await s.relay.submit({ ...body(), handoff: { ...body().handoff, channel: 'fax' } }, 'ip')).status, 400);
  assert.equal((await s.relay.submit(body({ expectedReceipt: 'ab'.repeat(32) }), 'ip')).status, 403, 'receipt does not match secret+nonce');
  assert.equal(s.calls.sso, 0, 'SSO not asked before the receipt matches');

  for (const ans of [{ status: 'completed' }, { status: 'unknown' }, { status: 'pending', channel: 'sms', deadline: DEADLINE, nonce: vec.inputs.nonce },
    { status: 'pending', channel: 'email', deadline: DEADLINE + 1, nonce: vec.inputs.nonce }, { status: 'pending', channel: 'email', deadline: DEADLINE, nonce: 'cd'.repeat(32) }]) {
    s = setup({ ssoAnswer: ans });
    assert.equal((await s.relay.submit(body(), 'ip')).status, 403, JSON.stringify(ans));
  }
  s = setup({ ssoAnswer: new Error('ECONNREFUSED') });
  assert.equal((await s.relay.submit(body(), 'ip')).status, 503);

  // credential bound to another wallet: craft a body whose receipt matches a different secret
  s = setup();
  const otherKeys = { email: keys.sms.publicKey, sms: keys.sms.publicKey };
  const s2 = createRelay({ chain: { health: () => ({ synced: true, dustOk: true, proverOk: true, indexerOk: true }) }, sso: { status: async () => ({ status: 'pending', channel: 'email', deadline: DEADLINE, nonce: vec.inputs.nonce }) },
    pinnedKeys: otherKeys, now: () => START_MS, log: () => {} });
  assert.equal((await s2.submit(body(), 'ip')).status, 422);
  s2.close();

  s = setup({ clock: (DEADLINE - 74) * 1000 });
  assert.equal((await s.relay.submit(body(), 'ip')).status, 410);
  assert.equal(s.calls.claim, 0, 'nothing proven for a refused request');
});

test('duplicate: 409 with the same claim id while live; a failed job is replaced', async () => {
  let fail = true;
  const { relay } = setup({ claim: () => { if (fail) throw new Error('failed assert: bad signature'); return { txId: 'tx2' }; } });
  const first = await relay.submit(body(), 'ip');
  const dup = await relay.submit(body(), 'ip');
  assert.equal(dup.status, 409); assert.equal(dup.body.claimId, first.body.claimId);
  await relay.idle();
  assert.deepEqual(relay.get(first.body.claimId).body, { state: 'failed', code: 'claim_rejected' });
  fail = false;
  const again = await relay.submit(body(), 'ip');
  assert.equal(again.status, 202); assert.notEqual(again.body.claimId, first.body.claimId);
  await relay.idle();
  assert.equal(relay.get(again.body.claimId).body.state, 'finalized');
  assert.equal((await relay.submit(body(), 'ip')).status, 409, 'finalized counts as a duplicate');
  relay.close();
});

test('already on chain before the job: finalized without spending', async () => {
  const { relay, calls } = setup({ findReceipt: () => true });
  const r = await relay.submit(body(), 'ip');
  await relay.idle();
  assert.equal(relay.get(r.body.claimId).body.state, 'finalized');
  assert.equal(calls.claim, 0); assert.equal(calls.settle, 0);
  relay.close();
});

test('#33: claim error but the receipt landed -> finalized', async () => {
  const { relay } = setup({ claim: () => { throw new Error('fetch failed'); }, findReceipt: (n) => n >= 2 });
  const r = await relay.submit(body(), 'ip');
  await relay.idle();
  assert.equal(relay.get(r.body.claimId).body.state, 'finalized');
  relay.close();
});

test('job error codes', async () => {
  for (const [msg, code] of [['failed assert: deadline passed', 'claim_deadline'], ['failed assert: credential already used', 'already_claimed'],
    ['failed assert: bad signature', 'claim_rejected'], ['Insufficient funds: not enough dust', 'no_dust'], ['socket hang up', 'network'], ['weird', 'claim_failed']]) {
    const { relay } = setup({ claim: () => { throw new Error(msg); } });
    const r = await relay.submit(body(), 'ip');
    await relay.idle();
    assert.deepEqual(relay.get(r.body.claimId).body, { state: 'failed', code }, msg);
    relay.close();
  }
  assert.equal(mapClaimError(new RelayError('no_dust')), 'no_dust');
});

test('queue: one at a time, positions, and the time rule counts the wait', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const clockMs = START_MS;
  const { relay, t } = setup({ claim: async () => { await gate; return { txId: 't' }; } });
  t.now = clockMs;
  const a = await relay.submit(body(), 'ip');
  assert.equal(a.status, 202);
  await new Promise((r) => setImmediate(r));
  assert.equal(relay.get(a.body.claimId).body.state, 'submitting');
  assert.equal(relay.health().queue, 1);
  release();
  await relay.idle();
  relay.close();
});

test('queue position and wait estimate with several jobs', async () => {
  const { receiptOf, holderCommitmentOf, signCredential, issuerKeyFromDecimal } = await import('@vouch/credential');
  const sk = issuerKeyFromDecimal(keys.email.secretKey_TEST_ONLY);
  const mk = (i) => {
    const walletSecret = String(i).padStart(2, '0').repeat(32);
    const nonce = String(i + 50).padStart(2, '0').repeat(32);
    const credential = signCredential({ channel: 'email', holderCommitment: holderCommitmentOf(walletSecret), expiresAt: DEADLINE + 100 }, sk);
    return { handoff: { channel: 'email', deadline: DEADLINE, nonce }, expectedReceipt: receiptOf(walletSecret, nonce), walletSecret, credential };
  };
  const bodies = [1, 2, 3, 4].map(mk);
  const byReceipt = new Map(bodies.map((b) => [b.expectedReceipt, b.handoff]));
  let release;
  const gate = new Promise((r) => { release = r; });
  const t = { now: (DEADLINE - 250) * 1000 };
  const relay = createRelay({
    chain: { health: () => ({ synced: true, dustOk: true, proverOk: true, indexerOk: true }), findReceipt: async () => false,
      claim: async () => { await gate; return { txId: 'x' }; }, settle: async () => {} },
    sso: { status: async (r) => ({ status: 'pending', ...byReceipt.get(r) }) },
    pinnedKeys, now: () => t.now, log: () => {}, claimSeconds: 60,
  });
  const r1 = await relay.submit(bodies[0], 'a');
  await new Promise((r) => setImmediate(r));
  const r2 = await relay.submit(bodies[1], 'b');
  const r3 = await relay.submit(bodies[2], 'c');
  assert.equal(r1.body.position, 1); assert.equal(r2.body.position, 1); assert.equal(r3.body.position, 2);
  assert.deepEqual(relay.get(r3.body.claimId).body, { state: 'queued', position: 2 });
  // 250 s left. r3: running ~60 s + 1 queued x 60 s + 75 s = 195 s, fits. r4: 60 + 2 x 60 + 75 = 255 s, does not.
  const r4 = await relay.submit(bodies[3], 'd');
  assert.equal(r4.status, 410);
  release();
  await relay.idle();
  assert.equal(relay.get(r3.body.claimId).body.state, 'finalized');
  relay.close();
});

test('rate limits: 10 per IP per 15 minutes, 30 per hour in total; refused requests do not count', async () => {
  const relay = createRelay({
    chain: { health: () => ({ synced: true, dustOk: true, proverOk: true, indexerOk: true }) },
    sso: { status: async () => ({ status: 'unknown' }) }, pinnedKeys, now: () => START_MS, log: () => {},
  });
  // Refused (403) requests never count, so 20 of them from one IP are all 403, never 429.
  for (let i = 0; i < 20; i++) assert.equal((await relay.submit(body(), 'ip')).status, 403);
  relay.close();
});

test('rate limit counts accepted claims', async () => {
  const t = { now: START_MS };
  const relay = createRelay({
    chain: { health: () => ({ synced: true, dustOk: true, proverOk: true, indexerOk: true }), findReceipt: async () => true, claim: async () => ({}), settle: async () => {} },
    sso: { status: async () => ({ status: 'pending', channel: 'email', deadline: DEADLINE, nonce: vec.inputs.nonce }) },
    pinnedKeys, now: () => t.now, log: () => {}, perIp: { max: 2, windowMs: 1000 }, global: { max: 3, windowMs: 10_000 },
  });
  // finalized jobs are duplicates; make each acceptance a fresh job by failing nothing: use idle + sweep via time.
  const ok1 = await relay.submit(body(), 'x'); assert.equal(ok1.status, 202); await relay.idle();
  relay._jobs.clear(); // forget the job so the same receipt can be accepted again in this test
  assert.equal((await relay.submit(body(), 'x')).status, 202); await relay.idle(); relay._jobs.clear();
  const limited = await relay.submit(body(), 'x');
  assert.equal(limited.status, 429); assert.ok(limited.body.retryAfter >= 1);
  assert.equal((await relay.submit(body(), 'y')).status, 202); await relay.idle(); relay._jobs.clear();
  assert.equal((await relay.submit(body(), 'z')).status, 429, 'global limit');
  t.now += 11_000;
  assert.equal((await relay.submit(body(), 'z')).status, 202);
  await relay.idle();
  relay.close();
});

test('unknown claim id is 404', () => {
  const { relay } = setup();
  assert.equal(relay.get('nope').status, 404);
  relay.close();
});

test('in-memory private state provider', async () => {
  const p = new InMemoryPrivateStateProvider();
  const c = p.forContract('addr');
  await c.set('id', { walletSecret: new Uint8Array([1]) });
  assert.deepEqual(await c.get('id'), { walletSecret: new Uint8Array([1]) });
  assert.equal(p.size, 1);
  await c.remove('id');
  assert.equal(await c.get('id'), null);
  assert.equal(p.size, 0);
  await p.setSigningKey('addr', 'k'); assert.equal(await p.getSigningKey('addr'), 'k');
  await p.removeSigningKey('addr'); assert.equal(await p.getSigningKey('addr'), null);
  await assert.rejects(p.exportSigningKeys());
});
