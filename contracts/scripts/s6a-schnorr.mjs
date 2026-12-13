// P1-S6a: make a THROWAWAY TEST-ONLY issuer keypair, sign a test message, and check the signature two ways:
//   1. with the Compact runtime's own verifier (plain JS), and
//   2. by running the compiled Compact circuit `checkSignature` (src/schnorr-probe.compact) as JS.
// Also checks that a tampered message and a wrong key are REJECTED.
// Offline: no network, no wallet, no seed. Run from contracts/ AFTER compiling the probe:
//   npm run compile:s6a && node scripts/s6a-schnorr.mjs
//
// The key below is a FIXTURE: derived from a public label, so anyone can recompute it. It must never sign
// anything real. That is the only kind of key allowed in this repo (CLAUDE.md rule 4).

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as rt from '@midnight-ntwrk/compact-runtime';
import { pureCircuits } from '../managed/schnorr-probe/contract/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../test-vectors/s6a-schnorr.json');
const LABEL = 'vouch:THROWAWAY-TEST-ONLY:issuer-key:v1:DO-NOT-USE';

// Deterministic TEST key: SHA-256 of the public label, reduced into the Jubjub scalar field.
const sk = rt.convertNumericToJubjubScalar(BigInt('0x' + createHash('sha256').update(LABEL).digest('hex')));
const pk = rt.jubjubSchnorrVerifyingKey(sk);
const MsgType = new rt.CompactTypeVector(2, rt.CompactTypeField);
const msg = [1n, 42n]; // Labelled test message. The real credential message encoding is NOT decided here.

const pt = (p) => ({ x: rt.jubjubPointX(p).toString(), y: rt.jubjubPointY(p).toString() }); // decimal strings
const toPt = (o) => rt.constructJubjubPoint(BigInt(o.x), BigInt(o.y));

// Signing uses a random nonce, so each new signature differs. Keep the saved one stable unless --regen is given.
let sig;
if (existsSync(OUT) && !process.argv.includes('--regen')) {
  const v = JSON.parse(readFileSync(OUT, 'utf8'));
  sig = { announcement: toPt(v.signature.announcement), response: BigInt(v.signature.response) };
  console.log(`Using the saved test vector: ${path.relative(process.cwd(), OUT)}`);
} else {
  sig = rt.jubjubSchnorrSign(MsgType, msg, sk);
  const vector = {
    WARNING: 'THROWAWAY TEST-ONLY KEY. Derived from a public label. Never use it to sign anything real.',
    scheme: 'Jubjub Schnorr (compact-runtime 0.22.0 jubjubSchnorrSign; Compact 0.37.0 jubjubSchnorrVerify)',
    keyDerivation: `issuerSecretKey = convertNumericToJubjubScalar(SHA-256("${LABEL}"))`,
    issuerSecretKey_TEST_ONLY: sk.toString(),
    issuerPublicKey: pt(pk),
    message: { type: 'Vector<2, Field>', value: msg.map(String) },
    signature: { announcement: pt(sig.announcement), response: sig.response.toString() },
    encoding: 'Field elements and point coordinates as decimal strings (matches the SHARED.md draft; TO CONFIRM with A)',
  };
  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(vector, null, 2) + '\n');
  console.log(`Wrote a NEW test vector: ${path.relative(process.cwd(), OUT)}`);
}

// Recompute the key from the label and check it matches what the saved vector says.
const savedPk = JSON.parse(readFileSync(OUT, 'utf8')).issuerPublicKey;
const pkMatches = savedPk.x === pt(pk).x && savedPk.y === pt(pk).y;

const circuit = (m, k, s) => { try { pureCircuits.checkSignature(m, k, s); return 'ACCEPTED'; } catch (e) { return `REJECTED (${e.message})`; } };
const otherPk = rt.jubjubSchnorrVerifyingKey(rt.convertNumericToJubjubScalar(7n)); // some other key
const tampered = [1n, 43n];

console.log(`\nsaved public key matches the label-derived key: ${pkMatches}`);
console.log('                          runtime verify   compiled circuit');
console.log(`valid signature           ${String(rt.jubjubSchnorrVerify(MsgType, msg, pk, sig)).padEnd(16)} ${circuit(msg, pk, sig)}`);
console.log(`tampered message          ${String(rt.jubjubSchnorrVerify(MsgType, tampered, pk, sig)).padEnd(16)} ${circuit(tampered, pk, sig)}`);
console.log(`wrong public key          ${String(rt.jubjubSchnorrVerify(MsgType, msg, otherPk, sig)).padEnd(16)} ${circuit(msg, otherPk, sig)}`);
console.log('\nNote: the circuit ran as plain JS here. No zero-knowledge proof was made; that is S6b/S6c.');
