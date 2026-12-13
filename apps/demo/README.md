# Local contact verification demo

## Two independent issuers on Preprod

The standard Docker stack keeps the generic email and SMS OTP issuer. Start the Domain Policy Issuer as a separate Compose project. It has its own PostgreSQL volume, API at `http://domain-issuer.localhost:3007`, demo inbox at `http://domain-inbox.localhost:3008`, and signing key. The published ports listen on loopback for the demo.

1. Copy the domain issuer settings from [`.env.example`](../../.env.example) into the root `.env` once. Set `VOUCH_DOMAIN_ISSUER_DIR` to the absolute path of a private directory outside the repo. Keep the decimal Jubjub scalar in `signing-key`, the 64-character hexadecimal OTP secret in `otp-secret`, and the separate PostgreSQL password in `db-password`. Reuse those files on every start. Compose mounts them as secrets from an owner-only directory.
2. Set `ISSUER_ALLOWED_EMAIL_DOMAINS` in `.env`. Use a comma-separated list and include any eligible subdomain explicitly. From the repo root, start the issuer with:

   ```sh
   docker compose --env-file .env -f apps/demo/compose.domain-issuer.yaml up --build -d --wait
   ```

3. Deploy the domain contract once with `npm run lace:domain` in `contracts/`. Enter only the issuer’s **public** key coordinates in the [Preprod deployment tool](../../contracts/README.md). The deployer pins this key and checks it against the on-chain state.
4. Set `VOUCH_DOMAIN_ISSUER_PROFILE` in the root `.env` to the single-line, single-quoted JSON from the example, with the deployed address and public key. Save the P6 stack credentials listed in `.env.example` in that same file. Run `npm run stack:up` from the repo root. Preflight and Compose load `.env` automatically, and Compose distributes the public profile to the wallet, relay, SSO, and demo site.

```json
{
  "issuerOrigin": "http://domain-issuer.localhost:3007",
  "inboxOrigin": "http://domain-inbox.localhost:3008",
  "contractAddress": "<64 lowercase hex characters>",
  "issuerPublicKey": { "x": "<decimal x>", "y": "<decimal y>" }
}
```

To derive the public key from the private file, run this from the repository root.

```sh
node --input-type=module -e '
  import { readFileSync } from "node:fs";
  import { issuerKeyFromDecimal, issuerPublicKeyOf } from "@vouch/credential";
  const scalar = readFileSync(process.argv[1], "utf8").trim();
  console.log(JSON.stringify(issuerPublicKeyOf(issuerKeyFromDecimal(scalar))));
' "$VOUCH_DOMAIN_ISSUER_DIR/signing-key"
```

Open `http://localhost:3001`. **Verify email** uses the original OTP issuer and releases `verified_email_control`. **Verify approved email domain** uses the separate domain issuer. Try `person@other.test` to see the wallet’s eligibility error, then `person@example.test` to complete the OTP challenge from the domain issuer’s demo inbox. After the domain receipt finalizes, Fernpost receives `verified_email_domain: true`. Both inboxes simulate delivery.

Stop the domain project independently with `docker compose --env-file .env -f apps/demo/compose.domain-issuer.yaml stop`. To hide the domain verification option, comment out `VOUCH_DOMAIN_ISSUER_PROFILE` in `.env` and restart the root stack.

## Local fixture walkthrough

The SDK and direct OIDC apps each support passkey sign-in and one optional contact claim per login. Email and SMS codes go to a separate loopback inbox. The wallet, credential signer, proof submission, and receipt reader are local fixtures. The demo sends no email, texts no phone numbers, and makes no Midnight requests.

## P3 S1 with B's wallet

1. Create separate PostgreSQL 17 databases for SSO and issuer using the commands below. At the root run `npm ci` and `npm run configure-passkey-demo -- /absolute/path/to/vouch-local.json` once, or reuse an existing local configuration.
2. In the SSO terminal, export `VOUCH_CONFIG=/absolute/path/to/vouch-local.json` and `DATABASE_URL=postgresql://postgres:vouch-local@127.0.0.1:55473/vouch`. Run `npm run p3:sso`. For Preprod claim release, first export `VOUCH_CONTRACT_ADDRESS` with B's newly deployed address and `BLOCKFROST_PROJECT_ID` with a Midnight Preprod project ID. With neither set, the handoff works and the claim gate reports that the receipt reader is unavailable.
3. In the issuer terminal, export `ISSUER_DATABASE_URL=postgresql://postgres:vouch-local@127.0.0.1:55473/vouch_issuer` and load both `VOUCH_ISSUER_SK_EMAIL` and `VOUCH_ISSUER_SK_SMS` from your private environment as decimal scalars. Run `npm run p3:issuer`. The issuer is `http://issuer.localhost:3004`. After the wallet requests a code, read the challenge ID from the response to `POST /v1/challenges` in the browser's Network panel and open `http://inbox.localhost:3005/message/<challenge-id>`.
4. Run B's wallet at `http://localhost:5173` with `VOUCH_FAKE_A=0`. Include `http://localhost:3000` in `VITE_SSO_ALLOWLIST` and set `VITE_ISSUER_ORIGIN=http://issuer.localhost:3004`. Open `http://127.0.0.1:3001`, choose **Verify email**, sign in with a passkey, approve consent, then choose **Open wallet**. The SSO command already starts the relying app. After the on-chain receipt is indexed, return to the SSO tab and choose **Check verification**.

The P3 launchers use real Jubjub signing and a local delivery inbox. The launch commands in the next section start the separate fixture-only pilot.

## Start the demo

Use Node.js 22 LTS, Chromium with a passkey authenticator, and two PostgreSQL databases. For a disposable local setup:

```sh
docker run --rm --name vouch-contact-db -d \
  -e POSTGRES_PASSWORD=vouch-local -e POSTGRES_DB=vouch \
  -p 127.0.0.1:55473:5432 postgres:17
docker exec vouch-contact-db pg_isready -h 127.0.0.1 -U postgres -d vouch
docker exec vouch-contact-db createdb -U postgres vouch_issuer
```

Repeat the readiness check if PostgreSQL is still starting. From the repository root, run:

```sh
npm ci
npm run configure-passkey-demo
export VOUCH_CONFIG="$PWD/.env.vouch.json"
export DATABASE_URL="postgresql://postgres:vouch-local@127.0.0.1:55473/vouch"
export ISSUER_DATABASE_URL="postgresql://postgres:vouch-local@127.0.0.1:55473/vouch_issuer"
npm run contact-demo
```

Generate the configuration once. If you already generated it for the passkey demo, reuse that file. Stop the passkey-only demo before running this launcher because they share local ports.

## Try email and SMS

1. Open the SDK app at `http://127.0.0.1:3001` and choose **Verify email**. Enroll and use a passkey if prompted, approve app consent, then choose **Open wallet**.
2. Enter a sample email such as `person@example.test`. Choose **Send code** and open the local inbox from the wallet page. Enter the displayed code in the wallet and choose **Verify and submit demo proof**.
3. Return to the sign-in tab and choose **Check verification**. The app displays `verified_email_control: true`.
4. Open the direct OIDC app at `http://direct.localhost:3002` and choose **Verify phone**. Repeat with a sample E.164 number such as `+12025550142`. The app displays `verified_phone_control: true`.
5. Choose **Sign in** on either app. The app completes ordinary sign-in without requesting a fresh contact claim. Requesting a contact claim again starts a new verification.

```mermaid
sequenceDiagram
    participant RelyingApp
    participant VouchSSO
    participant WalletStub
    participant OTPIssuer
    participant LocalInbox
    participant ReceiptStub
    RelyingApp->>VouchSSO: Authorize with one contact scope
    VouchSSO-->>WalletStub: Open wallet after passkey sign-in and consent
    WalletStub->>VouchSSO: Read the handoff
    WalletStub->>OTPIssuer: Start a code challenge
    OTPIssuer->>LocalInbox: Store the code for the user
    WalletStub->>OTPIssuer: Verify the entered code
    OTPIssuer-->>WalletStub: Return the fixture credential
    WalletStub->>VouchSSO: Register the expected receipt
    WalletStub->>ReceiptStub: Submit the local proof
    VouchSSO->>ReceiptStub: Check the exact registered receipt
    ReceiptStub-->>VouchSSO: Finalized
    VouchSSO-->>RelyingApp: Complete OIDC with the requested boolean claim
```

## Integration points

The issuer package accepts a delivery adapter and a `signCredential` function. The demo injections use the inbox and the fixture signer. The SSO provider accepts a wallet origin, pinned contract address, and a `receiptReader.check(query)` adapter. The wallet stub uses the actual handoff and issuer HTTP endpoints. Its SHA-256 derivations and fixture HMAC are local stand-ins for Compact and Jubjub, and its simulated prover runs on the wallet origin. B’s wallet will perform the real derivation and proof submission.

The provider authorizes a contact claim for the individual OIDC interaction. It reserves the digest when the wallet registers it, then associates a finalized result with a fresh grant. Old handoff rows expire while the digest reservation prevents reuse. See the [draft interfaces](../../SHARED.md).

Run `npm run test:contact` with both database environment variables set. For the Chromium integration test, stop the demo launcher, keep the databases and configuration, and run `npm run test:contact:browser`. Use a fresh issuer database or wait for its rate-limit window before running the same browser test repeatedly. Set `CHROMIUM_PATH` if the executable is not named `chromium`.
