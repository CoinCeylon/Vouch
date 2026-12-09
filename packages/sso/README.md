# @vouch/sso

**Owner: Engineer A**

The OpenID Connect provider (`oidc-provider`) with mandatory user-verified passkeys (SimpleWebAuthn), sessions, client registration, consent, pending contact-verification interactions, the wallet handoff endpoints, and the claim gate that calls B's receipt reader.

- Interfaces: SHARED.md §3a (defines), §3c (consumes)
- Provides `fixtures/fake-handoff/` for B's wallet. Builds against B's fake receipt reader.

## Local passkey SSO walkthrough

With Node.js 22 LTS or a later LTS release, run `npm ci` and `npm run sso`.
Open http://127.0.0.1:3001 in a browser with a passkey authenticator. Choose
**Sign in**, **Create a passkey**, and **Use a passkey**, then allow the reference
app to sign in. The final page shows your pairwise account ID. To repeat the flow
with the same passkey, clear site cookies for both hosts while keeping the
server running, then choose **Use a passkey**.

- The authenticator holds the private key and handles the PIN or biometric prompt.
- The provider at http://localhost:3000 holds public credentials, one-time
  challenges, and the OIDC session. A separate assertion signs the user in
  after enrollment.
- The reference app keeps the PKCE verifier, state, and nonce on the server
  during sign-in. After checking the signed ID token, it stores the pairwise
  subject behind its own session cookie.

Read [identity-provider.js](src/identity-provider.js) for the provider routes,
[reference-app.js](src/reference-app.js) for the app routes, and
[passkey.js](src/passkey.js) for the browser ceremony. The servers
bind to loopback and use temporary state. Restarting clears enrollments,
grants, and sessions. Old passkeys may still appear in your authenticator.
