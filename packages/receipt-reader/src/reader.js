// Receipt reader logic (SHARED.md §3c). Source-agnostic: `source` is the chain (src/preprod-source.js) or a test double.
//
// source = {
//   tipHeight(): Promise<number>                                   latest indexed block height
//   deployHeight(): Promise<number>                                block height of the contract deploy
//   receiptsAt(height?: number): Promise<Map<Hex32, bigint> | null> the contract's public `receipts` map at a block
//                                                                    (latest if height is undefined); null = no contract
//   actionAt(height: number, receipt: Hex32): Promise<{ txId: string, blockHeight: number }>
//                                                                    the transaction in block `height` that published receipt
// }
//
// Decision (only `finalized` releases a claim):
//   query malformed            -> throws ReceiptQueryError (caller bug)
//   wrong network / contract   -> unavailable (wrong_network / contract_not_found)
//   receipt absent             -> pending
//   receipt present, other ch. -> pending (never finalized)
//   present, right channel     -> find the first block that has it; its transaction is the claim -> finalized
//   fewer than minConfirmations blocks deep -> pending
//   any source failure         -> unavailable (network_error / indexer_error), never finalized
import { checkQuery } from './query.js';

const CHANNEL_CODE = { email: 0n, sms: 1n };

export class SourceError extends Error {
  constructor(reason, message, options) { super(message, options); this.name = 'SourceError'; this.reason = reason; }
}

const withTimeout = (p, ms) => new Promise((ok, no) => {
  const t = setTimeout(() => no(new SourceError('network_error', `timed out after ${ms} ms`)), ms);
  p.then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); no(e); });
});

// Lowest height in [lo, hi] whose receipts contain `receipt`. Caller guarantees it is present at hi.
async function firstHeightWith(source, receipt, lo, hi) {
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const m = await source.receiptsAt(mid);
    if (m?.has(receipt)) hi = mid; else lo = mid + 1;
  }
  return lo;
}

export function createReader({ source, network = 'preprod', contractAddress, minConfirmations = 0, timeoutMs = 20_000, log = () => {} }) {
  if (!source || !contractAddress) throw new Error('createReader needs { source, contractAddress }');
  const config = { network, contractAddress };
  const found = new Map(); // receipt -> { channel, txId, blockHeight } (a finalized record never changes)

  async function locate(receipt) {
    const tip = await source.tipHeight();
    const latest = await source.receiptsAt(undefined);
    if (latest === null) return { kind: 'no_contract' };
    if (!latest.has(receipt)) return { kind: 'absent' };
    const channel = latest.get(receipt);
    let rec = found.get(receipt);
    if (!rec) {
      const height = await firstHeightWith(source, receipt, await source.deployHeight(), Math.max(tip, await source.tipHeight()));
      const action = await source.actionAt(height, receipt);
      if (action.blockHeight !== height) throw new SourceError('indexer_error', `action block ${action.blockHeight} != first block ${height}`);
      rec = { channel, txId: action.txId, blockHeight: height };
      found.set(receipt, rec);
    }
    return { kind: 'present', rec, tip: Math.max(tip, rec.blockHeight) };
  }

  return {
    async check(q) {
      const bad = checkQuery(q, config);
      if (bad) return bad;
      try {
        const r = await withTimeout(locate(q.expectedReceipt), timeoutMs);
        if (r.kind === 'no_contract') return { status: 'unavailable', reason: 'contract_not_found' };
        if (r.kind === 'absent') return { status: 'pending' };
        if (r.rec.channel !== CHANNEL_CODE[q.channel]) return { status: 'pending' };
        if (r.tip - r.rec.blockHeight + 1 < minConfirmations) return { status: 'pending' };
        return { status: 'finalized', txId: r.rec.txId, blockHeight: r.rec.blockHeight };
      } catch (e) {
        const reason = e instanceof SourceError ? e.reason : 'indexer_error';
        log(`[receipt-reader] unavailable (${reason}): ${e?.message ?? e}`);
        return { status: 'unavailable', reason };
      }
    },
  };
}
