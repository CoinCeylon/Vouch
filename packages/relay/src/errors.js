// P6: map a claim failure to a relay job code (02-relay.md B, "Error mapping"). Pure, unit tested.
// The receipt reader's network pattern (packages/receipt-reader/src/preprod-source.js NETWORKY).
export const NETWORKY = /fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|socket|network/i;
export const JOB_CODES = Object.freeze(['too_late', 'claim_deadline', 'already_claimed', 'claim_rejected', 'no_dust', 'network', 'claim_failed']);

export class RelayError extends Error {
  constructor(code, detail) { super(detail ?? code); this.name = 'RelayError'; this.code = code; }
}

export function mapClaimError(e) {
  if (e instanceof RelayError && JOB_CODES.includes(e.code)) return e.code;
  const msg = String(e?.message ?? e);
  const assertMsg = msg.match(/failed assert: ([\w ]+)/)?.[1]?.trim();
  if (assertMsg === 'deadline passed') return 'claim_deadline';
  if (assertMsg === 'credential already used') return 'already_claimed';
  if (assertMsg) return 'claim_rejected';
  if (/insufficient (dust|funds|balance)|not enough dust|dust.*(insufficient|not enough)|InsufficientFunds/i.test(msg)) return 'no_dust';
  if (NETWORKY.test(msg)) return 'network';
  return 'claim_failed';
}
