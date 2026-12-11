import { fileURLToPath } from 'node:url';
import express from 'express';
import { expireEntries, page, sameOrigin, site } from '@vouch/sso/http';

export function createWallet({ origin, ssoOrigin, issuerOrigin, inboxOrigin, submit }) {
  const app = site(origin);
  const handoffs = new Map();
  expireEntries(handoffs);
  app.use((_req, res, next) => {
    res.set('Content-Security-Policy',
      "default-src 'none'; script-src 'self'; connect-src 'self' " + ssoOrigin + ' ' + issuerOrigin
      + "; form-action 'none'; frame-ancestors 'none'; base-uri 'none'");
    next();
  });
  app.get('/handoff', (_req, res) => page(res, 'Local wallet',
    '<p id="channel"></p><form id="start"><label>Contact <input id="destination" required></label>'
    + '<button>Send code</button></form><p><a id="inbox" target="_blank" rel="noopener" hidden>Open local inbox</a></p>'
    + '<form id="verify" hidden><label>Code <input id="code" inputmode="numeric" required></label>'
    + '<button>Verify and submit demo proof</button></form><p role="status"></p>'
    + '<script src="/wallet-client.js" defer></script>'));
  app.get('/wallet-client.js', (_req, res) => res.sendFile(fileURLToPath(new URL('./wallet-client.js', import.meta.url))));
  app.get('/configuration', (_req, res) => res.json({ ssoOrigin, issuerOrigin, inboxOrigin }));
  app.use('/local', sameOrigin(origin), express.json({ limit: '4kb' }));

  app.post('/local/prepare', async (req, res) => {
    const { token } = req.body ?? {};
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return res.sendStatus(400);
    const result = await fetch(ssoOrigin + '/v1/handoff/' + token, { redirect: 'error' });
    if (!result.ok) return res.sendStatus(result.status);
    const request = await result.json();
    handoffs.set(token, { request, expires: request.deadline * 1000 });
    res.json(request);
  });

  app.post('/local/prove', async (req, res) => {
    const { token, walletSecret, credential, expectedReceipt } = req.body ?? {};
    const entry = handoffs.get(token);
    if (!entry || entry.expires <= Date.now()) return res.sendStatus(410);
    const result = await fetch(ssoOrigin + '/v1/handoff/' + token, { redirect: 'error' });
    if (result.status !== 410 || !submit({ request: entry.request, walletSecret, credential, expectedReceipt })) {
      return res.sendStatus(400);
    }
    handoffs.delete(token);
    res.sendStatus(204);
  });

  app.use((_error, _req, res, _next) => res.sendStatus(400));
  return app;
}

export function createInbox(origin) {
  const app = site(origin);
  const messages = new Map();
  expireEntries(messages);
  app.get('/message/:id', (req, res) => {
    const message = messages.get(req.params.id);
    if (!message || message.expires <= Date.now()) return res.sendStatus(404);
    page(res, 'Local ' + (message.channel === 'email' ? 'email' : 'SMS') + ' inbox',
      '<p>Your one-time code is <strong id="code">' + message.code + '</strong>.</p>');
  });
  const deliver = ({ id, channel, code, expiresAt }) =>
    messages.set(id, { channel, code, expires: expiresAt * 1000 });
  return { app, deliver };
}
