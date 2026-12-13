import { fileURLToPath } from 'node:url';
import express from 'express';
import { designPage, expireEntries, page, sameOrigin, site } from '@vouch/sso/http';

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

// Demo inbox: stands in for a real mailbox or phone. P6: GET / lists the latest 20 messages (newest first), titled
// "Email/SMS (demo inbox)", refreshing itself through an external script (the CSP allows only script-src 'self').
const esc = (v) => String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
export function createInbox(origin, designed = false) {
  const app = site(origin);
  const messages = new Map();
  expireEntries(messages);
  const liveMessages = () => [...messages.entries()].filter(([, m]) => m.expires > Date.now())
    .sort(([, a], [, b]) => b.at - a.at).slice(0, 20)
    .map(([id, m]) => ({id, at:m.at, code:m.code, to:m.destination, channel:m.channel === 'sms' ? 'phone' : 'email'}));
  if (designed) {
    app.get('/messages', (_req, res) => res.json(liveMessages()));
    app.get(['/', '/message/:id'], (req, res) => {
      const challenge = req.params.id || req.query.challenge;
      if (req.params.id && !(messages.get(challenge)?.expires > Date.now())) return res.sendStatus(404);
      return designPage(res,'inbox',{messages:liveMessages(), challenge, tabs:challenge ? ['wallet','inbox'] : ['inbox']});
    });
  }
  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.get('/inbox.js', (_req, res) => res.sendFile(fileURLToPath(new URL('./inbox-client.js', import.meta.url))));
  app.get('/', (_req, res) => {
    const rows = [...messages.values()].filter((m) => m.expires > Date.now()).sort((a, b) => b.at - a.at).slice(0, 20)
      .map((m) => '<tr><td>' + esc(new Date(m.at).toLocaleTimeString('en-GB')) + '</td><td>' + (m.channel === 'sms' ? 'SMS' : 'Email')
        + '</td><td>' + esc(m.destination ?? '') + '</td><td><strong>' + esc(m.code) + '</strong></td></tr>').join('');
    page(res, 'Email/SMS (demo inbox)', '<p>In real life this would arrive in your mailbox or as a text message.</p>'
      + '<table><thead><tr><th>Time</th><th>Channel</th><th>To</th><th>Code</th></tr></thead><tbody>'
      + (rows || '<tr><td colspan="4">No messages yet. Send a code from the wallet.</td></tr>') + '</tbody></table>'
      + '<script src="/inbox.js" defer></script>');
  });
  app.get('/message/:id', (req, res) => {
    const message = messages.get(req.params.id);
    if (!message || message.expires <= Date.now()) return res.sendStatus(404);
    page(res, 'Local ' + (message.channel === 'email' ? 'email' : 'SMS') + ' inbox',
      '<p>Your one-time code is <strong id="code">' + message.code + '</strong>.</p>');
  });
  const deliver = ({ id, channel, destination, code, expiresAt }) =>
    messages.set(id, { channel, destination, code, at: Date.now(), expires: expiresAt * 1000 });
  return { app, deliver };
}
