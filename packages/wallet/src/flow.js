// Wallet flow logic (SHARED.md §3a, §3b). No DOM and no chain here, so it runs in Node tests; fetch is injected.
// Order: read handoff -> fresh walletSecret -> OTP with issuer -> pre-check credential -> register expectedReceipt
// (consumes the token) -> prove + submit via Lace (chain.js) -> forget the secret.
import {
  ClaimCheckError, E164, MIN_SECONDS_TO_CLAIM, assertTimeToClaim as sharedAssertTime, checkCredential as sharedCheck,
  decodeCredential, holderCommitmentOf, isHex32, receiptOf, secondsLeft,
} from '@vouch/credential';

// Seconds a claim needs after the receipt is registered: P1 measured about 71 s (33 s proving). Open question #29.
// P6: the value and the checks below live in @vouch/credential, shared with the relay.
export { MIN_SECONDS_TO_CLAIM, secondsLeft };

export class WalletError extends Error {
  constructor(code, detail) { super(MESSAGES[code] ?? code); this.name = 'WalletError'; this.code = code; this.detail = detail; }
}
// S8: every failure the wallet can show, in plain words.
export const MESSAGES = {
  bad_link: 'This sign-in link is broken. Go back to the site and start again.',
  sso_not_allowed: 'This sign-in link comes from a site this wallet does not trust. Nothing was sent to it.',
  handoff_unknown: 'This sign-in request was not found. Go back to the site and start again.',
  handoff_gone: 'This sign-in request has expired or was already used. Go back to the site and start again.',
  handoff_bad: 'The site sent a request this wallet cannot read.',
  expired: 'Time is up for this sign-in request. Go back to the site and start again.',
  too_late: 'There is not enough time left to make the proof before the request expires. Go back and start again.',
  network: 'Could not reach the service. Check your connection and try again.',
  domain_not_allowed: 'Use an email address from an approved domain.',
  domain_config: 'The Domain Policy Issuer is unavailable for this request.',
  bad_destination: 'Enter a valid email address.',
  bad_phone: 'Enter a valid phone number with its country code, for example +94 77 123 4567.',
  issuer_error: 'The verification service had a problem. Try again.',
  code_rejected: 'That code did not work. It may be wrong, expired (10 minutes) or out of tries (5). Try again or ask for a new code.',
  rate_limited: 'Too many codes were requested. Wait a while and try again.',
  bad_credential: 'The credential from the verification service is not valid for this request.',
  receipt_rejected: 'The site refused this request.',
  receipt_conflict: 'The site says this proof is already in use. Start again.',
  lace_missing: 'No Midnight wallet found. Install Lace, unlock it and allow this site.',
  lace_network: 'Lace is not on Midnight Preprod. Switch Lace to Preprod and try again.',
  no_dust: 'Your Lace wallet has no DUST to pay the fee.',
  claim_rejected: 'The proof was rejected.',
  claim_failed: 'The proof could not be submitted.',
  bad_config: 'The wallet is not set up: the contract address is missing. Ask the team.',
  lace_rejected: 'You declined in Lace. Try again and approve the request in Lace.',
  lace_locked: 'Lace is locked or lost its connection. Unlock Lace, keep it open, then press Try again.',
  claim_deadline: 'The request expired before the proof reached the chain. Go back to the site and start again.',
  already_used: 'This verification was already used, and its proof is not on chain for this request. Go back to the site and start again.',
  // P6: hosted mode (the relay proves and pays).
  relay_no_dust: "Vouch's prover cannot pay fees right now. Use your own Lace wallet, or try later.",
  relay_rate_limited: 'Too many proofs were requested. Wait a few minutes and try again.',
  relay_not_ready: "Vouch's prover is busy or offline right now. You can try again in a minute, or use your own Lace wallet.",
};

const nowSec = () => Math.floor(Date.now() / 1000);
const origin = (s) => { try { const u = new URL(s); return u.origin === s ? s : null; } catch { return null; } };

// 1. Read the fragment `#token=...&sso=...`. The sso origin must be EXACTLY an allowlisted origin, or nothing is fetched.
export function parseHandoffFragment(hash, allowlist) {
  const q = new URLSearchParams(String(hash ?? '').replace(/^#/, ''));
  const token = q.get('token'), sso = q.get('sso');
  if (!token || !sso || !/^[\w-]{16,}$/.test(token)) throw new WalletError('bad_link');
  const o = origin(sso);
  if (!o || !allowlist.includes(o)) throw new WalletError('sso_not_allowed', sso);
  return { token, ssoOrigin: o };
}

export const REQUEST_TIMEOUT_MS = 15_000;
async function call(fetchFn, url, init = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  try { return await fetchFn(url, { ...init, signal: AbortSignal.timeout(timeoutMs) }); } catch (e) {
    throw new WalletError('network', e?.name === 'TimeoutError' ? `no answer within ${timeoutMs / 1000} s` : String(e?.message ?? e));
  }
}
const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

// 2. GET the HandoffRequest and check it is exactly what §3a promises.
export async function fetchHandoff({ token, ssoOrigin }, { fetch: f = fetch, now = nowSec } = {}) {
  const res = await call(f, `${ssoOrigin}/v1/handoff/${encodeURIComponent(token)}`);
  if (res.status === 404) throw new WalletError('handoff_unknown');
  if (res.status === 410) throw new WalletError('handoff_gone');
  if (res.status !== 200) throw new WalletError('handoff_bad', `status ${res.status}`);
  const r = await res.json().catch(() => null);
  const ok = r && r.version === 1 && r.handoffToken === token && (r.channel === 'email' || r.channel === 'sms')
    && isHex32(r.nonce) && Number.isSafeInteger(r.deadline) && r.ssoOrigin === ssoOrigin;
  if (!ok) throw new WalletError('handoff_bad');
  if (r.deadline <= now()) throw new WalletError('expired');
  if (r.issuerId !== undefined && r.issuerId !== 'contact-otp' &&
      !(r.issuerId === 'domain-policy' && r.channel === 'email')) throw new WalletError('handoff_bad');
  return { ...(r.issuerId && { issuerId: r.issuerId }), version: 1, handoffToken: r.handoffToken, channel: r.channel, nonce: r.nonce, deadline: r.deadline, ssoOrigin: r.ssoOrigin };
}

// 3. Fresh secret per request (never leaves the wallet) and the two values derived from it.
export function newRequestSecrets(handoff, random = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))) {
  const walletSecret = Array.from(random(32), (b) => b.toString(16).padStart(2, '0')).join('');
  return { walletSecret, holderCommitment: holderCommitmentOf(walletSecret), expectedReceipt: receiptOf(walletSecret, handoff.nonce) };
}

// 4. OTP with the issuer. Shapes follow A's issuer (packages/issuer/src/index.js on a/contact-verification, 4f34c30;
// open question #31): create {channel, destination, holderCommitment} -> 201 {id, expiresAt} | 400 | 429 | 503.
export async function requestCode(issuerOrigin, channel, destination, holderCommitment, { fetch: f = fetch, timeoutMs } = {}) {
  const badCode = channel === 'sms' ? 'bad_phone' : 'bad_destination';
  if (channel === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destination ?? '')) throw new WalletError(badCode);
  if (channel === 'sms' && !E164.test(destination ?? '')) throw new WalletError(badCode);
  const res = await call(f, `${issuerOrigin}/v1/challenges`, json({ channel, destination, holderCommitment }), timeoutMs);
  if (res.status === 400) {
    const body = await res.json().catch(() => undefined);
    throw new WalletError(body?.error === 'domain_not_allowed' ? 'domain_not_allowed' : badCode);
  }
  if (res.status === 429) throw new WalletError('rate_limited');
  if (res.status !== 201) throw new WalletError('issuer_error', `status ${res.status}`);
  const b = await res.json().catch(() => null);
  if (typeof b?.id !== 'string') throw new WalletError('issuer_error', 'no challenge id');
  return b.id;
}

// verify {code: 6 digits} -> 200 CredentialV1 (the body IS the credential) | 400 for a wrong, expired, consumed or
// out-of-attempts code (A's issuer does not say which) | 503.
export async function verifyCode(issuerOrigin, challengeId, code, { fetch: f = fetch } = {}) {
  const c = String(code).trim();
  if (!/^\d{6}$/.test(c)) throw new WalletError('code_rejected', 'not 6 digits');
  const res = await call(f, `${issuerOrigin}/v1/challenges/${encodeURIComponent(challengeId)}/verify`, json({ code: c }));
  if (res.status === 400) throw new WalletError('code_rejected');
  if (res.status !== 200) throw new WalletError('issuer_error', `status ${res.status}`);
  const b = await res.text().catch(() => '');
  try { return decodeCredential(b); } catch (e) { throw new WalletError('bad_credential', e.message); }
}

// 5. Pre-check the credential BEFORE consuming the handoff token, using the keys PINNED in the contract (never the
// credential's own issuerPublicKey). Shared with the relay (@vouch/credential); errors become WalletErrors here.
const asWalletError = (fn) => { try { return fn(); } catch (e) { throw e instanceof ClaimCheckError ? new WalletError(e.code, e.detail) : e; } };
export const checkCredential = (cred, opts) => asWalletError(() => sharedCheck(cred, opts));
export const assertTimeToClaim = (handoff, now, extraSeconds) => asWalletError(() => sharedAssertTime(handoff, now, extraSeconds));

// 6. Register expectedReceipt. This CONSUMES the token and must happen before the proof is submitted (§3a).
export async function registerReceipt({ token, ssoOrigin }, expectedReceipt, { fetch: f = fetch } = {}) {
  const res = await call(f, `${ssoOrigin}/v1/handoff/${encodeURIComponent(token)}/receipt`, json({ expectedReceipt }));
  if (res.status === 204) return;
  if (res.status === 409) throw new WalletError('receipt_conflict');
  if (res.status === 410) throw new WalletError('handoff_gone');
  if (res.status === 404) throw new WalletError('handoff_unknown');
  throw new WalletError('receipt_rejected', `status ${res.status}`);
}

// P4 S4: turn a claim/Lace error into a wallet error code. Pure, so it is unit-tested.
export const RETRYABLE = new Set(['lace_missing', 'lace_network', 'no_dust', 'network', 'claim_failed', 'lace_rejected', 'lace_locked',
  'relay_rate_limited', 'relay_not_ready']);
export function classifyClaimError(e) {
  const msg = String(e?.message ?? e);
  const assertMsg = msg.match(/failed assert: ([\w ]+)/)?.[1]?.trim();
  if (assertMsg === 'deadline passed') return new WalletError('claim_deadline', assertMsg);
  if (assertMsg === 'credential already used') return new WalletError('already_used', assertMsg);
  if (assertMsg) return new WalletError('claim_rejected', assertMsg);
  if (/reject|denied|declin|cancel/i.test(msg)) return new WalletError('lace_rejected', msg);
  // Seen 2026-12-11 with Lace locked: its extension channel closes mid claim ("Remote API with channel
  // 'midnight-authenticator' was shutdown: object can no longer be used").
  if (/was shutdown|can no longer be used|locked/i.test(msg)) return new WalletError('lace_locked', msg);
  return new WalletError('claim_failed', msg);
}

