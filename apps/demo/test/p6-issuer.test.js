// P6: issuer /health, phone (E.164) rule, masked logs, and the demo inbox list page (04-issuer.md).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import http, { createServer } from 'node:http';
import { test } from 'node:test';
import { createIssuer, openIssuerDatabase, parseAllowedEmailDomains } from '@vouch/issuer';
import { createInbox } from '../src/wallet.js';

async function serve(t, app) {
  const server = createServer(app).listen(0, '127.0.0.1');
  t.after(() => new Promise((r) => server.close(r)));
  await once(server, 'listening');
  return server.address().port;
}

test('domain issuer configuration normalizes domains and rejects malformed policies', () => {
  assert.deepEqual(parseAllowedEmailDomains('Example.TEST,dept.example.test,example.test'),
    ['dept.example.test', 'example.test']);
  for (const invalid of ['', '*.example.test', 'example.test,', '-example.test', 'https://example.test']) {
    assert.throws(() => parseAllowedEmailDomains(invalid));
  }
});

test('domain issuer gates delivery and binds OTPs to the policy', { skip: !process.env.ISSUER_DATABASE_URL }, async (t) => {
  const pool = await openIssuerDatabase(process.env.ISSUER_DATABASE_URL);
  t.after(() => pool.end());
  const otpSecret = randomBytes(32);
  const messages = [];
  const origin = 'http://domain-issuer.localhost:3007';
  const opts = {
    pool, origin, walletOrigin: 'http://localhost:5173', otpSecret,
    deliver: (message) => messages.push(message), signCredential: ({ channel }) => ({ channel }), log: () => {},
  };
  const postTo = async (allowedEmailDomains) => {
    const port = await serve(t, createIssuer({ ...opts, allowedEmailDomains }));
    return (path, body) => new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: '/v1/challenges' + path, method: 'POST',
        headers: { Host: new URL(origin).host, 'Content-Type': 'application/json' } }, (res) => {
        res.setEncoding('utf8');
        let payload = '';
        res.on('data', (chunk) => { payload += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, payload }));
      });
      req.on('error', reject);
      req.end(JSON.stringify(body));
    });
  };
  const post = await postTo('example.test');
  const holderCommitment = randomBytes(32).toString('hex');
  const local = randomBytes(8).toString('hex');
  const start = (destination, channel = 'email') => post('', { channel, destination, holderCommitment });
  for (const domain of ['other.test', 'dept.example.test', 'example.test.other.test']) {
    const res = await start(local + '@' + domain);
    assert.equal(res.status, 400);
    assert.deepEqual(JSON.parse(res.payload), { error: 'domain_not_allowed' });
  }
  assert.equal((await start('+94771234567', 'sms')).status, 400);
  assert.equal(messages.length, 0);
  assert.equal((await start(local + '@Example.TEST')).status, 201);
  const [{ id, code, destination }] = messages;
  assert.equal(destination, local + '@example.test');
  const changed = await postTo('example.test,other.test');
  const path = '/' + id + '/verify';
  assert.equal((await changed(path, { code })).status, 400);
  assert.equal((await post(path, { code })).status, 200);
  assert.equal((await post(path, { code })).status, 400);
});

test('issuer: /health, E.164, masked log lines', { skip: !process.env.ISSUER_DATABASE_URL && 'Set ISSUER_DATABASE_URL' }, async (t) => {
  const pool = await openIssuerDatabase(process.env.ISSUER_DATABASE_URL);
  t.after(() => pool.end());
  const lines = [];
  const holder = randomBytes(32).toString('hex');
  const app = createIssuer({ pool, origin: 'http://issuer.localhost:3004', walletOrigin: 'http://localhost:5173', otpSecret: randomBytes(32),
    deliver: () => {}, signCredential: () => ({}), log: (l) => lines.push(l) });
  const port = await serve(t, app);
  const base = `http://127.0.0.1:${port}`;
  assert.equal((await fetch(base + '/health')).status, 200);
  // fetch() cannot set the Host header, so use the http module.
  const raw = (body) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/v1/challenges', method: 'POST',
      headers: { Host: 'issuer.localhost:3004', 'Content-Type': 'application/json' } }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d }));
    });
    req.on('error', reject); req.end(JSON.stringify(body));
  });
  const bad = await raw({ channel: 'sms', destination: '0771234567', holderCommitment: holder });
  assert.equal(bad.status, 400); assert.deepEqual(JSON.parse(bad.body), { error: 'bad_destination' });
  const ok = await raw({ channel: 'sms', destination: '+94771234567', holderCommitment: holder });
  assert.equal(ok.status, 201);
  const okEmail = await raw({ channel: 'email', destination: `jane.${randomBytes(3).toString('hex')}@gmail.com`, holderCommitment: holder });
  assert.equal(okEmail.status, 201);
  assert.ok(lines.some((l) => l.includes('+94*******67')));
  assert.ok(lines.some((l) => /j\*\*\*@g\*\*\*\.com/.test(l)));
  assert.ok(lines.every((l) => !l.includes('+94771234567') && !l.includes('@gmail.com')));
});

test('inbox: list page shows the latest messages newest first, with destination', async (t) => {
  const inbox = createInbox('http://inbox.localhost:3005');
  const port = await serve(t, inbox.app);
  const exp = Math.floor(Date.now() / 1000) + 300;
  inbox.deliver({ id: 'a', channel: 'email', destination: 'a@x.io', code: '111111', expiresAt: exp });
  await new Promise((r) => setTimeout(r, 5));
  inbox.deliver({ id: 'b', channel: 'sms', destination: '+94771234567', code: '222222', expiresAt: exp });
  const html = await new Promise((resolve) => http.get({ host: '127.0.0.1', port, path: '/', headers: { Host: 'inbox.localhost:3005' } }, (res) => {
    let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve(d));
  }));
  assert.match(html, /Email\/SMS \(demo inbox\)/);
  assert.ok(html.indexOf('222222') < html.indexOf('111111'), 'newest first');
  assert.match(html, /\+94771234567/);
  assert.match(html, /src="\/inbox.js"/);
});
