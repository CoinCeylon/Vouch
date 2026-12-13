# P6 child: Wallet hosted mode and UI

Part of [P6-T01](index.md). Code: `packages/wallet/`. Relay API is in the index.

## A. Hosted mode (S4)

- New profile `p6` in `src/config.js`, defined in full (today any unknown profile falls back to `dev`, which means test keys and the P1 contract). It copies `p3`'s contract address, pinned keys (`preprod-p3.json`) and issuer origin, and adds:
  - `chainMode`: `hosted` (default) or `lace`
  - `relayOrigin`: `http://relay.localhost:3006`
  - `inboxOrigin`: `http://inbox.localhost:3005`
  - `ssoAllowlist` gains `http://sso.localhost:3000`
- Switch to Lace: `?chain=lace` is read **only at page load**. During a request, the link "Use my own Lace wallet instead" switches mode **in the same page, without a reload** (a reload would lose the request: `main.js` has already cleared the hash). The request object `req` is kept: `receiptRegistered` stays true, and the same `walletSecret`, nonce and credential are used, so the Lace claim produces the same receipt.
- New `src/chain-hosted.js` exporting `relayHealth(relayOrigin)` and `claimViaRelay({ relayOrigin }, { handoff, expectedReceipt, walletSecret, credential }, onPhase)`. It posts the claim, then polls `GET /v1/claims/:id` every 2 seconds and calls `onPhase` with `queued` (with position), `proving`, `submitting`, then resolves with `{ txId, blockHeight }` or throws a `WalletError` with the relay's `code`.
- Prove step in `src/main.js`, hosted mode:
  1. `relayHealth`. Not `ready`: show the relay message (part C) and stop.
  2. `checkCredential` and `assertTimeToClaim` as today.
  3. `registerReceipt` (consumes the handoff token, as today).
  4. `claimViaRelay`. A `409` answer carries the existing `claimId`; keep polling it (this covers a post that timed out after the relay accepted it). A `404` while polling means the relay restarted: post the same inputs again once, then poll the new id. The relay checks the chain first, so this never pays twice.
  5. On failure, keep the existing `findReceipt` fallback (#33) only in Lace mode. In hosted mode the relay already did it.
- `checkCredential`, `assertTimeToClaim` and `MIN_SECONDS_TO_CLAIM` move to `@vouch/credential` (shared with the relay). The wallet re exports them and wraps their errors in `WalletError`.
- Lace mode is the P3 code path, unchanged.
- Relay codes map to `MESSAGES` keys as in the table in 02-relay.md B. New keys:
  - `claim_deadline`: "The proof reached Midnight after the time limit. Go back to the site and start again."
  - `relay_no_dust`: "Vouch's prover cannot pay fees right now. Use your own Lace wallet, or try later."
  - `relay_rate_limited`: "Too many proofs were requested. Wait a few minutes and try again."
  - `relay_not_ready`: the message in part C.
- `RETRYABLE` gains `network`, `relay_rate_limited` and `relay_not_ready`.
- `bad_destination` gets a phone wording: "Enter a valid phone number with its country code, for example +94 77 123 4567." The email wording stays for email.

## B. One page UI (S9)

Needs the Canva design link before starting. Until then, layout only.

- One page, no screen swaps: a step bar `1 Enter → 2 Code → 3 Prove → 4 Done`, the current step expanded, finished steps collapsed with a tick.
- A countdown to the handoff deadline, always visible. Under 2 minutes it turns to a warning colour. Under `MIN_SECONDS_TO_CLAIM` the prove button is disabled with the reason.
- While the relay works: "In line, position 2", then "Building your proof (about N seconds)", then "Sending to Midnight".
- A privacy line under the step bar: "Your email or phone number goes only to the issuer. Vouch and the site never see it."
- Phone input: `type="tel"`, checked as E.164 (`^\+[1-9][0-9]{7,14}$`) before sending, with the hint "Include your country code, for example +94 77 123 4567".
- After "Send code": a link "Open the demo inbox" to `inboxOrigin`, opening in a new tab.
- Brand: Vouch.

## C. Relay not ready (S9)

When `relayHealth` is not `ready`, or a claim fails with `not_ready`:

> Vouch's prover is busy or offline right now. You can try again in a minute, or use your own Lace wallet.

With two buttons: "Try again" and "Use Lace instead" (switches to Lace mode in the same page, keeping the request, as in part A).

Under the Lace button, one line: "Lace mode needs Lace on Preprod with DUST, your own proof server on this computer, and a Blockfrost id." Lace mode then asks for the Blockfrost id as in P3.

## D. Production build and server (S5)

- `vite build` to `dist/`. The build reads the `p6` profile. A production build of the Midnight WASM packages has not been done in the wallet before: copy the build settings (WASM and top level await plugins, `dedupe` of `@midnight-ntwrk/compact-runtime`, targets) from the working `contracts/lace-deploy/vite.config.js` used by `lace:build`.
- New `serve.js`: a small Node static server (no framework) that serves `dist/` and `/zk/vouch-claim/{keys,zkir,compiler}` from a directory given by `ZK_DIR` (copied from `contracts/managed/vouch-claim` into the image). Same paths the Vite dev server uses today, so Lace mode works from the container. It listens on `VOUCH_LISTEN_HOST` and `PORT` (5173), answers `GET /health` with `200`, and sets these headers (the dev server sets none, so they are written out here):
  - `Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' http://sso.localhost:3000 http://issuer.localhost:3004 http://relay.localhost:3006 http://localhost:6300 https://*.blockfrost.io wss://*.blockfrost.io; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'` (`localhost:6300` and Blockfrost are for Lace mode)
  - `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`
  - `.wasm` served as `application/wasm`
  - Check in S5 that Lace mode still works under this policy; widen only what fails, and write the change here.
- `npm run dev` keeps working for local work.

## Why this way

Hosted mode is a second chain module beside the Lace one, so the Lace path stays exactly as tested. Polling over a job id is simple, works through any proxy and needs no websocket.
