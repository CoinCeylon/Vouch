# @vouch/sdk

**Owner: Engineer A**

A server-side TypeScript SDK that wraps `openid-client`: `beginSignIn`, `completeSignIn`, `logout`. It uses Authorization Code + S256 PKCE, state and nonce, and returns the pairwise `sub`, the auth context and any `verified_email_control` / `verified_phone_control` claim.
