# Vouch

**Verify, don't collect.** A book club wants to know whether a member controls a phone before accepting an event RSVP. Why should it have to store the number? Vouch gives the app a verified answer and an account ID specific to that app. The phone number stays out of the sign-in response.

**UniHack 2026** · University of Moratuwa · Midnight Preprod prototype · [Apache 2.0](LICENSE)

[Watch demo](#watch-demo) · [Run locally](#quick-evaluation) · [Run on Preprod](#full-midnight-preprod-stack) · [Test](#testing) · [Evidence](#preprod-evidence) · [Sustainability](#sustainability) · [Developer wiki](https://github.com/CoinCeylon/Vouch/wiki)

## Watch demo

[Play the demonstration video (MP4)](https://github.com/user-attachments/assets/f22a9f1a-14ff-4eb2-8e2a-5568b5759125)

https://github.com/user-attachments/assets/f22a9f1a-14ff-4eb2-8e2a-5568b5759125

**For judges** — The [local walkthrough](#quick-evaluation) runs without private deployment credentials. The [full Docker stack](#full-midnight-preprod-stack) uses real credentials and zero-knowledge proofs on the test network. Both paths simulate email and SMS delivery. Use fictional contact details.

## Who it serves

- **App developers** building communities, review sites and marketplaces with in-app chat can check contact control without adding an address or phone field to their user database.
- **Members** can sign in with a passkey, review the requested check and approve what the app receives.
- **Issuers** such as email or SMS providers can check a code and sign a credential. An independent domain issuer can also check whether a mailbox belongs to an approved domain.

An app that needs to call the customer or send delivery updates still needs a separate way to obtain those details.

## Key features

| Capability | What it enables |
|---|---|
| Passkeys and OpenID Connect | Passwordless sign-in through a server-side TypeScript SDK or a direct OIDC client |
| Pairwise subjects | The same account receives a different identifier at each client |
| Optional verification | Request phone control, email control or approved-domain eligibility. Ordinary sign-in requests no new proof. |
| Zero-knowledge verification | Midnight checks the credential and records a receipt without publishing the contact destination |
| Two proving options | A hosted relay sponsors fees, or a user can prove locally with Lace and a local proof server |

## How Midnight fits

The issuer sees the destination but does not need the app account. Vouch SSO knows the account and requesting app but does not need the destination. A receipt derived from a fresh wallet secret and the sign-in request connects the proof to the correct login.

```mermaid
flowchart LR
    App[Web app] <-->|OpenID Connect| SSO[Vouch SSO]
    SSO <-->|Handoff and expected receipt| Wallet[Browser wallet]
    Wallet <-->|Code check and credential| Issuer[Independent issuer]
    Wallet -->|Hosted proving| Relay[Relay and prover]
    Wallet -->|Local proving| Lace[Lace and local prover]
    Relay -->|Proof| Chain[Midnight Preprod]
    Lace -->|Proof| Chain
    SSO -->|Read finalized receipt| Chain
```

### One phone verification

```mermaid
sequenceDiagram
    participant A as App
    participant S as Vouch SSO
    participant W as Wallet
    participant I as Issuer
    participant M as Midnight
    A->>S: Request phone verification
    S->>W: Hand off after passkey and consent
    W->>I: Phone number and holder commitment
    I-->>W: Signed credential after a valid code
    W->>S: Register expected receipt
    W->>M: Submit proof locally or through relay
    M-->>S: SSO reads the finalized receipt and channel
    S-->>A: Authorization code
    A->>S: Exchange code with PKCE
    S-->>A: Signed token with pairwise subject and verified claim
```

The [Compact contract](contracts/src/vouch-claim.compact) checks the signature against the public key pinned for the channel, the wallet binding, expiry and deadline. It records a single-use marker (nullifier) to prevent credential replay. The public ledger lets separate parties check the same receipt and reuse rules. SSO releases the claim only after the matching receipt finalizes on the configured contract. An ordinary email receipt cannot satisfy the independent domain policy.

**Trust limits.** The issuer is trusted to perform the code check. Control of a destination does not establish legal identity or uniqueness. A hosted relay temporarily handles the credential and one-time secret. If SSO, relay and issuer pool their observations, they could link an app account to a number. Local proving removes that relay path. See [service separation](docs/separation.md) and [privacy boundaries](https://github.com/CoinCeylon/Vouch/wiki/Architecture-and-Privacy).

## Quick evaluation

Use this path to exercise real passkeys, consent, OTP handling and SDK callbacks without operator keys. The wallet, credential signature, proof and receipt reader are simulated. No transaction is submitted.

### Install and configure

Use Bash, Git, OpenSSL, Node.js 22.12 or newer in the 22.x line, npm, Docker and Chrome with a passkey authenticator. Leave ports 3000–3005 and 55473 free. Stop the full stack first if it is running. From a fresh checkout, keep the same terminal open for all steps.

```bash
git clone https://github.com/CoinCeylon/Vouch.git
cd Vouch
npm ci
npm run build
```

Create separate disposable PostgreSQL databases for SSO and the issuer. The password below is generated locally.

```bash
export POSTGRES_PASSWORD="$(openssl rand -hex 24)"
docker run --rm -d --name vouch-walkthrough -e POSTGRES_PASSWORD \
  -e POSTGRES_DB=vouch -p 127.0.0.1:55473:5432 postgres:17
until docker exec vouch-walkthrough pg_isready -h 127.0.0.1 -U postgres -d vouch; do sleep 1; done
docker exec vouch-walkthrough createdb -U postgres vouch_issuer
export DATABASE_URL="postgresql://postgres:$POSTGRES_PASSWORD@127.0.0.1:55473/vouch"
export ISSUER_DATABASE_URL="postgresql://postgres:$POSTGRES_PASSWORD@127.0.0.1:55473/vouch_issuer"
npm run configure-passkey-demo
export VOUCH_CONFIG="$PWD/.env.vouch.json"
npm run contact-demo
```

Generate the private configuration once. On later runs reuse the file and skip `configure-passkey-demo`.

### Verify the result

1. Open [the SDK app](http://127.0.0.1:3001), choose **Verify email**, register or use a passkey and approve consent.
2. Open the wallet, enter `reader@example.test` and request a code. Follow the local inbox link. Enter the six digits and submit the simulated proof.
3. Return to the sign-in tab and check verification. Expect `verified_email_control: true` and an app-specific subject. Try **Verify phone** with `+12025550142` to see the phone claim.
4. Stop the launcher with Ctrl+C. Keep the databases running for [tests](#testing). When finished, `docker stop vouch-walkthrough` discards the disposable databases.

[Local walkthrough](https://github.com/CoinCeylon/Vouch/wiki/Local-Development-and-Mock-Testing) · [Troubleshooting](https://github.com/CoinCeylon/Vouch/wiki/Testing-and-Troubleshooting)

## Full Midnight Preprod stack

Use this path for the designed app, isolated Docker services, real issuer signatures and on-chain verification. A clean checkout alone cannot sign for the existing deployment. Judges without operator credentials can use the local path and [recorded evidence](#preprod-evidence).

### Prerequisites and credentials

Start with the same checkout and Node version. Stop the local launcher. Install Docker Compose 2.23+, Compact 0.37.0 with the `compact` command and allow at least 20 GB free. Leave ports 3000, 3001, 3004–3006 and 5173 available. Run from the repository root.

```bash
npm ci
(cd contracts && npm ci && npm run compile:s7a)
npm run stack:init
```

Initialization creates local secrets outside the repository under `$HOME/.config/vouch/p6`. Provide the remaining values through the P6 section of a private root `.env` using [the template](.env.example). Exported shell values take precedence. Never commit keys or use a mainnet wallet.

| Required values | Purpose |
|---|---|
| `BLOCKFROST_PROJECT_ID` | Midnight Preprod access |
| `VOUCH_ISSUER_SK_EMAIL`, `VOUCH_ISSUER_SK_SMS` | Operator-provisioned decimal signing scalars matching the pinned public keys |
| `VOUCH_SPONSOR_SEED`, `VOUCH_SPONSOR_STATE_PASSWORD` | Hosted only. Dedicated sponsor wallet with test DUST and its snapshot password |

### Start and verify

```bash
npm run stack:preflight
npm run stack:up
npm run stack:check
```

Resolve preflight failures first. Startup builds and waits for the containers. The checks inspect service health, network boundaries and secret mounts. Wait for [relay readiness](http://relay.localhost:3006/health) if the sponsor is syncing.

Open [the Docker demo](http://localhost:3001) in Chrome. Choose **Verify phone**, authenticate and approve consent. Enter `+12025550142`, request a code, retrieve it from [the simulated inbox](http://inbox.localhost:3005) and select **Submit verification** after the code check. Wait for finalization. The app should unlock event RSVPs without displaying the number.

Use `npm run stack:logs` to follow progress. Stop following with Ctrl+C. Run `npm run stack:down` to stop the services while preserving their volumes.

**Local Lace option.** Set up [Lace and a local prover](packages/wallet/SETUP.md), then append `-- --no-relay` to each of the three commands above. Omit the sponsor values. Issuer credentials, Preprod access and test DUST are still required.

[Full setup guide](https://github.com/CoinCeylon/Vouch/wiki/Getting-Started) · [Independent domain issuer](apps/demo/README.md#two-independent-issuers-on-preprod)

## Testing

Run from the root after installation. For database tests use disposable databases only. Without both database URLs some cases skip.

```bash
npm run build
npm run test:p6
npm run test:contact
```

The P6 suite covers credentials, wallet, relay, SSO and issuer. The contact suite overlaps with it. Use fresh database pairs between suites to avoid rate limits and state from earlier runs. Repeat the disposable database steps above with a fresh container after stopping the old one.

For the browser test use the local configuration and fresh databases, stop both launchers and leave the ports free. Set `CHROMIUM_PATH` to the Chromium executable if it is not named `chromium`.

```bash
npm run test:contact:browser
```

Expect email and SMS success, fresh consent, ordinary login without a contact claim and rejection of a signed token missing its requested claim. This browser test uses fixture proofs.

## Preprod evidence

The team recorded these end-to-end runs on 12 December 2026. Durations include proving and waiting for confirmation. They are individual observations on the test network.

| Run | Time | Block | Transaction ID |
|---|---:|---:|---|
| Automated end-to-end test | 33.0 s | 3807479 | `00ff671428e10c9bc29aa615452834a066a1c89f0a3141aee0ad7e6dc8dabd4b1e` |
| Email, by hand in Chrome | 29.6 s | 3807501 | `007a20c3aae9198b968b054a9d56e22a0f4a86b33ce1d83711a01b3e2ca4199d49` |
| Phone, by hand in Chrome | 37.4 s | 3807522 | `00ee3528dcfb8677b836f06c59950cc63b3a1f7f94f3b0196208c4eeb31932d53b` |

[Public contract address and pinned keys](packages/credential/deployments/preprod-p3.json) · [Recorded results](.agent/open-questions.md)

## Add Vouch to an app

The server-side SDK is a private workspace package. After [client registration](https://github.com/CoinCeylon/Vouch/wiki/Relying-Party-Onboarding), use the configured client in two separate routes. Keep the browser binding and login transaction tied to the same browser.

```ts
import type { createVouchClient } from '@vouch/sdk'

type Client = Awaited<ReturnType<typeof createVouchClient>>

export function begin(client: Client, browserBinding: string) {
  return client.beginSignIn({ browserBinding, verification: 'sms' })
}

export async function complete(client: Client, browserBinding: string, callbackUrl: URL) {
  const result = await client.completeSignIn({ callbackUrl, browserBinding })
  if (result.verification !== 'sms') throw new Error('Phone verification required')
  return { issuer: result.issuer, account: result.subject }
}
```

Redirect to the URL returned by `begin`. Build the callback URL from the registered address and the incoming query. Keep the logout hint server-side if using provider logout.

[Express tutorial](https://github.com/CoinCeylon/Vouch/wiki/Relying-Party-Tutorial) · [SDK reference](https://github.com/CoinCeylon/Vouch/wiki/SDK-Reference) · [Issuer onboarding](https://github.com/CoinCeylon/Vouch/wiki/Issuer-Onboarding) · [Issuer tutorial](https://github.com/CoinCeylon/Vouch/wiki/Issuer-Tutorial)

## Sustainability

Our proposed customers are apps that need a verification decision and already communicate with users in-app. The app would pay per successful verification. Vouch would pay the issuer for delivering and checking the code, and support the hosted prover and fee sponsor. Users would pay no hosted verification fee.

Our pilot hypothesis is LKR 1 per email check and LKR 3 per phone check. These are proposed prices. We have no confirmed commercial rates or revenue to report. A pilot with an issuer and two or three apps would measure completion, retries, actual cost per success and willingness to pay before expanding.

[Adoption brief and cost model](docs/adoption-brief.md)

## Next steps and team

The prototype runs on Midnight Preprod only. Next steps include connecting a delivery partner, measuring real delivery and proof costs, and packaging the SDK for external developers.

Built for **UniHack 2026** by **Wasted potential**, University of Moratuwa. See the [Apache 2.0 license](LICENSE).
