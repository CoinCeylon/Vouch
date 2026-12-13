# @vouch/wallet

**Owner: Engineer B** · Interfaces: SHARED.md §3a and §3b (consumes) · Preprod only

The browser wallet, served on its own origin. It:

1. Reads the SSO handoff (`#token=…&sso=…`). The `sso` origin must exactly match an allowlisted origin; otherwise the wallet refuses and makes no request.
2. Creates a fresh `walletSecret` and derives `holderCommitment` and `expectedReceipt`.
3. Runs the email OTP with the issuer and pre-checks the credential against the contract's **pinned** keys.
4. Registers `expectedReceipt` with SSO. This consumes the token and must happen before the proof.
5. Proves locally and submits through Lace (Lace pays DUST).
6. Shows status.

The secret and the credential live in tab memory only. They are dropped on success, on expiry or on a terminal error.

## Run (dev)

```
npm install
npm run dev            # wallet on http://localhost:5173 and DEV fake A on http://localhost:5175
open http://localhost:5175/dev/start      # starts a fresh handoff; the OTP code prints in the terminal and at /dev/inbox
```

- Use `VOUCH_WALLET_PORT=5174` if the P1 Lace page is already on 5173.
- `VOUCH_FAKE_A=0` turns the fake off.
- The prove step needs your Blockfrost Midnight Preprod project id. Type it into the page; it stays in memory and is never stored.
- It also needs Lace on Preprod with DUST, and the proof server on `localhost:6300`.

Setup for a new user (Lace, DUST, proof server, Blockfrost): [SETUP.md](SETUP.md).

## Errors and retries (P4 S4)

- Every request to SSO or the issuer times out after 15 s and reports `network`.
- Lace and network problems (`lace_missing`, `lace_network`, `no_dust`, `lace_rejected`, `network`, `claim_failed`) offer **Try again** while time remains. The registered receipt is reused.
- Contract rejections are final: `claim_deadline` (deadline passed), `already_used`, `claim_rejected` (other asserts).
- After `claim_failed`, `already_used` or `network`, the wallet checks the chain for this request's receipt (#33). If it is there, it shows Done.
- A warning shows when under 2 minutes are left before proving.

## Profiles

- `dev` (default): B's fake A and the P1 S7b contract with the TEST-ONLY keys.
- `p3`: `VITE_PROFILE=p3 VOUCH_FAKE_A=0 npm run dev`. A's SSO (`http://localhost:3000`) and issuer (`http://issuer.localhost:3004`), the P3 contract and A's real public keys from `@vouch/credential/deployments/preprod-p3.json`.

## Config (`.env.local`, nothing secret)

| Variable | Default |
| --- | --- |
| `VITE_SSO_ALLOWLIST` | `http://localhost:5175,http://127.0.0.1:3003` (B's dev fake A, A's fake handoff; exact origins) |
| `VITE_ISSUER_ORIGIN` | `http://localhost:5175` (B's dev fake). A's issuer for P3: `http://issuer.localhost:3004` |
| `VITE_CONTRACT_ADDRESS` | P1 S7b contract `6b94…b1ac` (TEST-ONLY keys pinned) |
| `VITE_ISSUER_PK_EMAIL` / `_SMS` | TEST-ONLY fixture public keys, as JSON `{"x":"…","y":"…"}` |

## Files

- `src/flow.js`: handoff, OTP, pre-check and receipt logic, plus every user-facing error message. No DOM. Tested in Node.
- `src/chain.js`: Lace connection and the `claim` call. Uses a per-request private-state id, removed afterwards.
- `src/main.js` and `index.html`: screens (request, code, prove, working, done, error) with a countdown.
- `dev/fake-a.mjs`: **DEV ONLY** stand-in for A's handoff (§3a, incl. 403/404/409/410) and issuer. It is not A's fixture.

Tests: `npm test`, 9 tests (flow against the DEV fake A, error mapping, timeouts). Licence: Apache 2.0, like the rest of the repo.
