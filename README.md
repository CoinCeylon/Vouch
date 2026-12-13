# Vouch

Vouch lets you **prove a fact about yourself, such as a verified student email, without revealing who you are**. A sign-in provider with mandatory passkeys asks an issuer to confirm your email or phone with a one-time code. The issuer gives your browser wallet a signed credential. The wallet then proves, in zero knowledge on the Midnight network, that it holds a valid credential, so the app learns only "verified: yes" and never sees your address. Built for UniHack 2026 on Midnight testnet (Preprod) only.

**[Developer documentation](https://github.com/CoinCeylon/Vouch/wiki)** · [Getting started](https://github.com/CoinCeylon/Vouch/wiki/Getting-Started) · [Relying parties](https://github.com/CoinCeylon/Vouch/wiki/Relying-Party-Onboarding) · [Issuers](https://github.com/CoinCeylon/Vouch/wiki/Issuer-Onboarding)

https://github.com/user-attachments/assets/f22a9f1a-14ff-4eb2-8e2a-5568b5759125

**Status:** work in progress.

**Team:** Engineer A (SSO, SDK, OTP issuer, demo app) and Engineer B (credential format, wallet, receipt reader, Compact contract). See [SHARED.md](SHARED.md).

**License:** [Apache 2.0](LICENSE).

## Run the demo in Docker

Every party runs in its own container on its own networks. See [docs/separation.md](docs/separation.md) for who knows what and how to check it.

```mermaid
flowchart LR
  B((Browser))
  subgraph Issuer org
    I[issuer + demo inbox] --- IDB[(issuer-db)]
  end
  subgraph Vouch
    S[sso] --- SDB[(sso-db)]
    R[relay] --- P[proof-server]
    W[wallet page]
  end
  subgraph Site
    T[site]
  end
  C[(Midnight Preprod)]
  B -- "email or phone, code" --> I
  I -- "signed credential, no receipt" --> B
  B -- "passkey sign in, receipt" --> S
  B -- "claim: secret, credential" --> R
  B --- W
  R -- "is this receipt pending? (token)" --> S
  R -- "proof + fee" --> C
  S -- "reads receipt" --> C
  T -- "OIDC: verified yes or no" --> S
  B --- T
```

Save the Preprod stack credentials in the root `.env` using [`.env.example`](.env.example) as a reference. The stack scripts load this file automatically. Values exported in your shell take precedence.

```
npm run stack:init     # once: creates the secrets folder outside the repo
npm run stack:up       # builds and starts every container
npm run stack:check    # proves the separation
```

Then open `http://localhost:3001` in Chrome.

For the two-organization walkthrough, start the [independent Domain Policy Issuer](apps/demo/README.md#two-independent-issuers-on-preprod) alongside the standard OTP issuer.
