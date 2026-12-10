# Current state

Each engineer edits only their own section.

## B (Nisith)

- **Date:** 2026-12-10
- **Stage:** **P2 done except S4** (see `docs/specs - Engineer B/P2-T01.md`). S7 passed on Preprod 2026-12-10: the wallet ran handoff, OTP, receipt registration and the claim end to end through Lace (tx `00556636…5baee`, block 3786087, 70.5 s) against fake A and the S7b contract. Three wallet bugs fixed on the way (P2-T01 "Bugs found"). Then a second Preprod run through A's own fake handoff (a/contact-verification 4f34c30) passed: tx `00994a37…f55e916`, block 3786209, 62.6 s. The wallet now uses A's issuer request and response shapes (#31).
  - `@vouch/credential`: codec, `signCredential` (bigint issuer key), TEST-ONLY keys and vector in `fixtures/`, 6 tests pass. #30 decided (wire R/s = runtime announcement/response).
  - `@vouch/receipt-reader`: query checks, `releasesClaim`, scriptable `fake/`, 5 tests pass.
  - `@vouch/wallet`: Vite app plus DEV fake A on :5175, 6 flow tests pass. Browser walk-through reached the prove screen, the chain module loads, and the untrusted-`sso` error screen works.
  - `contracts/`: new `npm run sync:credential` copies the compiled vouch-claim module into the credential package (managed/ is gitignored).
- **P1 (done 2026-12-10):** GO. Deployed P1 contract used by the wallet's default config: `6b9438404b113615f5a259b8887983e68b5db0d7082f16045765858fc9fbb1ac` (S7b, TEST-ONLY keys pinned). Claim about 71 s, proving about 33 s. Details in P1-T01.md and open questions #16 to #26.
- **Next:**
  1. P2 S4 with A: hand over the credential package, fixtures and fake reader; get A's fake handoff (#32), the issuer shapes (#31) and workspace registration (#34).
  2. Pick the wallet origin (#27).
  3. Still pending from before: commit SHARED.md and tell A; open the PR for `b/p1-midnight-go-no-go`; rotate the Blockfrost key (#19).
  4. Then P3.
- **Open:** #27, #29, #31 to #34.

## A (friend)

_Placeholder: A fills this in (date, stage, what is done, what is next)._
