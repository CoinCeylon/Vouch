// P1-S3 diagnostic: start the Polkadot API exactly like the wallet SDK does (WsProvider + ApiPromise.create)
// and log every RPC method it sends, every reply size, and how the socket closes. Prints method names,
// sizes and codes only. The key is never printed. No transaction is sent, no DUST is spent.
// Run from contracts/:  node scripts/probe-polkadot.mjs

const id = process.env.BLOCKFROST_PROJECT_ID;
if (!id) { console.error('ERROR: BLOCKFROST_PROJECT_ID is not set.'); process.exit(1); }
const mask = (s) => String(s).split(id).join('***').split(encodeURIComponent(id)).join('***');
const t0 = Date.now();
const ts = () => `+${String(Date.now() - t0).padStart(5)} ms`;

// Wrap the built-in WebSocket BEFORE Polkadot loads, so we see what it sends and receives.
const Native = globalThis.WebSocket;
const sent = new Map(); // request id -> method
globalThis.WebSocket = class extends Native {
  constructor(url, protocols) {
    super(url, protocols);
    console.log(`${ts()} OPENING socket`);
    this.addEventListener('open', () => console.log(`${ts()} OPEN`));
    this.addEventListener('message', (m) => {
      const data = String(m.data);
      let j; try { j = JSON.parse(data); } catch { j = {}; }
      const what = j.id != null ? `reply to ${sent.get(j.id) ?? '?'}` : `notification ${j.method ?? '?'}`;
      console.log(`${ts()} <- ${what}: ${data.length} bytes${j.error ? ' ERROR ' + mask(JSON.stringify(j.error)).slice(0, 120) : ''}`);
    });
    this.addEventListener('error', (e) => console.log(`${ts()} ERROR event: ${mask(e.message ?? '(no message)')}`));
    this.addEventListener('close', (e) => console.log(`${ts()} CLOSED code=${e.code} reason=${mask(e.reason || '(none)')} wasClean=${e.wasClean}`));
  }
  send(data) {
    try { const j = JSON.parse(String(data)); sent.set(j.id, j.method); console.log(`${ts()} -> ${j.method} (${String(data).length} bytes)`); }
    catch { console.log(`${ts()} -> (non-JSON ${String(data).length} bytes)`); }
    super.send(data);
  }
};

const { ApiPromise, WsProvider } = await import('@polkadot/api');
const url = new URL(`wss://rpc.midnight-preprod.blockfrost.io?project_id=${encodeURIComponent(id)}`); // same as lib.mjs
const provider = new WsProvider(url.toString(), false); // same call as the SDK, but we connect once ourselves
try {
  await provider.connect();
  const api = await Promise.race([
    ApiPromise.create({ provider, throwOnConnect: true }),
    new Promise((_, rej) => setTimeout(() => rej(new Error('timeout 30 s')), 30000)),
  ]);
  console.log(`${ts()} API READY. chain = ${(await api.rpc.system.chain()).toString()}`);
  await api.disconnect();
} catch (e) {
  console.log(`${ts()} FAILED: ${mask(e.message)}`);
  try { await provider.disconnect(); } catch {}
}
process.exit(0);
