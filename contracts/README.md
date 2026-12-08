# contracts

**Owner: Engineer B**

The Compact contract. It verifies the issuer signature against the issuer key **pinned in the contract** (never the key carried in the credential), and checks the channel, the wallet binding (`holderCommitment`), `expiresAt >= deadline` and single use (nullifier). It then publishes the receipt `H("vouch:receipt:v1", walletSecret, nonce)`.

- Interface: SHARED.md §3b (circuit checks) and §3c (what the reader reads)
- Network: Midnight Preprod only. Compiler output (`managed/`) is gitignored.
