// P6: SSO changes (01-sso.md): internal receipt status API, #43 grace window, auto finish status, consent copy,
// /health Host exemption, *.localhost issuer. Database tests need DATABASE_URL (a throwaway database).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { generateKeyPairSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import { openDatabase } from '../../../packages/sso/src/postgres.js';
import { createContactVerification, learnsBlock } from '../../../packages/sso/src/contact.js';
import { createInternalApp, internalTokenFromEnv } from '../../../packages/sso/src/internal.js';
import { loadConfig } from '../../../packages/sso/src/config.js';
import { site } from '../../../packages/sso/src/http.js';

const db = process.env.DATABASE_URL;
const skip = !db && 'Set DATABASE_URL to run PostgreSQL tests';
const TOKEN = 'ab'.repeat(32); // TEST ONLY

async function serve(t, app) {
  const server = createServer(app).listen(0, '127.0.0.1');
  t.after(() => new Promise((r) => server.close(r)));
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}
async function insert(pool, { uid = randomBytes(16).toString('hex'), deadlineIn = 120, receipt = null, grant = null,
  issuerId = 'contact-otp' } = {}) {
  const nonce = randomBytes(32).toString('hex');
  await pool.query(
    `INSERT INTO vouch_contact_requests
       (interaction_id, token_digest, account_id, session_uid, client_id, channel, nonce, deadline, receipt, grant_id, completed_at, issuer_id)
     VALUES ($1, $1, 'account', 'session', 'client', 'email', $2, floor(extract(epoch from now())) + $3, $4, $5,
             CASE WHEN $5::text IS NULL THEN NULL ELSE now() END, $6)`,
    [uid, nonce, deadlineIn, receipt, grant, issuerId],
  );
  return { uid, nonce };
}

test('internal API: token guard and receipt statuses', { skip }, async (t) => {
  const pool = await openDatabase(db);
  t.after(() => pool.end());
  const lines = [];
  const base = await serve(t, createInternalApp({ pool, token: TOKEN, log: (l) => lines.push(l) }));
  const ask = (receipt, auth = 'Bearer ' + TOKEN) => fetch(base + '/internal/v1/receipts/status', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth && { Authorization: auth }) },
    body: JSON.stringify({ expectedReceipt: receipt }),
  });
  const r = () => randomBytes(32).toString('hex');
  const pending = r(), done = r(), old = r();
  const { nonce } = await insert(pool, { receipt: pending });
  await insert(pool, { receipt: done, grant: 'g-' + done });
  await insert(pool, { receipt: old, deadlineIn: -5 });

  assert.equal((await ask(pending, null)).status, 401);
  assert.equal((await ask(pending, 'Bearer ' + 'cd'.repeat(32))).status, 401);
  assert.equal((await ask('nothex')).status, 400);
  const p = await (await ask(pending)).json();
  assert.equal(p.status, 'pending'); assert.equal(p.channel, 'email'); assert.equal(p.nonce, nonce);
  assert.equal(typeof p.deadline, 'number');
  assert.deepEqual(await (await ask(done)).json(), { status: 'completed' });
  assert.deepEqual(await (await ask(old)).json(), { status: 'expired' });
  assert.deepEqual(await (await ask(r())).json(), { status: 'unknown' });
  assert.ok(lines.every((l) => !l.includes(pending)), 'receipt must be masked in logs');
});

test('internal token rules', () => {
  assert.throws(() => createInternalApp({ pool: {}, token: 'short' }));
  assert.equal(internalTokenFromEnv({}), undefined);
  assert.equal(internalTokenFromEnv({ VOUCH_INTERNAL_TOKEN: ` ${TOKEN}\n` }), TOKEN);
  assert.throws(() => internalTokenFromEnv({ VOUCH_INTERNAL_TOKEN: 'abc' }));
});

function gate(t, pool, { status, grace = 600, domainIssuer }) {
  const state = { status, checks: 0 };
  const service = createContactVerification({
    pool, origin: 'http://127.0.0.1:1', walletOrigin: 'http://localhost:5173', contractAddress: 'fixture', graceSeconds: grace,
    domainIssuer,
    log: () => {}, receiptReader: { async check() { state.checks++; return { status: state.status }; } },
  });
  return { service, state };
}
async function mountGate(t, pool, uid, opts) {
  const { service, state } = gate(t, pool, opts);
  const app = express();
  service.mount(app, {
    Grant: class { addOIDCScope(scope) { state.scope = scope; } async save() { return uid + '-grant'; } async destroy() {} },
    interactionFinished(_req, res, result) { res.json(result); },
  }, async () => ({ uid, params: { client_id: 'client', scope: opts.scope ?? 'openid verified_email_control' }, session: { accountId: 'account', uid: 'session' } }));
  // origin check uses the configured origin; send it as Origin
  const base = await serve(t, app);
  const check = () => fetch(base + '/interaction/' + uid + '/contact/check', { method: 'POST', headers: { Origin: 'http://127.0.0.1:1' } });
  const status = async () => (await (await fetch(base + '/interaction/' + uid + '/contact/status')).json()).state;
  return { check, status, state };
}

test('domain eligibility is released only by the domain deployment', { skip }, async (t) => {
  const pool = await openDatabase(db);
  t.after(() => pool.end());
  const receipt = randomBytes(32).toString('hex');
  const { uid } = await insert(pool, { receipt, issuerId: 'domain-policy' });
  let domainStatus = 'pending';
  const g = await mountGate(t, pool, uid, {
    scope: 'openid verified_email_domain', status: 'finalized',
    domainIssuer: { contractAddress: 'domain-contract', receiptReader: { async check(query) {
      assert.deepEqual(query, { expectedReceipt: receipt, channel: 'email', network: 'preprod', contractAddress: 'domain-contract' });
      return { status: domainStatus };
    } } },
  });
  assert.equal(await g.status(), 'waiting');
  assert.equal(g.state.checks, 0);
  domainStatus = 'finalized';
  assert.equal((await (await g.check()).json()).contactVerification.grantId, uid + '-grant');
  assert.equal(g.state.scope, 'openid verified_email_domain');
  const generic = await mountGate(t, pool, uid, { status: 'finalized' });
  assert.equal(await generic.status(), 'waiting');
  assert.equal(generic.state.checks, 0);
});

test('#43 grace: finalized receipt checked after the deadline is granted inside the window', { skip }, async (t) => {
  const pool = await openDatabase(db);
  t.after(() => pool.end());
  const { uid } = await insert(pool, { deadlineIn: -60, receipt: randomBytes(32).toString('hex') });
  const g = await mountGate(t, pool, uid, { status: 'finalized' });
  assert.equal(await g.status(), 'ready');
  assert.equal((await (await g.check()).json()).contactVerification.grantId, uid + '-grant');
});

test('#43 grace: past the window, or without a finalized receipt, the request expires', { skip }, async (t) => {
  const pool = await openDatabase(db);
  t.after(() => pool.end());
  const late = await insert(pool, { deadlineIn: -601, receipt: randomBytes(32).toString('hex') });
  const a = await mountGate(t, pool, late.uid, { status: 'finalized' });
  assert.equal(await a.status(), 'expired');
  assert.equal((await (await a.check()).json()).error, 'access_denied');
  assert.equal(a.state.checks, 0, 'no chain read outside the window');

  const pending = await insert(pool, { deadlineIn: -1, receipt: randomBytes(32).toString('hex') });
  const b = await mountGate(t, pool, pending.uid, { status: 'pending' });
  assert.equal(await b.status(), 'expired');
  assert.equal((await (await b.check()).json()).error, 'access_denied');

  const none = await insert(pool, { deadlineIn: -1 });
  const c = await mountGate(t, pool, none.uid, { status: 'finalized' });
  assert.equal((await (await c.check()).json()).error, 'access_denied');
});

test('auto finish status: waiting until the receipt is finalized, reads are cached', { skip }, async (t) => {
  const pool = await openDatabase(db);
  t.after(() => pool.end());
  const noReceipt = await insert(pool);
  assert.equal(await (await mountGate(t, pool, noReceipt.uid, { status: 'finalized' })).status(), 'waiting');
  const { uid } = await insert(pool, { receipt: randomBytes(32).toString('hex') });
  const g = await mountGate(t, pool, uid, { status: 'pending' });
  assert.equal(await g.status(), 'waiting');
  g.state.status = 'finalized';
  assert.equal(await g.status(), 'waiting', 'cached for 5 s');
  assert.equal(g.state.checks, 1);
});

test('consent copy names what the site learns and does not learn', () => {
  assert.match(learnsBlock('email'), /verified email address/);
  assert.match(learnsBlock('email'), /will not learn:<\/strong> your email address/);
  assert.match(learnsBlock('sms'), /phone number/);
  assert.match(learnsBlock(undefined), /only this site sees/);
});

test('site(): GET /health skips the Host check, everything else keeps it', async (t) => {
  const app = site('http://sso.localhost:3000');
  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.get('/x', (_req, res) => res.send('x'));
  const base = await serve(t, app);
  assert.equal((await fetch(base + '/health')).status, 200);
  assert.equal((await fetch(base + '/x')).status, 400);
});

test('loadConfig accepts an sso.localhost HTTP issuer as local, and VOUCH_CONFIG_FILE', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vouch-cfg-'));
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const file = path.join(dir, 'c.json');
  writeFileSync(file, JSON.stringify({
    issuer: 'http://sso.localhost:3000', cookieSecret: 'c'.repeat(32), subjectSecret: 's'.repeat(32),
    signingKey: { ...privateKey.export({ format: 'jwk' }), kid: 'k1' },
    clients: [{ id: 'demo-site', name: 'Demo site', secret: 'x'.repeat(32), redirectUri: 'http://localhost:3001/callback', postLogoutRedirectUri: 'http://localhost:3001/signed-out' }],
  }));
  const c = await loadConfig({ VOUCH_CONFIG_FILE: file });
  assert.equal(c.local, true); assert.equal(c.rpID, 'sso.localhost'); assert.equal(c.trustProxy, false);
});
