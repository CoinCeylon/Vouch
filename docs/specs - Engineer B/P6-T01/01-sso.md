# P6 child: SSO changes

Part of [P6-T01](index.md). Code: `packages/sso/`, launchers in `apps/demo/src/`. Contracts with other children are in the index (relay to SSO API, addresses, secrets).

## A. Address and listen host (S1)

- New origin `http://sso.localhost:3000`. In `packages/sso/src/config.js`, `local` becomes true for `http:` when the hostname is `localhost` **or ends in `.localhost`** (browsers treat both as secure contexts, so passkeys still work). `rpID` stays equal to the issuer hostname, so passkeys enrolled at `localhost` must be enrolled again at `sso.localhost`. Tell the user this before S1 is run.
- `listen(app, port)` takes the host from `VOUCH_LISTEN_HOST`, default `127.0.0.1`. The container sets `0.0.0.0`. Nothing else changes for local runs.
- The wallet's `ssoAllowlist` gains `http://sso.localhost:3000` (03-wallet.md).
- New `GET /health` on the main app: `200 { "ok": true }` once the database answers. It is exempt from the Host check (the Docker healthcheck calls it as `localhost`). Every other route keeps the Host check.

## B. Internal receipt status API (S2)

A second Express app on its own port, `VOUCH_INTERNAL_PORT` (container: `3100`), started only when `VOUCH_INTERNAL_TOKEN` or `VOUCH_INTERNAL_TOKEN_FILE` is set (names in the index). It is never published.

- `POST /internal/v1/receipts/status`, body `{ expectedReceipt }` (64 hex characters, else `400`).
- Token check: `Authorization: Bearer <token>` compared in constant time (`crypto.timingSafeEqual` on equal length buffers) with the configured token, trimmed. Missing or wrong: `401`. A token that is not at least 64 hex characters: refuse to start.
- Looks up `vouch_contact_requests` by `receipt = expectedReceipt`:
  - row with `receipt` set, no `grant_id`, `deadline > now`: `pending`, plus `channel`, `deadline` as a number (`Number(row.deadline)`) and `nonce` as hex
  - row with `grant_id` set: `completed`
  - row with `deadline <= now` and no grant: `expired`
  - no row: `unknown`
- The main public app's Host check does not apply to this listener (the relay calls it as `sso:3100`).
- Logs one masked line per call: `[sso] receipt status 3f2a…9c1d -> pending` (first 4 and last 4 hex only).

## C. #43 grace window (S2)

The contract refuses any claim after the deadline (`blockTimeLt(deadline)`), so a receipt found on chain landed in time. The SSO may therefore grant after the deadline.

- New setting `CONTACT_GRACE_SECONDS`, default `600`.
- Today the check handler returns `expired()` as soon as `row.expired` is true, before the reader runs, so the order must change:
  1. Deadline not passed: behave as today.
  2. Deadline passed, `receipt` is set, and `now < deadline + grace`: call the receipt reader. If it returns finalized, grant, with the grant `UPDATE` using `deadline + grace > now` instead of `deadline > now`. Otherwise expire.
  3. Anything else: expire, as today.
- The existing cleanup of rows at `deadline + 3600` stays, and is later than the grace window.
- `GET /v1/handoff/:token` and `POST /v1/handoff/:token/receipt` keep the old rule (no grace for starting a claim).
- Tests: finalized receipt checked at `deadline + 60` grants; at `deadline + 601` is expired; no receipt at `deadline + 1` is expired.

## D. Auto finish (S8)

- New `GET /interaction/:uid/contact/status` (same session checks as `check`), returns `{ "state": "waiting" | "ready" | "expired" }`. `ready` means the reader found the finalized receipt. Reader results are cached 5 seconds per interaction, so polling does not hammer Blockfrost.
- New static file `packages/sso/public/contact-poll.js` (CSP is `script-src 'self'`, so no inline script). The contact page `render()` in `contact.js` adds `<script src="/contact-poll.js" defer></script>`. It polls every 3 seconds and, on `ready`, submits the existing check form. On `expired` it shows the expired text. The "Check verification" button stays for users without JavaScript.

## E. Consent copy (S8)

On the consent and contact pages, one short block:

> **This site will learn:** that you control a verified email (or phone number), and an ID that only this site sees.
> **It will not learn:** your email or phone number, the other sites you use, or anything about your wallet.

The words "email" or "phone number" follow the requested channel.

## F. Split launcher (S1)

- `apps/demo/src/sso.js`: starts only the SSO (main listener plus the internal one when configured). Reads `VOUCH_CONFIG` (or `VOUCH_CONFIG_FILE`), `VOUCH_CONTRACT_ADDRESS`, and the Blockfrost id from `BLOCKFROST_PROJECT_ID` or `BLOCKFROST_PROJECT_ID_FILE`. This is the container's command.
- **Database without a password in the environment:** if `DATABASE_URL` is set, use it (local runs). Otherwise build the `pg.Pool` from the non secret `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE` plus `password` read from `SSO_DB_PASSWORD_FILE`. Schema creation already runs on start with `CREATE ... IF NOT EXISTS` under an advisory lock, so fresh containers need nothing more.
- **Log masking:** at start, wrap `console.log`, `info`, `warn` and `error` to replace the Blockfrost id with `***` (the receipt reader's WebSocket URL carries it as `project_id`).
- `apps/demo/src/site.js`: starts only the old contact demo site on 3001 as a placeholder relying site until A's site exists. Reads the client secret from `SITE_CLIENT_SECRET_FILE`.
- `p3-sso.js` stays unchanged as reference.
- Secret files: every launcher accepts `<NAME>_FILE` (the Compose secret path, `/run/secrets/...`) as well as `<NAME>`. Values are never logged.

## G. Client registration (S10)

`npm run stack:register-client -- --id <id> --name <name> --redirect <url> --logout <url>` adds a client entry to the SSO config file outside the repo (`~/.config/vouch/p6/sso-config.json`) and writes the new client secret to `~/.config/vouch/p6/<id>-client-secret`. It prints only the client id and the two file paths, never the secret. A's site reads the secret through its own Compose secret. The script refuses to run if the config file is inside the repo. The SSO reads its config only at start, so the script ends by telling you to run `npm run stack:up` (a plain restart would leave the SSO and relay with different tokens; it does not restart anything itself).

## Why this way

A separate internal listener keeps the relay API off the public origin and away from its Host check. A token on top of the private network is needed because the SSO container also sits on the site network. The grace window uses a guarantee the contract already gives, so it adds no new trust.
