// Scriptable fake ReceiptReader for A's SSO claim-gate tests (SHARED.md §4). No network.
//
//   const reader = createFakeReader({ contractAddress: 'ab..' });
//   reader.script(receipt, [{ status: 'pending' }, { status: 'finalized', txId: 't1', blockHeight: 10 }]);
//   await reader.check({ expectedReceipt: receipt, channel: 'email', network: 'preprod', contractAddress: 'ab..' });
//
// Each check() for a receipt returns the next scripted result; the last one repeats. Unscripted receipts are `pending`.
// A script entry may pin a channel: { status: 'finalized', ..., channel: 'email' }. A query with a different channel
// then gets `pending`, as SHARED.md §3c requires (a receipt recorded for another channel is never finalized).
import { checkQuery } from '../src/index.js';

export const FAKE_CONTRACT_ADDRESS = '00'.repeat(32);

export function createFakeReader({ network = 'preprod', contractAddress = FAKE_CONTRACT_ADDRESS, delayMs = 0 } = {}) {
  const scripts = new Map();
  const calls = [];
  let down = null; // when set, every check returns { status: 'unavailable', reason: down }
  return {
    script(expectedReceipt, results) { scripts.set(expectedReceipt, { results: [...results], i: 0 }); return this; },
    finalize(expectedReceipt, { channel, txId = `fake-tx-${expectedReceipt.slice(0, 8)}`, blockHeight = 1 } = {}) {
      return this.script(expectedReceipt, [{ status: 'finalized', txId, blockHeight, channel }]);
    },
    setUnavailable(reason) { down = reason ?? null; return this; },
    get calls() { return [...calls]; },
    async check(q) {
      calls.push(q);
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      const bad = checkQuery(q, { network, contractAddress });
      if (bad) return bad;
      if (down) return { status: 'unavailable', reason: down };
      const s = scripts.get(q.expectedReceipt);
      if (!s) return { status: 'pending' };
      const r = s.results[Math.min(s.i++, s.results.length - 1)];
      if (r.status === 'finalized' && r.channel && r.channel !== q.channel) return { status: 'pending' };
      const { channel, ...out } = r;
      return out;
    },
  };
}
