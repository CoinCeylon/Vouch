# @vouch/credential

**Owner: Engineer B** · Interface: SHARED.md §3b (AGREED) · Node 22.12+ and browsers

The `CredentialV1` codec, the signing message and `signCredential`, the helper A's issuer calls. The message is built by the contract's **own compiled pure circuit** (`src/generated/vouch-claim.js`), so the issuer, the wallet and the circuit cannot drift apart.

## For A's issuer

```js
import { signCredential, issuerKeyFromDecimal } from '@vouch/credential';

const issuerKey = issuerKeyFromDecimal(process.env.VOUCH_ISSUER_SK_EMAIL); // decimal Jubjub scalar -> bigint. Never commit it.
// After the code is verified AND the challenge is consumed:
const credential = signCredential({ channel: 'email', holderCommitment, expiresAt }, issuerKey); // -> CredentialV1 (sync)
```

- `holderCommitment`: the Hex32 the wallet sent to `POST /v1/challenges`.
- `expiresAt`: integer unix seconds; per #12, code verification time + 600.
- `serial` is random on every call. Schnorr signing is randomised too, so two calls never give the same signature.
- Throws `CredentialFormatError` on bad input, including a key passed as a string instead of a `bigint`.
- Types: `src/index.d.ts` (`CredentialV1`, `Channel`, `Hex32`, `IssuerSecretKey = bigint`, …).
- Until A registers this package in the root workspace: `"@vouch/credential": "file:../credential"`.

## Fixtures (THROWAWAY TEST-ONLY, SHARED.md §4)

- `fixtures/test-issuer-keys.json`: email and sms test keypairs. The email public key is the one pinned in the deployed P1 contract `6b9438404b113615f5a259b8887983e68b5db0d7082f16045765858fc9fbb1ac` (Preprod).
- `fixtures/credential-vector.json`: inputs, derived values and one signed credential.
  - **Check exactly:** `holderCommitmentOf(inputs.walletSecret_TEST_ONLY) === derived.holderCommitment` and `credentialMessage({...inputs}).toString() === derived.msgField`.
  - **Signature:** don't compare bytes (it is randomised). Check that `verifyCredential(vector.credential, keys.email.publicKey)` is `true`.
  - Its serial is fresh (v2 labels), so the deployed contract accepts it once.

Import them with `import keys from '@vouch/credential/fixtures/test-issuer-keys.json' with { type: 'json' }`. Regenerate with `npm run fixtures` (keeps the signature) or `npm run fixtures -- --regen`.

## Signature field names (open question #30, decided)

On the wire it stays `{ R: {x, y}, s }` as SHARED.md says. Compact and compact-runtime call the same values `{ announcement, response }`: **R = announcement, s = response**. `sigFromWire` and `sigToWire` are the only places that map them. A test runs the Preprod-accepted S7a credential through this mapping.

## Other exports

- `verifyCredential(cred, pinnedPublicKey)`: off-chain pre-check. Always pass the contract's **pinned** key, never `cred.issuerPublicKey`.
- `credentialMessage`, `holderCommitmentOf`, `receiptOf`, `nullifierOf`, `toClaimArgs`.
- `decodeClaimState(bytes)`: reads the contract's public `receipts` and `nullifiers` from serialized state. Use this, not a second copy of compact-runtime: two copies break the generated `ledger()` (`expected instance of ChargedState`).
- `encodeCredential`, `decodeCredential` and `validateCredential`: strict. They reject unknown versions and fields, uppercase or `0x` hex, non-integer times, and points that are not on the Jubjub curve.

## Keeping the generated circuit in sync

After any change to `contracts/src/vouch-claim.compact`: `cd contracts && npm run compile:s7a && npm run sync:credential`, then `npm test` here. The vector test fails if the message encoding changed.

## Tests

`npm test` (about 2 s, no network): 18 tests. `test/credential.test.js` covers the codec, signing, the vector and #30. `test/claim-circuit.test.js` runs the compiled claim circuit locally and checks every contract rule: replay, expiry, deadline, wrong channel, tampering, wrong issuer, wrong wallet and privacy (P4 S3).

Licence: Apache 2.0, like the rest of the repo.
