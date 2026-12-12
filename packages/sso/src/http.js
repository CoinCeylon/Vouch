import { randomBytes } from 'node:crypto';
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
      'Content-Security-Policy': `default-src 'none'; script-src 'self'; connect-src 'self'; form-action 'self' ${formOrigins.join(' ')}; frame-ancestors 'none'; base-uri 'none'`,
    });
    // P6: the Docker healthcheck calls GET /health as localhost, so only that route skips the Host check.
    if (req.method === 'GET' && req.path === '/health') return next();
    if (req.get('host') !== new URL(origin).host) return res.sendStatus(400);
    next();
  });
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
