# SHARED.md: the contract between Engineer A and Engineer B

Both engineers (and their agents) read this file before starting work.
Sources: [docs/plan/sso-implementation-split.md](docs/plan/sso-implementation-split.md) and
[docs/plan/sso-roadmap.md](docs/plan/sso-roadmap.md). Midnight **testnet only**.

---

## 1. Ownership

| Engineer | Tool | Instructions file | Owns |
| --- | --- | --- | --- |
| **A** | Codex | `AGENTS.md` | `AGENTS.md` |
| **B** | Claude Code | `CLAUDE.md` | All code: `packages/` (all packages), `apps/`, `contracts/`, the root workspace (`package.json`, lockfile, root tooling config such as Docker Compose), `docs/specs - Engineer B/`, `CLAUDE.md` |

**Handover (2026-12-11):** A agreed that B builds everything from now on, with Dockerized containers as the end product. A's former folders (`packages/sso/`, `packages/sdk/`, `packages/issuer/`, `apps/demo/`, `apps/passkey-demo/`, the root workspace) now belong to B. A keeps `AGENTS.md`.

Shared and edited by both: `SHARED.md` (only under the change rule in §6), `.agent/`, `README.md`, `.gitignore`, `.env.example`.
Nobody edits `LICENSE` (Apache 2.0) or `docs/plan/`.

Each package's own `package.json` belongs to its owner. B owns the root workspace config (root `package.json`, workspace list, lockfile) and registers new packages.

---

## 2. Pinned versions

Everything is **TO CONFIRM** unless it says otherwise. The plan docs name the
libraries but not their versions. The Midnight versions have to be checked
against each other ([Midnight compatibility guide](https://docs.midnight.network/relnotes/ledger-9)).

| Item | Value | Source |
| --- | --- | --- |
| Network | **Midnight Preprod** | docs/plan (roadmap §Delivery milestones 1) |
| Node.js | 22.23.5 (22 or newer) | B's machine, `node -v`, 2026-12-09 |
| Compact compiler | 0.37.0 (`compact` devtools 0.5.3) | `compact compile --version`; Midnight support matrix (Preprod, ledger 9) |
| `@midnight-ntwrk/compact-runtime` | 0.22.0 | Compact 0.37.0 release notes; Midnight support matrix (Preprod, ledger 9); installed in `contracts/`, 2026-12-09 |
| Midnight.js (`@midnightntwrk/midnight-js-*`, new npm scope) | 6.0.0 | Midnight support matrix (Preprod, ledger 9). Midnight.js 5 refuses contracts compiled with Compact 0.37.0 (`EraMismatchError`). The old `@midnight-ntwrk/midnight-js-*` packages are deprecated. Installed in `contracts/`, 2026-12-09 |
| Wallet SDK (`@midnightntwrk/wallet-sdk`, new npm scope) | 2.0.1 | Midnight support matrix (Preprod, ledger 9); installed in `contracts/`, 2026-12-09 |
| Preprod endpoints (node RPC, indexer) | Blockfrost-hosted, needs a Blockfrost "Midnight Preprod" project id (secret, never commit) | docs.midnight.network guides/networks-and-environments: Midnight-hosted Preprod endpoints retired 2026-11-18 |
| Proof server (docker image tag) | `midnightntwrk/proof-server:9.0.2` | Running on B's machine, `/version` returns 9.0.2; Midnight support matrix |
| Midnight browser extension (Lace) | 2.5.2 | B's Chrome, `chrome://extensions`, 2026-12-09 |
| `oidc-provider` | 9.16.1 | Root npm lockfile |
| SimpleWebAuthn (`@simplewebauthn/server`, `/browser`) | Server 13.3.3, browser 13.3.0 | Root npm lockfile |
| `openid-client` | 6.9.1 | Root npm lockfile |
| PostgreSQL | 17 for the local pilot | Passkey demo setup |
| Package manager | npm workspaces and root lockfile | Root package manifest |

---

## 3. The three interfaces

See §5 for the interface status. Conventions for all of them:

- `Hex32` is a lowercase hex string for 32 bytes (64 characters, no `0x` prefix).
- Times are integer **unix seconds** (`Uint<64>` inside Compact).
- `Channel = "email" | "sms"`. Inside Compact it is encoded as `email = 0`, `sms = 1`.
- `H(...)` is the Compact `persistentHash` over the listed values in the listed order (confirmed by compiling with 0.37.0; each domain tag is `pad(32, "<tag>")`).
- Every hash starts with an ASCII domain tag padded to 32 bytes, so a value hashed for one purpose can never match a hash made for another purpose.

### Key derivations (B owns, DRAFT)

```
walletSecret      = 32 random bytes, created fresh by the wallet for each SSO request, never leaves the wallet
holderCommitment  = H("vouch:holder:v1",  walletSecret)          // sent to issuer
expectedReceipt   = H("vouch:receipt:v1", walletSecret, nonce)   // registered with SSO, published by contract
```

- The issuer sees `holderCommitment` only. It never sees `nonce` or `expectedReceipt`.
- SSO sees `expectedReceipt` only. It never sees `holderCommitment` or the credential.
- The roadmap calls for a **fresh secret on every request**. That makes requests unlinkable to each other, but it also means one person can hold many credentials. See the open decision "per-request secret vs one-person-one-vote" in §7.
- The contract also records a one-time **credential nullifier** to stop replay. Its exact form lives inside the contract (B) and is not part of any interface (TO CONFIRM in B's spec).

### a) SSO to wallet handoff (A defines, B consumes): IMPLEMENTED

**Channel.** The authenticated SSO browser page redirects the user to the wallet's own origin and puts the token in the URL fragment, so it never reaches a server log:

```
{WALLET_ORIGIN}/handoff#token=<handoffToken>&sso=<urlencoded SSO origin>
```

**Step 1: the wallet reads the request.** This call does not consume the token. It can be repeated until the deadline.

```
GET {ssoOrigin}/v1/handoff/{handoffToken}
200 →
type HandoffRequest = {
  version: 1;
  handoffToken: string;   // opaque, ≥128 bits random, single use, expires at `deadline`
  channel: "email" | "sms";
  issuerId?: "contact-otp" | "domain-policy"; // omitted for legacy contact-otp requests
  nonce: Hex32;           // random per pending interaction, made by SSO
  deadline: number;       // unix seconds; also the public chain time bound
  ssoOrigin: string;      // e.g. "https://sso.example"
}
404 → unknown token · 410 → expired or already used
```

**Step 2: the wallet registers its expected receipt.** This call **consumes** the token, and it must happen *before* the wallet submits the proof.

```
POST {ssoOrigin}/v1/handoff/{handoffToken}/receipt
body: { expectedReceipt: Hex32 }
204 → bound to the pending interaction (consumes the token)
400 → malformed body · 404 → unknown token
409 → this receipt digest is already reserved by another interaction, live or expired
410 → token expired, or already used (including a repeat POST after a successful one)
403 → browser Origin (including preflight) is not the configured wallet origin
```

Paths and status codes agreed with A on 2026-12-10 (open question #13). A owns expiry, consumption and the binding to the pending interaction.

**Origin allowlist rule (wallet, B).** The wallet accepts the `sso` origin from the handoff URL only if it is in a configured allowlist. Otherwise it refuses, makes no request to that origin, and shows an error.

**Domain-policy routing.** The `verified_email_domain` scope selects `domain-policy` with channel `email`. SSO binds the issuer to the interaction and returns the same issuer ID in its authenticated internal receipt-status response. The wallet and relay resolve it through the configured public deployment profile. Only a finalized email receipt on the domain issuer's pinned Preprod contract may release the domain eligibility boolean.

### b) Issuer to wallet credential format (B defines, A's issuer calls B's signing helper): IMPLEMENTED

```ts
type CredentialV1 = {
  version: 1;
  channel: "email" | "sms";
  serial: Hex32;            // random per issuance; the nullifier is derived from it
  holderCommitment: Hex32;  // from the wallet, bound to the challenge when it is created
  expiresAt: number;        // unix seconds; must be >= the request deadline (the circuit checks this)
  issuerPublicKey: { x: string; y: string }; // Jubjub point, coordinates as decimal strings
  signature: {              // Jubjub Schnorr
    R: { x: string; y: string };
    s: string;              // scalar, decimal string
  };
};
```

The credential carries no email address, phone number, SSO account, or app identifier.

**Wire encoding (agreed 2026-12-10, open question #8).** Field elements, scalars and Jubjub point coordinates are decimal strings; 32-byte values are lowercase `Hex32` without `0x`.

**Signing message encoding: agreed 2026-12-10 (open question #20), verified on Preprod in Phase 1.**

```
msg       = H("vouch:cred:v1", version: Uint<8>, channel: Uint<8>, serial: Bytes<32>,
              holderCommitment: Bytes<32>, expiresAt: Uint<64>)          // persistentHash
msgField  = degradeToTransient(msg)                                      // one Field
signature = jubjubSchnorrSign(Vector<1, Field>, [msgField], issuerSecretKey)  // compact-runtime
```

The issuer and the wallet compute `msg` and `msgField` with the contract's exported pure circuit `credentialMessage(...)`. The circuit checks `jubjubSchnorrVerify<1>([msgField], signature, pinnedIssuerKey)`.

The issuer helper, the wallet and the circuit must produce byte-identical `msg` values. B ships a test vector in the credential fixtures that all three check against.

**Issuer trust rule (non-negotiable).** The circuit verifies the signature against the issuer public key **pinned in the contract** (set at deploy time, one key per channel). It must **never** trust `issuerPublicKey` from the credential. That field is only there so the wallet can show and pre-check which issuer signed the credential.

**Circuit checks (B):** the signature is valid under the pinned key for `channel`; `channel` equals the requested channel; `holderCommitment == H("vouch:holder:v1", walletSecret)`; `expiresAt >= deadline`; the nullifier has not been seen before. Only then does it publish `expectedReceipt` with the channel.

**Issuer HTTP (A, open question #31).** Codes last five minutes and allow five verification attempts. The issuer checks and consumes the challenge atomically before calling B's `signCredential({ channel, holderCommitment, expiresAt }, issuerKey)`.

```
POST {issuerOrigin}/v1/challenges
body: { channel: "email" | "sms", destination: string, holderCommitment: Hex32 }
201 → { id: string, expiresAt: number } (OTP expiry in unix seconds)
400 → invalid input · 429 → rate limited · 503 → delivery or service unavailable

POST {issuerOrigin}/v1/challenges/{id}/verify
body: { code: string } (six decimal digits)
200 → CredentialV1 as the response body
400 → invalid code or challenge unknown, expired, used, or out of attempts
503 → service unavailable
```

The separate domain-policy issuer accepts email only. For an address outside its configured domains, challenge creation returns `400 { "error": "domain_not_allowed" }` before creating or delivering a challenge. It uses its own signing key and the same credential format.

The issuer accepts the configured wallet Origin for browser requests and preflights, and returns 403 for foreign Origins. Requests without an Origin header are accepted when the Host matches the issuer. The key and commitment used for signing are bound to the channel and holder commitment in the stored challenge. The credential has its own expiry, separate from the OTP expiry.

### c) SSO to Midnight receipt reader (B defines, A calls server-side): DRAFT

```ts
type ReceiptQuery = {
  expectedReceipt: Hex32;
  channel: "email" | "sms";
  network: "preprod";        // must match the reader's configured network or the reader returns unavailable
  contractAddress: string;   // must match the pinned contract
};

type ReceiptResult =
  | { status: "pending" }                                         // not on chain (yet), or not finalized
  | { status: "finalized"; txId: string; blockHeight: number }    // exact receipt + channel match, finalized
  | { status: "unavailable"; reason: "network_error" | "indexer_error" | "wrong_network" | "contract_not_found" };

interface ReceiptReader {
  check(q: ReceiptQuery): Promise<ReceiptResult>;
}
```

Rules:
- **Only `finalized` releases the claim.** A receipt that is on chain but was recorded with a different channel counts as `pending` and never as `finalized`.
- `pending` after the deadline means A's SSO gate fails the request. The reader itself does not track deadlines.
- `unavailable` must never be treated as success. Ordinary sign-in keeps working without Vouch (docs/plan).

---

## 4. Fixtures

Each side builds against fakes until integration.

| Fixture | Built by | Used by | Location |
| --- | --- | --- | --- |
| Deterministic fake credential, plus a **test-only** Jubjub keypair and a signing-message test vector | B | A (issuer tests), B (wallet, circuit) | `packages/credential/fixtures/` |
| Fake receipt reader (returns pending, finalized or unavailable from a script) | B | A (SSO claim gate tests) | `packages/receipt-reader/fake/` |
| Fake handoff endpoint (serves `HandoffRequest` and accepts the receipt POST) | A | B (wallet) | `packages/sso/fixtures/fake-handoff/` |

The fixture keys are throwaway test values and are labelled that way. Real issuer keys never go in the repo.

---

## 5. Status board

States: draft → agreed → implemented → integrated.

| Interface | Status |
| --- | --- |
| Key derivations (holderCommitment, expectedReceipt) | draft |
| a) SSO to wallet handoff | implemented |
| b) Credential format and signing message | implemented |
| c) Receipt reader | draft |
| Domain-policy issuer routing and error code | implemented |

---

## 6. Change rule

Whoever changes an interface updates `SHARED.md` **in the same commit**, updates the status board, and **tells the other engineer** directly. A change to an interface that is already `agreed` or later needs the other engineer's OK before it merges.

`.agent/` files are shared; edit only your own section of `current-state.md`, and tag open questions with an owner.

---

## 7. Open decisions

Tracked in detail in `.agent/open-questions.md`.

1. **Use case:** what fact the demo proves, and what the demo app does with it.
2. **Per-person uniqueness tag:** whether the credential carries a stable per-person tag (needed for one-person-one-action), and how that fits with the nullifier. Not part of the credential format yet.
3. **Per-request secret vs one-person-one-vote:** the roadmap's fresh secret per request gives unlinkability, but it does not stop one person from acting many times.
4. **Tally on chain or off chain:** whether any count or aggregate lives in the contract.
5. **SMS vs email-only for the hackathon.** Proposal: **email only**. The SMS channel value stays in the format.
