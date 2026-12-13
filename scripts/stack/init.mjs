// npm run stack:init  (P6, 05-stack.md). One time: makes ~/.config/vouch/p6 (0700) and the secret files the stack
// needs, if missing. Never overwrites a file. Prints only paths. Refuses to write inside the repo.
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { P6_DIR, insideRepo, fileMode } from './lib.mjs';
import { hostIssue } from './host.mjs';

const issue = hostIssue();
if (issue) { console.error(issue); process.exit(1); }
if (insideRepo(P6_DIR)) { console.error(`Refusing: ${P6_DIR} is inside the repo. Secrets never go in the repo.`); process.exit(1); }
mkdirSync(P6_DIR, { recursive: true, mode: 0o700 });
chmodSync(P6_DIR, 0o700);
if (fileMode(P6_DIR) !== 0o700) {
  console.error('Cannot enforce owner-only permissions. Use a Linux directory under $HOME for VOUCH_P6_DIR.');
  process.exit(1);
}

const b64 = () => randomBytes(32).toString('base64url');
const made = [];
function make(name, content) {
  const p = path.join(P6_DIR, name);
  if (existsSync(p)) return false;
  writeFileSync(p, content, { mode: 0o644, flag: 'wx' });
  made.push(p);
  return true;
}

make('issuer-otp-secret', randomBytes(32).toString('hex') + '\n');
make('issuer-db-password', b64() + '\n');
make('sso-db-password', b64() + '\n');

// The SSO config: same generation as apps/passkey-demo/scripts/configure.js, with the P6 issuer and one client for
// the placeholder site. Its client secret is also written to site-client-secret (the site's own Compose secret).
const cfgPath = path.join(P6_DIR, 'sso-config.json');
if (!existsSync(cfgPath)) {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const siteSecret = b64();
  make('sso-config.json', JSON.stringify({
    issuer: 'http://sso.localhost:3000',
    cookieSecret: b64(), subjectSecret: b64(),
    signingKey: { ...privateKey.export({ format: 'jwk' }), kid: b64() },
    clients: [{ id: 'demo-site', name: 'Demo site', secret: siteSecret,
      redirectUri: 'http://localhost:3001/callback', postLogoutRedirectUri: 'http://localhost:3001/signed-out' }],
  }, null, 2) + '\n');
  if (!make('site-client-secret', siteSecret + '\n')) {
    console.error('site-client-secret already exists but sso-config.json did not: remove site-client-secret and run again.');
    process.exit(1);
  }
} else if (!existsSync(path.join(P6_DIR, 'site-client-secret'))) {
  const c = JSON.parse(readFileSync(cfgPath, 'utf8')).clients?.find((x) => x.id === 'demo-site');
  if (c) make('site-client-secret', c.secret + '\n');
}

console.log(made.length ? `Made in ${P6_DIR}:\n${made.map((p) => '  ' + path.basename(p)).join('\n')}` : `Nothing to do: every file already exists in ${P6_DIR}.`);
console.log('Next: npm run stack:preflight');
