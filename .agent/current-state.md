# Current state

Each engineer edits only their own section.

## B (Nisith)

- **Date:** 2026-12-09
- **Stage:** P0 setup in progress. Still no code or package.json. Specs folder renamed to `docs/specs - Engineer B/` (CLAUDE.md and SHARED.md §1 updated; A must be told).
- **P0 done:** S1 (Apple M1, macOS 15.3.1), S2 (Node v22.23.5 via fnm), S3 (Docker Desktop 4.69.0, hello-world runs, arm64), S4 (compact 0.5.3, compiler 0.37.0), S5 (Lace wallet, Midnight on Preprod, shielded/unshielded/DUST addresses shown), S6 (5,000 tNIGHT, DUST registered, 6 / 25,000 tDUST and refilling over about 7 days), S7 (proof server 9.0.2 on 127.0.0.1:6300, arm64 native, /version and /ready OK).
- **P0 S8 done except telling A:** B's rows in SHARED.md §2 filled (Node 22.23.5, compiler 0.37.0, proof server 9.0.2, Lace 2.5.2). B must message A.
- **Pinned candidates (from the Midnight support matrix, not yet in SHARED.md):** compiler 0.37.0, compact-runtime 0.22.0, Midnight.js 6.0.0, Wallet SDK 2.0.1, proof server 9.0.2. Preprod runs ledger 9.
- **Interfaces:** all DRAFT (see the SHARED.md status board).
- **Next:** S8 (write real versions into SHARED.md §2, tell A). Lace's Midnight settings use Custom proof server http://localhost:6300 (confirmed from a screenshot, 2026-12-09). After P0, Phase 1 vertical slice. Pin the Midnight toolchain, compile a holder-bound receipt contract, deploy it to Preprod, prove, read the receipt. Verify the signing-message encoding and Jubjub Schnorr verification in Compact.

## A (friend)

_Placeholder: A fills this in (date, stage, what is done, what is next)._
