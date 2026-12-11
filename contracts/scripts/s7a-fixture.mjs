// P1-S7a: make a THROWAWAY TEST-ONLY credential fixture for src/vouch-claim.compact. Offline: no network, no wallet.
// Run from contracts/ after `npm run compile:s7a`:   npm run s7a-fixture        (add -- --regen for a new signature)
//
// Every secret here is a FIXTURE derived from a public label, so anyone can recompute it. Never use any of it for
// anything real (CLAUDE.md rule 4). The message, holderCommitment and receipt are computed with the contract's own
// compiled pure circuits, so the fixture cannot drift from what the circuit checks (SHARED.md §3b, Option A for #20).

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as rt from '@midnight-ntwrk/compact-runtime';
import { pureCircuits } from '../managed/vouch-claim/contract/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../test-vectors/s7a-credential.json');
const sha = (label) => createHash('sha256').update(label).digest();                 // 32 bytes from a public label
const hex = (u8) => Buffer.from(u8).toString('hex');
const pt = (p) => ({ x: rt.jubjubPointX(p).toString(), y: rt.jubjubPointY(p).toString() });
const toPt = (o) => rt.constructJubjubPoint(BigInt(o.x), BigInt(o.y));
const keyFrom = (label) => rt.convertNumericToJubjubScalar(BigInt('0x' + sha(label).toString('hex')));

// TEST keys: email reuses the S6a label (same key as the S6c contract); sms gets its own label.
const skEmail = keyFrom('vouch:THROWAWAY-TEST-ONLY:issuer-key:v1:DO-NOT-USE');
const skSms = keyFrom('vouch:THROWAWAY-TEST-ONLY:issuer-key-sms:v1:DO-NOT-USE');
const pkEmail = rt.jubjubSchnorrVerifyingKey(skEmail);
const pkSms = rt.jubjubSchnorrVerifyingKey(skSms);

// TEST wallet and request values (fixed so the fixture is reproducible).
const walletSecret = new Uint8Array(sha('vouch:THROWAWAY-TEST-ONLY:wallet-secret:v1'));
const serial = new Uint8Array(sha('vouch:THROWAWAY-TEST-ONLY:serial:v1'));
const nonce = new Uint8Array(sha('vouch:THROWAWAY-TEST-ONLY:sso-nonce:v1'));
const version = 1n;
const channel = 0n; // email
const expiresAt = BigInt(Date.UTC(2027, 0, 31) / 1000); // 2027-01-31T00:00:00Z: far enough ahead for P1 testing

const holderCommitment = pureCircuits.holderCommitmentOf(walletSecret);
const msg = pureCircuits.credentialMessage(version, channel, serial, holderCommitment, expiresAt);
const expectedReceipt = pureCircuits.receiptOf(walletSecret, nonce);
const MsgType = new rt.CompactTypeVector(1, rt.CompactTypeField);

let sig;
if (existsSync(OUT) && !process.argv.includes('--regen')) {
  const v = JSON.parse(readFileSync(OUT, 'utf8'));
  sig = { announcement: toPt(v.credential.signature.announcement), response: BigInt(v.credential.signature.response) };
  console.log(`Using the saved fixture: ${path.relative(process.cwd(), OUT)}`);
} else {
  sig = rt.jubjubSchnorrSign(MsgType, [msg], skEmail); // random nonce inside, so each --regen gives a new signature
  const fixture = {
    WARNING: 'THROWAWAY TEST-ONLY VALUES. All derived from public labels. Never use any of them for anything real.',
    encoding: 'msg = degradeToTransient(persistentHash([pad(32,"vouch:cred:v1"), version:Uint<8>, channel:Uint<8>, serial, holderCommitment, expiresAt:Uint<64>])); signed as Vector<1, Field> (open question #20, Option A)',
    issuerKeys_TEST_ONLY: {
      email: { secretKey_TEST_ONLY: skEmail.toString(), publicKey: pt(pkEmail) },
      sms: { secretKey_TEST_ONLY: skSms.toString(), publicKey: pt(pkSms) },
    },
    wallet_TEST_ONLY: { walletSecret_TEST_ONLY: hex(walletSecret) },
    request: { channel: 'email', nonce: hex(nonce), note: 'deadline is chosen at call time (now + 10 min)' },
    credential: {
      version: 1, channel: 'email', serial: hex(serial), holderCommitment: hex(holderCommitment),
      expiresAt: Number(expiresAt),
      signature: { announcement: pt(sig.announcement), response: sig.response.toString() },
    },
    derived: { msgField: msg.toString(), expectedReceipt: hex(expectedReceipt) },
  };
  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(fixture, null, 2) + '\n');
  console.log(`Wrote a NEW fixture: ${path.relative(process.cwd(), OUT)}`);
}

// Offline checks (plain JS, no proof): the signature verifies only for the right key and the untampered message.
const msgTampered = pureCircuits.credentialMessage(version, 1n, serial, holderCommitment, expiresAt); // channel changed
console.log('\nholderCommitment  ', hex(holderCommitment));
console.log('msg (Field)       ', msg.toString());
console.log('expectedReceipt   ', hex(expectedReceipt));
console.log('\n                              runtime verify');
console.log(`valid, email key             ${rt.jubjubSchnorrVerify(MsgType, [msg], pkEmail, sig)}`);
console.log(`valid msg, sms key           ${rt.jubjubSchnorrVerify(MsgType, [msg], pkSms, sig)}`);
console.log(`channel changed in msg       ${rt.jubjubSchnorrVerify(MsgType, [msgTampered], pkEmail, sig)}`);
console.log('\nExpected: true, false, false. No zero-knowledge proof was made; the on-chain test is the Lace page.');
