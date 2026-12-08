# @vouch/wallet

**Owner: Engineer B**

The browser wallet, served on its own origin. It receives the SSO handoff, creates a fresh `walletSecret`, runs the OTP flow with the issuer, stores pending credentials locally (and clears them after use or expiry), registers the expected receipt with SSO, proves locally and submits through the Midnight extension, and shows status.

- Interfaces: SHARED.md §3a (consumes), §3b (consumes)
- Builds against A's fake handoff (`packages/sso/fixtures/fake-handoff/`) and the credential fixtures until integration.
- **Origin allowlist:** the wallet accepts the `sso` origin from the handoff URL only if it is in a configured allowlist. Otherwise it refuses, makes no request to that origin, and shows an error (SHARED.md §3a).
