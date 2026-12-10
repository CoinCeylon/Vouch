import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CredentialFormatError, codeToChannel, channelToCode, credentialMessage, decodeCredential, encodeCredential,
  holderCommitmentOf, issuerKeyFromDecimal, receiptOf, signCredential, sigFromWire, sigToWire, verifyCredential,
} from '../src/index.js';

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const keys = json('../fixtures/test-issuer-keys.json');
const vec = json('../fixtures/credential-vector.json');
const s7a = json('../../../contracts/test-vectors/s7a-credential.json'); // accepted on Preprod in P1 S7a
const skEmail = issuerKeyFromDecimal(keys.email.secretKey_TEST_ONLY);

test('vector: derived values are reproduced exactly', () => {
  const i = vec.inputs;
  assert.equal(holderCommitmentOf(i.walletSecret_TEST_ONLY), vec.derived.holderCommitment);
  assert.equal(credentialMessage({ ...i, serial: i.serial }).toString(), vec.derived.msgField);
  assert.equal(receiptOf(i.walletSecret_TEST_ONLY, i.nonce), vec.derived.expectedReceipt);
});

test('vector: signature verifies under the pinned email key only', () => {
  assert.equal(verifyCredential(vec.credential, keys.email.publicKey), true);
  assert.equal(verifyCredential(vec.credential, keys.sms.publicKey), false);
});

test('#30: S7a credential (Preprod-accepted) maps announcement/response -> R/s and still verifies', () => {
  const c = s7a.credential;
  const wire = {
    version: 1, channel: c.channel, serial: c.serial, holderCommitment: c.holderCommitment, expiresAt: c.expiresAt,
    issuerPublicKey: s7a.issuerKeys_TEST_ONLY.email.publicKey,
    signature: { R: c.signature.announcement, s: c.signature.response },
  };
  assert.equal(credentialMessage(wire).toString(), s7a.derived.msgField);
  assert.equal(verifyCredential(wire, keys.email.publicKey), true);
  const rt = sigFromWire(wire.signature);
  assert.equal(rt.response, BigInt(c.signature.response));
  assert.deepEqual(sigToWire(rt), wire.signature);
});

test('signCredential: fresh serial, verifies, tampering breaks it', () => {
  const f = { channel: 'email', holderCommitment: vec.derived.holderCommitment, expiresAt: 1_900_000_000 };
  const a = signCredential(f, skEmail), b = signCredential(f, skEmail);
  assert.notEqual(a.serial, b.serial);
  assert.deepEqual(a.issuerPublicKey, keys.email.publicKey);
  assert.equal(verifyCredential(a, keys.email.publicKey), true);
  assert.equal(verifyCredential({ ...a, expiresAt: a.expiresAt + 1 }, keys.email.publicKey), false);
  assert.equal(verifyCredential({ ...a, channel: 'sms' }, keys.email.publicKey), false);
  assert.throws(() => signCredential(f, keys.email.secretKey_TEST_ONLY), CredentialFormatError); // string, not bigint
});

test('codec: round trip and strict rejects', () => {
  const c = vec.credential;
  assert.deepEqual(decodeCredential(encodeCredential(c)), c);
  const bad = (patch) => assert.throws(() => decodeCredential(JSON.stringify({ ...c, ...patch })), CredentialFormatError);
  bad({ version: 2 });
  bad({ channel: 'push' });
  bad({ serial: c.serial.toUpperCase() });
  bad({ serial: '0x' + c.serial.slice(2) });
  bad({ expiresAt: 1.5 });
  bad({ expiresAt: '1900000000' });
  bad({ extra: true });
  bad({ signature: { ...c.signature, s: '0x12' } });
  bad({ signature: { R: { x: '1', y: '2' }, s: c.signature.s } }); // not on the curve
  bad({ signature: { announcement: c.signature.R, response: c.signature.s } }); // runtime names are not the wire format
  assert.throws(() => decodeCredential('{'), CredentialFormatError);
});

test('channel codes and issuer key parsing', () => {
  assert.equal(channelToCode('email'), 0n);
  assert.equal(channelToCode('sms'), 1n);
  assert.equal(codeToChannel(1n), 'sms');
  assert.throws(() => codeToChannel(2n), CredentialFormatError);
  assert.throws(() => issuerKeyFromDecimal('0'), CredentialFormatError);
  assert.throws(() => issuerKeyFromDecimal('-5'), CredentialFormatError);
  assert.throws(() => issuerKeyFromDecimal((2n ** 255n).toString()), CredentialFormatError);
});

test('decodeClaimState: decodes a serialized contract state without the ChargedState instanceof error', async () => {
  const { decodeClaimState } = await import('../src/index.js');
  const { Contract } = await import('../src/generated/vouch-claim.js');
  const rt = await import('@midnight-ntwrk/compact-runtime');
  const c = new Contract({ walletSecret: () => { throw new Error('unused'); } });
  const pk = rt.jubjubSchnorrVerifyingKey(5n);
  const init = await c.initialState(rt.createConstructorContext({}, '0'.repeat(64)), pk, pk);
  const empty = decodeClaimState(init.currentContractState.serialize());
  assert.equal(empty.receipts.size, 0);
  assert.equal(empty.nullifiers.size, 0);
});
