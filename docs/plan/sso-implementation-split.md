# Two-engineer implementation split for the SSO pilot

## Ownership

**Engineer A owns SSO, the app SDK, and the OTP issuer service. Engineer B owns the browser wallet, credential format, Compact contract, and Midnight verification.** This puts the OTP APIs and delivery adapters with the backend work, while one engineer owns the full proof path from wallet to finalized receipt. Both engineers can demonstrate their work independently before connecting the systems. [SSO roadmap](sso-roadmap.md)

| Engineer A · SSO and issuer services | Engineer B · Wallet and Midnight |
| --- | --- |
| OIDC provider, mandatory user-verified passkeys, sessions, client registration, and consent | Browser wallet, credential storage, local proving, and Midnight extension integration |
| TypeScript SDK and reference relying-party app | Versioned credential codec and signing helper, Compact circuit, deployment, and receipt reader |
| OTP challenge storage, rate limits, email and SMS delivery adapters, and deployable issuer kit | Wallet-side OTP flow and verification that the issuer, wallet, and circuit interpret credentials identically |
| SSO handoff endpoints, pending request state, and release of verified-contact claims | Wallet-side handoff, receipt registration, proof submission, and status UI |

## Agree on three interfaces first

1. **SSO ↔ wallet.** A defines an authenticated, one-time handoff that gives B’s wallet the requested channel, nonce, and deadline. The wallet registers its expected receipt before submission. A binds that receipt to the pending SSO interaction and owns its expiry and consumption. B builds against a fake SSO endpoint until A’s implementation is ready.
2. **Issuer ↔ wallet and contract.** B owns the versioned credential format, signing helper, and a deterministic test fixture. A owns the OTP HTTP endpoints and calls the helper only after successfully consuming a challenge. B can use locally signed fixture credentials while A builds delivery and persistence.
3. **SSO ↔ Midnight.** B supplies a server-side receipt reader that checks the expected digest and channel on the pinned network and contract, and distinguishes pending, finalized, and unavailable results. A builds and tests the SSO gate against a fake reader first. Only a finalized match can release the claim.

Merge the interface definitions and fixtures first. Give each engineer ownership of their package directories. A coordinates root workspace and lockfile changes in small PRs so dependency edits can land without blocking either track.

## Delivery sequence

| Checkpoint | Engineer A | Engineer B | Exit condition |
| --- | --- | --- | --- |
| **First vertical slices** | Complete a passkey-to-OIDC sign-in through the reference app | Compile, deploy, prove, and read a holder-bound receipt on Midnight Preprod | Two working demos with no dependency on each other |
| **Build against fixtures** | Finish the SDK, OTP service, and claim gate using the fake receipt reader | Finish the wallet flow using the issuer fixture and fake handoff | Each track can run its integration tests independently |
| **Integrate one channel** | Connect the real handoff and email issuer. Own the end-to-end app test | Connect the real wallet and receipt reader. Verify the submitted proof and finalization | A relying app receives the verified-email claim only after a real proof finalizes |
| **Finish the pilot** | Enable SMS, package the issuer kit, and test SSO across two apps | Verify SMS proofs, replay rejection, and failure handling. Document wallet and prover setup | Both channels work, and ordinary sign-in still succeeds during issuer or Midnight outages |

Integrate **email first** to validate the common path before SMS delivery setup enters the critical path. Both engineers review the first end-to-end flow together. The release tests must show that a receipt cannot satisfy a different login, an expired or reused credential fails, mandatory passkey verification cannot be skipped, and contact details and OTPs stay out of SSO logs, app tokens, and public receipts.
