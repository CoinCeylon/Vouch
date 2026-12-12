# syntax=docker/dockerfile:1
# P6: one Dockerfile, one target per service (05-stack.md). Build from the repo root:
#   docker compose build            (compose.yaml picks the target per service)
# Every final image runs as the non-root `node` user and holds no secret: secrets arrive at run time as Compose secrets.

FROM node:22-slim AS base
WORKDIR /app
ENV NODE_ENV=production npm_config_update_notifier=false npm_config_fund=false npm_config_audit=false

# Every workspace's package.json plus the lockfile, so `npm ci -w <one>` installs exactly the locked versions.
FROM base AS manifests
COPY package.json package-lock.json ./
COPY apps/demo/package.json apps/demo/
COPY apps/passkey-demo/package.json apps/passkey-demo/
COPY packages/credential/package.json packages/credential/
COPY packages/issuer/package.json packages/issuer/
COPY packages/receipt-reader/package.json packages/receipt-reader/
COPY packages/relay/package.json packages/relay/
COPY packages/sdk/package.json packages/sdk/
COPY packages/sso/package.json packages/sso/
COPY packages/wallet/package.json packages/wallet/

# @vouch/sdk is TypeScript: build it once, copy only dist/ into the site image.
FROM manifests AS sdk-build
RUN npm ci -w @vouch/sdk --include=dev
COPY packages/sdk packages/sdk
RUN npm run build -w @vouch/sdk

# --- SSO, issuer and the placeholder site share the demo app code; each runs its own command and gets only its own secrets.
FROM manifests AS design-build
RUN npm ci -w @vouch/sso --include=dev
COPY packages/sso/design packages/sso/design
RUN node packages/sso/design/build.mjs

FROM manifests AS apps
RUN npm ci --omit=dev -w @vouch/contact-demo
COPY packages/credential packages/credential
COPY packages/issuer packages/issuer
COPY packages/receipt-reader packages/receipt-reader
COPY packages/sso packages/sso
COPY --from=sdk-build /app/packages/sdk/dist packages/sdk/dist
COPY apps/demo apps/demo
COPY --from=design-build /app/packages/sso/public/design packages/sso/public/design
ENV VOUCH_LISTEN_HOST=0.0.0.0
USER node

FROM apps AS sso
EXPOSE 3000 3100
CMD ["node", "apps/demo/src/sso.js"]

FROM apps AS issuer
EXPOSE 3004 3005
CMD ["node", "apps/demo/src/issuer.js"]

FROM apps AS site
EXPOSE 3001
CMD ["node", "apps/demo/src/site.js"]

# --- Relay: hosted prover client and fee sponsor. The zero-knowledge files are copied in (gitignored build output).
FROM manifests AS relay
RUN npm ci --omit=dev -w @vouch/relay
COPY packages/credential packages/credential
COPY packages/relay/src packages/relay/src
COPY contracts/managed/vouch-claim/keys zk/vouch-claim/keys
COPY contracts/managed/vouch-claim/zkir zk/vouch-claim/zkir
COPY contracts/managed/vouch-claim/compiler zk/vouch-claim/compiler
RUN mkdir -p /data && chown node:node /data
ENV ZK_DIR=/app/zk/vouch-claim RELAY_STATE_DIR=/data VOUCH_LISTEN_HOST=0.0.0.0
USER node
EXPOSE 3006
CMD ["node", "packages/relay/src/server.js"]

# --- Wallet: Vite production build (p6 profile), served by a small static server. Only dist/ and the zk files ship.
FROM manifests AS wallet-build
RUN npm ci -w @vouch/wallet --include=dev
COPY packages/credential packages/credential
COPY packages/wallet packages/wallet
RUN npm run build:p6 -w @vouch/wallet

FROM base AS wallet
COPY --from=design-build /app/packages/sso/public/design dist/design
COPY packages/wallet/serve.js packages/wallet/serve.js
COPY packages/credential/src/domain-profile.js packages/credential/src/domain-profile.js
COPY --from=wallet-build /app/packages/wallet/dist dist
COPY contracts/managed/vouch-claim/keys zk/vouch-claim/keys
COPY contracts/managed/vouch-claim/zkir zk/vouch-claim/zkir
COPY contracts/managed/vouch-claim/compiler zk/vouch-claim/compiler
ENV WALLET_DIST=/app/dist ZK_DIR=/app/zk/vouch-claim PORT=5173 VOUCH_LISTEN_HOST=0.0.0.0
USER node
EXPOSE 5173
CMD ["node", "packages/wallet/serve.js"]
