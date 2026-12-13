# contracts

**Owner: Engineer B**

The Compact contract. It verifies the issuer signature against the issuer key **pinned in the contract** (never the key carried in the credential), and checks the channel, the wallet binding (`holderCommitment`), `expiresAt >= deadline` and single use (nullifier). It then publishes the receipt `H("vouch:receipt:v1", walletSecret, nonce)`.

- Interface: SHARED.md §3b (circuit checks) and §3c (what the reader reads)
- Network: Midnight Preprod only. Compiler output (`managed/`) is gitignored.

## The claim contract

- Source: `src/vouch-claim.compact`. The other `.compact` files are P1 learning steps (minimal contract, Schnorr probe, issuer check).
- Deployed on Preprod (P1 S7b, THROWAWAY TEST-ONLY issuer keys pinned): `6b9438404b113615f5a259b8887983e68b5db0d7082f16045765858fc9fbb1ac`. P3 S1 redeploys it with A's real issuer keys.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run compile:s7a` | Compiles the claim contract into `managed/vouch-claim` |
| `npm run sync:credential` | Copies the compiled module into `@vouch/credential` (run after every compile) |
| `npm run lace` | Local page that deploys and calls through Lace |
| `npm run lace:domain` | Local Preprod page that deploys a second copy with the Domain Policy Issuer’s public key |
| `npm run claim-state` | Prints the deployed contract's public receipts and nullifiers (needs the Blockfrost id) |

Needs Compact 0.37.0 and the proof server on `localhost:6300` (see SHARED.md §2). Licence: Apache 2.0, like the rest of the repo.

The domain deployment page needs only the compiled claim contract from `npm run compile:s7a`. Open the page before starting the main Docker stack, since both use port 5173. It displays the new address after Lace submits the transaction and checks the pinned issuer key by reading the deployment on Preprod.
