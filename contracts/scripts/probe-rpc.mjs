// P1-S3 diagnostic: which node RPC call makes Blockfrost drop the Preprod WebSocket?
// Reads BLOCKFROST_PROJECT_ID from the environment and prints ONLY call names, reply sizes and
// close codes. The key is never printed. No transaction is sent, no DUST is spent.
// Run from contracts/:  node scripts/probe-rpc.mjs

const id = process.env.BLOCKFROST_PROJECT_ID;
if (!id) { console.error('ERROR: BLOCKFROST_PROJECT_ID is not set.'); process.exit(1); }
const URL_WS = `wss://rpc.midnight-preprod.blockfrost.io?project_id=${encodeURIComponent(id)}`;
const mask = (s) => String(s).split(id).join('***').split(encodeURIComponent(id)).join('***');

// The calls the Polkadot API makes while it starts up (the ones in the failing deploy log).
const CALLS = [
  ['system_chain', []],
  ['system_properties', []],
  ['rpc_methods', []],
  ['chain_getBlockHash', [0]],
  ['state_getRuntimeVersion', []],
  ['state_getMetadata', []],
  ['state_subscribeRuntimeVersion', []], // subscription
  ['chain_subscribeNewHeads', []], // subscription
];

function open() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL_WS);
    ws.onopen = () => resolve(ws);
    ws.onerror = () => reject(new Error('could not open'));
  });
}

// Sends one request and waits for its reply, or for the socket to close, or 20 s.
function send(ws, idNum, method, params) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const finish = (msg) => { clearTimeout(timer); ws.removeEventListener('message', onMsg); ws.removeEventListener('close', onClose); resolve(msg); };
    const onMsg = (m) => {
      const data = String(m.data);
      let j; try { j = JSON.parse(data); } catch { return; }
      if (j.id !== idNum) return; // a subscription notification, not our reply
      const ms = Date.now() - t0;
      finish(j.error ? `RPC ERROR ${mask(JSON.stringify(j.error)).slice(0, 140)} (${ms} ms)`
                     : `OK, ${data.length} bytes (${ms} ms)`);
    };
    const onClose = (e) => finish(`SOCKET CLOSED code=${e.code} reason=${mask(e.reason || '(none)')}`);
    const timer = setTimeout(() => finish('TIMEOUT 20 s'), 20000);
    ws.addEventListener('message', onMsg);
    ws.addEventListener('close', onClose);
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: idNum, method, params }));
  });
}

// Test A: each call on its OWN fresh connection, one at a time.
console.log('--- A: one call per fresh connection');
for (const [i, [method, params]] of CALLS.entries()) {
  let ws;
  try { ws = await open(); } catch (e) { console.log(`${method}: ${e.message}`); continue; }
  console.log(`${method}: ${await send(ws, i + 1, method, params)}`);
  try { ws.close(); } catch {}
}

// Test B: all calls at once on ONE connection (like the Polkadot API does).
console.log('--- B: all calls at once on one connection');
try {
  const ws = await open();
  const results = await Promise.all(CALLS.map(([m, p], i) => send(ws, 100 + i, m, p)));
  CALLS.forEach(([m], i) => console.log(`${m}: ${results[i]}`));
  try { ws.close(); } catch {}
} catch (e) { console.log(`open failed: ${e.message}`); }
