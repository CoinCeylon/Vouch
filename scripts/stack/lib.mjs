// P6 stack scripts: shared helpers. Never print a secret value; print names and paths only.
import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
try {
  loadEnvFile(path.join(REPO, '.env'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
export const P6_DIR = process.env.VOUCH_P6_DIR ?? path.join(os.homedir(), '.config', 'vouch', 'p6');
// Files in P6_DIR. The folder is owner only (0700); the files are 0644 so the non-root users inside the containers
// can read their bind-mounted copies. On the host, the folder's mode is what keeps them private.
export const FILES = ['issuer-otp-secret', 'issuer-db-password', 'sso-db-password', 'sso-config.json', 'site-client-secret'];
// Secrets the stack reads from .env or the shell, and the per-start token.
export const ENV_SECRETS = ['VOUCH_ISSUER_SK_EMAIL', 'VOUCH_ISSUER_SK_SMS', 'VOUCH_SPONSOR_SEED', 'VOUCH_SPONSOR_STATE_PASSWORD', 'BLOCKFROST_PROJECT_ID'];
export const TOKEN_VAR = 'RELAY_INTERNAL_TOKEN';
// --no-relay (stack:up, stack:preflight, stack:check): everything but the hosted claim path, for Lace mode runs while the
// sponsor wallet syncs elsewhere. These services are left out, and the sponsor secrets are not needed.
export const NO_RELAY = process.argv.includes('--no-relay');
export const RELAY_SERVICES = ['relay', 'proof-server', 'proof-params'];
export const SPONSOR_SECRETS = ['VOUCH_SPONSOR_SEED', 'VOUCH_SPONSOR_STATE_PASSWORD'];

export function insideRepo(p) {
  const rel = path.relative(REPO, path.resolve(p));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function fileMode(p) { return existsSync(p) ? statSync(p).mode & 0o777 : null; }

// Environment for docker compose. Scripts other than stack:up fill unset secret variables with a placeholder, because
// Compose refuses down/logs/ps/exec when an environment sourced secret is unset (05-stack.md).
export function composeEnv({ placeholders = true } = {}) {
  const env = { ...process.env, VOUCH_P6_DIR: P6_DIR };
  if (placeholders) for (const k of [...ENV_SECRETS, TOKEN_VAR]) if (!env[k]) env[k] = 'unused';
  return env;
}

export function compose(args, { env = composeEnv(), capture = false } = {}) {
  const r = spawnSync('docker', ['compose', '-f', path.join(REPO, 'compose.yaml'), ...args], {
    cwd: REPO, env, stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit', encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  return { code: r.status ?? 1, out: r.stdout ?? '', err: r.stderr ?? '' };
}

export const ok = (msg) => console.log(`  OK    ${msg}`);
export const bad = (msg) => console.log(`  FIX   ${msg}`);
