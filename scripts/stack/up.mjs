// npm run stack:up  (P6, 05-stack.md). Add -- --no-relay to leave out the relay and its proof server (Lace mode only). Preflight, a fresh relay token for this start, build, start, wait for health.
// The token is made here, in this process only, and reaches only the sso and relay containers as a Compose secret.
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { NO_RELAY, RELAY_SERVICES, REPO, SPONSOR_SECRETS, TOKEN_VAR, compose, composeEnv } from './lib.mjs';

const pre = spawnSync(process.execPath, [path.join(REPO, 'scripts/stack/preflight.mjs'), ...(NO_RELAY ? ['--no-relay'] : [])], { stdio: 'inherit' });
if (pre.status !== 0) process.exit(1);

const env = { ...composeEnv({ placeholders: false }), [TOKEN_VAR]: randomBytes(32).toString('hex') };
// --no-relay: Compose still reads every secret definition, so the unused sponsor secrets get a placeholder.
if (NO_RELAY) for (const k of SPONSOR_SECRETS) if (!env[k]) env[k] = 'unused';
let services = [];
if (NO_RELAY) {
  const all = compose(['config', '--services'], { env, capture: true }).out.split('\n').map((s) => s.trim()).filter(Boolean);
  services = all.filter((s) => !RELAY_SERVICES.includes(s));
  compose(['rm', '-sf', ...RELAY_SERVICES], { env, capture: true }); // a relay left from an earlier run must not sync too
}
// sso and relay must hold the same token: remove both so they are always created together with this start's token.
compose(['rm', '-sf', 'sso', 'relay'], { env, capture: true });
console.log('\nBuilding and starting the stack (the first build takes a few minutes)…');
const up = compose(['up', '-d', '--build', '--wait', ...services], { env });
if (up.code !== 0) {
  console.error('\nThe stack did not become healthy. See: npm run stack:logs -- --all');
  process.exit(up.code);
}

let relay = NO_RELAY ? 'not started (--no-relay): the wallet offers Lace mode' : 'unknown';
if (!NO_RELAY) try { relay = (await (await fetch('http://127.0.0.1:3006/health', { signal: AbortSignal.timeout(3000) })).json()).status; } catch {}
console.log(`
Vouch stack is up (open these in Chrome):
  Site (demo)     http://localhost:3001
  SSO             http://sso.localhost:3000
  Wallet          http://localhost:5173
  Issuer          http://issuer.localhost:3004
  Demo inbox      http://inbox.localhost:3005
  Relay           http://relay.localhost:3006/health   status: ${relay}${relay === 'syncing' ? ' (the sponsor wallet is syncing; hosted mode works once it is ready)' : ''}

Next: npm run stack:check${NO_RELAY ? ' -- --no-relay' : ''}   ·   npm run stack:logs`);
