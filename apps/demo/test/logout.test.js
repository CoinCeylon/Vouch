import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createIdentityProvider } from '../../../packages/sso/src/identity-provider.js';

test('designed provider logout confirms, declines, validates redirects and protects the session', async (t) => {
  const sessions = new Map();
  const pool = { async query(sql, args) {
    if (sql.includes('SELECT payload, consumed_at')) {
      const payload = sessions.get(args[1]);
      return { rows: payload ? [{ payload }] : [] };
    }
    if (sql.includes('INSERT INTO vouch_oidc')) {
      sessions.set(args[1], args[2]);
      return { rows: [] };
    }
    if (sql.includes('DELETE FROM vouch_oidc')) {
      sessions.delete(args[1]);
      return { rows: [] };
    }
    throw new Error('Unexpected database query in logout test');
  } };
  const cookieSecret = randomBytes(32).toString('hex');
  const server = createServer().listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const returnUri = 'http://localhost:3001/signed-out';
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  server.on('request', createIdentityProvider({
    issuer: origin, cookieSecret, subjectSecret: randomBytes(32).toString('hex'), rpID: 'localhost', pool,
    signingKey: { ...privateKey.export({ format: 'jwk' }), kid: 'logout-test' },
    clients: [{ id: 'test-client', name: 'Test app', secret: randomBytes(32).toString('hex'),
      redirectUri: 'http://localhost:3001/callback', postLogoutRedirectUri: returnUri }],
  }));
  const begin = async (query = '') => {
    const id = randomBytes(32).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    sessions.set(id, { jti: id, uid: id, kind: 'Session', accountId: 'test-account', iat: now, exp: now + 3600 });
    const sig = createHmac('sha1', cookieSecret).update('_session=' + id).digest('base64url');
    const cookie = '_session=' + id + '; _session.sig=' + sig;
    const response = await fetch(origin + '/session/end' + query, { headers: { Cookie: cookie }, redirect: 'manual' });
    return { id, cookie, response };
  };
  const form = async (response) => {
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /data-surface="logout"/);
    assert.match(html, /id="op.logoutForm"/);
    return { action: html.match(/method="post" action="([^"]+)"/)[1],
      xsrf: html.match(/name="xsrf" value="([^"]+)"/)[1] };
  };
  const post = (action, cookie, body) => fetch(new URL(action, origin), { method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body), redirect: 'manual' });
  const confirmed = await begin('?client_id=test-client&post_logout_redirect_uri=' + encodeURIComponent(returnUri));
  const confirmation = await form(confirmed.response);
  const invalidCsrf = await post(confirmation.action, confirmed.cookie, { xsrf: 'wrong', logout: 'yes' });
  assert.equal(invalidCsrf.status, 400);
  assert.ok(sessions.has(confirmed.id));
  const ended = await post(confirmation.action, confirmed.cookie, { xsrf: confirmation.xsrf, logout: 'yes' });
  assert.equal(ended.status, 303);
  assert.equal(ended.headers.get('location'), returnUri);
  assert.equal(sessions.has(confirmed.id), false);

  const declined = await begin('?client_id=test-client&post_logout_redirect_uri=' + encodeURIComponent(returnUri));
  const declineForm = await form(declined.response);
  const kept = await post(declineForm.action, declined.cookie, { xsrf: declineForm.xsrf });
  assert.equal(kept.status, 303);
  assert.equal(kept.headers.get('location'), returnUri);
  assert.ok([...sessions.values()].some((session) => session.accountId === 'test-account'));
  const invalidRedirect = await begin('?client_id=test-client&post_logout_redirect_uri=https://unregistered.example');
  assert.equal(invalidRedirect.response.status, 400);

  const direct = await begin();
  const directForm = await form(direct.response);
  const completed = await post(directForm.action, direct.cookie, { xsrf: directForm.xsrf, logout: 'yes' });
  const success = await fetch(new URL(completed.headers.get('location'), origin));
  assert.match(await success.text(), /logoutState%22%3A%22complete/);
  const absent = await fetch(origin + '/session/end');
  const autoForm = await absent.text();
  assert.match(autoForm, /name="logout" value="yes"/);
});
