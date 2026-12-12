# Vouch: story, gaps and demo polish plan

Proposal from B to A, 2026-12-11. For discussion. Nothing here is decided until we both agree.

## Summary

- The MVP works end to end on Preprod. A site asks for a verified email, the user proves it with a ZK proof, and the site gets `verified_email_control: true`.
- The SDK exists and works. The plumbing is done.
- What is missing is the **show**. The demo site is three plain buttons. Nobody can see why this matters.
- **Story:** "Verified, not exposed." Sites get proof that you control a real email or phone number. They never get the email or the number.
- **Build:** one small, good-looking website that uses our SDK. A marketplace where only verified sellers can post. Sellers verify an email, buyers verify a phone number. It ends on a page that shows "this is everything we store about you": no email, no phone number.
- **Polish:** nicer wallet and sign-in screens, no manual steps (no `psql` for the inbox link, no **Check verification** click), and one command to start everything.
- **Not built:** proving the email's **domain** (for example "is a student"), and **sharing your email with the app** if you choose to. Both are real features. Both need contract or protocol changes. I suggest we show them as "next", not build them now.
- **Phone verification is in the demo.** It is already wired through every part, but it has never run on Preprod. We test it on Preprod and add phone screens (W7). Codes still go to the local inbox, not a real SMS, unless we decide otherwise.
- **Size:** about 29 hours of work in total. We split it between us later. That fits if we freeze features on **Dec 13 at 18:00** and submit by **Dec 14 at 10:00** (2 hours before the deadline).
- **Beyond the hackathon:** section 7 describes the production design (phone-first, no wallet for the user, a separate issuer) and the business model.
- **First:** rerun the flow from `dev` and tag it, so we have a safe version before any polish.
- **To decide together:** the story, the look, and whether we try the cheap "student issuer" option (section 3.1, option A).

---

## 1. Where we are

| Piece | State | Owner |
| --- | --- | --- |
| Passkey SSO (OIDC provider) | Works. Plain screens. | A |
| SDK `@vouch/sdk` | Works: `beginSignIn({ verification: 'email' })`, `completeSignIn()`, `logout()`. Workspace package, not on npm. | A |
| OTP issuer | Works with real Jubjub signing. Local inbox only (no real email sent). | A |
| Demo site `apps/demo` | Works. Three buttons and a line of text. | A |
| Wallet | Works on Preprod through Lace. Plain screens. | B |
| Claim contract (P3) | Deployed, A's real issuer keys pinned. | B |
| Receipt reader | Works against Preprod. | B |

Known friction in today's run:

- About 5 terminals plus Docker to start.
- The inbox link is read from the database with `psql`.
- The user must go back and click **Check verification**.
- #43: if that click comes after the 5-minute deadline, the user is denied, even though the proof is on chain.
- The wallet part takes about 70 s (proof plus finalization), and nothing on screen says how long is left.

## 2. The story

### One line

> Sites ask for your email or phone number to prove you are real. Vouch gives them the proof without the email or the number.

### Problem

- Sites collect email and phone numbers mostly to keep out bots and throwaway accounts.
- That data then leaks in breaches, is sold, or is used to track people across sites.
- People hand over personal data just to show they are a real, reachable person.

### What Vouch does

1. You sign in with a **passkey**. No password to steal.
2. Your wallet confirms your email or phone number with a **one-time code** from an issuer.
3. Your wallet proves on **Midnight**, in zero knowledge, that a trusted issuer verified it.
4. The site gets `verified_email_control: true` or `verified_phone_control: true` and an **account ID that is different on every site**.

### What that gives

| For | Benefit |
| --- | --- |
| User | No email or phone number to leak, sell or track. Two Vouch sites cannot link you. |
| Site | No personal data to protect. Bots must pay more: every account needs a passkey and a working email or phone. |
| Developer | About 15 lines with the SDK. Standard OIDC underneath. |

### Who sees what (checked against the code)

| Party | Sees the email or phone number? | Notes |
| --- | --- | --- |
| Site (relying app) | No | Gets the account ID and a boolean only. |
| Vouch SSO | No | Sees the account and which site asked. The wallet sends the email or number only to the issuer. |
| Issuer | Yes | It must, to send the code. Its request holds `channel`, `destination` and `holderCommitment`, and does not name the site. |
| Midnight chain | No | Holds the receipt and a one-time nullifier only. |

### Demo in four acts

1. **The usual way.** A mock sign-up form asks for email, phone and name. Caption: "This is what leaks in a breach."
2. **The Vouch way.** **Verify with Vouch** → passkey → code in the wallet → ZK proof on Preprod → a "Verified seller" badge.
3. **Same thing, by phone.** A buyer must verify a phone number before messaging a seller. **Verify phone with Vouch** → the same flow with a phone code → "Verified buyer" badge.
4. **The punchline.** Open the site's **What we store about you** page: one random account ID, which checks passed (email and/or phone), and timestamps. No email, no phone number. Then the SDK code panel: "This is all a developer writes."

### Words to avoid

- "Anonymous": the issuer sees the email or phone number.
- "We send SMS": codes go to a local demo inbox, unless we add a real SMS provider (3.3).
- "One person, one account": we have no per-person tag (#3).
- "Students only": we do not prove the domain (#40), unless we choose option A in section 3.1.

### Answers for judges

| Question | Answer |
| --- | --- |
| Can you prove they are a student? | Not in this build. The credential is versioned; a domain claim is the next version. (Or option A below, if we build it.) |
| Can one person make many accounts? | It costs more: a passkey and a real inbox or phone per account. We do not claim one account per person. |
| Who sees my email or phone number? | Only the issuer that sends the code. Not the site, not the SSO, not the chain. |
| Why a blockchain? | The site can check the proof without trusting our server, and the nullifier makes each proof one-time. |

---

## 3. What we have not built

### 3.1 Domain verification ("my email is at a university")

**What it is.** The site learns a fact about the email's domain, for example `verified_email_domain: "uni.ac.lk"` or "is a student", but not the full address.

**Option A: issuer policy (cheap, no contract change).**

- The issuer only signs credentials for emails on an allowlist of domains (for example `.ac.lk`, `.edu`).
- For this deployment, `verified_email_control: true` then means "verified email at an allowed domain".
- Work: issuer allowlist and a clear error, plus a wallet message for a refused domain. About 1.5 to 2.5 h.
- Limits: all-or-nothing per issuer. The site cannot ask "which university". It is a policy, not a proof.

**Option B: domain in the credential (the real feature).**

- Credential v2 adds a domain hash. The issuer signs it.
- The circuit checks it against the domain the site asked for, as a public input. The SSO releases a domain claim.
- Work: codec v2 and tests, contract change, compile and redeploy with the real issuer keys, issuer signs the new field, SSO scope and claim, wallet and reader updates. About 8 to 12 h, with risk to the working path.
- **Recommendation:** not before the submission. Put it in "What's next" with a diagram.

### 3.2 Share my email with the app, if I allow it

**What it is.** On the consent screen the user can tick "Share my email with this site". The site then gets standard OIDC `email` and `email_verified`. With the box unticked, it works as it does today.

**Why it is not trivial.**

- Today nobody but the issuer sees the email. The SSO cannot release what it never had.
- The email must not go on chain, so the ZK proof cannot carry it.
- The SSO must be sure the shared email is the one that was verified, not one the wallet made up.

**Likely design (needs a session together).**

- The issuer also returns a short signed **disclosure token**: "email X verified for holder commitment H".
- The wallet sends it to the SSO only if the user ticked the box.
- The SSO checks the issuer's signature and that H matches this request, then puts `email` and `email_verified` in the ID token.
- Work: issuer disclosure token, SSO consent toggle and claim release, wallet consent step, binding check design. About 6 to 10 h.
- **Recommendation:** not before the submission. Show it as a disabled toggle on the consent screen ("Share my email — coming soon") so the vision is visible.

### 3.3 Phone number verification (in the demo)

**What exists (checked in the code).**

- The P3 contract pins an SMS issuer public key next to the email key (`packages/credential/deployments/preprod-p3.json`).
- The issuer loads an SMS signing key and accepts phone numbers in E.164 format, for example `+94…`.
- The wallet takes the channel from the handoff, passes it into the proof and the receipt check, and says "phone number" in its prompt.
- The SSO has a `verified_phone_control` claim and scope.

**What is missing to demo it.**

- **Never run end to end on Preprod.** P3 S3 tested email only. Phone has only run against stubs, with no proof on chain.
- **Phone screens.** The wallet input, the consent copy and the site gate are written for email.
- **No real SMS.** The code goes to the local inbox, the same as email. Real delivery needs an SMS provider.
- SMS was out of scope for the MVP (#5). This reverses that decision, so #5 needs updating once we agree.

**Plan.** Workstream W7 below, about 3 h. Keep the local inbox for codes. A real SMS provider is a separate decision: it adds an outside service, a cost, trial limits (often only pre-registered numbers), and it sends a real phone number to a third party.

**Demo time.** Each live proof takes about 70 s. Two live proofs double the wait on stage. Options: both live, or email live and phone from the backup recording.

### 3.4 Other gaps (known, staying out)

| Gap | Why it stays out |
| --- | --- |
| Public hosting | Passkeys need HTTPS. The proof server and Lace run on the laptop. Too much risk. |
| SDK on npm | A workspace package is fine for a demo. Publishing adds no demo value. |
| Real SMS delivery | Needs an SMS provider. Separate decision, see 3.3. |
| Per-person tag (sybil resistance) | Decided no (#3). |
| Real email delivery | The local inbox is fine for the demo. Say so in the talk. |

---

## 4. Plan to demo polish

Sizes are rough working hours. "Done when" is the check for each task.

### W0 Safety net (do first)

| # | Task | Size | Done when |
| --- | --- | --- | --- |
| 0.1 | Rerun the full flow from one `dev` checkout | 1.5 h | `verified_email_control: true` within the deadline |
| 0.2 | Merge `dev` → `main`, tag `mvp-working` | 0.5 h | Tag exists. All polish goes on branches from here. |

### W1 Showcase website (the main new piece)

A new app that uses `@vouch/sdk` exactly as a third-party developer would. Suggested name "Kade" (a small marketplace). Name and theme open.

| # | Task | Size | Done when |
| --- | --- | --- | --- |
| 1.1 | Home page with a few fake listings and a clear brand | 1.5 h | Looks like a real small product |
| 1.2 | **The usual way** page: mock form asking for email, phone and name, with a "this leaks" caption | 0.5 h | Act 1 of the demo works |
| 1.3 | **Sell something** gated behind **Verify with Vouch** (SDK `verification: 'email'`) | 1 h | Unverified users are sent through Vouch |
| 1.4 | Verified seller badge on listings and profile | 0.5 h | Badge shows after the claim |
| 1.5 | **What we store about you** page: account ID, which checks passed, timestamps, and an explicit "email and phone: not stored, never received" | 1 h | Act 4 punchline works |
| 1.6 | **For developers** panel with the real SDK code the site uses | 0.5 h | Code shown matches the code that runs |
| 1.7 | Sign in and sign out with the SDK, own session cookie | 0.5 h | Normal sign-in works without verification |

Subtotal: about 5.5 to 7 h. Folder ownership for the new app follows SHARED.md §1.

### W2 Sign-in provider screens

| # | Task | Size | Done when |
| --- | --- | --- | --- |
| 2.1 | One Vouch look (logo, colours, type) on passkey, consent and error pages | 1.5 h | Matches the wallet look |
| 2.2 | Consent copy for both channels: "Kade will learn: you verified an email (or phone). Kade will not learn: the address (or number)." | 0.5 h | Plain and clear |
| 2.3 | Disabled "Share my email (coming soon)" toggle | 0.5 h | Visible, not clickable |

Subtotal: about 2.5 h.

### W3 Wallet polish

| # | Task | Size | Done when |
| --- | --- | --- | --- |
| 3.1 | Same Vouch look as the SSO | 1 h | Looks like one product |
| 3.2 | Step bar: Email or phone → Code → Proof → On chain → Done | 1 h | The user always knows the current step |
| 3.3 | Countdown to the request deadline, with a warning near the end | 0.5 h | Visible all through the proof |
| 3.4 | One plain privacy line: "Your email or number goes only to the issuer. The site gets yes or no." | 0.25 h | Shown before the input box |
| 3.5 | Done screen sends the user back to the site automatically | 0.5 h | No manual tab switching |

Subtotal: about 3.5 h. Shared look (colours and logo) agreed first.

### W4 Remove manual steps

| # | Task | Size | Done when |
| --- | --- | --- | --- |
| 4.1 | Inbox link shown after **Send code** (issuer returns it in dev mode, or the inbox lists the latest message) | 1 h | No `psql` in the demo |
| 4.2 | Site checks for the receipt by itself when the user returns (poll until finalized) | 1.5 h | No **Check verification** click |
| 4.3 | #43: grant the claim if the receipt finalized before the deadline, even if the check comes later | 1 h | Run 1's late denial cannot happen |

Subtotal: about 3.5 h.

### W5 One-command start

| # | Task | Size | Done when |
| --- | --- | --- | --- |
| 5.1 | Pre-flight check: proof server up, Postgres up, at least 20 GB free disk, chain variables set (not "local-no-chain"), wallet profile `p3` | 1 h | Prints OK or a clear fix for each item |
| 5.2 | One root command that starts the DB container, SSO, issuer, wallet and site | 1.5 h | One terminal. Secrets still read from the user's private env file. |

Subtotal: about 2.5 h.

### W6 Demo and submission

| # | Task | Size | Done when |
| --- | --- | --- | --- |
| 6.1 | Update the demo script (P5-T01.md) to the four acts | 1 h | Both agree, timed under the limit |
| 6.2 | Rehearsal 1 and 2, fix what breaks | 2 h | Two clean runs in a row |
| 6.3 | Backup screen recording of a clean run | 1 h | Saved in two places |
| 6.4 | Root README: story, architecture diagram, how to run, what's next (3.1, 3.2) | 1.5 h | Judges can follow it cold |
| 6.5 | Submission text and links | 1 h | Submitted |

Subtotal: about 6.5 h.

### W7 Phone verification

| # | Task | Size | Done when |
| --- | --- | --- | --- |
| 7.1 | One Preprod run of the phone path through the P3 contract, from `dev` | 1 h | `verified_phone_control: true` within the deadline |
| 7.2 | Wallet phone input: `tel` field, `+94…` E.164 hint, clear error for a bad number | 0.5 h | A wrong format is caught before the issuer is called |
| 7.3 | Site: **Verify phone** gate for buyers (SDK `verification: 'sms'`), "Verified buyer" badge | 0.75 h | Act 3 works |
| 7.4 | Inbox labels phone codes clearly, for example "SMS (local demo inbox)" | 0.25 h | Nobody thinks a real SMS was sent |
| 7.5 | A user who verifies both shows both checks on the store page | 0.5 h | Email and phone results kept separately per account |

Subtotal: about 3 h.

### Optional, only if everything above is green by Dec 13 at 12:00

| # | Task | Size |
| --- | --- | --- |
| S1 | Option A student issuer (3.1) | 1.5 to 2.5 h |
| S2 | Architecture and "What's next" diagram for the README and slides | 1 h |

### Total

About 29 hours of must-do work. We split it later.

## 5. Timeline (Sri Lanka time)

| When | What |
| --- | --- |
| Dec 11 evening | W0. Discuss this doc. Decide the story and the look. |
| Dec 12 | W1 to W5 and W7 in parallel on branches off `dev`. Evening: merge to `dev`, one full run. |
| Dec 13 morning | Fix what the run found. Optional items only if all is green by 12:00. |
| Dec 13 18:00 | **Feature freeze.** Merge `dev` → `main`, tag. |
| Dec 13 evening | Rehearsals, backup recording, README. |
| Dec 14 morning | Pre-flight, final run, submit by **10:00** (deadline is noon). |

## 6. Decisions for A and B

1. Story: "Verified, not exposed", with the marketplace site? Or another use case?
2. Option A student issuer as a stretch: yes or no?
3. Share-email and domain proof stay in "What's next" for the submission: agreed?
4. Phone is in the demo (this changes #5): agreed? Local inbox for codes, or a real SMS provider? Both proofs live on stage, or phone from the recording?
5. Shared look: name, logo, colours for SSO, wallet and site.
6. #43: is the fix in 4.3 acceptable for the SSO's security model?

---

## 7. Production vision (after the hackathon)

The target for a real product, separate from the demo. In the demo everything is run by us. These are our own reasoning, not researched market facts. Still to verify: whether a sponsor wallet can stay synced and submit reliably (#16, #17), the proving cost per user, and whether proving can run on a phone.

### What the user sees on a phone

1. They tap **Sign in with Vouch** on a site.
2. They approve with Face ID (passkey).
3. **First time only**, they enter their email and type a code (or tap "Continue with Google").
4. They wait about a minute on a progress screen while the proof is made and posted.
5. They're back on the site, verified.

### Who knows what

| Party | Knows | Does not know |
| --- | --- | --- |
| Website | Pairwise account ID, "verified" | Email, phone |
| Vouch SSO | Account, which site, the receipt | Email |
| Issuer (a separate company in production) | Email, holder commitment | Which account, which site |
| Vouch prover | The holder secret and credential | Email |
| Chain | Receipts, one-time nullifiers | Everything else |

Linking an email to an account would take the issuer and Vouch colluding. That is why the issuer is a separate organisation.

### Who runs what

| Part | Run by | Job |
| --- | --- | --- |
| SSO | Vouch | Passkeys, accounts, the sign-in protocol, pairwise IDs |
| Hosted wallet (prover and fee sponsor) | Vouch | Makes the ZK proof, pays the fee, posts to Midnight, so the user holds no wallet |
| Issuer | **A separate organisation** | Checks the email or phone, signs the credential |
| Website | The client | Uses the SDK |

### Who pays whom

| Party | Pays | Gets |
| --- | --- | --- |
| Website (the client) | Vouch, per verification or per active user | Verified users, no personal data to store or protect, fewer bots |
| Vouch | Midnight fees (DUST), proving servers, the SMS and email provider | Revenue from sites |
| Issuer | Is paid by Vouch per credential, or earns its fee another way | Revenue, or a reason to take part |
| User | Nothing | Sign-in with no data given away |

The user is never the customer. The website is, because it pays for fewer fake accounts and less data liability.

### What a business needs around it

- **A dashboard** for sites: register an app, get a client id and secret, set callback URLs, see usage and billing. Today an operator does this by hand.
- **The SDK on npm**, docs, and a free sandbox on the test network.
- **Legal:** Vouch stores no email, which narrows its data duties. The issuer handles personal data and needs data-processing terms. SMS costs and abuse limits apply.
- **Trust:** an audit of the contract and the key handling, and a clear rule for removing a misbehaving issuer.
- **Operations:** uptime for the SSO, prover and sponsor wallet. The sponsor wallet is a funded account, so it needs careful key management.
