// P6: the wallet static server serves the build and zk files, refuses path escapes, and sets the security headers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = mkdtempSync(path.join(tmpdir(), 'vouch-serve-'));
mkdirSync(path.join(root, 'dist/assets'), { recursive: true });
mkdirSync(path.join(root, 'zk/keys'), { recursive: true });
writeFileSync(path.join(root, 'dist/index.html'), '<html>wallet</html>');
writeFileSync(path.join(root, 'dist/assets/a.wasm'), 'w');
writeFileSync(path.join(root, 'zk/keys/claim.verifier'), 'v');
writeFileSync(path.join(root, 'secret.txt'), 'nope');
process.env.WALLET_DIST = path.join(root, 'dist');
process.env.ZK_DIR = path.join(root, 'zk');
const { handler, CSP } = await import('../serve.js');

test('serve.js', async (t) => {
  const srv = createServer(handler).listen(0);
  await new Promise((r) => srv.once('listening', r));
  t.after(() => srv.close());
  const base = `http://127.0.0.1:${srv.address().port}`;
  const get = (p) => fetch(base + p);
  let r = await get('/');
  assert.equal(r.status, 200); assert.equal(await r.text(), '<html>wallet</html>');
  assert.equal(r.headers.get('content-security-policy'), CSP);
  assert.match(CSP, /'wasm-unsafe-eval'/);
  assert.equal((await get('/assets/a.wasm')).headers.get('content-type'), 'application/wasm');
  assert.equal((await get('/zk/vouch-claim/keys/claim.verifier')).status, 200);
  assert.equal((await get('/zk/vouch-claim/other/x')).status, 404);
  assert.equal((await get('/../secret.txt')).status, 404);
  assert.equal((await get('/%2e%2e/secret.txt')).status, 404);
  assert.equal((await get('/health')).status, 200);
  assert.equal((await get('/some/route')).status, 200); // one page app fallback
});
