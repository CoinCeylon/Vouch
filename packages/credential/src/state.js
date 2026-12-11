// Decode the claim contract's public state with the SAME compact-runtime copy the generated code uses (a second copy
// in another package fails the generated ledger()'s instanceof checks: "expected instance of ChargedState").
import { ContractState } from '@midnight-ntwrk/compact-runtime';
import { ledger } from './generated/vouch-claim.js';
import { bytesToHex } from './codec.js';

// serialized: the bytes of an indexer contract state (what `read.contractState.serialize()` returns).
// Returns { receipts: Map<Hex32, bigint channel code>, nullifiers: Set<Hex32> }.
export function decodeClaimState(serialized) {
  const s = ledger(ContractState.deserialize(serialized).data);
  const receipts = new Map();
  for (const [r, ch] of s.receipts) receipts.set(bytesToHex(r), ch);
  const nullifiers = new Set();
  for (const n of s.nullifiers) nullifiers.add(bytesToHex(n));
  return { receipts, nullifiers };
}
