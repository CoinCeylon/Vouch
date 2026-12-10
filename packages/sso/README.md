# @vouch/sso

Vouch's OpenID Connect provider for operator-registered confidential web applications. The provider supports the `openid` scope, Authorization Code with S256 PKCE, UserInfo, pairwise subjects, and RP-initiated logout. Passkey user verification is required for both enrollment and authentication.

## Local pilot

Follow the [two-app walkthrough](../../apps/passkey-demo/README.md). Run `npm run sso` from the root to serve just the provider, or `npm run passkey-demo` to start the provider and both demo apps together.

See the [sign-in and wallet handoff walkthrough](fixtures/fake-handoff/README.md) for sequence diagrams and a local fixture that B’s wallet can use.

The [local contact demo](../../apps/demo/README.md) adds email and SMS verification with a local inbox and stubs for the wallet and receipt reader. Its launcher supplies the contact adapters explicitly. The standalone provider remains a passkey-only configuration.

## Deploy the provider

1. Create a PostgreSQL database for Vouch. The database role needs access to the Vouch tables and permission to create them on first start. Start with an empty database and enroll new passkeys.
2. Prepare a private JSON configuration using `npm run configure-passkey-demo` as a starting point. Set `issuer` to the external HTTPS origin. The WebAuthn RP ID defaults to its hostname. Keep `cookieSecret`, `subjectSecret`, and the private RSA JWK in `signingKey` stable across restarts. Changing the issuer or RP ID requires new enrollment. Changing the subject secret gives users different app-facing IDs.
3. Register each app in `clients` with `id`, `name`, `secret`, `redirectUri`, and `postLogoutRedirectUri`. Use exact URLs and independent secrets. The callback hostname defines the OIDC sector for these single-callback clients. Keep the config and individual client secrets out of version control.
4. Export `VOUCH_CONFIG` as an **absolute** path, `DATABASE_URL` as the PostgreSQL connection string, and optionally `PORT` (default 3000). Run `npm ci` and `npm run sso` from the root. Startup applies the checked-in schema. Back up the database and keep the configuration secrets separately.
5. Use one loopback-bound provider behind a trusted HTTPS reverse proxy. Preserve the public Host, replace forwarded headers with trusted values, and send `X-Forwarded-Proto: https`. Disable query-string and body logging on auth routes. Check readiness at `/.well-known/openid-configuration`.

## Integrate without the SDK

Discover endpoints at the configured issuer's `/.well-known/openid-configuration`. Start an authorization code request with `scope=openid`, an S256 PKCE challenge, state, nonce, and the registered redirect URI. On return, match state to a one-time server-side transaction bound to that browser. Exchange the code with the verifier and `client_secret_basic`. Validate the signed ID token, including issuer, audience, expiration, and nonce. Use `(iss, sub)` for the app account and the `auth_time` claim for freshness. For fresh authentication request `prompt=login` and `max_age=0`.

For logout, clear the local session and redirect to the discovered `end_session_endpoint` with an `id_token_hint` and the registered `post_logout_redirect_uri`. Once the user confirms, Vouch ends its SSO session. Other apps retain their local sessions. The [direct OIDC example](../../apps/passkey-demo/src/direct-oidc.js) implements these steps with `openid-client`.
