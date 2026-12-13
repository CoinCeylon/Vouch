# P6 rationale

## Context

The MVP works on Preprod (P3, 2026-12-11), but only for someone with Lace, a funded Preprod wallet, a running proof server and a Blockfrost id. That is not a product a judge or a normal user can try. The agreed production vision (demo polish plan, section 7) is: phone first, no user wallet, Vouch runs the SSO and a hosted wallet, the issuer is a separate organisation, and the website pays. For the demo every party is run by us, so the separation has to be shown through how the system is built: separate containers, separate networks, separate secrets.

B now owns all code (SHARED.md §1, handover 2026-12-11), except the showcase website, which A builds in `apps/<site>`.

## Options considered

### Who builds and pays for the claim

| Option | What it means | Verdict |
| --- | --- | --- |
| Lace in the browser (today) | User's own wallet proves and pays | Kept as a switch. Too much setup for a user. |
| Hosted proof server only | Browser builds the transaction, a hosted proof server proves it | Rejected. The user still needs a wallet with DUST to pay. |
| **Relay runs the whole claim** | Browser sends inputs, relay proves, pays and submits with a sponsor wallet | **Chosen.** No wallet for the user. It uses the headless wiring from P1, which never finished a claim there (DUST registration failed, the first sync did not finish), so the S0 spike must prove it first; if it fails, P6 keeps Lace only plus the containers. |

### Where the relay lives

| Option | Verdict |
| --- | --- |
| Inside the SSO container | Rejected. A bug in the SSO would expose a key that can spend. Different load (proofs are slow and heavy). The story "who runs what" gets muddy. |
| **Its own container, with the proof server on a private network** | **Chosen.** The sponsor seed never enters the SSO. |

### How the browser reaches the relay

| Option | Verdict |
| --- | --- |
| Through the SSO as a proxy | Rejected. Adds a hop and puts claim inputs through the SSO. |
| **Direct, its own origin, CORS for the wallet only** | **Chosen.** Simple, and the relay's own guards decide. |

### How the relay knows a claim is real

| Option | Verdict |
| --- | --- |
| Trust the browser | Rejected. Anyone could spend the sponsor's DUST. |
| **Ask the SSO the receipt is pending, recompute the receipt, check the credential, use only our contract** | **Chosen.** A claim must belong to a live sign in. |

The SSO answer goes over a private Docker network plus a bearer token made fresh on every start. The network alone is not enough, because the SSO container also sits on the site's network.

### Relay job state

In memory, chosen over a database. Jobs live for minutes, holding secrets on disk would be worse, and a restart only loses in flight jobs (the wallet then shows a retry).

### #43 (late check after a good claim)

The contract already refuses a claim after the deadline (`blockTimeLt(deadline)`). So a receipt on chain proves it landed in time. The SSO can safely grant during a 10 minute grace window after the deadline. Chosen over extending the deadline, which would give attackers more time.

### Containers

Base image `node:22-slim` (small, has the glibc the Midnight packages need), the official `midnightntwrk/proof-server:9.0.2`, and Postgres for the two databases. Networks per organisation plus private ones for databases and the prover, so a wrong connection fails at the network level and not only by code. Secrets as Compose secrets, read from files outside the repo or from environment variables typed with `read -s`, never from the repo.

### Separation evidence

All four forms, because each reaches a different audience: masked log lines for the live demo, `stack:check` for proof, `docs/separation.md` for judges reading the repo, a README diagram for a first look.

## Rationale

The relay is the smallest change that removes every setup step from the user while reusing the chain code we already have. Its one real risk, the headless wallet path, is tested first in the S0 spike, before anything depends on it. Separate containers turn the privacy story into something a judge can check. Lace behind a switch keeps a working fallback, so the new parts can fail without losing the demo. The cost, that Vouch's relay could link records if it colluded with the issuer, is real and is stated openly rather than hidden.
