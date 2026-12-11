# @vouch/issuer

The issuer exposes `POST /v1/challenges` with a channel, destination, and holder commitment. It returns a challenge ID and expiry. `POST /v1/challenges/{id}/verify` consumes a challenge after validating its code and returns the signed credential. Codes expire after five minutes, and each challenge allows five attempts. The issuer limits new challenges to five per destination and 30 per source IP in a 15-minute window.

The issuer uses a separate PostgreSQL database. It stores keyed digests for codes and delivery rate limits. Contact destinations reach the delivery adapter, while the signer receives only the channel, holder commitment, and credential expiry. Code consumption is atomic, so concurrent valid requests cannot issue two credentials.

The [local contact demo](../../apps/demo/README.md) injects an inbox for both channels and a fixture signer. The signing adapter follows the [draft credential interface](../../SHARED.md). Real credential signing will use Engineer B’s implementation.
