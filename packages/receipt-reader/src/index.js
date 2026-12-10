// Receipt reader contract (SHARED.md §3c, DRAFT). Only { status: "finalized" } may release a claim.
// The real Preprod reader is P3 S2; this file holds the shared validation every reader (real or fake) runs first.
export const UNAVAILABLE_REASONS = Object.freeze(['network_error', 'indexer_error', 'wrong_network', 'contract_not_found']);
const HEX32 = /^[0-9a-f]{64}$/;

export class ReceiptQueryError extends Error {
  constructor(message) { super(message); this.name = 'ReceiptQueryError'; }
}

// Throws ReceiptQueryError for a malformed query (a caller bug). Returns an `unavailable` result when the query is
// well formed but names another network or contract than the reader is configured for (SHARED.md §3c).
export function checkQuery(q, config) {
  if (!q || typeof q !== 'object') throw new ReceiptQueryError('query must be an object');
  if (!HEX32.test(q.expectedReceipt ?? '')) throw new ReceiptQueryError('expectedReceipt must be Hex32');
  if (q.channel !== 'email' && q.channel !== 'sms') throw new ReceiptQueryError('channel must be "email" or "sms"');
  if (typeof q.network !== 'string' || typeof q.contractAddress !== 'string') throw new ReceiptQueryError('network and contractAddress are required');
  if (q.network !== config.network) return { status: 'unavailable', reason: 'wrong_network' };
  if (q.contractAddress.toLowerCase() !== config.contractAddress.toLowerCase()) return { status: 'unavailable', reason: 'contract_not_found' };
  return null;
}

// True only for an exact finalized result. Use this in the SSO claim gate so `unavailable` can never pass.
export const releasesClaim = (r) => r?.status === 'finalized' && typeof r.txId === 'string' && Number.isSafeInteger(r.blockHeight);
