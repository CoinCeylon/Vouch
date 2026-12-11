import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import express from 'express';
import { test } from 'node:test';
import { createIssuer, openIssuerDatabase } from '@vouch/issuer';
import { createProofStub } from '../src/stubs.js';
import { openDatabase } from '../../../packages/sso/src/postgres.js';
import { createContactVerification } from '../../../packages/sso/src/contact.js';

const issuerDatabase = process.env.ISSUER_DATABASE_URL;
const commitment = '01'.repeat(32);

test('issuer OTP expiry, attempt limits, concurrent verification, and destination throttling', {
  skip: !issuerDatabase && 'Set ISSUER_DATABASE_URL to run PostgreSQL issuer tests',
}, async (t) => {
  const pool = await openIssuerDatabase(issuerDatabase);
  t.after(() => pool.end());
  const server = createServer().listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const messages = new Map();
  const signings = [];
  server.on('request', createIssuer({
    pool, origin, walletOrigin: 'http://wallet.localhost:3003', otpSecret: randomBytes(32),
    deliver: (message) => messages.set(message.id, message),
    signCredential: (input) => { signings.push(input); return { channel: input.channel }; },
  }));
  const post = (path, body) => fetch(origin + '/v1/challenges' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const destination = randomBytes(7).toString('hex') + '@example.test';
  async function start() {
    const response = await post('', { channel: 'email', destination, holderCommitment: commitment });
    assert.equal(response.status, 201);
    const { id } = await response.json();
    return { path: '/' + id + '/verify', ...messages.get(id) };
  }

  const expired = await start();
  await pool.query("UPDATE issuer_challenges SET expires_at = now() - interval '1 second' WHERE id = $1", [expired.id]);
  assert.equal((await post(expired.path, { code: expired.code })).status, 400);
  const limited = await start();
  const wrong = limited.code === '000000' ? '000001' : '000000';
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal((await post(limited.path, { code: wrong })).status, 400);
  }
  assert.equal((await post(limited.path, { code: limited.code })).status, 400);
  const active = await start();
  const concurrent = await Promise.all([post(active.path, { code: active.code }), post(active.path, { code: active.code })]);
  assert.deepEqual(concurrent.map((result) => result.status).sort(), [200, 400]);
  assert.equal(signings.length, 1);
  assert.equal(signings[0].holderCommitment, commitment);
  assert.equal(signings[0].channel, 'email');
  assert.ok(signings[0].expiresAt > active.expiresAt);
  await start();
  await start();
  assert.equal((await post('', { channel: 'email', destination, holderCommitment: commitment })).status, 429);
});

test('receipt reader adapter scopes results to Preprod and its configured contract', async () => {
  const stub = createProofStub({ contractAddress: 'fixture' });
  const query = { expectedReceipt: 'ab'.repeat(32), channel: 'email', network: 'preprod', contractAddress: 'fixture' };
  assert.deepEqual(await stub.receiptReader.check(query), { status: 'pending' });
  assert.deepEqual(await stub.receiptReader.check({ ...query, contractAddress: 'other' }),
    { status: 'unavailable', reason: 'contract_not_found' });
  assert.deepEqual(await stub.receiptReader.check({ ...query, network: 'mainnet' }),
    { status: 'unavailable', reason: 'wrong_network' });
});

test('SSO reserves receipts across requests and rejects expired handoffs', {
  skip: !process.env.DATABASE_URL && 'Set DATABASE_URL to run PostgreSQL handoff tests',
}, async (t) => {
  const pool = await openDatabase(process.env.DATABASE_URL);
  t.after(() => pool.end());
  const server = createServer().listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const walletOrigin = 'http://localhost:5173';
  const app = express();
  const receipt = randomBytes(32).toString('hex');
  const reader = { async check() { return { status: 'pending' }; } };
  createContactVerification({ pool, origin, walletOrigin, contractAddress: 'fixture', receiptReader: reader })
    .mount(app, {}, async () => { throw new Error('Unexpected interaction route'); });
  server.on('request', app);
  async function handoff(secs) {
    const token = randomBytes(32).toString('base64url');
    await pool.query(
      `INSERT INTO vouch_contact_requests
       (interaction_id, token_digest, account_id, session_uid, client_id, channel, nonce, deadline)
       VALUES ($1, $2, 'account', 'session', 'client', 'email', $3, floor(extract(epoch from now())) + $4)`,
      [token, createHash('sha256').update(token).digest('hex'), commitment, secs],
    );
    return origin + '/v1/handoff/' + token;
  }
  const first = await handoff(120);
  const second = await handoff(120);
  const expired = await handoff(-1);
  const post = (url, expectedReceipt) => fetch(url + '/receipt', {
    method: 'POST', headers: { Origin: walletOrigin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedReceipt }),
  });
  const get = (url, origin) => fetch(url, { headers: { Origin: origin } });
  const initial = await get(first, walletOrigin);
  assert.equal(initial.status, 200);
  assert.equal(initial.headers.get('Access-Control-Allow-Origin'), walletOrigin);
  assert.deepEqual(await (await get(first, walletOrigin)).json(), await initial.json());
  assert.equal((await get(first, 'http://localhost:5174')).status, 403);
  assert.equal((await get(expired, walletOrigin)).status, 410);
  assert.equal((await post(expired, receipt)).status, 410);
  assert.equal((await post(first, 'bad')).status, 400);
  const registered = await Promise.all([post(first, receipt), post(first, receipt)]);
  assert.deepEqual(registered.map((item) => item.status).sort(), [204, 410]);
  assert.equal((await post(second, receipt)).status, 409);
  assert.equal((await fetch(second)).status, 200);
  assert.equal((await post(second, randomBytes(32).toString('hex'))).status, 204);
});

test('claim gate waits on unavailable and pending receipts, binds a finalized grant, and rejects expiry', {
  skip: !process.env.DATABASE_URL && 'Set DATABASE_URL to run PostgreSQL claim gate tests',
}, async (t) => {
  const pool = await openDatabase(process.env.DATABASE_URL);
  t.after(() => pool.end());
  const server = createServer().listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const uid = randomBytes(32).toString('base64url');
  const receipt = randomBytes(32).toString('hex');
  const query = { expectedReceipt: receipt, channel: 'email', network: 'preprod', contractAddress: 'fixture' };
  let status = 'unavailable';
  let checks = 0;
  const service = createContactVerification({ pool, origin, walletOrigin: 'http://wallet.localhost:3003',
    contractAddress: 'fixture', receiptReader: { async check(actual) {
      assert.deepEqual(actual, query);
      checks++;
      return { status };
    } },
  });
  const app = express();
  service.mount(app, {
    Grant: class {
      addOIDCScope(scope) { assert.equal(scope, 'openid verified_email_control'); }
      async save() { return uid + '-grant'; }
    },
    interactionFinished(_req, res, result) { res.json(result); },
  }, async () => ({
    uid, params: { client_id: 'client', scope: 'openid verified_email_control' },
    session: { accountId: 'account', uid: 'session' },
  }));
  server.on('request', app);
  await pool.query(
    `INSERT INTO vouch_contact_requests
       (interaction_id, token_digest, account_id, session_uid, client_id, channel, nonce, deadline, receipt)
     VALUES ($1, $2, 'account', 'session', 'client', 'email', $3, floor(extract(epoch from now())) + 120, $4)`,
    [uid, uid, commitment, receipt],
  );
  const check = () => fetch(origin + '/interaction/' + uid + '/contact/check', { method: 'POST', headers: { Origin: origin } });
  assert.match(await (await check()).text(), /reader is unavailable/);
  status = 'pending';
  assert.match(await (await check()).text(), /still pending/);
  assert.equal(await service.verifiedChannel(uid + '-grant', 'account', 'session', 'client'), undefined);
  status = 'finalized';
  assert.equal((await (await check()).json()).contactVerification.grantId, uid + '-grant');
  assert.equal(await service.verifiedChannel(uid + '-grant', 'account', 'session', 'client'), 'email');
  assert.equal(await service.verifiedChannel(uid + '-grant', 'account', 'other-session', 'client'), undefined);
  await pool.query('UPDATE vouch_contact_requests SET deadline = 0 WHERE interaction_id = $1', [uid]);
  assert.equal((await (await check()).json()).error, 'access_denied');
  assert.equal(checks, 3);
});
