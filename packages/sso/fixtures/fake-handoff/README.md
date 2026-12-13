# Sign-in and wallet handoff

Vouch signs the user in with a passkey. In the planned email verification flow, a wallet will help the user prove control of an email address and the relying app will receive a boolean claim. The fixture lets the wallet exercise the handoff locally with a sample receipt.

## Passkey sign-in today

The relying app uses the SDK or its own OIDC client. After the provider verifies the passkey and the user consents, the app exchanges the authorization code server-side, validates the ID token, and creates its own session. The token gives the app a pairwise account ID, scoped to its OIDC sector. Follow the [two-app walkthrough](../../../../apps/passkey-demo/README.md) to try this flow.

```mermaid
sequenceDiagram
    participant Browser
    participant RelyingApp
    participant VouchSSO
    participant Authenticator

    Browser->>RelyingApp: Choose Sign in
    RelyingApp-->>Browser: Redirect with state, nonce, and PKCE challenge
    Browser->>VouchSSO: Start authorization
    VouchSSO-->>Browser: Request a passkey assertion
    Browser->>Authenticator: Ask the user to verify with their passkey
    Authenticator-->>Browser: Return signed assertion
    Browser->>VouchSSO: Submit assertion and approve consent
    VouchSSO-->>Browser: Redirect to app with authorization code
    Browser->>RelyingApp: Return code and state
    RelyingApp->>VouchSSO: Redeem code with PKCE verifier
    VouchSSO-->>RelyingApp: Return signed ID token with pairwise subject
    RelyingApp-->>Browser: Create app session
```

## Try the fake wallet handoff

From the repository root, using Node 22 or later:

```sh
npm ci
WALLET_ORIGIN=http://localhost:5173 npm run fake-handoff
```

Set `WALLET_ORIGIN` to your wallet's origin. The default is `http://localhost:5173`. The fixture listens on `http://127.0.0.1:3003`, with its port overridable via `FAKE_HANDOFF_PORT`. Add the fixture origin to the wallet's SSO allowlist and open the URL printed by the fixture. Its fragment passes the token and SSO origin to the wallet JavaScript without including them in the request for the wallet page. Each launch creates a fresh five-minute handoff. No PostgreSQL or Midnight services are needed for this fixture.

```mermaid
sequenceDiagram
    participant Developer
    participant FakeSSO
    participant Wallet

    Developer->>FakeSSO: Start fixture
    FakeSSO-->>Developer: Print wallet URL with handoff fragment
    Developer->>Wallet: Open printed URL
    Wallet->>FakeSSO: GET /v1/handoff/{token}
    FakeSSO-->>Wallet: Return channel, nonce, and deadline
    Wallet->>FakeSSO: POST /v1/handoff/{token}/receipt with expectedReceipt
    FakeSSO-->>Wallet: Return 204 and consume token
    Wallet->>FakeSSO: Retry registration with same token
    FakeSSO-->>Wallet: Return 410
```

You can also exercise the endpoints without a wallet. Copy `token` from the printed URL fragment. The example uses a sample digest.

```sh
read -r -p 'Handoff token: ' token
handoff="http://127.0.0.1:3003/v1/handoff/$token"
curl -fsS "$handoff"
curl -i "$handoff/receipt" \
  -H 'Content-Type: application/json' \
  --data '{"expectedReceipt":"abababababababababababababababababababababababababababababababab"}'
curl -i "$handoff"
```

| Request | Result |
| --- | --- |
| Read a live token | `200` with the draft `HandoffRequest`. Reads can be repeated. |
| Register a lowercase 64-character hex `expectedReceipt` | `204`. Registration consumes the token. |
| Supply an invalid receipt | `400`. The token stays live until expiry. |
| Use an unknown token | `404`. |
| Use an expired or consumed token | `410`. |
| Send a browser request from another origin | `403`. |

Run the fixture tests with `npm run test:fake-handoff`. The fixture accepts a sample receipt value and remains separate from the OIDC provider. It does not authenticate the wallet user or verify a proof.

## Planned email verification on Preprod

After passkey sign-in, an app requesting `verified_email_control` will trigger an authenticated handoff. The wallet will give the issuer the email address and a holder commitment, then use the signed credential and its private inputs to prove email control. SSO receives the expected receipt and checks it server-side. The relying app receives the boolean claim after the matching receipt finalizes. The [shared interfaces](../../../../SHARED.md) define what each service exchanges.

```mermaid
sequenceDiagram
    participant RelyingApp
    participant VouchSSO
    participant Wallet
    participant EmailIssuer
    participant User
    participant Midnight
    participant ReceiptReader

    RelyingApp->>VouchSSO: Request sign-in and verified email control
    VouchSSO-->>Wallet: Hand off through the signed-in browser
    Wallet->>VouchSSO: Read channel, nonce, and deadline
    Wallet->>EmailIssuer: Start challenge with email and holder commitment
    EmailIssuer-->>User: Deliver code by email
    User->>Wallet: Enter code
    Wallet->>EmailIssuer: Verify code
    EmailIssuer-->>Wallet: Return signed wallet-bound credential
    Wallet->>VouchSSO: Register expected receipt
    Wallet->>Midnight: Submit proof for verification
    Midnight-->>ReceiptReader: Expose finalized receipt through chain data
    VouchSSO->>ReceiptReader: Check expected receipt and channel on Preprod
    ReceiptReader-->>VouchSSO: Confirm finalized match
    VouchSSO-->>RelyingApp: Complete OIDC sign-in with verified email claim
```

The request waits for finalization until its deadline. An unavailable reader cannot release the claim. Ordinary passkey sign-in does not depend on the issuer or Midnight.
