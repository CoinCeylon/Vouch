# Vouch phases (Engineer B)

> **WORKING RULE for every step:** do ONE step at a time. After each step, stop and tell B:
> 1. what changed,
> 2. what B should run themselves,
> 3. what B should expect to see,
> 4. 2 explain-back questions.
>
> Wait for B's answers before the next step.
>
> **TIME-BOX:** if a step takes more than 45 minutes, stop and ask B before going on.

Network: Midnight **Preprod** only. Out of scope: **SMS** (proposal: email only; the `sms` channel value stays in the format). See `.agent/open-questions.md` #5.

## Phase table

| Phase | Dates | Mode | Exit condition | Status |
| --- | --- | --- | --- | --- |
| P0 Setup | Dec 8 | Together for SHARED.md, then solo | Toolchain installed, proof server answers, funded Preprod wallet with DUST, real versions in SHARED.md pinned table and A told | Done (2026-12-09) |
| P1 Go/no-go on Midnight | Dec 8 to 9 | Parallel with A (A does passkey login) | Contract with Schnorr check, receipt and nullifier runs on Preprod, replay rejected, numbers and problems written to open-questions | Not started |
| Sync 1 | End of Dec 9 | Together with A | Go or no-go decided; credential v1 and receipt shape locked; use case decided | Not started |
| P2 Build on fixtures | Dec 10 to 11 | Parallel with A | Codec, signing helper, fixtures, fake reader shipped to A; wallet works end to end against A's fake handoff and a fake issuer | Done 2026-12-10 ([P2-T01.md](P2-T01.md)) |
| P3 Integrate email | Dec 11 to 12 | Together with A | First end-to-end run (real handoff, real issuer, real receipt reader on Preprod) works | Not started |
| P4 Use case and hardening | Dec 12 to 13 | Parallel with A | Domain claim and uniqueness decision in; replay, expiry, wrong-channel tests pass; failures and timeouts handled | Not started |
| P5 Demo and submit | Dec 13 to 14 noon (Sri Lanka time) | Together with A | Submitted before noon | Not started |
| P6 Production shaped demo in Docker | From Dec 11 | B builds all code; A builds the site in `apps/<site>` | `npm run stack:up` runs the demo with no wallet extension; `stack:check` passes | S0 to S5, S7, S8, S10, S11 done; hosted claim passes on Preprod (smoke `--full`, email and phone in Chrome, 2026-12-12); left: S6 live checks, S9 restyle, S12 rehearsal ([P6-T01](P6-T01/index.md)) |

## Remaining work (as of 2026-12-09)

**31 steps left** (P0 is done, 8 of 8). At the 45-minute stop-and-ask limit per step, the ceiling is about 23 hours. That is an upper bound, not an estimate.

| Phase | Steps left | Unblocks for A | Risk | MVP-critical? |
| --- | --- | --- | --- | --- |
| P1 Go/no-go | 11 | Tells A whether the credential and receipt design holds | **High**: S6a to S6c (Schnorr check on chain) | Yes (S1 to S7b) |
| P2 Fixtures and wallet | 8 | S1 to S3: codec, signing helper, fixtures and fake reader (A's issuer and claim gate wait on these) | Medium | Yes (S1 to S3, S5 to S8; S4 is the handoff call with A) |
| P3 Integrate email | 4 | First end-to-end run | Medium | Yes |
| P4 Hardening | 4 | Replay, expiry and wrong-channel tests, failure handling | Low | No (polish; S3 tests are worth keeping) |
| P5 Demo and submit | 4 | Submission | Low | Submit step is required; the rest is polish |

**Order change:** do P2 S1 to S3 right after P1 S6a, before the rest of P1, because A's issuer is waiting on `signCredential`, fixtures and the fake reader.

**Task files:** only P0 and P1 have detailed task files. P2 to P5 are written with `/architect` at the start of each phase, after the P1 go/no-go, so they do not describe a design that may change.

## P0 Setup (Dec 8)

Detail: [P0-T01.md](P0-T01.md)

1. [x] S1 Check Mac chip and macOS version
2. [x] S2 Install or verify Node 22 or newer
3. [x] S3 Install Docker Desktop, check it runs (Apple Silicon workaround if needed)
4. [x] S4 Install the Compact compiler, check its version
5. [x] S5 Install a Midnight wallet (Lace or 1AM) and create a Preprod wallet; the seed phrase never goes in the repo
6. [x] S6 Get Preprod test funds and generate DUST
7. [x] S7 Start the proof server and check it answers locally
8. [x] S8 Write the real versions into the SHARED.md pinned table and tell A

## P1 Go/no-go on Midnight (Dec 8 to 9)

Detail: [P1-T01.md](P1-T01.md)

1. [x] S1 Write the smallest Compact contract (one circuit, one witness, one assert) and understand every line
2. [x] S2 Compile it and read what was generated
3. [x] S3 Write a small script that deploys it to Preprod; note the address
4. [x] S4 Call the circuit once; record proving time, finalization time, fee
5. [x] S5 Look at what is public on chain and confirm the secret is not
6. [x] S6a Find Compact's curve and hash primitives; make a labelled throwaway issuer keypair and a signed test message (risk step)
7. [x] S6b Add the pinned issuer key and the Jubjub Schnorr check to the contract; compile (risk step)
8. [x] S6c Call it on Preprod with a valid and a tampered message; record numbers; decide works or blocked (risk step)
9. [x] S7a Add holderCommitment, channel and expiry checks, and publish the receipt; call the happy path
10. [x] S7b Add the nullifier; check a replay is rejected; recheck nothing private is public
11. [x] S8 Write the go/no-go numbers and problems into open-questions

**Sync 1 (end of Dec 9, together):** go or no-go; lock credential v1 and receipt shape; decide the use case.

## P2 Build on fixtures (Dec 10 to 11)

Detail: [P2-T01.md](P2-T01.md)

1. [x] S1 Credential codec (encode, decode, versioned)
2. [x] S2 Signing helper, test vector and fixture credential
3. [x] S3 Fake receipt reader
4. [x] S4 Handoff call with A: give signing helper and fixtures, get fake handoff (2026-12-10, A's answers in open questions #27, #28, #31, #34)
5. [x] S5 Wallet: read handoff, create secret, derive values
6. [x] S6 (against B's dev fake issuer) Wallet: OTP entry against a fake issuer
7. [x] S7 Wallet: proving and registering the receipt (Preprod, 2026-12-10: tx 00556636…5baee, block 3786087, 70.5 s)
8. [x] S8 Wallet: status screens and error cases

## P3 Integrate email (Dec 11 to 12)

1. [x] S1 Real handoff plus real issuer (2026-12-11: P3 contract `cd5e464f…d7e2` with A's keys, [P3-T01.md](P3-T01.md))
2. [x] S2 Real receipt reader against Preprod (2026-12-10, [P3-T01.md](P3-T01.md))
3. [x] S3 First end-to-end run with A (2026-12-11: `verified_email_control: true` on Preprod, [P3-T01.md](P3-T01.md))
4. [ ] S4 Fix what breaks (code built 2026-12-11, real hosted claim passed 2026-12-12)

## P4 Use case and hardening (Dec 12 to 13)

1. [x] S1 Domain claim in the credential: dropped for the MVP (2026-12-11, #40)
2. [x] S2 Per-person tag decision and implementation (2026-12-11: tests pass with a throwaway database)
3. [x] S3 Replay, expiry and wrong-channel tests (2026-12-10, [P4-T01.md](P4-T01.md))
4. [x] S4 Failure handling and timeouts (2026-12-10, [P4-T01.md](P4-T01.md), Preprod run passed)

## P5 Demo and submit (Dec 13 to 14 noon Sri Lanka time)

1. [x] S1 Demo script and rehearsal (draft 2026-12-10 in [P5-T01.md](P5-T01.md); A to confirm, rehearsal to do) (2026-12-11: tests pass)
2. [x] S2 Wallet setup notes and a backup screen recording (notes done 2026-12-10: `packages/wallet/SETUP.md`; recording to do) (2026-12-11: tests pass with a throwaway database)
3. [ ] S3 README and licence check (B's READMEs and licence scan done 2026-12-10, [P5-T01.md](P5-T01.md); root README with A) (code built 2026-12-11, unit tests pass; Preprod hosted claim passed 2026-12-12)
4. [ ] S4 Submit before noon (code built 2026-12-11, hosted claim passed on Preprod 2026-12-12; submit still to do)

## P6 Production shaped demo in Docker (from Dec 11)

Spec: [P6-T01/index.md](P6-T01/index.md). Tracer Bullet order: S0 proves the headless chain path first (if it fails, drop S3, S4 and S6 and keep Lace), S1 to S4 give one hosted claim end to end, S5 moves it into Docker, the rest thicken it. Lace and the P3 launchers keep working throughout.

0. [x] S0 Relay spike (PASSED 2026-12-12, see 02-relay.md S0 results): sponsor wallet (account #0 of B's existing testnet Lace wallet, DUST already registered) restored in Node, synced, one claim finalized on Preprod, times and fee recorded ([02-relay.md](P6-T01/02-relay.md) S0)
1. [x] S1 SSO runs alone at `http://sso.localhost:3000` (listen host, rename, split launcher) ([01-sso.md](P6-T01/01-sso.md) A, F) (2026-12-11: tests pass)
2. [x] S2 SSO internal receipt status API and the #43 grace window ([01-sso.md](P6-T01/01-sso.md) B, C) (2026-12-11: tests pass with a throwaway database)
3. [x] S3 Relay thin claim on Preprod: sponsor wallet, `/health`, claim and poll, SSO check ([02-relay.md](P6-T01/02-relay.md) A to C) (code built 2026-12-11, unit tests pass; 2026-12-12: real hosted claims finalized on Preprod through the relay, see S0 results and the smoke run)
4. [x] S4 Wallet hosted mode, thin: a browser claim with no Lace ([03-wallet.md](P6-T01/03-wallet.md) A) (code built 2026-12-11, 2026-12-12: `stack:smoke -- --full` passed on Preprod, tx 00ff6714…dabd4b1e block 3807479, 33.0 s; also by hand in Chrome, email (29.6 s) and phone (37.4 s))
5. [x] S5 Containers: Dockerfiles, `compose.yaml`, networks, secrets, `stack:*` scripts ([05-stack.md](P6-T01/05-stack.md)) (2026-12-11: stack runs and `stack:check` passes with throwaway values; 2026-12-12 again with real secrets and the sponsor snapshot, all checks pass)
6. [ ] S6 Relay hardening: queue, rate limits, DUST floor, error codes, no secrets kept ([02-relay.md](P6-T01/02-relay.md) D, E) (code built 2026-12-11, unit tests pass; S0 numbers measured 2026-12-12, defaults hold; queue, rate limits and the low DUST screen not yet tried live)
7. [x] S7 Issuer container polish: inbox list page, inbox link, phone input ([04-issuer.md](P6-T01/04-issuer.md)) (2026-12-11: tests pass)
8. [x] S8 SSO auto finish and consent copy ([01-sso.md](P6-T01/01-sso.md) D, E) (2026-12-11: tests pass)
9. [ ] S9 Wallet one page UI and relay down message, needs the Canva link ([03-wallet.md](P6-T01/03-wallet.md) B, C) (one page UI built 2026-12-11 without the Canva design; restyle once the link arrives (#47); relay down screen checked 2026-12-12: with the relay container stopped, `stack:smoke` reaches the Prove step, the wallet shows the relay message and the in page switch to Lace keeps the request; the relay came back ready in about 15 s)
10. [x] S10 Site client registration script ([01-sso.md](P6-T01/01-sso.md) G) (2026-12-11: `register-client.mjs`)
11. [x] S11 Separation evidence: masked logs, `stack:check`, `docs/separation.md`, README diagram ([06-evidence.md](P6-T01/06-evidence.md)) (2026-12-11: `docs/separation.md`, README diagram, `stack:check` and `stack:smoke`)
12. [ ] S12 Full rehearsal on the demo laptop in Chrome, including the Lace fallback with your own proof server, then update the P5 pre flight table
