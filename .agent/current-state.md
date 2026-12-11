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
- **P2 done (2026-12-10).** S4 closed with A's answers: fixtures pass on A's side, issuer shapes final (#31), wallet origin `http://localhost:5173` (#27), packages registered in A's workspace on `a/p2-handover` (#34). Branches: `b/p1-midnight-go-no-go` @ 8b58518 (P1 + SHARED), `b/p2-fixtures-wallet` @ 6baaf9d (P2, built on P1).
- **Next:**
  1. Open the P1 PR and merge it first (#15, #35).
  2. When A pushes `a/p2-handover`, review A's SHARED §3b edit (d2c53ae) and the workspace changes.
  3. After A's root lockfile is on `main`, delete the per-package lockfiles in credential and wallet.
  4. P3: A sends the real issuer public key(s); B redeploys the claim contract with them pinned and builds the real receipt reader (P3 S2).
  5. Rotate the Blockfrost key (#19).
- **Open:** #28b, #29, #33, #35.

## A (friend)

- **Date:** 2026-12-10
- **Stage:** Local passkey SSO setup verified. The PostgreSQL-backed provider runs with the TypeScript SDK demo and a second app that speaks standard OIDC.
- **Toolchain verified:** Node 22.24.0 LTS, npm 12.2.0 workspaces, PostgreSQL 17.11, and Chromium 156 with a virtual authenticator. The application dependency versions are recorded in SHARED.md §2.
- **Checks passed:** SDK build, passkey enrollment and sign-in, SSO across both apps with distinct pairwise IDs, forced reauthentication, provider logout, and session, credential, and pairwise ID persistence across a provider restart.
- **Wallet fixture:** The local fake handoff serves the draft request and accepts a single receipt registration. Fixture tests and the documented command-line walkthrough passed. The fixture README explains the current sign-in flow, the fixture, and the planned Preprod integration.
- **Contact pilot:** Implemented authenticated email and SMS handoffs, the OTP issuer, per-login OIDC claims, and SDK/direct demos. The local launcher uses a loopback inbox, stub wallet, fixture signer, and simulated Preprod receipt reader. Browser verification covers both channels, and PostgreSQL tests cover expiry, throttling, and replay.
- **Next:** Share the handoff status semantics with B, agree the draft interfaces, then replace the demo signer, wallet, and receipt reader with B’s components.
