# @vouch/credential

**Owner: Engineer B**

The versioned credential format (`CredentialV1`), its codec, the signing-message encoder and the `signCredential` helper that A's issuer calls. The issuer helper, the wallet and the circuit must all build identical signing messages.

- Interface: SHARED.md §3b (DRAFT)
- Provides fixtures in `fixtures/`: a deterministic fake credential, a **test-only** Jubjub keypair, and a signing-message test vector.
