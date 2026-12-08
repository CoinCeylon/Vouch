# AGENTS.md (Engineer A)

- **Read `SHARED.md` first.** It defines ownership, pinned versions and the three interfaces with Engineer B.
- **Only edit A's folders:** `packages/sso/`, `packages/sdk/`, `packages/issuer/`, `apps/demo/`. Do not edit B's folders or `CLAUDE.md`. Edit `SHARED.md` only under its change rule.
- **A owns the root workspace:** root `package.json`, workspace config and the lockfile. Land dependency changes in small, separate PRs.
- **Never commit secrets** (keys, tokens, `.env`, seed phrases).
- **Testnet only** (Midnight Preprod).

A will extend this file.
