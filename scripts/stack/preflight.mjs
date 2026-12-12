// npm run stack:preflight  (P6, 05-stack.md). One line per check: OK, or what to do. Exit 1 if any check fails.
import { spawnSync } from 'node:child_process';
import { existsSync, statfsSync } from 'node:fs';
import path from 'node:path';
import { ENV_SECRETS, FILES, NO_RELAY, P6_DIR, REPO, SPONSOR_SECRETS, bad, fileMode, ok } from './lib.mjs';

let failed = 0;
const check = (cond, good, fix) => { if (cond) ok(good); else { bad(fix); failed++; } };
console.log('Vouch stack preflight');

const fs = statfsSync(REPO);
const freeGb = (fs.bavail * fs.bsize) / 1e9;
check(freeGb >= 20, `disk: ${freeGb.toFixed(0)} GB free`, `disk: only ${freeGb.toFixed(0)} GB free. Free up to 20 GB or more (a full disk stopped Docker on 2026-12-11).`);

const d = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8' });
check(d.status === 0, `Docker engine ${d.stdout.trim()}`, 'Docker is not running. Start Docker Desktop.');
const c = spawnSync('docker', ['compose', 'version', '--short'], { encoding: 'utf8' });
const [maj, min] = (c.stdout.trim().replace(/^v/, '').split('.').map(Number));
check(c.status === 0 && (maj > 2 || (maj === 2 && min >= 23)), `Compose ${c.stdout.trim()}`, 'Compose 2.23 or newer is needed (secrets from environment variables).');

const dirMode = fileMode(P6_DIR);
check(dirMode === 0o700, `${P6_DIR} is owner only`, dirMode === null ? 'Run npm run stack:init first.' : `chmod 700 ${P6_DIR}`);
for (const f of FILES) check(existsSync(path.join(P6_DIR, f)), `file ${f}`, `missing ${f}: run npm run stack:init`);

for (const name of ENV_SECRETS) {
  if (NO_RELAY && SPONSOR_SECRETS.includes(name)) { ok(`${name} not needed (--no-relay)`); continue; }
  const hint = name.startsWith('VOUCH_ISSUER_SK') ? 'source ~/.config/vouch/p3-s1-issuer.env' : `read -s ${name} && export ${name}`;
  check(Boolean(process.env[name]), `${name} is set`, `${name} is not set. Run: ${hint}`);
}
const zk = path.join(REPO, 'contracts/managed/vouch-claim');
check(['keys/claim.prover', 'zkir/claim.zkir', 'compiler/contract-info.json'].every((f) => existsSync(path.join(zk, f))),
  'contracts/managed/vouch-claim is built', 'Build the contract first: cd contracts && npm run compile:s7a');

console.log(failed ? `\n${failed} check(s) to fix.` : '\nAll checks passed.');
process.exit(failed ? 1 : 0);
