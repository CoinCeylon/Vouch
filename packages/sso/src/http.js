import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';

export const ttl = 300_000;
export const opaque = () => randomBytes(32).toString('base64url');

export function site(origin, formTargets = []) {
  const formOrigins = [...new Set(formTargets.map((url) => new URL(url).origin))];
  const site = express();
  site.disable('x-powered-by');
  site.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'strict-origin',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': `default-src 'none'; font-src 'self'; style-src 'self'; img-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self' ${formOrigins.join(' ')}; frame-ancestors 'none'; base-uri 'none'`,
    });
    // P6: the Docker healthcheck calls GET /health as localhost, so only that route skips the Host check.
    if (req.method === 'GET' && req.path === '/health') return next();
    if (req.get('host') !== new URL(origin).host) return res.sendStatus(400);
    next();
  });
  site.use('/design', express.static(fileURLToPath(new URL('../public/design/', import.meta.url)), { index: false }));
  return site;
}

export function sameOrigin(origin) {
  return (req, res, next) => req.get('origin') === origin ? next() : res.sendStatus(403);
}

export function page(res, title, body) {
  res.type('html').send('<!doctype html><html lang="en"><meta charset="utf-8"><title>'
    + title + '</title><main><h1>' + title + '</h1>' + body + '</main></html>');
}

// Remove a challenge or transaction before any async verification. A retry
// needs fresh options or a new login, even if the previous attempt failed.
export function consume(store, key) {
  const value = store.get(key);
  store.delete(key);
  return value?.expires > Date.now() ? value : undefined;
}

export function expireEntries(...stores) {
  setInterval(() => {
    for (const store of stores) {
      for (const [key, value] of store) if (value.expires <= Date.now()) store.delete(key);
    }
  }, ttl).unref();
}

export function safeError(_error, _req, res, next) {
  if (res.headersSent) return next(_error);
  res.status(400).type('text').send('Sign-in could not complete. Return to the reference app and start again.');
}

export function designPage(res, surface, state, client = 'Fernpost') {
  return res.type('html').send(designDocument(surface, state, client));
}

export function designDocument(surface, state, client = 'Fernpost', providerForm = '') {
  const title = {site:'Fernpost', wallet:'Vouch Wallet', sso:'Vouch', logout:'Sign out of Vouch', inbox:'Email/SMS (demo inbox)'}[surface];
  const data = encodeURIComponent(JSON.stringify(state));
  const name = String(client).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><link rel="icon" href="/design/favicon.png"><link rel="stylesheet" href="/design/app.css"></head><body>${providerForm}<div id="design" data-surface="${surface}" data-client="${name}" data-state="${data}"></div>${surface==='sso'?'<script src="/webauthn.js"></script>':''}<script type="module" src="/design/app.js"></script></body></html>`;
}
