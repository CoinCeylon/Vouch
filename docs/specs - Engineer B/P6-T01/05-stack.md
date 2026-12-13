# P6 child: Containers and Compose

Part of [P6-T01](index.md). Files: `compose.yaml` at the repo root, one `Dockerfile` per Node service, `.dockerignore`, `scripts/stack/*.mjs`, root `package.json` scripts. Secret names per container are fixed in the index.

## Services

| Service | Image | Command | Published | Healthcheck |
| --- | --- | --- | --- | --- |
| `issuer` | built, `node:22-slim` | `node apps/demo/src/issuer.js` | `127.0.0.1:3004`, `127.0.0.1:3005` | `GET /health` on 3004 |
| `issuer-db` | `postgres:17` | default | none | `pg_isready` |
| `sso` | built, `node:22-slim` | `node apps/demo/src/sso.js` | `127.0.0.1:3000` | `GET /health` on 3000 |
| `sso-db` | `postgres:17` | default | none | `pg_isready` |
| `relay` | built, `node:22-slim` | `node packages/relay/src/server.js` | `127.0.0.1:3006` | Liveness only: `GET /health` answers `200` in any status; `start_period: 120s` |
| `proof-server` | `midnightntwrk/proof-server:9.0.2` | as in P0 | none | `GET /version` if the image has a client for it (check at S5); otherwise no healthcheck and the relay's `/health` reports it as `unavailable` |
| `wallet` | built, `node:22-slim` | `node packages/wallet/serve.js` | `127.0.0.1:5173` | `GET /health` |
| `site` | built, `node:22-slim` | `node apps/demo/src/site.js` (placeholder until A's site) | `127.0.0.1:3001` | `GET /` with `Host: localhost:3001` |

**How healthchecks run:** `node:22-slim` has no curl or wget, so every Node healthcheck is `node -e` with `http.request` to `127.0.0.1:<port>/health`. The `/health` routes are exempt from the Host check (01-sso.md A, 04-issuer.md, 02-relay.md D); the site sends an explicit `Host` header instead.

Start order with `depends_on: condition: service_healthy`: databases and `proof-server` first, then `issuer` and `sso`, then `relay` (needs `sso`; the proof server only as `service_started`). `wallet` depends on nothing, and `site` depends only on `sso`. Neither waits for the relay, so a syncing or broken relay never blocks the Lace fallback.

All built images: run as the `node` user, not root; `NODE_ENV=production`; `npm ci --omit=dev` for the workspaces each one needs; the `site` image (and any image that uses `@vouch/sdk`) runs `npm run build --workspace @vouch/sdk` in a build stage, because the SDK is TypeScript; a multi stage build for `wallet` (build stage runs `vite build`, final stage holds only `dist/`, `serve.js` and the zk files). The `relay` and `wallet` images copy `contracts/managed/vouch-claim` (gitignored build output, so `stack:preflight` checks it exists). `.dockerignore` excludes `node_modules`, `.git`, `.env*`, `*.pem`, `.agent`, `docs` and `.claude`.

## Networks

| Network | Internal (no internet) | Members | Why |
| --- | --- | --- | --- |
| `issuer-edge` | no | `issuer` | Publishes the issuer's ports |
| `issuer-data` | yes | `issuer`, `issuer-db` | Only the issuer reaches its database |
| `vouch-edge` | no | `sso`, `relay`, `wallet` | Publishes Vouch's ports; SSO and relay reach Preprod through Blockfrost |
| `vouch-data` | yes | `sso`, `sso-db` | Only the SSO reaches its database |
| `vouch-internal` | yes | `sso`, `relay` | Relay asks the SSO about receipts on port 3100 |
| `prover` | yes | `relay`, `proof-server` | Only the relay reaches the proof server |
| `site-edge` | no | `site`, `sso` (alias `sso.localhost`) | The site's server reaches the SSO at the same URL the browser uses |

The proof server does need the internet for its public parameters (found at S5: it downloads them from `srs.midnight.network` at start). A one shot `proof-params` service on its own `params-egress` network fetches them into the `proof-params` volume and exits; `proof-server` mounts that volume, waits for `proof-params` to complete, and stays on the internal `prover` network only.

## Secrets

Compose secrets only, mounted at `/run/secrets/<name>`. No secret goes in `compose.yaml`, an image, an `environment:` value or the repo.

| Secret | Source |
| --- | --- |
| `issuer_sk_email`, `issuer_sk_sms` | Environment, after the user runs `source ~/.config/vouch/p3-s1-issuer.env` |
| `issuer_otp_secret`, `issuer_db_password`, `sso_db_password` | Files in `~/.config/vouch/p6/`, made once by `stack:init` (random, `0644` inside the `0700` folder, so the non root container users can read the mounted copies while other host users cannot enter the folder) |
| `sso_config` | `~/.config/vouch/p6/sso-config.json`, made once by `stack:init`. `apps/passkey-demo/scripts/configure.js` hard codes the issuer `http://localhost:3000` and the client at `127.0.0.1:3001`, so `stack:init` uses the same key and secret generation with explicit values: issuer `http://sso.localhost:3000`, `walletOrigin` `http://localhost:5173`, one client `{ id: "demo-site", name: "Demo site", redirect_uris: ["http://localhost:3001/callback"], post_logout_redirect_uris: ["http://localhost:3001/signed-out"] }`. The placeholder site is started with the same client id |
| `site_client_secret` | `~/.config/vouch/p6/site-client-secret`, made by `stack:init` for the placeholder site, or by `stack:register-client` (which writes `<id>-client-secret`) |
| `sponsor_seed`, `sponsor_state_password`, `blockfrost_project_id` | Environment, typed with `read -s` (`VOUCH_SPONSOR_SEED`, `VOUCH_SPONSOR_STATE_PASSWORD`, `BLOCKFROST_PROJECT_ID`) |
| `relay_internal_token` | Environment, made fresh by `stack:up` on every start (32 random bytes as 64 hex characters). Never written to the host disk or the repo; Compose places it inside the `sso` and `relay` containers only |

Postgres reads its password through `POSTGRES_PASSWORD_FILE`. Node services read `<NAME>_FILE` paths, and build database connections from `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE` plus the password file, never a `DATABASE_URL` holding the password.

**Unset secret variables:** Compose may refuse `down`, `logs`, `ps` or `exec` when an environment sourced secret is unset. Every `stack:*` script other than `stack:up` sets a placeholder value (`unused`) for any secret variable that is unset, only in its own process, before calling `docker compose`.

## Volumes

`issuer-db-data`, `sso-db-data`, `relay-wallet-state`. `stack:down` keeps them. `stack:down -- --wipe` removes them after asking.

## Root scripts

| Script | What it does |
| --- | --- |
| `stack:init` | One time. Makes `~/.config/vouch/p6/` (`0700`) and the files above if missing. Never overwrites. Prints only file paths. Refuses to write inside the repo. |
| `stack:preflight` | Checks: at least 20 GB free disk, Docker running, Compose 2.23 or newer, every `~/.config/vouch/p6/` file present and the folder `0700`, the environment secrets set (names only, never values), `contracts/managed/vouch-claim` built. Prints one line per check, `OK` or what to do. |
| `stack:up` | Runs `stack:preflight`, makes `RELAY_INTERNAL_TOKEN` in its own process, then `docker compose up -d --build --wait`, first removing the `sso` and `relay` containers (`docker compose rm -sf sso relay`) so both start with the same new token. Prints the six browser addresses and the relay's current `status` (it does not wait for `ready`). |
| `stack:up -- --no-relay` | Starts everything except `relay`, `proof-server` and `proof-params`, for Lace mode runs while the sponsor wallet syncs elsewhere. The sponsor secrets are not needed. `stack:check -- --no-relay` skips (and says it skipped) the relay checks. |
| `stack:down` | `docker compose down`. |
| `stack:logs` | `docker compose logs -f --no-log-prefix` filtered to the masked step lines, coloured by service. |
| `stack:check` | See [06-evidence.md](06-evidence.md). |
| `stack:register-client` | See [01-sso.md](01-sso.md) part G. |
| `stack:seed-relay` | Copies the sponsor wallet snapshot from the S0 spike (`packages/relay/.relay-state`) into the `relay-wallet-state` volume, so the container skips the first sync (hours for DUST). Checks the snapshot opens with `VOUCH_SPONSOR_STATE_PASSWORD`, refuses while the relay runs, and refuses to overwrite without `--force`. |
| `stack:smoke` | Headless Chrome run through the site, SSO (virtual passkey), wallet and demo inbox. `--full` goes on to a real hosted claim, `--sms` uses a phone number, `--test-keys` stops at the pinned key check when the stack runs with throwaway issuer keys. |

## Browser

The demo browser is **Chrome**. Chrome resolves every `*.localhost` name to `127.0.0.1`; Safari does not.

## Typical run

```sh
source ~/.config/vouch/p3-s1-issuer.env
read -s VOUCH_SPONSOR_SEED && export VOUCH_SPONSOR_SEED
read -s VOUCH_SPONSOR_STATE_PASSWORD && export VOUCH_SPONSOR_STATE_PASSWORD
read -s BLOCKFROST_PROJECT_ID && export BLOCKFROST_PROJECT_ID
npm run stack:up
npm run stack:check
```

## Why this way

One network per organisation and one private network per data store means a wrong connection fails at the network, not only in code. Compose secrets keep each value in the one container that needs it. `--wait` plus healthchecks make `stack:up` return only when the demo is usable.
