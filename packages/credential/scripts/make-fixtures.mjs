// P2-S2: write the THROWAWAY TEST-ONLY fixtures A's issuer and B's wallet/circuit check against (SHARED.md §4).
//   npm run fixtures            keep the saved signature if the file exists (re-checks everything)
//   npm run fixtures -- --regen make a new signature (Schnorr signing is randomised; the message is not)
// Every secret is derived from a PUBLIC label, so anyone can recompute it. Never use any of it for anything real.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as rt from '@midnight-ntwrk/compact-runtime';
import {
  bytesToHex, credentialMessage, holderCommitmentOf, issuerPublicKeyOf, nullifierOf, receiptOf, signCredential,
  validateCredential, verifyCredential,
} from '../src/index.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');
const KEYS = path.join(DIR, 'test-issuer-keys.json');
const VEC = path.join(DIR, 'credential-vector.json');
const WARNING = 'THROWAWAY TEST-ONLY VALUES derived from public labels. Never use any of them for anything real.';
const label = (s) => bytesToHex(new Uint8Array(createHash('sha256').update(s).digest()));
const scalar = (s) => rt.convertNumericToJubjubScalar(BigInt('0x' + label(s)));

// Same labels as contracts/scripts/s7a-fixture.mjs, so these public keys equal the keys pinned in the deployed
// P1 vouch-claim contract (S7b, 6b9438404b113615f5a259b8887983e68b5db0d7082f16045765858fc9fbb1ac).
const skEmail = scalar('vouch:THROWAWAY-TEST-ONLY:issuer-key:v1:DO-NOT-USE');
const skSms = scalar('vouch:THROWAWAY-TEST-ONLY:issuer-key-sms:v1:DO-NOT-USE');
const keys = {
  WARNING,
  email: { secretKey_TEST_ONLY: skEmail.toString(), publicKey: issuerPublicKeyOf(skEmail) },
  sms: { secretKey_TEST_ONLY: skSms.toString(), publicKey: issuerPublicKeyOf(skSms) },
};

// v2 labels: the S7a serial is already spent (its nullifier is on the S7b contract), so this vector uses a fresh one.
const walletSecret = label('vouch:THROWAWAY-TEST-ONLY:wallet-secret:v2');
const serial = label('vouch:THROWAWAY-TEST-ONLY:serial:v2');
const nonce = label('vouch:THROWAWAY-TEST-ONLY:sso-nonce:v2');
const fields = { channel: 'email', holderCommitment: holderCommitmentOf(walletSecret), expiresAt: Date.UTC(2027, 2, 31) / 1000 };

const old = existsSync(VEC) && !process.argv.includes('--regen') ? JSON.parse(readFileSync(VEC, 'utf8')) : null;
const credential = old ? validateCredential(old.credential) : signCredential(fields, skEmail, { serial });
const vector = {
  WARNING,
  encoding: 'msgField = degradeToTransient(persistentHash([pad(32,"vouch:cred:v1"), version:Uint<8>, channel:Uint<8>, serial:Bytes<32>, holderCommitment:Bytes<32>, expiresAt:Uint<64>])); signature = jubjubSchnorrSign(Vector<1, Field>, [msgField], sk). Wire signature { R, s } = runtime { announcement, response }.',
  howToCheck: 'msgField and holderCommitment must match exactly. The signature is randomised, so do not compare signature bytes: check it VERIFIES under keys.email.publicKey.',
  inputs: { walletSecret_TEST_ONLY: walletSecret, nonce, serial, ...fields, issuerKey: 'test-issuer-keys.json email' },
  derived: {
    holderCommitment: fields.holderCommitment,
    msgField: credentialMessage({ ...fields, serial }).toString(),
    expectedReceipt: receiptOf(walletSecret, nonce),
    nullifier: nullifierOf(serial, walletSecret),
  },
  credential,
};

// Checks: the vector must be self-consistent before it is written.
const ok = [
  ['credential fields match inputs', credential.serial === serial && credential.holderCommitment === fields.holderCommitment && credential.expiresAt === fields.expiresAt],
  ['verifies under email test key', verifyCredential(credential, keys.email.publicKey)],
  ['fails under sms test key', !verifyCredential(credential, keys.sms.publicKey)],
];
for (const [n, v] of ok) console.log(`${v ? 'ok  ' : 'FAIL'} ${n}`);
if (ok.some(([, v]) => !v)) process.exit(1);
writeFileSync(KEYS, JSON.stringify(keys, null, 2) + '\n');
writeFileSync(VEC, JSON.stringify(vector, null, 2) + '\n');
console.log(`${old ? 'Kept saved' : 'Wrote NEW'} signature. msgField ${vector.derived.msgField}`);
