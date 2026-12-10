# @vouch/receipt-reader

**Owner: Engineer B** · Interface: SHARED.md §3c (DRAFT)

A server-side reader that A's SSO backend calls. It checks whether an expected receipt with the right channel is on the pinned contract and network, and returns `pending`, `finalized` or `unavailable`. **Only `finalized` may release a claim.** The real Preprod reader is P3 S2.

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
