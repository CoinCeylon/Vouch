# @vouch/sso

**Owner: Engineer A**

The OpenID Connect provider (`oidc-provider`) with mandatory user-verified passkeys (SimpleWebAuthn), sessions, client registration, consent, pending contact-verification interactions, the wallet handoff endpoints, and the claim gate that calls B's receipt reader.

- Interfaces: SHARED.md §3a (defines), §3c (consumes)
- Provides `fixtures/fake-handoff/` for B's wallet. Builds against B's fake receipt reader.
