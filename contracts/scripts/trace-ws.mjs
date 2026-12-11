// P1-S3 diagnostic PRELOAD: traces every WebSocket the real deploy opens (Node built-in WebSocket,
// which the Polkadot node client uses). Logs host, connection number, methods sent, reply sizes and
// close codes to stderr. Query strings (the Blockfrost key) are never printed.
// Use:  node --import ./scripts/trace-ws.mjs scripts/deploy.mjs

const Native = globalThis.WebSocket;
const t0 = Date.now();
let nextConn = 0;
let openNow = 0;
const counts = new Map(); // connection number -> unnamed messages since the last summary
const ts = () => `[trace +${String(Date.now() - t0).padStart(6)} ms]`;
const hostOf = (u) => { try { const x = new URL(String(u)); return `${x.protocol}//${x.host}${x.pathname}`; } catch { return '(unparseable url)'; } };
const log = (...a) => process.stderr.write(a.join(' ') + '\n');

globalThis.WebSocket = class TracedWebSocket extends Native {
  constructor(url, protocols) {
    super(url, protocols);
    const n = ++nextConn;
    const sent = new Map();
    log(ts(), `conn#${n} OPENING ${hostOf(url)}`);
    this.addEventListener('open', () => { openNow++; log(ts(), `conn#${n} OPEN (open now: ${openNow})`); });
    this.addEventListener('message', (m) => {
      const data = String(m.data);
      let j = {}; try { j = JSON.parse(data); } catch {}
      // Quiet mode: unnamed notifications (the sync stream) are only counted, then summarised every 10 s.
      if (j.id == null && j.method == null) { counts.set(n, (counts.get(n) ?? 0) + 1); return; }
      const what = j.id != null ? `reply to ${sent.get(j.id) ?? '?'}` : `notification ${j.method}`;
      log(ts(), `conn#${n} <- ${what}: ${data.length} bytes${j.error ? ' RPC-ERROR ' + JSON.stringify(j.error).slice(0, 120) : ''}`);
    });
    this.addEventListener('error', (e) => log(ts(), `conn#${n} ERROR event: ${e.message ?? '(no message)'}`));
    this.addEventListener('close', (e) => { openNow = Math.max(0, openNow - 1); log(ts(), `conn#${n} CLOSED code=${e.code} clean=${e.wasClean} reason=${e.reason || '(none)'} (open now: ${openNow})`); });
    this._traceSent = sent;
    this._traceN = n;
  }
  send(data) {
    let j = {}; try { j = JSON.parse(String(data)); } catch {}
    if (j.id != null) this._traceSent.set(j.id, j.method);
    log(ts(), `conn#${this._traceN} -> ${j.method ?? '(non-JSON)'} (${String(data).length} bytes)`);
    super.send(data);
  }
  close(code, reason) {
    log(ts(), `conn#${this._traceN} close() CALLED BY CLIENT code=${code ?? '-'} reason=${reason ?? '-'}`);
    log(new Error('client close stack').stack.split('\n').slice(2, 9).join('\n'));
    super.close(code, reason);
  }
};
// Every 10 s: how many sync-stream messages each connection received, and how many sockets are open.
setInterval(() => {
  if (counts.size === 0) return;
  log(ts(), `sync stream, last 10 s: ${[...counts].map(([n, c]) => `conn#${n}=${c}`).join(' ')} msgs (open now: ${openNow})`);
  counts.clear();
}, 10000).unref();
log(ts(), 'WebSocket tracer installed (quiet mode)');
