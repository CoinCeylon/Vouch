# P6 child: Relay (hosted prover and fee sponsor)

Part of [P6-T01](index.md). New workspace package `packages/relay/` (`@vouch/relay`), registered in the root `package.json`. API shapes are fixed in the index; this file says how to build the inside.

## S0 Spike first (gates the whole relay)

The headless Node path is **not proven** for a claim. P1 ([P1-T01.md](../P1-T01.md) S3) deployed through Lace, the script wallet's DUST registration failed with `ProtocolVersionMismatchError`, and a fresh SDK wallet's first sync ran over 30 minutes without finishing. `call.mjs` was never recorded finalizing a transaction.

Before S1, a throwaway script in `packages/relay/spike/` must, on Preprod:

1. Restore the sponsor wallet (below) with `WalletFacade` and sync it. Record the time from zero and from a saved snapshot.
2. Confirm the wallet sees its DUST (registered in Lace, see below).
3. Finalize one `vouch-claim` claim against the P3 contract using a real credential from the local P3 issuer, through the local proof server.
4. Record: sync times, proof time, total claim time (sets `RELAY_CLAIM_SECONDS`) and the fee (sets `RELAY_MIN_DUST`). Write the numbers into this file.

**S0 results (2026-12-12, Preprod, Mac, darwin arm64): PASSED.** Script `packages/relay/spike/s0.mjs` (`npm run relay:spike`). The sponsor wallet is account #0 of B's Lace wallet; the relay's unshielded address matched Lace's Receive screen.

| Measure | Result |
| --- | --- |
| Sync from zero (first time only) | 21,736 s (6 h 2 min): shielded and unshielded fast, DUST about 2.3 million events at about 100 events/s, with a CloseEvent reconnect (90 to 120 s stall) every few minutes. Longer than the one hour in the S0 fail rule below; see open question #52 |
| Sync from saved snapshot | 6 to 11 s (3 runs) |
| Proof (local proof server) | 15.0, 10.9, 9.5 s |
| Claim total | 40.3, 37.1, 32.7 s (3 runs) |
| Fee (`calculateTransactionFee` of the balanced tx) | 312,520,449,931,081 DUST raw, about 0.31 tDUST (1 tDUST = 10^15 raw) |
| Receipts on chain | YES for all 3 (e.g. tx 0003c0c6…f5b22c, block 3807380) |

The fee is the fee the transaction requires; the wallet may spend slightly more because of `feeBlocksMargin: 5`. Before minus after DUST cannot measure it, because the account refills about 8×10^13 raw per second (about 3×10^15 over a claim). Lace shows DUST registered and refilling toward 50,000 tDUST.

**Numbers to use:** `RELAY_CLAIM_SECONDS=60` stays (largest run 41 s, margin for a cold proof server). `RELAY_FEE_ESTIMATE` default 420,000,000,000,000 (0.42 tDUST) is above the measured 0.31, so it stays. `RELAY_MIN_DUST` default 2,100,000,000,000,000 (2.1 tDUST) is above fee x 5 = 1,562,602,249,655,405 (1.56 tDUST), so it stays. Defaults in `config.js` and `compose.yaml` are unchanged; lower them only if the margin is wanted.

**If S0 fails** (sync does not finish within an hour, or DUST is never seen, or the claim cannot be balanced): stop P6 relay work, record why in `.agent/open-questions.md`, and fall back to **Lace only plus the containers** (every child except this one still applies; the wallet stays in Lace mode).

## A. Sponsor wallet and chain (S3)

- **Account #0 of B's existing testnet Lace wallet** (decided 2026-12-11, #51). It already has DUST registered and paid the P1 and P3 claims. A new Lace account #1 could not generate tDUST (`ProtocolVersionMismatchError`, #22), and the relay derives keys with `WalletSeeds.fromMasterSeed`, which as far as we know gives account #0, so a #1 account would not match anyway. The wallet is used for nothing else and holds only testnet funds. The recovery phrase is typed with `read -s VOUCH_SPONSOR_SEED` and reaches the container only as the Compose secret `sponsor_seed`. S0 confirms the relay sees the same address and DUST as Lace. **Rule:** do not spend from Lace while a hosted claim is running, because both spend from the same wallet and one transaction can fail. The Lace fallback is only used when the relay is down, so this does not clash in the demo.
- **Do not import `contracts/scripts/lib.mjs`.** It imports `managed/minimal`, calls `process.exit` and sets a SIGINT handler at load time, and `wallet-state.mjs` has a fixed directory and the name `vouch-p1`. Instead copy the wiring into `packages/relay/src/chain.js`, with:
  - the managed directory `ZK_DIR` (container: `/app/zk/vouch-claim`, copied from `contracts/managed/vouch-claim`)
  - the compiled contract `CompiledContract.make('vouch-claim', Contract)` from `@vouch/credential/generated/vouch-claim.js`, with the same `walletSecret` witness as `packages/wallet/src/chain.js`
  - `PROOF_SERVER_URL` (container: `http://proof-server:6300`)
  - the network fixed to Preprod; anything else refuses to start
  - the snapshot directory as a parameter (`RELAY_STATE_DIR`, container: `/data` on the volume `relay-wallet-state`), encrypted with the password from `sponsor_state_password`
- **Versions:** pin exactly the versions the wallet and contracts already use (Midnight.js 6.0.0, wallet-sdk 2.0.1, compact-runtime 0.22.0). After install, `npm ls @midnight-ntwrk/compact-runtime` must show a single copy, or `decodeClaimState` and the generated contract break.
- The contract address and pinned keys come from `@vouch/credential/deployments/preprod-p3.json` (`contractAddress`, `issuerPublicKeys`). The relay only ever calls `claim` on that address.
- **DUST balance is live:** subscribe to `wallet.state()` and keep the latest DUST balance. Do not read it from a one time snapshot.

## B. Claim job (S3)

For each job, in order:

1. **Already on chain?** Run `findReceipt` (same logic as the wallet's). If the receipt with this channel is already there, report `finalized` (with the `txId` and `blockHeight` if the indexer gives them, else without) and spend nothing.
2. Make a private state id `relay-${claimId}` in an `InMemoryPrivateStateProvider` (`packages/relay/src/private-state.js`, ours, about 40 lines). It implements the full Midnight.js 6 `PrivateStateProvider` interface, scoped per contract like the level provider (`forContract(address)` with `get`, `set`, `remove`, `clear`, and the signing key methods `getSigningKey`, `setSigningKey`, `removeSigningKey`, `clearSigningKeys`), kept in a `Map`, never on disk. Store `{ walletSecret: hexToBytes(walletSecret) }` (bytes, as the witness needs).
3. `findDeployedContract`, then `callTx.claim(...)` with `toClaimArgs(credential)`, `channelToCode(handoff.channel)`, `BigInt(handoff.deadline)`, `hexToBytes(handoff.nonce)`. Same argument order as `submitClaim` in the wallet.
4. State `proving` before the call, `submitting` when `proveTx` returns (a Proxy on the proof provider, as in `call.mjs`), `finalized` with `txId` and `blockHeight` when `callTx` resolves.
5. On error, map with the table below. For `already_claimed`, `network` and `claim_failed`, run `findReceipt` once (#33): if the receipt is on chain, report `finalized` instead.
6. Always, in `finally`: remove the private state, drop `walletSecret` and `credential` from the job object, save wallet progress.
7. **Before the next job starts:** wait until the wallet state shows this job's transaction (or 60 seconds, then mark the relay `syncing` until it does). This stops the next claim from trying to spend the same DUST.

### Error mapping

| What happened | Relay `code` | Wallet message key |
| --- | --- | --- |
| Time rule fails when the job starts (before submit) | `too_late` | `too_late` |
| Contract assert `deadline passed` | `claim_deadline` | `claim_deadline` |
| Contract assert `credential already used` (then `findReceipt`) | `already_claimed` | `already_used` |
| Any other contract assert | `claim_rejected` | `claim_rejected` |
| Sponsor DUST below the fee, before or during balancing | `no_dust` | `relay_no_dust` (new) |
| Message matches the receipt reader's `NETWORKY` pattern (`/fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|socket|network/i`) | `network` | `network` |
| Anything else | `claim_failed` | `claim_failed` |

The relay error codes before a job exists map as: `bad_request` → `bad_credential`, `receipt_not_live` → `receipt_rejected`, `credential_invalid` → `bad_credential`, `too_late` → `too_late`, `rate_limited` → `relay_rate_limited` (new), `not_ready` → `relay_not_ready` (new).

## C. Guards before a job is accepted (S3, rate limit at S6)

In this order, stopping at the first failure (codes in the index):

1. Relay `status` is `ready`, else `503`.
2. Rate limit (S6): checked here, before any work. Only **accepted** claims (`202`) count toward the limits; refused requests do not. Else `429`.
3. Body shape: hex fields have the right length, `channel` is `email` or `sms`, numbers are safe integers, and the credential passes `validateCredential` from `@vouch/credential` (the wire shape the issuer returns: `version`, `channel`, `serial`, `holderCommitment`, `expiresAt`, `issuerPublicKey`, `signature: { R, s }`). Else `400`.
4. `receiptOf(walletSecret, nonce)` equals `expectedReceipt`, else `403`. (From here on, the caller is proven to know the secret.)
5. **Duplicate:** if a job for this `expectedReceipt` is queued, running or finalized, answer `409 { "error": "duplicate", "claimId" }` with the existing id (safe after guard 4). A failed job is not a duplicate: it is replaced by the new one.
6. SSO internal status for `expectedReceipt` is `pending` with the same `channel`, `deadline` and `nonce`, else `403`. SSO unreachable: `503`.
7. `checkCredential(credential, { handoff, holderCommitment: holderCommitmentOf(walletSecret), pinnedKeys })` passes, else `422`. `checkCredential` moves from `packages/wallet/src/flow.js` into `@vouch/credential` (S3) and throws a plain error with a code; the wallet wraps it in `WalletError`. `pinnedKeys` is `preprod-p3.json` `issuerPublicKeys`.
8. Time rule, else `410`: required seconds = `MIN_SECONDS_TO_CLAIM` + `wait`, where `wait` = (estimated seconds left of the running job, or 0) + (jobs already queued × `RELAY_CLAIM_SECONDS`). `MIN_SECONDS_TO_CLAIM` (75) already covers this job's own claim time, so it is not counted twice. `MIN_SECONDS_TO_CLAIM` and `assertTimeToClaim` move into `@vouch/credential` with `checkCredential`.

## D. Queue, rate limits, health (S6)

- One job runs at a time. Others wait in a FIFO queue. `position` is 1 for the next job. A queued job checks the time rule again when it starts (with `wait` = 0) and fails `too_late` if it no longer fits.
- Rate limits, in memory: 10 accepted claims per IP per 15 minutes, 30 per hour in total. `429` with `retryAfter` seconds. Polling and `/health` are not counted.
- `GET /health` always answers `200` while the process is alive, with the JSON `status`:
  - `syncing` until the first full sync after start, and while waiting for a job's transaction to show (step B.7)
  - `low_dust` when the live DUST balance is below `RELAY_MIN_DUST` (fee per claim from S0 × 5)
  - `unavailable` when the proof server (`GET /version`) or the indexer did not answer in the last check (every 30 seconds)
  - otherwise `ready`
- The Docker healthcheck is a **liveness** check only (05-stack.md). Readiness lives in `status`.
- CORS: `Access-Control-Allow-Origin` only for `http://localhost:5173`. No credentials. Host header must be `relay.localhost:3006`, except `GET /health`, which accepts any Host (for the healthcheck).
- A relay restart loses every job. The wallet handles this (03-wallet.md A): on `404` while polling, it posts the same claim again, and step B.1 stops a double spend if the first one landed.

## E. What the relay must never do (S6)

- Never log, store or return `walletSecret`, `credential`, the seed, the state password or the Blockfrost id. Logs show only masked ids: `[relay] claim 7c1e…a04b queued (position 1)`.
- **SDK log leak:** the Polkadot client and wallet SDK print the node WebSocket URL, which includes `?project_id=` (see `quiet()` in `contracts/scripts/probe-concurrency.mjs`). At start the relay wraps `console.log`, `console.info`, `console.warn` and `console.error` to replace the Blockfrost id with `***` in every line. The SSO launcher does the same, because the receipt reader also uses the id.
- Never keep a finished job's inputs. Finished jobs keep only `state`, `code`, `txId`, `blockHeight` for 10 minutes.
- Never accept a contract address, a network or a proof server URL from a request.

## Tests

Unit tests with a fake chain and fake SSO for every guard and error row, the duplicate rule, the queue order and the time rule, both rate limits, the in memory private state provider, and a log capture test that fails if any input value or the Blockfrost id appears in output. One live Preprod test (`npm run check-live` in `packages/relay`), kept out of the default run.

## Why this way

The spike proves the risky part before anything is built on it. In memory jobs and private state keep secrets off disk. Checking with the SSO first stops anyone from spending the sponsor's DUST on a claim that is not part of a live sign in. Checking the chain before each job makes retries safe.
