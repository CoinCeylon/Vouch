# Current state

Each engineer edits only their own section.

## B (Nisith)

- **Date:** 2026-12-08
- **Stage:** scaffold only. Folders, READMEs, SHARED.md, CLAUDE.md, AGENTS.md, .gitignore, .env.example. No code, no package.json.
- **Interfaces:** all DRAFT (see the SHARED.md status board).
- **Next:** Phase 1 vertical slice. Pin the Midnight toolchain, compile a holder-bound receipt contract, deploy it to Preprod, prove, read the receipt. Verify the signing-message encoding and Jubjub Schnorr verification in Compact.

## A (friend)

- **Date:** 2026-12-10
- **Stage:** Local passkey SSO setup verified. The PostgreSQL-backed provider runs with the TypeScript SDK demo and a second app that speaks standard OIDC.
- **Toolchain verified:** Node 22.24.0 LTS, npm 12.2.0 workspaces, PostgreSQL 17.11, and Chromium 156 with a virtual authenticator. The application dependency versions are recorded in SHARED.md §2.
- **Checks passed:** SDK build, passkey enrollment and sign-in, SSO across both apps with distinct pairwise IDs, forced reauthentication, provider logout, and session, credential, and pairwise ID persistence across a provider restart.
- **Wallet fixture:** The local fake handoff serves the draft request and accepts a single receipt registration. Fixture tests and the documented command-line walkthrough passed. The fixture README explains the current sign-in flow, the fixture, and the planned Preprod integration.
- **Contact pilot:** Implemented authenticated email and SMS handoffs, the OTP issuer, per-login OIDC claims, and SDK/direct demos. The local launcher uses a loopback inbox, stub wallet, fixture signer, and simulated Preprod receipt reader. Browser verification covers both channels, and PostgreSQL tests cover expiry, throttling, and replay.
- **Next:** Share the handoff status semantics with B, agree the draft interfaces, then replace the demo signer, wallet, and receipt reader with B’s components.
