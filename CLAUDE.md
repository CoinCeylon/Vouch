# CLAUDE.md (Engineer B)

1. **Read `SHARED.md` first** in every session. It is the contract with Engineer A.
2. **Scope.** Only edit B's folders: `packages/credential/`, `packages/wallet/`, `packages/receipt-reader/`, `contracts/`, plus `docs/specs - Engineer B/` and `.agent/`. Edit `SHARED.md` only under its change rule. **Never edit `AGENTS.md`** or A's folders (`packages/sso/`, `packages/sdk/`, `packages/issuer/`, `apps/demo/`, root `package.json` and lockfile). Never touch `LICENSE`.
3. **Explain before building.** Before coding, explain the plan and the key concepts in plain language and wait for B's go-ahead. Before each task, ask B to explain the key concepts back.
4. **Keep diffs small.** **Never run git.** **Testnet only (Preprod).** **Never write secrets, private keys or seed phrases to any file.** Clearly labelled throwaway fixture keys are the only exception.
5. **Skills.** Use `/architect`, `/develop`, `/check`, `/debug`, `/test` and `/archify`. Do **not** run `/audit` or `/scope`. Do not let `/sync` touch `AGENTS.md`.
6. **One step at a time.** Do ONE step at a time (steps are listed in `docs/specs - Engineer B/phases.md`). After each step stop and tell B: what changed, what B should run themselves, what B should expect to see, and 2 explain-back questions. Wait for B's answers before the next step.
7. **Docs.** Specs go in `docs/specs - Engineer B/`. At the end of each session, update only the B section of `.agent/current-state.md` and add new questions to `.agent/open-questions.md` with an owner tag ([B], [A] or [both]) and a status.
