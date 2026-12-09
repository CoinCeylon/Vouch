# @vouch/sso

**Owner: Engineer A**

The OpenID Connect provider (`oidc-provider`) with mandatory user-verified passkeys (SimpleWebAuthn), sessions, client registration, consent, pending contact-verification interactions, the wallet handoff endpoints, and the claim gate that calls B's receipt reader.

- Interfaces: SHARED.md §3a (defines), §3c (consumes)
- Provides `fixtures/fake-handoff/` for B's wallet. Builds against B's fake receipt reader.

See the [passkey demo](../../apps/passkey-demo/README.md) for the local walkthrough.
From this package, `npm run sso` also launches it after dependencies are installed.

The [provider routes](src/identity-provider.js) and [browser passkey ceremony](src/passkey.js) live here.
