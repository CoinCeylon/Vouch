// Signing message and signCredential (SHARED.md §3b). The message is built by the contract's OWN compiled pure circuit
// (src/generated/vouch-claim.js, copied by contracts/ `npm run sync:credential`), so issuer, wallet and circuit agree.
//   msg      = persistentHash([pad(32,"vouch:cred:v1"), version:Uint<8>, channel:Uint<8>, serial, holderCommitment, expiresAt:Uint<64>])
//   msgField = degradeToTransient(msg)        <- credentialMessage returns this Field (bigint)
//   sig      = jubjubSchnorrSign(Vector<1, Field>, [msgField], issuerSecretKey)
import * as rt from '@midnight-ntwrk/compact-runtime';
import { pureCircuits } from './generated/vouch-claim.js';
import {
  CredentialFormatError, UINT64_MAX, bytesToHex, channelToCode, checkUnixSeconds, hexToBytes, isDecimal,
  pointFromWire, pointToWire, sigFromWire, sigToWire, validateCredential,
} from './codec.js';

const MSG_TYPE = new rt.CompactTypeVector(1, rt.CompactTypeField);

// Issuer secret key: a Jubjub scalar as bigint, 0 < k < group order.
export function issuerKeyFromDecimal(str) {
  if (!isDecimal(str)) throw new CredentialFormatError('issuer key must be a decimal string');
  const k = BigInt(str);
  if (k === 0n || rt.convertNumericToJubjubScalar(k) !== k) throw new CredentialFormatError('issuer key is not a valid Jubjub scalar');
  return k;
}
export const issuerPublicKeyOf = (issuerSecretKey) => pointToWire(rt.jubjubSchnorrVerifyingKey(issuerSecretKey));

// The signed Field for these credential fields (wire types in, bigint out).
export function credentialMessage({ version = 1, channel, serial, holderCommitment, expiresAt }) {
  checkUnixSeconds(expiresAt, 'expiresAt');
  if (BigInt(expiresAt) > UINT64_MAX) throw new CredentialFormatError('expiresAt exceeds Uint<64>');
  return pureCircuits.credentialMessage(BigInt(version), channelToCode(channel), hexToBytes(serial, 'serial'),
    hexToBytes(holderCommitment, 'holderCommitment'), BigInt(expiresAt));
}
export const holderCommitmentOf = (walletSecret) => bytesToHex(pureCircuits.holderCommitmentOf(hexToBytes(walletSecret, 'walletSecret')));
export const receiptOf = (walletSecret, nonce) => bytesToHex(pureCircuits.receiptOf(hexToBytes(walletSecret, 'walletSecret'), hexToBytes(nonce, 'nonce')));
export const nullifierOf = (serial, walletSecret) => bytesToHex(pureCircuits.nullifierOf(hexToBytes(serial, 'serial'), hexToBytes(walletSecret, 'walletSecret')));

// What A's issuer calls after a code is verified. serial is random per issuance; opts.serial is for fixtures/tests only.
export function signCredential({ channel, holderCommitment, expiresAt }, issuerSecretKey, opts = {}) {
  if (typeof issuerSecretKey !== 'bigint') throw new CredentialFormatError('issuerSecretKey must be a bigint (use issuerKeyFromDecimal)');
  const serial = opts.serial ?? bytesToHex(globalThis.crypto.getRandomValues(new Uint8Array(32)));
  const msg = credentialMessage({ version: 1, channel, serial, holderCommitment, expiresAt });
  const sig = rt.jubjubSchnorrSign(MSG_TYPE, [msg], issuerSecretKey); // random nonce inside: signatures differ each call
  return validateCredential({
    version: 1, channel, serial, holderCommitment, expiresAt,
    issuerPublicKey: issuerPublicKeyOf(issuerSecretKey),
    signature: sigToWire(sig),
  });
}

// Off-chain pre-check (wallet / tests). pinnedPublicKey is the key PINNED in the contract for this channel; never pass
// credential.issuerPublicKey here for a trust decision (SHARED.md §3b issuer trust rule).
export function verifyCredential(credential, pinnedPublicKey) {
  const c = validateCredential(credential);
  return rt.jubjubSchnorrVerify(MSG_TYPE, [credentialMessage(c)], pointFromWire(pinnedPublicKey, 'pinnedPublicKey'), sigFromWire(c.signature));
}

// Runtime argument tuple for the contract's claim circuit (credential part), for the wallet.
export function toClaimArgs(credential) {
  const c = validateCredential(credential);
  return { version: 1n, channel: channelToCode(c.channel), serial: hexToBytes(c.serial), holderCommitment: hexToBytes(c.holderCommitment),
    expiresAt: BigInt(c.expiresAt), sig: sigFromWire(c.signature) };
}
