// P6: shared claim checks and log masking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ClaimCheckError, MIN_SECONDS_TO_CLAIM, assertTimeToClaim, checkCredential, holderCommitmentOf,
  maskEmail, maskHex, maskPhone, redactConsole, E164,
} from '../src/index.js';

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const keys = json('../fixtures/test-issuer-keys.json');
const vec = json('../fixtures/credential-vector.json');
const pinnedKeys = { email: keys.email.publicKey, sms: keys.sms.publicKey };
const hc = holderCommitmentOf(vec.inputs.walletSecret_TEST_ONLY);
const handoff = { channel: 'email', deadline: vec.credential.expiresAt - 10 };

const code = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof ClaimCheckError); return e.code; } return null; };

test('checkCredential accepts the vector and rejects each mismatch', () => {
  assert.equal(checkCredential(vec.credential, { handoff, holderCommitment: hc, pinnedKeys }), vec.credential);
  assert.equal(code(() => checkCredential(vec.credential, { handoff: { ...handoff, channel: 'sms' }, holderCommitment: hc, pinnedKeys })), 'bad_credential');
  assert.equal(code(() => checkCredential(vec.credential, { handoff, holderCommitment: 'ab'.repeat(32), pinnedKeys })), 'bad_credential');
  assert.equal(code(() => checkCredential(vec.credential, { handoff: { ...handoff, deadline: vec.credential.expiresAt + 1 }, holderCommitment: hc, pinnedKeys })), 'bad_credential');
  assert.equal(code(() => checkCredential(vec.credential, { handoff, holderCommitment: hc, pinnedKeys: { email: keys.sms.publicKey } })), 'bad_credential');
});

test('assertTimeToClaim: expired, too_late (with queue wait), ok', () => {
  const now = () => 1000;
  assert.equal(code(() => assertTimeToClaim({ deadline: 1000 }, now)), 'expired');
  assert.equal(code(() => assertTimeToClaim({ deadline: 1000 + MIN_SECONDS_TO_CLAIM - 1 }, now)), 'too_late');
  assert.equal(code(() => assertTimeToClaim({ deadline: 1000 + MIN_SECONDS_TO_CLAIM }, now)), null);
  assert.equal(code(() => assertTimeToClaim({ deadline: 1000 + MIN_SECONDS_TO_CLAIM + 59 }, now, 60)), 'too_late');
});

test('masking', () => {
  assert.equal(maskEmail('jane.doe@gmail.com'), 'j***@g***.com');
  assert.equal(maskEmail('a@b.co.uk'), 'a***@b***.uk');
  assert.equal(maskEmail('nope'), '***');
  assert.equal(maskPhone('+94771234567'), '+94*******67');
  assert.equal(maskPhone('0771234567'), '***');
  assert.equal(maskHex('3f2a' + '0'.repeat(56) + '9c1d'), '3f2a…9c1d');
  assert.ok(E164.test('+94771234567') && !E164.test('+0123') && !E164.test('94771234567'));
});

test('redactConsole replaces a secret in strings, errors and objects', () => {
  const out = [];
  const fake = { log: (...a) => out.push(a), info() {}, warn() {}, error: (...a) => out.push(a), debug() {} };
  const restore = redactConsole(['secretproject123'], fake);
  fake.log('wss://x/ws?project_id=secretproject123');
  fake.error(new Error('failed secretproject123'));
  fake.log({ url: 'secretproject123' });
  restore();
  const text = JSON.stringify(out.map((a) => a.map((v) => (v instanceof Error ? v.message : v))));
  assert.ok(!text.includes('secretproject123'));
  assert.ok(text.includes('***'));
});
