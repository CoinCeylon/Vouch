// P6: checks shared by the wallet (browser) and the relay (server) before a claim is made.
// Pure functions: they throw ClaimCheckError with a code; each caller maps the code to its own error type.
import { verifyCredential } from './sign.js';

// Seconds the claim needs, measured in P1 (about 71 s on Preprod). Below this, do not start a claim.
export const MIN_SECONDS_TO_CLAIM = 75;

export class ClaimCheckError extends Error {
  constructor(code, detail) { super(detail ?? code); this.name = 'ClaimCheckError'; this.code = code; this.detail = detail; }
}

const nowSec = () => Math.floor(Date.now() / 1000);

// Pre-check a credential with the keys PINNED in the contract (never the credential's own issuerPublicKey).
// Mirrors the circuit's checks except the nullifier and the chain time. Code: 'bad_credential'.
export function checkCredential(cred, { handoff, holderCommitment, pinnedKeys }) {
  const key = pinnedKeys?.[cred?.channel];
  const why = cred.channel !== handoff.channel ? 'wrong channel'
    : cred.holderCommitment !== holderCommitment ? 'not bound to this wallet'
    : cred.expiresAt < handoff.deadline ? 'expires before the request deadline'
    : !key ? 'no pinned key for this channel'
    : !verifyCredential(cred, key) ? 'signature does not verify under the pinned issuer key'
    : null;
  if (why) throw new ClaimCheckError('bad_credential', why);
  return cred;
}

export const secondsLeft = (handoff, now = nowSec) => handoff.deadline - now();

// Codes: 'expired' (deadline passed), 'too_late' (not enough time for a claim, plus extraSeconds of waiting).
export function assertTimeToClaim(handoff, now = nowSec, extraSeconds = 0) {
  const left = secondsLeft(handoff, now);
  if (left <= 0) throw new ClaimCheckError('expired');
  if (left < MIN_SECONDS_TO_CLAIM + extraSeconds) throw new ClaimCheckError('too_late', `${left} s left`);
}
