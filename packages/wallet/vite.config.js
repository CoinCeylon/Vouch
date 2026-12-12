// Vouch wallet dev server. Run from packages/wallet/:  npm run dev  ->  http://localhost:5173 (VOUCH_WALLET_PORT)
// Port 5173 is the wallet origin A's fake handoff expects today; the joint-run origin is still open (question #27).
// Also starts the DEV-ONLY fake A (handoff + issuer, dev/fake-a.mjs) on :5175 unless VOUCH_FAKE_A=0.
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';

const here = fileURLToPath(new URL('.', import.meta.url));
const zkRoot = path.resolve(here, '../../contracts/managed/vouch-claim'); // keys, zkir, compiler info (gitignored build output)
const port = Number(process.env.VOUCH_WALLET_PORT ?? 5173);

// Serves only /zk/vouch-claim/{keys,zkir,compiler}/<file> (compiler/contract-info.json tells Midnight.js the ledger era). Nothing else under contracts/managed is reachable.
const serveZk = {
  name: 'vouch-serve-zk',
  configureServer(server) {
    server.middlewares.use('/zk/vouch-claim', (req, res, next) => {
      const [sub, file, ...rest] = decodeURIComponent((req.url ?? '').split('?')[0]).split('/').filter(Boolean);
      const ok = ['keys', 'zkir', 'compiler'].includes(sub) && file && rest.length === 0 && /^[\w.-]+$/.test(file);
      const full = ok ? path.join(zkRoot, sub, file) : '';
      if (!ok || !existsSync(full) || !statSync(full).isFile()) { res.statusCode = 404; res.end('not found'); return; }
      res.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : 'application/octet-stream');
      createReadStream(full).pipe(res);
    });
  },
};

const fakeA = {
  name: 'vouch-fake-a',
  async configureServer(server) {
    if (process.env.VOUCH_FAKE_A === '0') return;
    const { createFakeA } = await import('./dev/fake-a.mjs');
    const fake = createFakeA({ walletOrigin: `http://localhost:${port}` });
    const origin = await fake.listen(Number(process.env.VOUCH_FAKE_A_PORT ?? 5175));
    server.httpServer?.on('close', () => fake.close());
    console.log(`\n  [fake-A] DEV ONLY on ${origin}. Start a flow: ${origin}/dev/start  (codes print here)\n`);
  },
};

export default defineConfig({
  publicDir: process.env.VITE_PROFILE === 'p6' ? '../sso/public' : false,
  plugins: [serveZk, fakeA],
  server: { port, strictPort: true, host: 'localhost' },
  resolve: { dedupe: ['@midnight-ntwrk/compact-runtime'] },
  // P6: production build for the container (npm run build:p6). Top-level await in the Midnight WASM packages needs esnext.
  build: { target: 'esnext', outDir: 'dist', emptyOutDir: true },
  optimizeDeps: { exclude: ['@midnightntwrk/ledger-v9', '@midnightntwrk/onchain-runtime-v4'] },
});
