# Vouch

**Verify, don't collect.** A book club wants to know whether a member controls a phone before accepting an event RSVP. Why should it have to store the number? Vouch gives the app a verified answer and an account ID specific to that app. The phone number stays out of the sign-in response.

**UniHack 2026** · University of Moratuwa · Midnight Preprod prototype · [Apache 2.0](LICENSE)

[Demo video](#watch-demo) · [Overview](#overview) · [Target audience](#target-audience) · [Key features](#key-features) · [Midnight integration](#midnight-integration) · [Why a blockchain](#why-a-blockchain) · [Setup](#quick-evaluation) · [Windows 11 with WSL2](https://github.com/CoinCeylon/Vouch/wiki/Windows-WSL2) · [Testing](#testing) · [Evidence](#preprod-evidence) · [Sustainability](#sustainability) · [Roadmap](#roadmap) · [Developer wiki](https://github.com/CoinCeylon/Vouch/wiki)

## Watch demo

[Play the demonstration video (MP4)](https://github.com/user-attachments/assets/10667f76-2614-469a-821f-833c1e332a78)




### What it looks like

Screenshots from the running Docker stack on 12 December 2026. The demo app is **Fernpost**, a made-up book club.

| | |
|---|---|
| ![Fernpost home page with Sign in, Verify email and Verify phone](docs/images/1-fernpost.png) **1. The app.** The member picks "Verify email". Fernpost promises it never sees the address. | ![Vouch consent page listing what the app receives and what stays private](docs/images/2-consent.png) **2. Vouch asks first.** After a passkey sign-in, Vouch shows exactly what the app will get and what stays private. |
| ![Vouch wallet asking for an email address, noting it goes only to the issuer](docs/images/3-wallet-email.png) **3. Only the issuer gets the address.** The wallet sends it to the issuer, which sends a six-digit code. | ![Vouch wallet creating the zero-knowledge proof, with progress steps](docs/images/4-proving.png) **4. The proof.** Vouch's relay builds the zero-knowledge proof and pays the fee. The member waits about 30 to 40 s. |
| ![Wallet showing Verification recorded](docs/images/5-recorded.png) **5. Recorded on chain.** Fernpost will see "email control verified", and not the address. | ![Fernpost signed-in page with a What Fernpost knows panel](docs/images/6-what-fernpost-knows.png) **6. What Fernpost knows.** Verified, address _not shared_, and an account ID only Fernpost uses. |

### For judges: where to look

| Criterion | Where |
|---|---|
| **Viability & Adoption**: users, payer, path to use | [Target audience](#target-audience), [Sustainability](#sustainability) (who pays, unit economics, why apps adopt, pilot targets, risks), [Roadmap](#roadmap) |
| **Technical Execution**: working prototype, sound chain use | [Preprod evidence](#preprod-evidence) (3 real claims), [Midnight integration](#midnight-integration), [Testing](#testing), [service separation](docs/separation.md) |
| **Pitch & Demo** | [Demo video](#watch-demo) and the screens above |
| **Innovation**: why the chain | [Why a blockchain](#why-a-blockchain) |
| **Try it yourself** | The [local walkthrough](#quick-evaluation) runs without private deployment credentials. The [full Docker stack](#full-midnight-preprod-stack) needs operator credentials and uses real zero-knowledge proofs on the test network. Both simulate email and SMS delivery, so use fictional contact details. |

## Overview

| | |
|---|---|
| **Who uses it** | Developers of apps where users talk *inside* the app: community forums, dating apps, review sites, marketplaces with in-app chat. They verify phones to keep out fake accounts, but typically never need to call or text anyone (A10). |
| **Who pays, how much** | The app pays Vouch per verification: about **Rs. 3 per phone** and **Rs. 1 per email** (assumption). Users pay nothing. Vouch pays the issuer and the chain fees. |
| **Why the chain** | No single company holds the map of "who is this person" and "which apps they use". The chain publicly records which issuers are trusted and which credentials were already used, so nobody has to run, or be trusted with, that list. |
| **Why it lasts a year** | Sri Lanka's data protection law takes effect on 1 January 2027, making stored phone numbers a liability. Path: one issuer partner, 2–3 pilot apps, then a published SDK; Catalyst funding before revenue. |
| **What works today** | The full flow on Midnight Preprod: passkey sign-in, code, proof, claim on chain in 30–40 s, fee paid by our relay, the app receives "verified: true" and an account ID unique to that app. |

Numbers in this README are **measured** on Preprod, **sourced** (link given), or an **assumption** (A1, A2, …, all listed in [Assumptions](#assumptions-we-are-not-yet-sure-of)).

## Target audience

- **App developers** building communities, review sites and marketplaces with in-app chat can check contact control without adding an address or phone field to their user database.
- **Members** can sign in with a passkey, review the requested check and approve what the app receives.
- **Issuers** such as email or SMS providers can check a code and sign a credential. An independent domain issuer can also check whether a mailbox belongs to an approved domain.

An app that needs to call the customer or send delivery updates still needs a separate way to obtain those details.

### Two sides, one customer

| Side | Who | What they get | Pays? |
|---|---|---|---|
| **Holder** | The person signing in | One passkey, one code, no password; the app never gets their contact | No. No wallet, no tokens, nothing to install |
| **Verifier** | The app developer | "This user controls a real phone / email" and an account ID that is different in every app | **Yes. The verifier is our customer.** |

### First users: Sri Lankan apps where users talk inside the app

These apps ask for a phone number at sign-up for one reason: **to make fake accounts cost something** (each one needs a real SIM). After the code is checked, the app typically never uses the number again, because contact between users happens inside the app (A10). Today they store it anyway.

| App type | Why they verify today | Why they don't need the number afterwards | What Vouch does *not* fix (honestly) |
|---|---|---|---|
| **Community and discussion apps** (hobby, parenting, alumni and local-interest communities) | Spam bots, scam accounts and fake "sock puppet" accounts in discussions | Members post and message in the app; notifications go by push | A determined person with several SIMs can still make several accounts. Vouch raises the cost of fakes; it does not guarantee one account per person (roadmap) |
| **Dating apps** | Fake profiles and catfishing; a "verified" badge builds trust | Members chat in the app and choose for themselves when to share a number. Many *don't want* the app to hold it: a leaked dating database ties a phone number to a dating profile | Photo and identity checks are a separate need (roadmap: more issuers) |
| **Review and rating sites** (restaurants, tutors, landlords, service providers) | Fake reviews from throwaway accounts | Reviewers never need to be contacted; honest reviewers may prefer that the business can't trace them (A11) | One review per person is not enforced yet (roadmap) |
| **Marketplaces with in-app chat**, at the sign-up and listing stage | Scam sellers creating throwaway accounts | Buyers and sellers talk through in-app chat first | Once a deal needs a call or a delivery, users share contact themselves. Apps whose model depends on buyers phoning sellers are not a fit |

**Who is *not* a fit (yet).** Apps that must contact the user outside the app: delivery and ride-hailing, apps that text booking reminders, classifieds where buyers phone sellers. Banks and fintech apps are also out, because they are legally required to collect identity (KYC). These become possible later only if Vouch offers a way to contact a user without revealing the number.

### The pain, concretely

Every stored phone number is:

- **a breach target.** In 2024 Twilio confirmed that attackers used an unauthenticated endpoint of its Authy app to identify the phone numbers linked to Authy accounts; the attackers claimed 33 million numbers (Twilio did not confirm the count) ([TechCrunch](https://techcrunch.com/2024/07/03/twilio-says-hackers-identified-cell-phone-numbers-of-two-factor-app-authy-users), [BleepingComputer](https://www.bleepingcomputer.com/news/security/hackers-abused-api-to-verify-millions-of-authy-mfa-phone-numbers/)). If a verification company's own numbers leak, a small community app's will too.
- **a legal duty.** The core of Sri Lanka's **Personal Data Protection Act No. 9 of 2022** takes effect on **1 January 2027** ([Gazette 2498/16](https://documents.gov.lk/api/content-file-proxy?file=%2Fextra-gazette-content%2F2498-16_E_1785745588.pdf); [DPA Sri Lanka](https://dpa.gov.lk/est.php), [Daily FT](https://www.ft.lk/front-page/Data-protection-compliance-regime-takes-effect-on-1-Jan-2027/44-795776)). It covers lawful processing (Part I) and controllers' duties (Part III), such as a data protection officer, breach notification and impact assessments. These duties apply to any app that holds phone numbers, so not holding them removes that part of the burden. Each app must still assess its own obligations: using Vouch alone does not make an app compliant.

### Why they switch, on day one

They keep the check ("a real, reachable person is behind this account") and drop the liability: **no number in their database** to protect, justify, report or delete. Integration is standard OpenID Connect through our server-side SDK (`@vouch/sdk`, `beginSignIn({ verification: 'sms' })`), next to any existing login. Passkey sign-in comes with it, so the app no longer needs the phone number for account recovery either.

**Why Sri Lanka first.** Phone OTP sign-up is common, the PDPA deadline is near, and our team is based here. The SDK itself is not tied to Sri Lanka.

## Key features

| Capability | What it enables |
|---|---|
| Passkeys and OpenID Connect | Passwordless sign-in through a server-side TypeScript SDK or a direct OIDC client |
| Pairwise subjects | The same account receives a different identifier at each client |
| Optional verification | Request phone control, email control or approved-domain eligibility. Ordinary sign-in requests no new proof. |
| Zero-knowledge verification | Midnight checks the credential and records a receipt without publishing the contact destination |
| Two proving options | A hosted relay sponsors fees, or a user can prove locally with Lace and a local proof server |

## Midnight integration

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

### What needs Midnight, and what is ordinary software

| Ordinary software | Needs Midnight |
|---|---|
| Passkey sign-in, OpenID Connect, the SDK | The **zero-knowledge proof**: the wallet proves it holds a valid, unexpired, issuer-signed credential for this request without revealing it. The chain and the SSO see only a receipt; the issuer cannot recognise its credential on chain |
| The issuer sending and checking codes | **Issuer keys pinned in the contract**: anyone can see which issuers are trusted, and nobody (including us) can quietly add one |
| The demo website | A **public one-time-use record** (nullifier): a credential cannot be used twice, and anyone can check that |
| | **Fee sponsorship with DUST**: users need no wallet and no tokens |

### Cardano

Vouch runs on Midnight, Cardano's partner chain. It does not use Cardano directly today. The [roadmap](#roadmap) includes a public transparency log on Cardano for the issuer and SSO records, so the off-chain parts of Vouch become auditable too.

## Why a blockchain

A login provider can already tell an app `email_verified: true`. But the provider sees your email **and** every app you sign in to: one company holds the whole map, and one breach, insider or subpoena exposes it. Vouch splits that map so no single party holds it:

| | Your email or phone | Which app you used |
|---|---|---|
| Issuer | knows | **does not know** |
| Vouch (SSO, wallet, relay) | **does not know** | knows |
| The app | **does not know** | its own account ID only |
| The chain (public) | **does not know** | **does not know** |

Splitting it needs a place that every party can check and nobody controls. Midnight is that place:

- **Trusted issuers are public.** Their keys are pinned in the contract, so anyone can see who vouches, and nobody, including us, can quietly add one.
- **Every credential is used once, publicly.** The contract records a one-time marker, so a credential cannot be replayed or shared, and anyone can audit that.
- **The proof hides the credential.** The chain and the SSO see only a receipt. The issuer cannot recognise its own credential on chain.

**Without the chain**, someone would have to keep the private lists of trusted issuers and used credentials, and every app would have to take that party's word for each "verified". That party would end up talking to both the issuer and the app, and become the all-seeing login provider Vouch replaces.

### Compared with other approaches

- **Off-chain anonymous credentials** (signature schemes that let a holder prove "I have a signed credential" without showing it) give the privacy, but someone still has to run the list of trusted issuers and the list of used credentials, and everyone has to trust that party. On Midnight both lists are public and enforced by the contract.
- **World ID** answers a different question: "is this a unique human?". Its strongest level uses an iris scan at a physical Orb device; lighter levels exist, such as a face "Selfie Check" and an NFC passport credential piloted in a few countries ([Biometric Update](https://www.biometricupdate.com/202604/world-targets-central-idv-ai-agent-management-role-with-selfie-biometrics), [Biometric Update](https://www.biometricupdate.com/202412/world-id-keeps-growing-with-passport-credential-option)). Tinder rolled out an optional World ID "verified human" badge worldwide in 2026 ([TechCrunch](https://techcrunch.com/2026/04/17/sam-altmans-project-world-looks-to-scale-its-human-verification-empire-first-stop-tinder/)), so dating apps are a contested space. Vouch answers "does this person control a phone or email?" with **no biometrics at all**, using the phone and email the user already has, local issuers, and a price per check. For a Sri Lankan dating or community app that wants fewer fakes without asking members for a face or iris scan, that is the simpler step; World ID is the heavier option when uniqueness matters most.
- **Privado ID** (formerly Polygon ID) issues zero-knowledge verifiable credentials that apps can verify off-chain or on-chain ([docs](https://docs.privado.id/docs/introduction)). It is a general credential toolkit: users hold credentials in an identity wallet, and apps integrate its verification. Vouch is narrower on purpose: the user installs nothing, the app adds one OpenID Connect button, and the issuer is a provider that already sends codes.

### The "central authority" test

*Could a central authority do this?* It could do the verification, but only by **becoming the party that knows everything**. Removing that party is the point of Vouch, and the chain is how we remove it.

## Quick evaluation

**Windows users** · Follow the [Windows 11 with WSL2](https://github.com/CoinCeylon/Vouch/wiki/Windows-WSL2) guide first. Enable Docker Desktop’s WSL 2 engine and Ubuntu integration, then run the commands in Ubuntu from your Linux home directory. Use Chrome on Windows for passkeys. The same setup works for the full stack below.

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

[Public contract address and pinned keys](packages/credential/deployments/preprod-p3.json)

### What works today (measured)

- The whole path runs: passkey sign-in → code from the issuer → wallet → hosted proof and fee sponsor → claim on chain → the app receives `verified_email_control` or `verified_phone_control` and an account ID unique to that app.
- **Claim time 30 to 40 s**; proof 9.5 to 15 s; **fee about 0.31 tDUST**, paid by the relay, not the user.
- The three claim transactions are in the table above.
- The SSO, issuer, relay and demo site run as separate containers on separate networks; the SSO has no route to the issuer's data.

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

Numbers here are **measured** on Preprod, **sourced** (link given), or an **assumption** (A1, A2, …, listed in [Assumptions](#assumptions-we-are-not-yet-sure-of)). We have no revenue or signed partners yet.

### Who pays: three roles, and Vouch is never the issuer

| Role | Who | Knows the email / phone | Knows which app | Money |
|---|---|---|---|---|
| **Issuer** | An external partner: an SMS or email verification provider, or a telco | Yes | **No** | **Paid by Vouch** per credential it signs |
| **Vouch** | Runs the SSO, the wallet, the hosted prover and the fee sponsor (relay) | **No** | Yes | **Paid by the app** per verification; pays issuers and chain fees |
| **App** | Our customer | **No** | Itself only | Pays Vouch |

Vouch as a company never touches contact data. This is deliberate: it is what makes Vouch different from a login provider ([Why a blockchain](#why-a-blockchain)). In the demo, the issuer runs as its own container with its own database and keys, standing in for a partner.

**Why an issuer joins.** Issuers already send and check codes. With Vouch they also sign a small credential for each code they verify and are paid for it: new revenue from work they already do. They run our open-source issuer component; their public key is pinned in the contract.

### Price and unit economics (per verification, Sri Lankan rupees)

Reference prices today:

- **A local SMS** costs **Rs. 0.59**, flat rate and tax included, plus a one-time Rs. 2,500 registration fee (SMSlenz.lk pay-as-you-go, [smslenz.lk/pricing](https://smslenz.lk/pricing), seen 12 Dec 2026).
- **A global verification service** costs far more: Twilio Verify charges **$0.05 per successful verification plus the SMS fee** ([Twilio](https://www.twilio.com/en-us/user-authentication-identity/pricing/verify)), over Rs. 15 at the rate below (A9).

| Rs. per verification | Email | Phone |
|---|---|---|
| App pays Vouch (A1) | 1.00 | 3.00 |
| Vouch pays the issuer (A2) | −0.30 | −1.50 |
| Proof on our hosted prover, 10–15 s CPU (**measured** time; A3 cost) | −0.30 | −0.30 |
| Chain fee (about 0.31 DUST, **measured**; see below, A4) | ≈ 0 per claim | ≈ 0 per claim |
| **Vouch keeps** | **≈ 0.40** | **≈ 1.20** |

**The issuer's side (phone).** The issuer receives Rs. 1.50 and spends about Rs. 0.71 on SMS: Rs. 0.59 per message, about 1.2 messages per verification once resends are counted (A8). So it earns about Rs. 0.79 per credential on top of a check it already runs.

**When it loses money.** If a phone check needs two paid credentials (for example the user starts again) and one proof, the cost becomes Rs. 3.30 against Rs. 3.00 of revenue: a loss of Rs. 0.30 before overhead. Pilots must measure retries, and the price or the issuer terms change if they are common.

**Free tier.** 1,000 verifications a month per app, so developers can try it (A5). It costs Vouch about **Rs. 600 a month per app if all are email, Rs. 1,800 if all are phone** (issuer payout plus proof).

### The real competitor: "send the code yourself, then delete the number"

A Sri Lankan app can send its own OTP for Rs. 0.59 and promise to delete the number. Rs. 3 is about 5 times that, so Vouch has to be worth the difference:

- **Trust.** With "send and delete", the user has to *trust* that the app deleted the number, and the app has still received and processed it. With Vouch, the app **never had it**, and there is nothing to trust.
- **Work.** The app does not build or run an OTP system (sending, resends, rate limits, code expiry, abuse).
- **More than a check.** Passkey sign-in and an account ID that cannot be matched across apps come included.

It is still about a fifth of a global verification service. Whether developers value these enough to pay is our most important open assumption (A1, A6).

### Who covers the chain fee

Every claim on Midnight costs DUST: **about 0.31 tDUST per claim, measured** on Preprod. The user never sees it: our relay pays it as the fee sponsor, and the app's per-verification price covers it. This is not a plan; the demo already works this way (**measured**: every hosted claim in [Preprod evidence](#preprod-evidence) was paid by the relay's wallet, not the user's).

On Midnight, DUST is **generated by holding NIGHT**, and NIGHT is not spent on fees ([Midnight docs](https://docs.midnight.network/tokens/overview), [DUST architecture](https://docs.midnight.network/blog/dust-architecture)). So the chain fee is mainly **capital held in NIGHT**, not a cost per claim. How much NIGHT a given volume of claims needs is still to be worked out (A4).

### Before revenue

A **Project Catalyst** proposal funds the NIGHT that powers the relay, the first issuer partner and the first pilots. Pilot apps use Vouch free in exchange for feedback and a public case study.

### Why we expect apps to adopt it

We have not interviewed developers yet. The case for demand rests on what apps already do and pay for, which anyone can check:

1. **Apps already pay to verify phones.** Phone verification is a bought service today: local SMS gateways sell OTP messages ([SMSlenz](https://smslenz.lk/pricing), Rs. 0.59 each) and global services charge per successful check ([Twilio Verify](https://www.twilio.com/en-us/user-authentication-identity/pricing/verify), $0.05 plus the SMS). Vouch does not ask an app to start spending on verification. It asks the app to move a spend it already has, and to receive less data for it.
2. **From 1 January 2027 a stored number has a legal cost in Sri Lanka.** The PDPA's core duties ([Target audience](#target-audience)) apply to every app that holds phone numbers. An app that needs only "is this a real person?" has a new reason not to hold them.
3. **Stored numbers leak, even at verification companies** (the Authy case in [Target audience](#target-audience)). A small community app is not better defended than Twilio.
4. **Consumer apps already accept an outside "verified" badge.** Dating apps showing a third-party "verified human" badge ([Why a blockchain](#why-a-blockchain)) show that apps let an outside service do the checking when it reduces fakes. Vouch offers the same pattern without biometrics and without the app learning the contact.
5. **Switching costs little.** Vouch is a standard OpenID Connect sign-in. The complete example app in the [wiki tutorial](https://github.com/CoinCeylon/Vouch/wiki/Relying-Party-Tutorial), with sessions and logout, is under 100 lines, and the Vouch part is two SDK calls (`beginSignIn`, `completeSignIn`). Removing the phone field from the sign-up form is the rest of the change.
6. **The user side is measured, not assumed.** One passkey, one code, no wallet or tokens, and 30 to 40 s from code to verified ([Preprod evidence](#preprod-evidence)).

**What is still unproven**, and how the first pilot decides it (targets we set ourselves, not results):

| Question | Pilot target |
|---|---|
| Do apps really drop the phone field? | At least 2 of 3 pilot apps remove the number from their database |
| Do users finish? | Completion within 10 percentage points of the app's current OTP sign-up |
| Will apps pay? | At least 2 of 3 pilot apps continue at Rs. 2 or more per phone check after the free period |
| Will an issuer sign? | One SMS provider agrees to the Rs. 1.50 per credential payout, in writing |

If the pilot misses these, we change the price, the target apps or the issuer terms before growing.

### Path from 1 to 100 apps

| Apps | How |
|---|---|
| 1–3 | Hand-held pilots with one issuer partner, launched together |
| 3–20 | Published SDK with a 10-minute quick start; case studies from the pilots |
| 20–100 | Listings in the Midnight and Cardano ecosystems; free tier spreads by developer word of mouth |

### First three steps after the hackathon

1. **Sign one issuer partner for phone** (a local SMS provider). It is the channel our first users verify today.
2. **Publish the SDK** (npm package, docs, the demo site as a template) and run 2–3 pilot apps from [Target audience](#target-audience), on Preprod first and then mainnet.
3. **Submit a Catalyst proposal**: relay NIGHT, an email issuer partner, pilot support.

### Risks

| Risk | How we handle it |
|---|---|
| **Cold start on two sides**: an issuer is needed before any app can use Vouch | One issuer partner per channel, launched as a pair with the first apps; open-source issuer component; paid per credential from day one; Catalyst covers onboarding |
| **Midnight is young** (tooling changes, mainnet maturity) | Apps see only OpenID Connect, so the chain side can change underneath. Versions are pinned and tested on Preprod |
| **The Vouch SSO is a central point** | It never holds contact data. Direct on-chain checks are on the roadmap |
| **The 30–40 s wait** for a claim (measured) | Shown with progress; needed once per verification, not every sign-in |
| **Users don't know "Vouch"** | Same pattern as "Sign in with Google": one button, a passkey, no wallet |
| **Apps want the number after all** (marketing, recovery, contact) | We target apps that don't ([Target audience](#target-audience)); passkeys cover recovery; "contact without the number" is on the roadmap (A10) |
| **Small domains identify people** ("verified @tiny.com") | Domain proofs only for organisations above a minimum size |
| **Mainnet NIGHT and DUST cost** | Measure before launch (A4); Catalyst funds the first NIGHT |

### Assumptions we are not yet sure of

| # | Assumption | How we will test it |
|---|---|---|
| A1 | Apps will pay about Rs. 1 (email) and Rs. 3 (phone) per verification: more than a raw SMS (Rs. 0.59), much less than a global verification service (over Rs. 15) | Pilot target: 2 of 3 apps pay Rs. 2 or more per phone check after the free period |
| A2 | Issuers accept about Rs. 0.30 (email) and Rs. 1.50 (phone) per signed credential | A written quote from one SMS provider |
| A3 | Hosted proof costs under Rs. 0.30 (10–15 s of server CPU) | Measure on production hosting |
| A4 | The NIGHT needed to generate enough DUST for the expected claim volume is affordable | Measure DUST generation on mainnet before launch |
| A5 | A 1,000-a-month free tier (Rs. 600 to 1,800 per app per month) wins developers without large losses | Pilot usage |
| A6 | Developers value *not holding* contact data enough to change their sign-up flow | Pilot: do apps remove the phone field from their database |
| A7 | Users accept a one-time wait of 30 to 40 s | Pilot drop-off rates |
| A8 | About 1.2 SMS per phone verification once resends are counted | Issuer delivery reports in the pilot |
| A9 | Exchange rate about Rs. 300 per US dollar, used only to convert the USD reference prices | Check the rate on submission day |
| A10 | The app types in [Target audience](#target-audience) really never use the number after sign-up | Pilot apps: check whether any feature still reads the number after sign-up |
| A11 | Reviewers value not being traceable by the business they review | Pilot opt-in rates on a review site |

## Roadmap

Every step uses the same pipe (issuer signs, wallet proves on chain, app learns only "true"); only the issuer and what it signs change.

| Layer | The app learns | Status |
|---|---|---|
| Verify, don't collect | "Has a real email / phone" | **Works on Preprod** |
| Unlinkable across apps | A different account ID in every app | **Works on Preprod** |
| Where, not who | "Has an email at an approved organisation domain" (the app gets `verified_email_domain`, not the address) | **Built**: a separate domain issuer with its own key and contract; see [the domain issuer guide](apps/demo/README.md#two-independent-issuers-on-preprod) |
| One person, once | "Has not done this here before" (reviews, votes, giveaways) | Roadmap |
| More issuers | "Over 18", "Sri Lankan NIC holder", "licensed professional" | Roadmap. A typed birth date proves nothing; this needs an NFC passport or NIC chip reader, or a KYC issuer. It also removes ID uploads, which keep leaking: in 2025 the Tea app exposed about 13,000 verification selfies and ID photos ([NBC](https://www.nbcnews.com/tech/social-media/tea-app-hacked-13000-photos-leaked-4chan-call-action-rcna221139)) and a breach at a Discord support vendor exposed data of about 70,000 users, including government ID photos ([TechCrunch](https://techcrunch.com/2025/10/09/discord-suffers-data-breach-impacting-at-least-70000-users)) |
| Contact without the number | The app can message a user through Vouch without learning the number | Roadmap; opens the "not a fit yet" apps in [Target audience](#target-audience) |
| Cardano | Public transparency log for issuer and SSO logs; apps paying for checks | Roadmap |

## Known limits

- Today the app trusts the Vouch SSO through OpenID Connect, and the SSO reads the result from the chain. Letting apps (or auditors) check the chain directly without trusting the SSO is on the roadmap.
- The issuer does see the email or phone: it must, to send the code. It never learns the app.
- In the default (hosted) mode, our relay builds the proof, so it handles the credential and the one-time wallet secret for the length of one claim. The credential carries no email or phone. Users who want no Vouch server involved can prove from their own Midnight wallet (Lace), which the demo also supports.
- The separation protects against any **one** party. It is not designed to stop the issuer and Vouch from colluding.
- Email or phone control is not proof of a unique human. It makes fake accounts costlier; "one person, once" is on the roadmap.

## Next steps and team

The prototype runs on Midnight Preprod only. Next steps include connecting a delivery partner, measuring real delivery and proof costs, and packaging the SDK for external developers. See [First three steps after the hackathon](#first-three-steps-after-the-hackathon) and the [Roadmap](#roadmap).

Built for **UniHack 2026** by **Wasted potential**, University of Moratuwa. See the [Apache 2.0 license](LICENSE).
