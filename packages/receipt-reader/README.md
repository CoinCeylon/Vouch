# @vouch/receipt-reader

**Owner: Engineer B**

A server-side reader that A's SSO backend calls. It checks whether an expected receipt with the right channel is on the pinned contract and network, and returns `pending`, `finalized` or `unavailable`. Only `finalized` may release a claim.

- Interface: SHARED.md §3c (DRAFT)
- Provides `fake/`: a scriptable fake reader for A's claim-gate tests.
