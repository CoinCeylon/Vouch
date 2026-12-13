// npm run stack:register-client -- --id <id> --name <name> --redirect <url> --logout <url>   (P6, 01-sso.md G)
// Adds a website as an SSO client in ~/.config/vouch/p6/sso-config.json and writes its new client secret to
// ~/.config/vouch/p6/<id>-client-secret. Prints only the client id and file paths, never the secret.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { P6_DIR, insideRepo } from './lib.mjs';

const { values: a } = parseArgs({ options: { id: { type: 'string' }, name: { type: 'string' }, redirect: { type: 'string' }, logout: { type: 'string' } } });
if (!a.id || !a.name || !a.redirect || !a.logout) {
  console.error('Usage: npm run stack:register-client -- --id my-site --name "My site" --redirect http://localhost:3010/callback --logout http://localhost:3010/signed-out');
  process.exit(1);
}
if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(a.id)) { console.error('--id: lower case letters, digits and dashes only'); process.exit(1); }
const cfgPath = path.join(P6_DIR, 'sso-config.json');
if (insideRepo(cfgPath)) { console.error('Refusing: the SSO config must live outside the repo.'); process.exit(1); }
if (!existsSync(cfgPath)) { console.error('No SSO config yet: run npm run stack:init first.'); process.exit(1); }
for (const u of [a.redirect, a.logout]) {
  const url = new URL(u);
  const loopback = ['localhost', '127.0.0.1'].includes(url.hostname) || url.hostname.endsWith('.localhost');
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && loopback)) || url.search || url.hash || url.href !== u) {
    console.error(`Not allowed: ${u}. Use an exact https URL, or http on localhost, with no query or fragment.`); process.exit(1);
  }
}
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
if (cfg.clients.some((c) => c.id === a.id)) { console.error(`A client with id ${a.id} already exists.`); process.exit(1); }
const secret = randomBytes(32).toString('base64url');
cfg.clients.push({ id: a.id, name: a.name, secret, redirectUri: a.redirect, postLogoutRedirectUri: a.logout });
const secretPath = path.join(P6_DIR, `${a.id}-client-secret`);
writeFileSync(secretPath, secret + '\n', { mode: 0o644, flag: 'wx' });
writeFileSync(cfgPath + '.tmp', JSON.stringify(cfg, null, 2) + '\n', { mode: 0o644 });
renameSync(cfgPath + '.tmp', cfgPath);
console.log(`Registered client "${a.id}".
  SSO config:     ${cfgPath}
  Client secret:  ${secretPath}  (give it to the site as a Compose secret)
The SSO reads its config only at start. Restart the stack: npm run stack:up`);
