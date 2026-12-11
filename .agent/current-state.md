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
- **P3 S2 done (2026-12-10):** real receipt reader. Live Preprod check ALL OK: 3 receipts finalized with the wallet's exact txIds and blocks, wrong channel `pending`, wrong network or contract `unavailable` (P3-T01.md). P3 S1 waits on A (real signer, keys, real handoff). Branch for P3: `b/p3-integrate-email`.
- **P4 S3 done (2026-12-10):** 11 local claim-circuit rule tests (replay, expiry, deadline, wrong channel, tampering, wrong issuer, wrong wallet, privacy) in `packages/credential/test/claim-circuit.test.js`; credential suite 18 of 18 (P4-T01.md). P4 S2: no per-person tag (#3). P4 S1 domain claim: ask A before the P3 S1 redeploy.
- **P4 S4 done (2026-12-10):** wallet failure handling: 15 s request timeout, Lace decline retryable, final contract rejections with plain messages, chain check after a failed submit (#33), time warning. Wallet suite 9 of 9. Also #37 fixed in the reader (17 of 17), #36 decided (indexer is finalized-only), #16 updated, #38 A's claim gate is compatible. Preprod: `check-live` ALL OK; wallet run with a Lace decline then retry, Done tx `0052bbbb…adeb5b`, block 3789197, 73.3 s. Branch `b/p4-hardening`.
- **P5 S2 notes done:** `packages/wallet/SETUP.md` (Lace, faucet, DUST, proof server, Blockfrost id, error table). Screen recording to do.
- **P5 S1 draft and S3 (B part) done (2026-12-10):** demo script draft with pre-flight, talk track and fallbacks; B READMEs updated; licence scan (#39 GPL via a Midnight dependency, low). See P5-T01.md.
- **P3 S1 in progress (2026-12-11):** A delivered (real signer, public keys, real handoff, `a/p2-handover` @ 54515e5). Domain claim dropped (#40). Built: P3 deployment file with A's public keys, Lace-page real-key deploy, wallet `VITE_PROFILE=p3`. P3 contract deployed `cd5e464f…d7e2` (block 3796256), keys verified on chain. Next: run A's SSO and issuer on B's laptop (#42) and do P3 S3. A created `dev`; PRs go there.
- **P3 S3 PASSED (2026-12-11): MVP works end to end on Preprod.** Demo app → passkey → wallet → A's issuer → proof on the P3 contract → reader → `verified_email_control: true`. First run denied because Check came after the deadline (#43).
- **Merged into `dev` (2026-12-11):** PR #1 `a/p2-handover`, PR #2 `b/p3-real-keys`, PR #3 `b/dev-cleanup` (per-package lockfiles removed; root `npm ci` works, one compact-runtime copy; credential 19, receipt-reader 17, wallet 9, A's fake-handoff 4 pass). `dev` = everything from A and B. `a/sso-tutorial` not merged yet (A's call). `main` unchanged.
- **Next (in order):** 1) rerun the end-to-end flow from a single `dev` checkout; 2) `dev` → `main` and tag `submission`; 3) #43 (A: claim check after deadline); 4) P5: rehearse script, backup recording, root README, submit before noon Dec 14 (Sri Lanka time).
- **Old next list (superseded):**
  1. Open the P1 PR and merge it first (#15, #35).
  2. When A pushes `a/p2-handover`, review A's SHARED §3b edit (d2c53ae) and the workspace changes.
  3. After A's root lockfile is on `main`, delete the per-package lockfiles in credential and wallet.
  4. P3: A sends the real issuer public key(s); B redeploys the claim contract with them pinned and builds the real receipt reader (P3 S2).
- **Open:** #28b, #29, #35, #39, #43.

## A (friend)

- **Date:** 2026-12-10
- **Stage:** Local passkey SSO setup verified. The PostgreSQL-backed provider runs with the TypeScript SDK demo and a second app that speaks standard OIDC.
- **Toolchain verified:** Node 22.24.0 LTS, npm 12.2.0 workspaces, PostgreSQL 17.11, and Chromium 156 with a virtual authenticator. The application dependency versions are recorded in SHARED.md §2.
- **Checks passed:** SDK build, passkey enrollment and sign-in, SSO across both apps with distinct pairwise IDs, forced reauthentication, provider logout, and session, credential, and pairwise ID persistence across a provider restart.
- **Wallet fixture:** The local fake handoff serves the draft request and accepts a single receipt registration. Fixture tests and the documented command-line walkthrough passed. The fixture README explains the current sign-in flow, the fixture, and the planned Preprod integration.
- **Contact pilot:** Implemented authenticated email and SMS handoffs, the OTP issuer, per-login OIDC claims, and SDK/direct demos. The local launcher uses a loopback inbox, stub wallet, fixture signer, and simulated Preprod receipt reader. Browser verification covers both channels, and PostgreSQL tests cover expiry, throttling, and replay.
- **Next:** Share the handoff status semantics with B, agree the draft interfaces, then replace the demo signer, wallet, and receipt reader with B’s components.
