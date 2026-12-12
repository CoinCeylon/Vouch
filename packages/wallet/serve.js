// P6: static server for the built wallet (container command). No framework: serves dist/ and the zero-knowledge files
// at /zk/vouch-claim/{keys,zkir,compiler}/<file> (Lace mode needs them), with the security headers from 03-wallet.md D.
//   PORT (5173), VOUCH_LISTEN_HOST (127.0.0.1; the container sets 0.0.0.0), WALLET_DIST (./dist), ZK_DIR (contracts/managed/vouch-claim)
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseDomainIssuerProfile } from '../credential/src/domain-profile.js';

const domainIssuer = parseDomainIssuerProfile(process.env.VOUCH_DOMAIN_ISSUER_PROFILE);
const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 5173);
const host = process.env.VOUCH_LISTEN_HOST ?? '127.0.0.1';
const dist = path.resolve(process.env.WALLET_DIST ?? path.join(here, 'dist'));
const zkDir = path.resolve(process.env.ZK_DIR ?? path.join(here, '../../contracts/managed/vouch-claim'));

export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  // SSO, issuer, relay for hosted mode; the user's own proof server and Blockfrost for Lace mode.
  "connect-src 'self' http://sso.localhost:3000 http://localhost:3000 http://issuer.localhost:3004 http://relay.localhost:3006 http://localhost:6300 http://127.0.0.1:6300 https://*.blockfrost.io wss://*.blockfrost.io"
    + (domainIssuer ? " " + domainIssuer.issuerOrigin : ""),
  "img-src 'self' data:", "style-src 'self' 'unsafe-inline'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'",
].join('; ');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2':'font/woff2', '.jpg':'image/jpeg', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

function headers(res, type) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (type) res.setHeader('Content-Type', type);
}
const send404 = (res) => { headers(res, 'text/plain'); res.statusCode = 404; res.end('not found'); };
const isFile = (p) => existsSync(p) && statSync(p).isFile();

// Resolve a request path inside root, refusing anything that escapes it.
function inside(root, rel) {
  const full = path.resolve(root, '.' + path.posix.normalize('/' + rel));
  return full === root || full.startsWith(root + path.sep) ? full : null;
}

export function handler(req, res) {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { return send404(res); }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; return res.end(); }
  if (pathname === '/issuer-profile.json') {
    if (!domainIssuer) return send404(res);
    headers(res, 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    return res.end(JSON.stringify(domainIssuer));
  }
  if (pathname === '/health') { headers(res, 'application/json'); return res.end('{"ok":true}'); }
  if (pathname.startsWith('/zk/vouch-claim/')) {
    const [sub, file, ...rest] = pathname.slice('/zk/vouch-claim/'.length).split('/');
    const ok = ['keys', 'zkir', 'compiler'].includes(sub) && file && rest.length === 0 && /^[\w.-]+$/.test(file);
    const full = ok ? path.join(zkDir, sub, file) : '';
    if (!ok || !isFile(full)) return send404(res);
    headers(res, file.endsWith('.json') ? 'application/json' : 'application/octet-stream');
    return createReadStream(full).pipe(res);
  }
  let full = inside(dist, pathname === '/' ? '/index.html' : pathname);
  if (!full || !isFile(full)) full = pathname.includes('.') ? null : path.join(dist, 'index.html'); // the wallet is one page
  if (!full || !isFile(full)) return send404(res);
  headers(res, TYPES[path.extname(full)] ?? 'application/octet-stream');
  if (path.basename(full) === 'index.html') res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'HEAD') return res.end();
  createReadStream(full).pipe(res);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!isFile(path.join(dist, 'index.html'))) { console.error(`[wallet] no build at ${dist}: run npm run build:p6`); process.exit(1); }
  createServer(handler).listen(port, host, () => console.log(`[wallet] serving ${dist} on http://${host}:${port}`));
}
