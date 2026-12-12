# P6 Production shaped demo in Docker (Engineer B)

**Status**: Accepted (2026-12-11)
**Date**: 2026-12-11
**Mode**: Enhancement (repo wide)
**Build approach**: Tracer Bullet (assumed: no approach is recorded for this phase). One thin hosted claim runs end to end first, then each part is thickened.

## Summary

Today a user needs Lace, a Preprod wallet with DUST, a local proof server and a Blockfrost id to verify an email. P6 removes all of that for the user. A new **relay** (Vouch's hosted prover and fee sponsor) runs the whole claim on the server with its own sponsor wallet. The **issuer** becomes its own container, acting as a separate organisation. The **SSO** gets its own container and talks to the relay only over a private network. Everything starts with one command, and the separation between the parties is visible in the Compose file, in the logs and in a check script. Lace stays available behind a switch.

The end product of P6 is the Docker stack: `npm run stack:up` and the demo works in a browser with no wallet extension.

## Structure

| Child spec | What it is | Decision it supports |
| --- | --- | --- |
| [01-sso.md](01-sso.md) | SSO changes: new address, internal receipt status API, the #43 grace window, auto finish, consent copy, split launcher, client registration | The SSO can run alone in a container and vouch for receipts to the relay |
| [02-relay.md](02-relay.md) | New `packages/relay`: hosted prover and fee sponsor that runs the claim on the server | The user needs no wallet, DUST or chain access |
| [03-wallet.md](03-wallet.md) | Wallet hosted mode (default), Lace switch, one page step UI, static server | The browser talks to the relay instead of Lace |
| [04-issuer.md](04-issuer.md) | Issuer and demo inbox as their own container, inbox list page, phone input | The issuer is visibly a separate organisation |
| [05-stack.md](05-stack.md) | Dockerfiles, `compose.yaml`, networks, secrets, healthchecks, root `stack:*` scripts | Containers are the end product |
| [06-evidence.md](06-evidence.md) | Masked logs, `stack:check`, `docs/separation.md`, README diagram | Judges and repo readers can see the separation |

## Requirements

- **AC-1** With the stack up and no wallet extension installed, a user signs in on the site, verifies an email by code from the demo inbox, and the site receives `verified_email_control: true`. The same works for a phone number with `verified_phone_control: true`.
- **AC-2** The browser never needs a Blockfrost id, a proof server, Lace or DUST in hosted mode. The relay's sponsor wallet pays every fee.
- **AC-3** `npm run stack:up` starts every container from a clean machine (after the one time `stack:init`), and all healthchecks turn healthy. The relay's healthcheck is liveness only, so a syncing or unready relay never stops the other containers from starting; `stack:up` prints the relay's `status`. `npm run stack:down` stops them.
- **AC-4** Each container holds only its own secrets. `stack:check` prints a matrix of secret names per container and fails if any container has a secret it should not.
- **AC-5** No container can reach another party's private ports or services: the issuer cannot reach the SSO or the relay, the site cannot reach the relay or any database, the relay cannot reach any database, the SSO cannot reach the proof server, and nobody can reach `sso:3100` without the token. `stack:check` proves each one, including through `host.docker.internal` (on Docker Desktop any container can reach the *published* browser ports that way, which is the same as a browser and is allowed).
- **AC-6** The relay only accepts a claim whose receipt the SSO reports as `pending`, whose receipt matches the secret and nonce sent, and whose credential passes the pinned key check. Anything else is refused before any proof is built.
- **AC-7** The relay never writes the wallet secret or the credential to a log, a file or a database. Inputs are dropped when the job ends.
- **AC-8** The relay limits claims to 10 per IP per 15 minutes and 30 per hour in total, and runs one claim at a time. A queued user sees their position.
- **AC-9** If the relay is not ready (syncing, low DUST, down), the wallet says so clearly and offers Lace mode in the same page, without losing the request. Lace mode still completes a claim as in P3, but needs what P3 needed: Lace on Preprod with DUST, the user's own proof server at `localhost:6300` (`docker start proof-server`; the stack's proof server is private) and a Blockfrost id typed into the wallet.
- **AC-10** If the receipt lands on chain but the user's check comes after the handoff deadline, the SSO still grants within a 10 minute grace window (#43).
- **AC-11** The SSO contact page finishes by itself once the receipt is on chain. The user does not have to click "Check verification".
- **AC-12** The consent screen says what the site learns and what it does not learn.
- **AC-13** Each service logs one masked line per step that shows what that party knows. No raw email, phone number, code, secret or seed appears in `stack:logs`.
- **AC-14** Only browser ports are published, and only on `127.0.0.1`.
- **AC-15** The P3 contract `cd5e464f…d7e2` is reused. No redeploy.
- **AC-16** Before any relay code is built, the S0 spike finalizes one `vouch-claim` claim on Preprod from a Node `WalletFacade` wallet, and records sync, proof and claim times and the fee. If it fails, P6 falls back to Lace only plus the containers.
- **AC-17** Retrying is safe: a repeated claim post returns the same `claimId`, a relay restart is recovered by the wallet posting again, and the relay never pays twice for a receipt that is already on chain.

## Decision

Build a relay that runs the claim on the server with a dedicated sponsor wallet, and ship every party as its own container on its own network.

- **Relay runs the whole claim.** The browser sends the per request secret, the credential and the handoff values. The relay builds the proof with its own proof server, pays with its sponsor wallet and submits. It uses the headless wiring from P1 (`contracts/scripts/lib.mjs`: `WalletFacade` plus `httpClientProofProvider`), copied, not imported. That path is **not yet proven** for a claim (P1 deployed through Lace, the SDK wallet's DUST registration failed and its first sync did not finish), so the S0 spike proves it first and gates the relay.
- **Relay is separate from the SSO.** The sponsor seed and the proof server live only in the relay's world. The SSO never holds a key that can spend.
- **The relay asks the SSO before it works.** A private listener on the SSO answers "is this receipt pending, and for which channel and deadline", guarded by a token made fresh on every start.
- **Issuer is a separate container on its own networks.** It holds the issuer signing keys and nothing else of Vouch's.
- **Lace stays** behind a switch, so a failure in the relay never blocks the demo.

**Implementation skills**: `docker-compose-patterns`, `docker-build-strategies`, `docker-patterns` (Dockerfiles, Compose, networks, secrets, healthchecks), `nodejs-backend-patterns` (relay HTTP service, queue, rate limits), `vite` (wallet production build).

## Cross child contracts

These are the interfaces between children. Each child builds its side exactly as written here.

### Addresses (browser view)

| Service | Origin | Published on |
| --- | --- | --- |
| SSO | `http://sso.localhost:3000` | `127.0.0.1:3000` |
| Site (A's site, placeholder until it exists) | `http://localhost:3001` | `127.0.0.1:3001` |
| Issuer API | `http://issuer.localhost:3004` | `127.0.0.1:3004` |
| Demo inbox | `http://inbox.localhost:3005` | `127.0.0.1:3005` |
| Relay | `http://relay.localhost:3006` | `127.0.0.1:3006` |
| Wallet | `http://localhost:5173` | `127.0.0.1:5173` |

Inside Docker the SSO also answers to `sso.localhost` through a network alias on the site network, so the site's server and the browser use the same issuer URL.

### Wallet to relay (browser, CORS for the wallet origin only)

`GET /health` returns `{ "status": "ready" | "syncing" | "low_dust" | "unavailable", "queue": <number> }`.

`POST /v1/claims` with JSON:

```json
{
  "handoff": { "channel": "email" | "sms", "deadline": <unix seconds>, "nonce": "<hex>" },
  "expectedReceipt": "<hex>",
  "walletSecret": "<hex>",
  "credential": <exactly as the issuer returned it>
}
```

The credential is the wire shape from `@vouch/credential` (`encodeCredential`): `{ version, channel, serial, holderCommitment, expiresAt, issuerPublicKey, signature: { R, s } }`. Unknown fields are rejected by `validateCredential`.

| Answer | When |
| --- | --- |
| `202 { "claimId", "position" }` | Accepted and queued |
| `400 { "error": "bad_request" }` | Body does not parse, a field is the wrong shape, or `validateCredential` fails |
| `403 { "error": "receipt_not_live" }` | SSO says the receipt is not `pending`, or channel or deadline differ, or `receiptOf(walletSecret, nonce)` is not `expectedReceipt` |
| `409 { "error": "duplicate", "claimId" }` | A job for this `expectedReceipt` is queued, running or finalized; the wallet keeps polling that `claimId`. A failed job is replaced, not a duplicate |
| `410 { "error": "too_late" }` | Less than `MIN_SECONDS_TO_CLAIM` (75) seconds plus the queue wait left (formula in 02-relay.md C.8) |
| `422 { "error": "credential_invalid" }` | `checkCredential` fails against the pinned keys |
| `429 { "error": "rate_limited", "retryAfter" }` | Rate limit hit |
| `503 { "error": "not_ready", "status" }` | Relay is not `ready` |

`GET /v1/claims/:claimId` returns `{ "state": "queued", "position" }`, `{ "state": "proving" }`, `{ "state": "submitting" }`, `{ "state": "finalized", "txId", "blockHeight" }` or `{ "state": "failed", "code" }`. `code` is one of `too_late`, `claim_deadline`, `already_claimed`, `claim_rejected`, `no_dust`, `network`, `claim_failed` (mapping in 02-relay.md B). Unknown ids answer `404`; the wallet then posts the same claim again (a relay restart loses jobs). Finished jobs are kept 10 minutes, then forgotten.

### Relay to SSO (private network `vouch-internal`, never published)

`POST http://sso:3100/internal/v1/receipts/status` with header `Authorization: Bearer <token>` and body `{ "expectedReceipt": "<hex>" }`.

Answer `200 { "status": "pending" | "completed" | "expired" | "unknown", "channel"?, "deadline"?, "nonce"? }`. `deadline` is a number (`Number(row.deadline)`, Postgres gives a string), `nonce` is hex. `channel`, `deadline` and `nonce` are present only for `pending`. Wrong or missing token: `401`.

**The token:** at least 64 hex characters (32 random bytes). One env name, read as a value or a file:

| Side | Value | File (Compose secret) |
| --- | --- | --- |
| SSO | `VOUCH_INTERNAL_TOKEN` | `VOUCH_INTERNAL_TOKEN_FILE` |
| Relay | `RELAY_INTERNAL_TOKEN` | `RELAY_INTERNAL_TOKEN_FILE` |

For plain process runs (S2 to S4), you set the same value in both with `export` in each terminal. In the stack, `stack:up` makes it fresh on every start and recreates `sso` and `relay` together. It is never written to the host disk or the repo (Compose places it inside the two containers only).

### Secrets per container

| Container | Secrets (Compose secret names) |
| --- | --- |
| `issuer` | `issuer_sk_email`, `issuer_sk_sms`, `issuer_otp_secret`, `issuer_db_password` |
| `issuer-db` | `issuer_db_password` |
| `sso` | `sso_config`, `sso_db_password`, `relay_internal_token`, `blockfrost_project_id` |
| `sso-db` | `sso_db_password` |
| `relay` | `sponsor_seed`, `sponsor_state_password`, `blockfrost_project_id`, `relay_internal_token` |
| `proof-server` | none |
| `wallet` | none |
| `site` | `site_client_secret` |

## Build plan

Tracer Bullet order: S0 proves the risky chain path, steps 1 to 4 give one hosted claim end to end on your machine, step 5 moves it into Docker, the rest thicken it. One step at a time, with a stop after each (phases.md working rule).

0. **S0 Relay spike** (AC-16) ([02-relay.md](02-relay.md) S0). Sponsor wallet made in Lace (new account, DUST registered there), restored in Node, synced, one claim finalized on Preprod. Done when the numbers are written into 02-relay.md. If it fails, drop S3, S4 and S6 and keep the wallet in Lace mode.
1. **S1 SSO runs alone at its new address** (AC-3 groundwork) ([01-sso.md](01-sso.md) parts A and F). Listen host setting, the `sso.localhost` rename, split launcher. Done when the SSO starts alone at `http://sso.localhost:3000` and the old demo site starts alone on 3001 and signs in through it.
2. **S2 SSO internal receipt status and #43 grace** (AC-6, AC-10) ([01-sso.md](01-sso.md) parts B and C). Done when a test calls the internal endpoint with and without the token and gets `200` and `401`, and the grace test passes.
3. **S3 Relay thin claim** (AC-2, AC-6, AC-15, AC-17) ([02-relay.md](02-relay.md) parts A to C). Sponsor wallet sync, `/health`, `POST /v1/claims` and polling, with the SSO check and receipt match, run as a plain Node process against Preprod and your local proof server. Done when a scripted call finalizes a claim on Preprod.
4. **S4 Wallet hosted mode, thin** (AC-1 email, AC-2) ([03-wallet.md](03-wallet.md) part A). The prove step calls the relay. Done when a browser run with no Lace reaches `verified_email_control: true`.
5. **S5 Containers** (AC-1, AC-3, AC-4, AC-14) ([05-stack.md](05-stack.md)). Dockerfiles, `compose.yaml`, networks, secrets, healthchecks, `stack:init`, `stack:preflight`, `stack:up`, `stack:down`, `stack:logs`. Done when AC-1 (email) passes with only the stack running.
6. **S6 Relay hardening** (AC-7, AC-8) ([02-relay.md](02-relay.md) parts D and E). Queue with position, rate limits, DUST floor, all error codes, drop inputs after use. Done when the relay tests for every error row pass.
7. **S7 Issuer container polish and phone** (AC-1 phone, AC-13 issuer side) ([04-issuer.md](04-issuer.md)). Inbox list page, wallet link to it, E.164 phone input. Done when AC-1 (phone) passes.
8. **S8 SSO auto finish and consent copy** (AC-11, AC-12) ([01-sso.md](01-sso.md) parts D and E). Done when AC-11 and AC-12 pass.
9. **S9 Wallet one page UI** (AC-9) ([03-wallet.md](03-wallet.md) parts B and C). Needs the Canva design link first. Done when the step bar, countdown, privacy line and relay down message (AC-9) work.
10. **S10 Site client registration** (AC-1 for A's site) ([01-sso.md](01-sso.md) part G). Script that adds A's site as a client. Done when the placeholder site, and later A's site, sign in through the stack.
11. **S11 Separation evidence** (AC-4, AC-5, AC-13, AC-14) ([06-evidence.md](06-evidence.md)). Done when `stack:check` passes AC-4, AC-5, AC-13 and AC-14, and `docs/separation.md` plus the README diagram exist.
12. **S12 Full rehearsal** (all ACs, AC-9 Lace fallback) on the demo laptop: `stack:init` to `stack:check` to email and phone runs, in Chrome, to the Lace fallback (with your own `docker start proof-server` and a Blockfrost id ready). Update `P5-T01.md` pre flight table to the stack commands.

## Migration plan

- **Strategy:** strangler. The new stack grows beside the P3 setup; nothing of P3 is removed.
- **Phases:** S1 to S4 run as plain processes beside the P3 launchers. S5 moves them into Docker. After S12 passes, the P3 launchers (`p3:sso`, `p3:issuer`) are marked "reference" in their README, not deleted.
- **Rollback:** at any point, `npm run stack:down` and run the P3 launchers with Lace as in P3. The SSO keeps accepting `http://localhost:3000` as a local issuer, so the P3 run still works after S1. No database schema change and no contract change, so there is nothing to undo on chain or in data.
- **Risks:** the headless path may not work (S0 decides before anything depends on it); the passkey must be enrolled again at `sso.localhost` (S1); the sponsor wallet needs tNIGHT and DUST before S3; the proof server image and two Postgres images need disk (checked by `stack:preflight`).

## Consequences

- **Good:** the user needs nothing but a browser. Each party's secrets and network reach are visibly separate. The story "Vouch runs SSO and relay, the issuer is someone else" is shown, not just told.
- **Cost:** the relay sees the per request secret and the credential (never the email or phone). So in hosted mode Vouch could link a site account to an issuer record if it colluded with the issuer. This is stated plainly in `docs/separation.md`; Lace mode removes it.
- **Cost:** one claim at a time means a second user waits roughly one claim time. Fine for a demo, not for production.
- **Cost:** the sponsor wallet must keep DUST. `/health` reports `low_dust` before it runs out.
- **Cost:** the sponsor wallet's first sync may take a long time (over 30 minutes in P1). The snapshot volume keeps restarts fast; never wipe it before a demo.
- **Cost:** Lace mode inside the stack needs the user's own proof server and Blockfrost id, as in P3.
- **Risk:** Docker Desktop shows every browser request as coming from one IP, so the per IP limit acts like a global limit in the demo.
- **Needs:** at least 20 GB free disk before `stack:up` (checked by `stack:preflight`).

## Follow-up

- **Canva design link** for the wallet one page UI is needed before S9.
- **SHARED.md §1**: add a line giving A the `apps/<site>` folder for the showcase website (change rule applies).
- **AGENTS.md**: A should note the handover and the installed skills (`docker-compose-patterns`, `docker-build-strategies`, `docker-patterns`, `nodejs-backend-patterns`, `postgresql-table-design`, `vite`). B never edits `AGENTS.md`.
- **phases.md header** still says SMS is out of scope; phone is now in (decided in the demo polish plan).
- **Check at build time:** Compose secrets sourced from environment variables need Compose 2.23 or newer; whether the proof server needs internet access for its parameters; whether `sso.localhost` resolves inside containers through the network alias; the relay's measured claim time and fee (sets `RELAY_MIN_DUST` and the queue estimate).
- **Demo browser is Chrome.** `*.localhost` names do not resolve in Safari.
- **Later (not P6):** domain verification, sharing the email with consent, a production sponsor model where the site pays.

## Rationale

See [rationale.md](rationale.md).
