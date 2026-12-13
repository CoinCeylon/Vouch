# @vouch/relay

The Vouch relay (P6): a hosted prover and fee sponsor. The browser wallet sends it one claim (the per request wallet secret, the credential and the handoff values). The relay builds the zero knowledge proof with its own proof server, pays the fee from Vouch's sponsor wallet and submits the `vouch-claim` transaction to the P3 contract. The user needs no Lace, no DUST and no Blockfrost id.

**Preprod only.** Spec: [P6-T01/02-relay.md](../../docs/specs%20-%20Engineer%20B/P6-T01/02-relay.md).

## API

| Call | Answer |
| --- | --- |
| `GET /health` | `{ status: "ready" \| "syncing" \| "low_dust" \| "unavailable", queue }` |
| `POST /v1/claims` | `202 { claimId, position }`, or `400 / 403 / 409 / 410 / 422 / 429 / 503` with `{ error }` |
| `GET /v1/claims/:id` | `{ state: "queued" \| "proving" \| "submitting" \| "finalized" \| "failed", position?, txId?, blockHeight?, code? }` |

Only the wallet origin gets CORS. Before any proof is built, the relay checks that:

- the SSO reports the receipt as `pending` (`POST sso:3100/internal/v1/receipts/status`, Bearer token)
- the receipt matches the secret and nonce sent
- the credential passes the pinned issuer key check
- there is time left before the deadline

It runs one claim at a time and limits claims to 10 per IP per 15 minutes and 30 per hour in total. The wallet secret and the credential are never logged or stored, and they are dropped when the job ends.

## Settings

Each secret comes from `NAME`, or from a file named by `NAME_FILE` (Compose secrets). None is ever printed.

| Setting | Meaning |
| --- | --- |
| `VOUCH_SPONSOR_SEED` | the sponsor wallet's recovery phrase (account #0 of a testnet Lace wallet with DUST registered; don't spend from Lace while a claim runs) |
| `VOUCH_SPONSOR_STATE_PASSWORD` | 16+ characters; encrypts the wallet sync snapshot in `RELAY_STATE_DIR` |
| `BLOCKFROST_PROJECT_ID` | Midnight Preprod project id |
| `RELAY_INTERNAL_TOKEN` | the same 64+ hex token the SSO has (`stack:up` makes a fresh one each start) |
| `PROOF_SERVER_URL` | default `http://localhost:6300` |
| `SSO_INTERNAL_URL` | default `http://127.0.0.1:3100` |
| `ZK_DIR`, `RELAY_STATE_DIR`, `RELAY_PORT`, `RELAY_HOST_HEADER`, `VOUCH_WALLET_ORIGIN` | paths and addresses |
| `RELAY_CLAIM_SECONDS`, `RELAY_FEE_ESTIMATE`, `RELAY_MIN_DUST` | queue timing and DUST floor; set from the S0 numbers |

The contract address and issuer keys are fixed from `@vouch/credential/deployments/preprod-p3.json`. They never come from a request or the environment.

## Run

In Docker this runs as the `relay` service (`npm run stack:up` at the root). To run the S0 spike on its own, type the secrets with `read -s` in your terminal, start your proof server (`docker start proof-server`) and the P3 issuer (`npm run p3:issuer`), then:

```
SPIKE_SYNC_ONLY=1 npm run relay:spike   # sync and report DUST only
npm run relay:spike                     # one real claim, prints times and fee
```

After the spike has synced, copy its snapshot into the Docker volume so the container does not sync from zero again: `npm run stack:seed-relay` (relay stopped, same state password).

```
npm test --workspace @vouch/relay       # unit tests with a fake chain and a fake SSO
```
