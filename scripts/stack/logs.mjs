// npm run stack:logs  (P6, 06-evidence.md). Follows the masked step lines of every service, one colour per party.
// npm run stack:logs -- --all   shows every line (SDK and database output too).
import { spawn } from 'node:child_process';
import path from 'node:path';
import { REPO, composeEnv } from './lib.mjs';

const all = process.argv.includes('--all');
const colours = { issuer: 33, sso: 36, relay: 35, site: 32, wallet: 34 };
const p = spawn('docker', ['compose', '-f', path.join(REPO, 'compose.yaml'), 'logs', '-f', '--no-color', '--no-log-prefix', '--since', '1h'],
  { cwd: REPO, env: composeEnv(), stdio: ['ignore', 'pipe', 'inherit'] });
let buf = '';
p.stdout.on('data', (d) => {
  buf += d;
  const lines = buf.split('\n'); buf = lines.pop();
  for (const line of lines) {
    const m = /^\[(\w+)\]/.exec(line);
    if (!m && !all) continue;
    const c = colours[m?.[1]];
    console.log(c ? `\x1b[${c}m${line}\x1b[0m` : line);
  }
});
p.on('exit', (code) => process.exit(code ?? 0));
