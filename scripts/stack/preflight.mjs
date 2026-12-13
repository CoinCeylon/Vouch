// npm run stack:preflight  (P6, 05-stack.md). One line per check: OK, or what to do. Exit 1 if any check fails.
import { spawnSync } from 'node:child_process';
import { existsSync, statfsSync } from 'node:fs';
import path from 'node:path';
import { ENV_SECRETS, FILES, NO_RELAY, P6_DIR, REPO, SPONSOR_SECRETS, bad, fileMode, ok } from './lib.mjs';
import { hostIssue, isWSL, composeSupported } from './host.mjs';

let failed = 0;
const check = (cond, good, fix) => { if (cond) ok(good); else { bad(fix); failed++; } };
console.log('Vouch stack preflight');

const issue = hostIssue();
if (issue) { bad(issue); process.exit(1); }
const wsl = isWSL();
if (wsl && /^\/mnt\/[a-z]\//i.test(REPO))
  console.warn('  WARN  Clone into ~/Vouch for Linux permissions and faster builds. Run npm ci there.');

const fs = statfsSync(REPO);
const freeGb = (fs.bavail * fs.bsize) / 1e9;
check(freeGb >= 20, `disk: ${freeGb.toFixed(0)} GB free`, `disk: only ${freeGb.toFixed(0)} GB free. Free up to 20 GB or more (a full disk stopped Docker on 2026-12-11).`);

const d = spawnSync('docker', ['info', '--format', '{{.OSType}} {{.ServerVersion}}'], { encoding: 'utf8' });
const engine = d.stdout?.trim() ?? '';
const integration = wsl ? ' Enable Docker Desktop → Settings → Resources → WSL Integration for this distribution.' : '';
check(d.status === 0, 'Docker engine ' + engine,
  (d.error?.code === 'ENOENT' ? 'Docker CLI missing.' : 'Cannot reach Docker. Start the engine and check docker info.') + integration);
if (d.status === 0) check(engine.startsWith('linux '), 'Linux containers', 'Switch Docker Desktop to Linux containers.');
const c = spawnSync('docker', ['compose', 'version', '--short'], { encoding: 'utf8' });
const version = c.stdout?.trim() ?? '';
check(c.status === 0 && composeSupported(version), 'Compose ' + version, 'Install Docker Compose 2.23 or newer.' + integration);

const dirMode = fileMode(P6_DIR);
check(dirMode === 0o700, `${P6_DIR} is owner only`, dirMode === null ? 'Run npm run stack:init first.' : `chmod 700 "${P6_DIR}". If permissions do not persist, use a Linux directory under $HOME.`);
for (const f of FILES) check(existsSync(path.join(P6_DIR, f)), `file ${f}`, `missing ${f}: run npm run stack:init`);

for (const name of ENV_SECRETS) {
  if (NO_RELAY && SPONSOR_SECRETS.includes(name)) { ok(`${name} not needed (--no-relay)`); continue; }
  check(Boolean(process.env[name]), `${name} is set`, `Set ${name} in the root .env or export it in your shell.`);
}
const zk = path.join(REPO, 'contracts/managed/vouch-claim');
check(['keys/claim.prover', 'zkir/claim.zkir', 'compiler/contract-info.json'].every((f) => existsSync(path.join(zk, f))),
  'contracts/managed/vouch-claim is built', 'Build the contract first: (cd contracts && npm ci && npm run compile:s7a)');

console.log(failed ? `\n${failed} check(s) to fix.` : '\nAll checks passed.');
process.exitCode = failed ? 1 : 0;
