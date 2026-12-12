// npm run stack:check  (P6, 06-evidence.md). Proves the separation between the parties. Exit 1 on any failure.
// Never prints a secret: secret checks use names from container mounts; the log scan reports counts only.
import { NO_RELAY, RELAY_SERVICES, compose, composeEnv } from './lib.mjs';

let failed = 0;
const rows = [];
const pass = (area, what) => rows.push(['OK  ', area, what]);
const fail = (area, what) => { rows.push(['FAIL', area, what]); failed++; };
const env = composeEnv();

// Expected secrets per container (P6-T01 index, "Secrets per container").
const SECRETS = {
  issuer: ['issuer_db_password', 'issuer_otp_secret', 'issuer_sk_email', 'issuer_sk_sms'],
  'issuer-db': ['issuer_db_password'],
  sso: ['blockfrost_project_id', 'relay_internal_token', 'sso_config', 'sso_db_password'],
  'sso-db': ['sso_db_password'],
  relay: ['blockfrost_project_id', 'relay_internal_token', 'sponsor_seed', 'sponsor_state_password'],
  'proof-server': [],
  wallet: [],
  site: ['site_client_secret'],
};
const PORTS = ['3000', '3001', '3004', '3005', ...(NO_RELAY ? [] : ['3006']), '5173'];
// --no-relay: the relay and its proof server are not running, so their checks are skipped (shown as SKIP), not passed.
const skip = (what) => rows.push(['SKIP', 'relay', what]);
if (NO_RELAY) { for (const s of RELAY_SERVICES) delete SECRETS[s]; skip('relay and proof-server not started (--no-relay): their health, secrets and paths are not checked'); }
const involvesRelay = (...names) => NO_RELAY && names.some((n) => RELAY_SERVICES.includes(n));

// --- 1. containers and health
const ps = compose(['ps', '--format', 'json'], { env, capture: true });
const containers = ps.out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const byService = new Map(containers.map((c) => [c.Service, c]));
for (const svc of Object.keys(SECRETS)) {
  const c = byService.get(svc);
  if (!c) { fail('health', `${svc} is not running`); continue; }
  if (c.State !== 'running') fail('health', `${svc} is ${c.State}`);
  else if (c.Health && c.Health !== 'healthy') fail('health', `${svc} is ${c.Health}`);
  else pass('health', `${svc} ${c.Health || 'running'}`);
}
if (failed) { print(); process.exit(1); }

// --- 2. published ports: only the six browser ports, only on 127.0.0.1
const published = containers.flatMap((c) => (c.Publishers ?? []).filter((p) => p.PublishedPort).map((p) => ({ svc: c.Service, ...p })));
for (const p of published) {
  if (!PORTS.includes(String(p.PublishedPort))) fail('ports', `${p.svc} publishes unexpected port ${p.PublishedPort}`);
  else if (p.URL !== '127.0.0.1') fail('ports', `${p.svc}:${p.PublishedPort} is bound to ${p.URL}, not 127.0.0.1`);
}
const seen = new Set(published.map((p) => String(p.PublishedPort)));
if (PORTS.every((p) => seen.has(p)) && !rows.some((r) => r[1] === 'ports' && r[0] === 'FAIL')) pass('ports', `only ${PORTS.join(', ')}, all on 127.0.0.1`);

// --- 3. secrets matrix: the names in each container's /run/secrets (file secrets are mounts, environment secrets are
// copied in by Compose, so listing the folder sees both). Names only, never contents.
for (const [svc, want] of Object.entries(SECRETS)) {
  const r = compose(['exec', '-T', svc, 'ls', '-1', '/run/secrets'], { env, capture: true });
  const got = r.code === 0 ? r.out.split('\n').map((x) => x.trim()).filter(Boolean).sort() : [];
  const extra = got.filter((g) => !want.includes(g));
  const missing = want.filter((w) => !got.includes(w));
  if (extra.length || missing.length) fail('secrets', `${svc}: ${extra.length ? 'has ' + extra.join(', ') : ''}${missing.length ? ' missing ' + missing.join(', ') : ''}`);
  else pass('secrets', `${svc}: ${got.length ? got.join(', ') : 'none'}`);
}

// --- 4. network paths, tested from inside the source container
const tcp = (host, port) => `const s=require('net').connect({host:'${host}',port:${port},timeout:2000});`
  + "s.on('connect',()=>{console.log('open');process.exit(0)});s.on('timeout',()=>{console.log('closed');process.exit(1)});s.on('error',()=>{console.log('closed');process.exit(1)})";
const statusCall = (withToken) => `const fs=require('fs');const h={'content-type':'application/json'};`
  + (withToken ? "h.authorization='Bearer '+fs.readFileSync('/run/secrets/relay_internal_token','utf8').trim();" : '')
  + "fetch('http://sso:3100/internal/v1/receipts/status',{method:'POST',headers:h,body:JSON.stringify({expectedReceipt:'0'.repeat(64)}),signal:AbortSignal.timeout(3000)})"
  + ".then(r=>{console.log(r.status);process.exit(0)},()=>{console.log('closed');process.exit(1)})";
function run(svc, code) {
  const r = compose(['exec', '-T', svc, 'node', '-e', code], { env, capture: true });
  return r.out.trim().split('\n').pop();
}
const allowed = [['relay', 'proof-server', 6300], ['sso', 'sso-db', 5432], ['issuer', 'issuer-db', 5432], ['site', 'sso.localhost', 3000]];
for (const [from, host, port] of allowed) {
  if (involvesRelay(from, host)) continue;
  const out = run(from, tcp(host, port));
  if (out === 'open') pass('allowed', `${from} -> ${host}:${port}`); else fail('allowed', `${from} -> ${host}:${port} should be reachable`);
}
const relayToSso = NO_RELAY ? null : run('relay', statusCall(true));
if (NO_RELAY) { /* skipped */ } else if (relayToSso === '200') pass('allowed', 'relay -> sso:3100 with the token: 200'); else fail('allowed', `relay -> sso:3100 with the token answered ${relayToSso}`);

const forbidden = [
  ['issuer', 'sso', 3000], ['issuer', 'relay', 3006], ['issuer', 'sso-db', 5432],
  ['site', 'relay', 3006], ['site', 'sso-db', 5432], ['site', 'issuer-db', 5432],
  ['relay', 'sso-db', 5432], ['relay', 'issuer-db', 5432], ['relay', 'issuer', 3004],
  ['sso', 'proof-server', 6300], ['sso', 'issuer-db', 5432],
  ['wallet', 'sso-db', 5432], ['wallet', 'proof-server', 6300],
  // Docker Desktop: containers can reach the host's published ports through host.docker.internal (like a browser).
  // The stack's private SSO port must not be reachable that way. (Its databases and proof server are covered by the
  // ports check: nothing but the six browser ports is published. Other local services on 5432 or 6300 are not ours.)
  ['issuer', 'host.docker.internal', 3100], ['site', 'host.docker.internal', 3100],
];
for (const [from, host, port] of forbidden) {
  if (involvesRelay(from, host)) continue;
  const out = run(from, tcp(host, port));
  if (out === 'closed') pass('blocked', `${from} -/-> ${host}:${port}`); else fail('blocked', `${from} -> ${host}:${port} is reachable (${out})`);
}
const siteToInternal = run('site', statusCall(false));
if (siteToInternal === '401') pass('blocked', 'site -> sso:3100 without the token: 401');
else fail('blocked', `site -> sso:3100 without the token answered ${siteToInternal}`);

// --- 5. logs clean
const logs = compose(['logs', '--no-color', '--no-log-prefix'], { env, capture: true }).out.split('\n');
const bf = process.env.BLOCKFROST_PROJECT_ID;
if (bf && bf !== 'unused') {
  const hits = logs.filter((l) => l.includes(bf)).length;
  if (hits) fail('logs', `the Blockfrost id appears in ${hits} log line(s)`); else pass('logs', 'no Blockfrost id in any line');
} else rows.push(['SKIP', 'logs', 'BLOCKFROST_PROJECT_ID not set in this terminal: the id scan was skipped']);
const own = logs.filter((l) => /^\[(issuer|sso|relay|site|wallet)\]/.test(l));
const patterns = [
  ['unmasked email', /[^\s@*]+@[^\s@*]+\.[a-z]{2,}/i],
  ['E.164 phone number', /\+[1-9]\d{7,14}\b/],
  ['6 digit code', /code\D{0,12}\b\d{6}\b/i],
  ['64 hex value', /\b[0-9a-f]{64}\b/i],
];
for (const [what, re] of patterns) {
  const hits = own.filter((l) => re.test(l)).length;
  if (hits) fail('logs', `${what} in ${hits} step line(s)`); else pass('logs', `no ${what} in ${own.length} step lines`);
}

print();
process.exit(failed ? 1 : 0);

function print() {
  console.log('\nVouch stack check\n');
  for (const [s, area, what] of rows) console.log(`  ${s}  ${area.padEnd(8)} ${what}`);
  console.log(failed ? `\n${failed} check(s) failed.` : '\nAll checks passed: every party holds only its own secrets and reaches only what it should.');
}
