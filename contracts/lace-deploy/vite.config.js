// Vite dev server for the P1 Lace page. Run from contracts/:  npm run lace   ->  http://localhost:5173
// Settings follow docs.midnight.network/guides/browser-dapp (Midnight.js 6.0.0, connector API 4.1.0).
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';

const contractsDir = fileURLToPath(new URL('..', import.meta.url));
const managed = path.join(contractsDir, 'managed');
// Only these compiled contracts, and only their keys/zkir/compiler folders, are served (at /zk/<name>/...).
// Nothing else under managed/ (e.g. the encrypted wallet state) is reachable from the browser.
const ZK_CONTRACTS = new Set(['minimal', 'issuer-check', 'vouch-claim']);
const ZK_SUBDIRS = new Set(['keys', 'zkir', 'compiler']);

const serveZk = {
  name: 'vouch-serve-zk',
  configureServer(server) {
    server.middlewares.use('/zk', (req, res, next) => {
      const [name, sub, file, ...rest] = decodeURIComponent((req.url ?? '').split('?')[0]).split('/').filter(Boolean);
      const ok = ZK_CONTRACTS.has(name) && ZK_SUBDIRS.has(sub) && file && rest.length === 0 && /^[\w.-]+$/.test(file);
      const full = ok ? path.join(managed, name, sub, file) : '';
      if (!ok || !existsSync(full) || !statSync(full).isFile()) { res.statusCode = 404; res.end('not found'); return; }
      res.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : 'application/octet-stream');
      createReadStream(full).pipe(res);
    });
  },
};

export default defineConfig(({ mode }) => ({
  ...(mode === 'domain' && {
    build: { rollupOptions: { input: path.join(contractsDir, 'lace-deploy/domain.html') } },
  }),
  publicDir: false,
  plugins: [serveZk],
  server: {
    port: 5173,
    strictPort: true,
    host: 'localhost', // local machine only
    // Source files the page may import: itself, node_modules, the two generated contract modules, the S6a test vector.
    fs: {
      allow: [
        path.join(contractsDir, 'lace-deploy'),
        path.join(contractsDir, 'node_modules'),
        path.join(managed, 'minimal', 'contract'),
        path.join(managed, 'issuer-check', 'contract'),
        path.join(managed, 'vouch-claim', 'contract'),
        path.join(contractsDir, 'test-vectors'),
        path.join(contractsDir, '..', 'packages', 'credential', 'deployments'), // P3 public keys only
      ],
    },
  },
  optimizeDeps: {
    ...(mode === 'domain' && { entries: ['domain.html'] }),
    // From the guide: pre-bundling breaks the start-up order of these WebAssembly packages.
    exclude: ['@midnightntwrk/ledger-v9', '@midnightntwrk/onchain-runtime-v4'],
  },
}));
