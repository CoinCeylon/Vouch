# @vouch/receipt-reader

**Owner: Engineer B** · Interface: SHARED.md §3c (DRAFT)

A server-side reader that A's SSO backend calls. It checks whether an expected receipt with the right channel is on the pinned contract and network, and returns `pending`, `finalized` or `unavailable`. **Only `finalized` may release a claim.**

## Real reader (Preprod, server-side only)

```js
import { createPreprodReader } from '@vouch/receipt-reader/preprod';
import { releasesClaim } from '@vouch/receipt-reader';

const reader = createPreprodReader({
  contractAddress: CONTRACT,                                  // the pinned claim contract
  blockfrostProjectId: process.env.BLOCKFROST_PROJECT_ID,     // secret, never in a file or a log
  minConfirmations: 0,                                        // extra depth on top of the indexer (#36)
  timeoutMs: 20_000,
});
const r = await reader.check({ expectedReceipt, channel: 'email', network: 'preprod', contractAddress: CONTRACT });
if (releasesClaim(r)) { /* r.txId, r.blockHeight */ }
```

How it decides:
1. It reads the contract's public `receipts` map at the latest indexed block. If the receipt is absent, or present with another channel, the result is `pending`.
2. If it's present with the right channel, it binary-searches the first block that has it and reads that block's contract transaction (txId correlated like Midnight.js does). The result is `finalized` with that txId and block.
3. A found receipt is cached. Any indexer or network failure, or a timeout, is `unavailable`, never `finalized`.

Live check against Preprod (read-only): `read -s BLOCKFROST_PROJECT_ID && export BLOCKFROST_PROJECT_ID && npm run check-live`.

## Fake for A's claim-gate tests (`fake/`)

```js
import { createFakeReader } from '@vouch/receipt-reader/fake';
import { releasesClaim } from '@vouch/receipt-reader';

const reader = createFakeReader({ contractAddress: CONTRACT });   // network defaults to 'preprod'
reader.script(receipt, [{ status: 'pending' }, { status: 'finalized', txId: 't1', blockHeight: 10 }]);
reader.finalize(otherReceipt, { channel: 'email' });              // a query with channel 'sms' gets 'pending'
reader.setUnavailable('indexer_error');                           // every check -> unavailable (null to clear)
const r = await reader.check({ expectedReceipt: receipt, channel: 'email', network: 'preprod', contractAddress: CONTRACT });
if (releasesClaim(r)) { /* only an exact finalized result passes */ }
```

- Each `check` returns the next scripted result, and the last one repeats. Unscripted receipts are `pending`.
- A wrong `network` gives `unavailable/wrong_network`. A wrong `contractAddress` gives `unavailable/contract_not_found`.
- A malformed query throws `ReceiptQueryError`.
- `reader.calls` records every query.
