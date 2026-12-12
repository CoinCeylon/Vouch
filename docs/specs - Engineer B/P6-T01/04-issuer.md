# P6 child: Issuer container and demo inbox

Part of [P6-T01](index.md). Code: `packages/issuer/`, launcher `apps/demo/src/p3-issuer.js` (split as below), inbox `apps/demo/src/wallet.js` `createInbox`.

## What the issuer is in the demo

An outside organisation that checks you control an email or phone number and signs a credential. In the stack it is its own container with its own database, its own networks and its own keys. It cannot reach any Vouch service, and no Vouch service can reach it from the inside. Only the browser talks to it.

## Changes

- **Launcher:** new `apps/demo/src/issuer.js` (the container command) that does what `p3-issuer.js` does, but:
  - reads `VOUCH_ISSUER_SK_EMAIL`, `VOUCH_ISSUER_SK_SMS` and the OTP secret from `<NAME>_FILE` Compose secret paths (or the plain env var for local runs)
  - listens on `VOUCH_LISTEN_HOST`
  - builds its `pg.Pool` from non secret `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE` plus `password` from `ISSUER_DB_PASSWORD_FILE` (or uses `ISSUER_DATABASE_URL` for local runs), so no password sits in an environment value. Schema creation already runs on start with `CREATE ... IF NOT EXISTS`
  - `walletOrigin` stays `http://localhost:5173`
  - `p3-issuer.js` stays as reference
- **Keys:** the existing owner only file `~/.config/vouch/p3-s1-issuer.env` (A's keys) stays the source. `stack:up` passes them as Compose secrets from the environment after the user runs `source` on that file. Nobody reads or prints them.
- **Inbox list page:** the inbox gets `GET /` listing the latest 20 messages, newest first. Each row shows the time, the channel, the destination and the code. The page title and heading say **"Email/SMS (demo inbox)"** and a line says "In real life this would arrive in your mailbox or as a text message." It refreshes itself every 3 seconds (external JS file, no inline script). Messages stay in memory only and are cleared on restart. `GET /message/:id` stays. Today `deliver` does not keep the destination, so `createInbox` changes to store `{ id, at, channel, destination, code }` per message.
- **Phone:** the issuer accepts `sms` destinations only in E.164 form (`^\+[1-9][0-9]{7,14}$`), else `400 { "error": "bad_destination" }`. The wallet checks the same rule first (03-wallet.md).
- **Health:** `GET /health` answers `200` once the database answers. It is exempt from the Host check, so the Docker healthcheck can call it as `localhost`. The inbox server gets the same.
- **Logs:** one masked line per step. Email `jane.doe@gmail.com` shows as `j***@g***.com`, phone `+94771234567` shows as `+94*******67`. Example: `[issuer] code sent to j***@g***.com (email)`, `[issuer] credential signed for holder 9a0c…11fe (email)`. The code itself is never logged.

## Unchanged

Rate limits (5 per destination, 30 per IP per 15 minutes), code life (300 seconds, 5 attempts), credential life (600 seconds), the signer and the database schema.

## Why this way

Keeping the issuer's keys, database and networks apart is what makes "the issuer is someone else" visible. The inbox list page lets a presenter switch tabs and read the code without hunting for a message id.
