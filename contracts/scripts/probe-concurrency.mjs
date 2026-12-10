// P1-S3 diagnostic: does Blockfrost drop Preprod node connections when several are open at once?
// The wallet SDK opens more than one (submission + unshielded liveness, maybe more).
// Opens N Polkadot API connections IN PARALLEL for N = 1, 2, 3, 4 and reports which ones get ready.
// Prints counts and close codes only. The key is never printed. No transaction, no DUST spent.
// Run from contracts/:  node scripts/probe-concurrency.mjs

const id = process.env.BLOCKFROST_PROJECT_ID;
if (!id) { console.error('ERROR: BLOCKFROST_PROJECT_ID is not set.'); process.exit(1); }
const mask = (s) => String(s).split(id).join('***').split(encodeURIComponent(id)).join('***');
const URL_WS = new URL(`wss://rpc.midnight-preprod.blockfrost.io?project_id=${encodeURIComponent(id)}`).toString();

// Silence Polkadot's own console noise (it prints the URL); we report results ourselves.
const quiet = (fn) => (...a) => { if (!a.some((x) => String(x).includes('rpc.midnight-preprod'))) fn(...a); };
console.error = quiet(console.error); console.warn = quiet(console.warn);
const origLog = console.log;
console.log = (...a) => { if (!String(a[0]).match(/REGISTRY|API\/INIT|RPC-CORE|API-WS/)) origLog(...a); };

const { ApiPromise, WsProvider } = await import('@polkadot/api');

async function one(tag) {
  const provider = new WsProvider(URL_WS, false);
  let closeInfo = '';
  provider.on('disconnected', () => { closeInfo = 'disconnected'; });
  try {
    await provider.connect();
    const api = await Promise.race([
      ApiPromise.create({ provider, throwOnConnect: true }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout 30 s')), 30000)),
    ]);
    // Hold it open briefly, like the wallet does, then check it is still alive.
    await new Promise((r) => setTimeout(r, 5000));
    const chain = (await api.rpc.system.chain()).toString();
    await api.disconnect();
    return `${tag}: READY and still alive after 5 s (${chain})`;
  } catch (e) {
    try { await provider.disconnect(); } catch {}
    return `${tag}: FAILED ${closeInfo} ${mask(e.message).slice(0, 120)}`;
  }
}

for (const n of [1, 2, 3, 4]) {
  origLog(`--- ${n} connection(s) at once`);
  const res = await Promise.all(Array.from({ length: n }, (_, i) => one(`conn ${i + 1}/${n}`)));
  res.forEach((r) => origLog(r));
  await new Promise((r) => setTimeout(r, 3000)); // let Blockfrost settle between rounds
}
process.exit(0);
