// P6 S0 spike (02-relay.md "S0 Spike first"): can a Node WalletFacade wallet finish a vouch-claim claim on Preprod?
// PREPROD ONLY. Throwaway: it proves the relay's chain module (src/chain.js) before anything depends on it.
//
// Needs, in this terminal (typed with read -s, never written to a file):
//   VOUCH_SPONSOR_SEED            the sponsor wallet's recovery phrase (account #0 of B's testnet Lace wallet, DUST registered)
//   VOUCH_SPONSOR_STATE_PASSWORD  any 16+ character password for the encrypted sync snapshot
//   BLOCKFROST_PROJECT_ID         Midnight Preprod project id
//   RELAY_INTERNAL_TOKEN          not used here; set any 64 hex characters (the config requires it)
// And running: your local proof server (docker start proof-server) and the P3 issuer (npm run p3:issuer, A's keys).
//
//   npm run spike                 sync, report DUST, then one real claim with a fresh credential from the local issuer
//   SPIKE_SYNC_ONLY=1 npm run spike   only sync and report (start this early: the first sync can take hours)
//
// Prints only public data and timings. The numbers go into P6-T01/02-relay.md (S0) and the relay defaults.
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { redactConsole, holderCommitmentOf, receiptOf, decodeCredential, checkCredential } from '@vouch/credential';
import { readRelayConfig } from '../src/config.js';

const cfg = readRelayConfig();
redactConsole([cfg.blockfrost, cfg.seedText, cfg.statePassword]);
const { startChain } = await import('../src/chain.js');
const MACHINE = `${process.platform} ${process.arch}`;
const s = (ms) => `${(ms / 1000).toFixed(1)} s`;

function call(port, host, method, path, body) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path, headers: { Host: host, 'Content-Type': 'application/json' } }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d }));
    });
    r.on('error', reject); r.end(body ? JSON.stringify(body) : undefined);
  });
}

async function freshCredential(walletSecret) {
  const holderCommitment = holderCommitmentOf(walletSecret);
  const dest = `s0-spike-${randomBytes(3).toString('hex')}@example.test`;
  const c = await call(3004, 'issuer.localhost:3004', 'POST', '/v1/challenges', { channel: 'email', destination: dest, holderCommitment });
  if (c.status !== 201) throw new Error(`issuer challenge failed (${c.status}); is npm run p3:issuer running?`);
  const { id } = JSON.parse(c.body);
  const msg = await call(3005, 'inbox.localhost:3005', 'GET', `/message/${id}`);
  const code = /id="code">(\d{6})</.exec(msg.body)?.[1];
  if (!code) throw new Error('could not read the code from the demo inbox');
  const v = await call(3004, 'issuer.localhost:3004', 'POST', `/v1/challenges/${id}/verify`, { code });
  if (v.status !== 200) throw new Error(`issuer verify failed (${v.status})`);
  return decodeCredential(v.body);
}

const tStart = Date.now();
const chain = await startChain(cfg);
console.log(`[s0] sponsor address ${chain.address}`);
// Every 30 s: elapsed time, then applied / target per wallet part, with a rough time left from the last 30 s.
let prev = {};
const ticker = setInterval(() => {
  const parts = Object.entries(chain.progress()).map(([k, p]) => {
    if (!p) return `${k} starting`;
    if (p.done) return `${k} done`;
    const pct = p.target > 0n ? ` ${(Number((p.applied * 1000n) / p.target) / 10).toFixed(1)}%` : '';
    const rate = prev[k] != null ? Number(p.applied - prev[k]) / 30 : 0;
    const left = p.target > p.applied && rate > 0 ? `, about ${Math.ceil(Number(p.target - p.applied) / rate / 60)} min left` : '';
    prev[k] = p.applied;
    return `${k} ${p.applied}/${p.target || '?'}${pct}${left}${p.connected === false ? ' (disconnected)' : ''}`;
  });
  console.log(`[s0] syncing… ${s(Date.now() - tStart)} | ${parts.join(' | ')}`);
}, 30_000);
await chain.synced;
clearInterval(ticker);
const tSync = Date.now() - tStart;
console.log(`[s0] synced in ${s(tSync)} (${MACHINE}); DUST raw ${chain.dust()} ; health ${JSON.stringify(chain.health())}`);
if (process.env.SPIKE_SYNC_ONLY === '1') { await chain.stop(); process.exit(0); }
if (chain.dust() <= 0n) {
  console.log('[s0] STOP: the sponsor wallet shows no DUST. Register DUST for this account in Lace, wait for it to build up, and run again.');
  await chain.stop(); process.exit(2);
}

const walletSecret = randomBytes(32).toString('hex');
const nonce = randomBytes(32).toString('hex');
const deadline = Math.floor(Date.now() / 1000) + 600;
const handoff = { channel: 'email', deadline, nonce };
const credential = await freshCredential(walletSecret);
checkCredential(credential, { handoff, holderCommitment: holderCommitmentOf(walletSecret), pinnedKeys: cfg.pinnedKeys });
const expectedReceipt = receiptOf(walletSecret, nonce);
const t0 = Date.now();
let tProof;
const out = await chain.claim({ handoff, credential, walletSecret }, (p) => { if (p === 'submitting') tProof = Date.now(); });
const tDone = Date.now();
const onChain = await chain.findReceipt({ expectedReceipt, channel: 'email' });
const tSettle0 = Date.now();
await chain.settle();
const fee = chain.lastFee() ?? 0n; // from the SDK (the DUST balance refills during the claim, so before minus after hides it)
console.log('\n=== S0 result (put these into P6-T01/02-relay.md) ===');
console.log(`machine            ${MACHINE}`);
console.log(`sync               ${s(tSync)} (${process.env.SPIKE_NOTE ?? 'from zero or snapshot: see the first [relay] line above'})`);
console.log(`proof              ${tProof ? s(tProof - t0) : 'n/a'}`);
console.log(`claim total        ${s(tDone - t0)}  -> RELAY_CLAIM_SECONDS=${Math.ceil((tDone - t0) / 1000)}`);
console.log(`settle             ${s(Date.now() - tSettle0)}`);
console.log(`tx                 ${out.txId} block ${out.blockHeight}`);
console.log(`receipt on chain   ${onChain ? 'YES' : 'NO'}`);
console.log(`fee (DUST raw)     ${fee > 0n ? fee : 'not visible yet'}  -> RELAY_FEE_ESTIMATE, RELAY_MIN_DUST = fee x 5`);
await chain.stop();
process.exit(onChain ? 0 : 1);
