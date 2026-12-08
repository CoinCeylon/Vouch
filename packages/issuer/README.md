# @vouch/issuer

**Owner: Engineer A**

The OTP issuer service: `POST /v1/challenges` and `POST /v1/challenges/{id}/verify`. Codes last 5 minutes with 5 attempts. It applies rate limits by destination and IP, consumes challenges atomically, and has email and SMS delivery adapters. After a successful verify it calls B's `signCredential` helper.

- Interface: SHARED.md §3b (consumes B's format and helper)
- Uses B's credential fixtures (test-only key) until real keys are provisioned outside the repo.
