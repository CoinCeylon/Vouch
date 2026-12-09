# Passkey demo

With Node.js 22 LTS or a later LTS release, run these commands from the repository root.

```sh
npm ci
npm run passkey-demo
```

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

The [reference app routes](src/reference-app.js) live in this workspace. The
[SSO package](../../packages/sso/README.md) owns the provider and passkey ceremony.
Both servers bind to loopback and use temporary state. Restarting clears enrollments,
grants, and sessions. Old passkeys may still appear in your authenticator.
