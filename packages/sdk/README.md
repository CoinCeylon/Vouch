# @vouch/sdk

Server-side TypeScript SDK for Node.js 22+. Build it from the repository root with `npm run build`. The demo uses it as an npm workspace dependency.

```ts
import { createVouchClient } from '@vouch/sdk';

const client = await createVouchClient({
  issuer: new URL(issuerUrl),
  clientId,
  clientSecret,
  redirectUri: new URL(redirectUrl),
  postLogoutRedirectUri: new URL(signedOutUrl),
  transactions,
});
```

- `beginSignIn({ browserBinding, forceReauth })` returns the URL to redirect to. Use a server-controlled opaque browser binding, for example a random value in an HttpOnly, SameSite=Lax cookie. Set `forceReauth` to require a new passkey assertion.
- `completeSignIn({ callbackUrl, browserBinding })` returns `issuer`, `subject`, `authenticatedAt` in Unix seconds, and `logoutHint`. Construct the callback URL from the registered callback and the incoming query. Map the issuer and subject to an app account. Create an app-owned session and store the logout hint server-side. Handle `VouchError.code` when sign-in is denied, the callback is invalid, or the provider is unavailable.
- `logout({ logoutHint })` builds the provider redirect. Handle logout in a same-origin POST. End your local session before redirecting to Vouch, and make the registered return page display-only.

Implement `TransactionStore.save` and `TransactionStore.take` using your app's server-side store. `take` must atomically delete and return only a row matching both state and browser binding. Use `expiresAt` to prune stale entries. The SDK also checks expiry during the callback. Keep the verifier, nonce, client secret and tokens out of browser storage and logs. Set `allowLoopbackHttp` only for local development.

To request a verified contact claim, pass `verification: 'email'` or `verification: 'sms'` to `beginSignIn`. With a provider that enables contact verification, `completeSignIn` returns the same channel in `verification` after validating the matching boolean claim in the signed ID token. A missing or false claim fails the callback. See the [local contact demo](../../apps/demo/README.md).

See the [working demo](../../apps/passkey-demo/README.md) for routes and cookies.
