# Passkey SSO demo

The pilot runs one Vouch provider and two apps. The first uses `@vouch/sdk`. The second uses standard OIDC with `openid-client`.

## Start locally

Use Node.js 22+, Chrome with a passkey authenticator, and a PostgreSQL database. For example, start a development database with Docker.

```sh
docker run --name vouch-db -e POSTGRES_PASSWORD=vouch-local -e POSTGRES_DB=vouch -p 127.0.0.1:5432:5432 -d postgres:17
```

From the repository root, run the following once. Keep the generated private configuration for future runs.

```sh
npm ci
npm run configure-passkey-demo
```

Then start the demo. Adjust the connection string if you used an existing PostgreSQL instance.

```sh
export VOUCH_CONFIG="$PWD/.env.vouch.json"
export DATABASE_URL="postgresql://postgres:vouch-local@127.0.0.1:5432/vouch"
npm run passkey-demo
```

1. Open http://127.0.0.1:3001. Choose **Sign in**, **Create a passkey**, **Use a passkey**, then **Allow**.
2. In the same browser profile, open http://direct.localhost:3002 and choose **Sign in**. Allow access when prompted. Vouch reuses its session and issues a different pairwise account ID for this app.
3. Select **Use a fresh passkey** to require a new assertion. Select **Sign out** and confirm at Vouch to end the shared Vouch session. The other app's current session still works. Its next authorization after the local session expires requires a passkey.
4. Restart the launcher with the same database and configuration. The provider keeps the passkey, session, and pairwise account IDs. The demo apps keep their local sessions in memory, so sign in again to reattach the app session.

The [provider runbook](../../packages/sso/README.md) covers deployment and standard OIDC. The [SDK README](../../packages/sdk/README.md) covers app integration.
