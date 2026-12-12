# P6 child: Separation evidence

Part of [P6-T01](index.md). Shows a judge, a repo reader and a live audience that the parties are kept apart.

## 1. Masked log lines (live demo)

Every service logs one line per step with a `[service]` prefix showing what that party knows, masked. The masking rules live in one small shared helper (`packages/credential/src/mask.js`): email `j***@g***.com`, phone `+94*******67`, hex ids first 4 and last 4 (`3f2a…9c1d`). A unit test feeds real looking values through every service's logger and fails if any raw value comes out.

A run of `npm run stack:logs` during one email verification should read like this:

```
[sso]    sign in started for site "Demo site" (email)
[issuer] code sent to j***@g***.com (email)
[issuer] credential signed for holder 9a0c…11fe (email)
[sso]    receipt registered 3f2a…9c1d
[relay]  claim 7c1e…a04b queued (position 1)
[sso]    receipt status 3f2a…9c1d -> pending
[relay]  claim 7c1e…a04b finalized at block 123456
[sso]    receipt 3f2a…9c1d found on chain, grant given
```

The issuer line has the (masked) email and no receipt. The SSO and relay lines have receipts and no email. That is the point to say out loud.

## 2. `npm run stack:check`

A Node script in `scripts/stack/check.mjs`. It prints a table and exits non zero on any failure.

- **Health:** every service is healthy.
- **Ports:** `docker compose ps --format json` shows only the six browser ports, each bound to `127.0.0.1`.
- **Through the host:** on Docker Desktop any container can reach the published browser ports through `host.docker.internal` (the same as a browser, allowed). The check proves that the private ports are **not** reachable that way: from `issuer` and `site`, connecting to `host.docker.internal:3100` must fail. (5432 and 6300 are not tested that way: on a developer laptop they often belong to the developer's own Postgres and proof server, which are outside the stack.)
- **Secrets matrix:** runs `ls /run/secrets` in each Node container (names only, never contents) and compares with the table in the index. Database containers are checked through `docker inspect` mounts.
- **Allowed paths succeed:** `relay → sso:3100` (with token: `200`), `relay → proof-server:6300`, `sso → sso-db:5432`, `issuer → issuer-db:5432`, `site → sso.localhost:3000`.
- **Forbidden paths fail:** a TCP connect with a 2 second timeout, run with `node -e` inside the source container, must fail for:
  - `issuer → sso`, `issuer → relay`, `issuer → sso-db`
  - `site → relay`, `site → sso-db`, `site → issuer-db`
  - `relay → sso-db`, `relay → issuer-db`, `relay → issuer`
  - `sso → proof-server`, `sso → issuer-db`
  - `wallet → sso-db`, `wallet → proof-server`
- **Token guard:** `site → sso:3100` without the token must answer `401` (the SSO is on the site network, so the network alone does not block it).
- **Logs clean**, two scans of `docker compose logs` since start:
  - **Every line:** must not contain the Blockfrost id. The check reads the value from its own environment (`BLOCKFROST_PROJECT_ID`) and never prints it; it reports only "found in N lines of <service>".
  - **Only lines with a `[service]` prefix** (our own step lines): no unmasked email, no E.164 number, no 6 digit code next to the word "code", no 64 hex run outside the masked form. SDK and proof server lines are skipped by this scan, because they print public transaction ids and addresses.

## 3. `docs/separation.md`

A page for judges, in plain words:

- One table, "Who knows what": rows are issuer, Vouch SSO, Vouch relay, site, chain; columns are email or phone, account, which sites, receipt, wallet secret.
- One table, "Who holds which secret" (the index table).
- One table, "Who can talk to whom" (the network table, plus the forbidden paths).
- "Demo vs production": in the demo we run every party; in production the issuer is a separate company, and the site pays for claims.
- "What hosted mode gives up": the relay sees the per request secret, so Vouch plus the issuer together could link a site account to an email. Lace mode removes this. Stated plainly.
- How to check it yourself: `npm run stack:check`.

## 4. README diagram

A Mermaid diagram in the root `README.md`: browser in the middle; boxes for Issuer org (issuer, issuer-db), Vouch (sso, sso-db, relay, proof-server, wallet), Site (site), Midnight Preprod; arrows only where traffic is allowed, labelled with what crosses (for example "credential, no email" from issuer to browser). Under it, the three commands to run the stack.

## Why this way

Each form reaches a different audience: logs for the live room, the check script for proof, the page for readers, the diagram for a first look. The check script makes the claims in the page testable rather than just written.
