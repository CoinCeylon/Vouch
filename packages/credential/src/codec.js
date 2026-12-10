// CredentialV1 wire codec (SHARED.md §3b, AGREED). Strict: anything outside the agreed format is rejected.
// Wire rules: 32-byte values are lowercase Hex32 (64 chars, no 0x); scalars and Jubjub coordinates are decimal strings;
// times are integer unix seconds. Open question #30: the wire signature is { R, s }; compact-runtime calls the same
// values { announcement, response }. R = announcement (a Jubjub point), s = response (a scalar). Mapped here only.
import * as rt from '@midnight-ntwrk/compact-runtime';

export const CHANNELS = Object.freeze(['email', 'sms']);         // index = Compact code: email = 0, sms = 1
export const UINT64_MAX = 2n ** 64n - 1n;

export class CredentialFormatError extends Error {
  constructor(message) { super(message); this.name = 'CredentialFormatError'; }
}
const fail = (m) => { throw new CredentialFormatError(m); };

export const isHex32 = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
export const isDecimal = (v) => typeof v === 'string' && /^(0|[1-9][0-9]*)$/.test(v);

export function hexToBytes(h, name = 'value') {
  if (!isHex32(h)) fail(`${name} must be Hex32 (64 lowercase hex characters, no 0x)`);
  return Uint8Array.from(h.match(/../g), (b) => parseInt(b, 16));
}
export function bytesToHex(u8) {
  if (!(u8 instanceof Uint8Array) || u8.length !== 32) fail('expected 32 bytes');
  return Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function channelToCode(ch) {
  const i = CHANNELS.indexOf(ch);
  if (i < 0) fail(`channel must be "email" or "sms", got ${JSON.stringify(ch)}`);
  return BigInt(i);
}
export function codeToChannel(code) {
  const ch = CHANNELS[Number(code)];
  if (ch === undefined || BigInt(code) !== BigInt(Number(code))) fail(`unknown channel code ${code}`);
  return ch;
}

export function checkUnixSeconds(v, name = 'time') {
  if (!Number.isSafeInteger(v) || v < 0) fail(`${name} must be a non-negative integer of unix seconds`);
  return v;
}

// Jubjub (twisted Edwards over the BLS12-381 scalar field): -x^2 + y^2 = 1 + d*x^2*y^2, d = -(10240/10241).
// compact-runtime's constructJubjubPoint does NOT check this, so the codec does.
const Q = 0x73eda753299d7d483339d80809a1d80553bda402fffe5bfeffffffff00000001n;
const mod = (a) => ((a % Q) + Q) % Q;
const pow = (b, e) => { let r = 1n; b = mod(b); for (; e > 0n; e >>= 1n, b = mod(b * b)) if (e & 1n) r = mod(r * b); return r; };
const D = mod(-10240n * pow(10241n, Q - 2n));
export function isOnJubjub(x, y) {
  if (x >= Q || y >= Q) return false;
  const xx = mod(x * x), yy = mod(y * y);
  return mod(yy - xx) === mod(1n + D * xx % Q * yy);
}

// Wire point { x, y } (decimal strings) <-> runtime JubjubPoint. Rejects points that are not on the curve.
export function pointFromWire(p, name = 'point') {
  if (!p || typeof p !== 'object' || !isDecimal(p.x) || !isDecimal(p.y)) fail(`${name} must be { x, y } decimal strings`);
  const x = BigInt(p.x), y = BigInt(p.y);
  if (!isOnJubjub(x, y)) fail(`${name} is not a point on the Jubjub curve`);
  return rt.constructJubjubPoint(x, y);
}
export const pointToWire = (pt) => ({ x: rt.jubjubPointX(pt).toString(), y: rt.jubjubPointY(pt).toString() });

// #30 mapping. Wire { R, s }  <->  runtime JubjubSchnorrSignature { announcement, response }.
export function sigFromWire(sig) {
  if (!sig || typeof sig !== 'object' || !isDecimal(sig.s)) fail('signature must be { R: { x, y }, s } with s a decimal string');
  return { announcement: pointFromWire(sig.R, 'signature.R'), response: BigInt(sig.s) };
}
export const sigToWire = (sig) => ({ R: pointToWire(sig.announcement), s: sig.response.toString() });

const KEYS = ['version', 'channel', 'serial', 'holderCommitment', 'expiresAt', 'issuerPublicKey', 'signature'];

// Validates an already-parsed object and returns a clean copy (fixed key order, no extra fields).
export function validateCredential(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) fail('credential must be an object');
  const extra = Object.keys(c).filter((k) => !KEYS.includes(k));
  if (extra.length) fail(`unknown credential fields: ${extra.join(', ')}`);
  if (c.version !== 1) fail(`unsupported credential version ${JSON.stringify(c.version)} (only 1)`);
  channelToCode(c.channel);
  hexToBytes(c.serial, 'serial');
  hexToBytes(c.holderCommitment, 'holderCommitment');
  checkUnixSeconds(c.expiresAt, 'expiresAt');
  pointFromWire(c.issuerPublicKey, 'issuerPublicKey');
  sigFromWire(c.signature);
  if (Object.keys(c.signature).some((k) => k !== 'R' && k !== 's')) fail('signature has unknown fields');
  return {
    version: 1, channel: c.channel, serial: c.serial, holderCommitment: c.holderCommitment, expiresAt: c.expiresAt,
    issuerPublicKey: { x: c.issuerPublicKey.x, y: c.issuerPublicKey.y },
    signature: { R: { x: c.signature.R.x, y: c.signature.R.y }, s: c.signature.s },
  };
}

export const encodeCredential = (c) => JSON.stringify(validateCredential(c));
export function decodeCredential(json) {
  let v;
  try { v = typeof json === 'string' ? JSON.parse(json) : fail('credential JSON must be a string'); } catch (e) {
    if (e instanceof CredentialFormatError) throw e;
    fail(`credential is not valid JSON (${e.message})`);
  }
  return validateCredential(v);
}
