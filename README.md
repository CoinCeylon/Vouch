# Vouch

Vouch lets you **prove a fact about yourself, such as a verified student email, without revealing who you are**. A sign-in provider with mandatory passkeys asks an issuer to confirm your email or phone with a one-time code. The issuer gives your browser wallet a signed credential. The wallet then proves, in zero knowledge on the Midnight network, that it holds a valid credential, so the app learns only "verified: yes" and never sees your address. Built for UniHack 2026 on Midnight testnet (Preprod) only.



https://github.com/user-attachments/assets/ca76a3f5-878d-476d-a6ec-c65bf3f7685b



**Status:** work in progress.

**Team:** Engineer A (SSO, SDK, OTP issuer, demo app) and Engineer B (credential format, wallet, receipt reader, Compact contract). See [SHARED.md](SHARED.md).

**License:** [Apache 2.0](LICENSE).
