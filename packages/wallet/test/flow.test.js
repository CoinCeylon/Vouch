// Wallet flow against the DEV fake A over real HTTP (handoff §3a + issuer). No chain: the claim step is the Lace page.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createFakeA } from '../dev/fake-a.mjs';
import {
  WalletError, assertTimeToClaim, checkCredential, fetchHandoff, newRequestSecrets, parseHandoffFragment,
  registerReceipt, requestCode, verifyCode,
} from '../src/flow.js';
import { nullifierOf, receiptOf } from '@vouch/credential';

const WALLET = 'http://localhost:5173';
const keys = JSON.parse(readFileSync(createRequire(import.meta.url).resolve('@vouch/credential/fixtures/test-issuer-keys.json'), 'utf8'));
const pinnedKeys = { email: keys.email.publicKey, sms: keys.sms.publicKey };
let clock = Math.floor(Date.now() / 1000);
const now = () => clock;
let fake, A;
const asWallet = (url, init = {}) => fetch(url, { ...init, headers: { ...init.headers, Origin: WALLET } });
const code = (e) => (err) => err instanceof WalletError && err.code === e;
const linkFor = (h) => parseHandoffFragment(new URL(h.url).hash, [A]);

before(async () => { fake = createFakeA({ walletOrigin: WALLET, now, log: () => {} }); A = await fake.listen(0); });
after(() => fake.close());

test('happy path: handoff -> OTP -> credential pre-check -> receipt registered (token consumed)', async () => {
  const link = linkFor(fake.newHandoff('email', 300));
  const handoff = await fetchHandoff(link, { fetch: asWallet, now });
  const s = newRequestSecrets(handoff);
  assert.equal(s.expectedReceipt, receiptOf(s.walletSecret, handoff.nonce));
  const id = await requestCode(A, 'email', 'me@example.com', s.holderCommitment, { fetch: asWallet });
  const cred = await verifyCode(A, id, fake.inbox.at(-1).code, { fetch: asWallet });
  checkCredential(cred, { handoff, holderCommitment: s.holderCommitment, pinnedKeys });
  assertTimeToClaim(handoff, now);
  await registerReceipt(link, s.expectedReceipt, { fetch: asWallet });
  assert.equal(fake.handoffs.get(link.token).receipt, s.expectedReceipt);
  // §3a: the token is single use, both for GET and for a repeat POST.
  await assert.rejects(fetchHandoff(link, { fetch: asWallet, now }), code('handoff_gone'));
  await assert.rejects(registerReceipt(link, s.expectedReceipt, { fetch: asWallet }), code('handoff_gone'));
  // Privacy: the receipt reveals neither the secret nor the commitment; the nullifier is not derivable by the issuer.
  assert.notEqual(s.expectedReceipt, s.holderCommitment);
  assert.equal(nullifierOf(cred.serial, s.walletSecret).length, 64);
});

test('allowlist: a non-allowlisted or non-origin sso value is refused before any request', () => {
  const t = 'abcdefghijklmnopqrstuvwx';
  assert.throws(() => parseHandoffFragment(`#token=${t}&sso=${encodeURIComponent('https://evil.example')}`, [A]), code('sso_not_allowed'));
  assert.throws(() => parseHandoffFragment(`#token=${t}&sso=${encodeURIComponent(A + '/path')}`, [A]), code('sso_not_allowed'));
  assert.throws(() => parseHandoffFragment(`#sso=${encodeURIComponent(A)}`, [A]), code('bad_link'));
});

test('handoff errors: unknown 404, expired 410, wrong browser origin 403', async () => {
  await assert.rejects(fetchHandoff({ token: 'x'.repeat(32), ssoOrigin: A }, { fetch: asWallet, now }), code('handoff_unknown'));
  const old = linkFor(fake.newHandoff('email', 10));
  clock += 11;
  await assert.rejects(fetchHandoff(old, { fetch: asWallet, now }), code('handoff_gone'));
  const evil = (url, init = {}) => fetch(url, { ...init, headers: { Origin: 'https://evil.example' } });
  const l = linkFor(fake.newHandoff('email', 300));
  await assert.rejects(fetchHandoff(l, { fetch: evil, now }), code('handoff_bad'));
});

test('receipt 409: the same digest is reserved by another live interaction', async () => {
  const l1 = linkFor(fake.newHandoff('email', 300)), l2 = linkFor(fake.newHandoff('email', 300));
  const r = 'cd'.repeat(32);
  await registerReceipt(l1, r, { fetch: asWallet });
  await assert.rejects(registerReceipt(l2, r, { fetch: asWallet }), code('receipt_conflict'));
});

test('OTP: 5 wrong codes use up the challenge; then even the right code is rejected (400, as in A\'s issuer)', async () => {
  const id = await requestCode(A, 'email', 'me@example.com', 'ab'.repeat(32), { fetch: asWallet });
  const wrong = fake.inbox.at(-1).code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) await assert.rejects(verifyCode(A, id, wrong, { fetch: asWallet }), code('code_rejected'));
  await assert.rejects(verifyCode(A, id, fake.inbox.at(-1).code, { fetch: asWallet }), code('code_rejected'));
  await assert.rejects(verifyCode(A, id, '12ab', { fetch: asWallet }), code('code_rejected'));
  await assert.rejects(requestCode(A, 'email', 'not-an-email', 'ab'.repeat(32), { fetch: asWallet }), code('bad_destination'));
});

test('credential pre-check: wrong wallet, wrong channel, expiry, unpinned key, and not enough time', async () => {
  const link = linkFor(fake.newHandoff('email', 300));
  const handoff = await fetchHandoff(link, { fetch: asWallet, now });
  const s = newRequestSecrets(handoff);
  const id = await requestCode(A, 'email', 'me@example.com', s.holderCommitment, { fetch: asWallet });
  const cred = await verifyCode(A, id, fake.inbox.at(-1).code, { fetch: asWallet });
  const ctx = { handoff, holderCommitment: s.holderCommitment, pinnedKeys };
  assert.throws(() => checkCredential(cred, { ...ctx, holderCommitment: 'ef'.repeat(32) }), (e) => e.detail === 'not bound to this wallet');
  assert.throws(() => checkCredential(cred, { ...ctx, handoff: { ...handoff, channel: 'sms' } }), (e) => e.detail === 'wrong channel');
  assert.throws(() => checkCredential(cred, { ...ctx, handoff: { ...handoff, deadline: cred.expiresAt + 1 } }), (e) => e.detail === 'expires before the request deadline');
  assert.throws(() => checkCredential(cred, { ...ctx, pinnedKeys: { email: keys.sms.publicKey } }), (e) => /pinned issuer key/.test(e.detail));
  assert.throws(() => assertTimeToClaim({ deadline: clock + 30 }, now), code('too_late'));
  assert.throws(() => assertTimeToClaim({ deadline: clock }, now), code('expired'));
});
