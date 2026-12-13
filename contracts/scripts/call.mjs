// P1-S4: call the circuit `proveKnowsSecret` on the deployed Preprod contract and time each phase.
// PREPROD ONLY. Run from contracts/:
//   node scripts/call.mjs <contractAddress>            (one call)
//   CALLS=3 node scripts/call.mjs <contractAddress>    (three calls after ONE wallet sync, each timed on its own)
// The address is public. Needs the same three env vars as the deploy (seed, Blockfrost id, private-state password,
// the SAME password as at deploy time, or the local secret cannot be opened).
//
// Timing is taken by wrapping the providers (a Proxy), not by changing the SDK:
//   proofProvider.proveTx   -> "proving" (the proof server builds the zero-knowledge proof)
//   walletProvider.balanceTx-> "balancing" (the wallet adds DUST payment to the transaction)
//   midnightProvider.submitTx -> "submit" (the transaction is sent to the node)
//   callTx resolves         -> "finalized" (the indexer reports the transaction in a finalized block)
// Nothing is printed except public data. No numbers are estimated: everything below is measured.

import { findDeployedContract } from '@midnightntwrk/midnight-js-contracts';
import { readConfig, buildWallet, syncAndReport, buildProviders, compiledContract, PRIVATE_STATE_ID, saveWalletProgress } from './lib.mjs';

const MACHINE = 'Apple M1, arm64, macOS 15.3.1'; // From P0-S1. Recorded next to every timing.
const address = (process.argv[2] ?? process.env.VOUCH_CONTRACT_ADDRESS ?? '').trim();
if (!/^[0-9a-fA-F]{64}$/.test(address)) {
  console.error('ERROR: give the contract address (64 hex characters) as the first argument:\n  node scripts/call.mjs <contractAddress>');
  process.exit(1);
}
const calls = Number(process.env.CALLS ?? 1);
if (!Number.isInteger(calls) || calls < 1 || calls > 10) {
  console.error('ERROR: CALLS must be a whole number from 1 to 10.');
  process.exit(1);
}

const cfg = readConfig(); // Exits with a clear error if an env var is missing. Never prints the values.
const { wallet, unshieldedKeystore } = await buildWallet(cfg);
try {
  const state = await syncAndReport(wallet);
  const base = buildProviders(cfg, wallet, state, unshieldedKeystore);

  // --- timing hooks -----------------------------------------------------------------------
  let marks = {}; // phase -> { start, end } in ms since epoch, reset before every call
  const wrap = (target, method, phase) => new Proxy(target, {
    get(t, key) {
      const v = Reflect.get(t, key, t);
      if (key === method) {
        return async (...args) => {
          const m = (marks[phase] ??= { start: Date.now() });
          try { return await v.apply(t, args); } finally { m.end = Date.now(); }
        };
      }
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
  const providers = {
    ...base,
    proofProvider: wrap(base.proofProvider, 'proveTx', 'proving'),
    walletProvider: wrap(base.walletProvider, 'balanceTx', 'balancing'),
    midnightProvider: wrap(base.midnightProvider, 'submitTx', 'submit'),
  };

  // The secret is NOT passed here: it is already in the local encrypted private-state store from the deploy.
  const found = await findDeployedContract(providers, {
    compiledContract,
    contractAddress: address,
    privateStateId: PRIVATE_STATE_ID,
  });

  const iso = (ms) => (ms ? new Date(ms).toISOString() : 'n/a');
  const secs = (a, b) => (a && b ? `${((b - a) / 1000).toFixed(2)} s` : 'n/a');

  for (let i = 1; i <= calls; i++) {
    marks = {};
    const dustBefore = String(state.dust.balance(new Date()));
    const tStart = Date.now();
    const res = await found.callTx.proveKnowsSecret(); // proves, balances, submits, waits for finalization
    const tFinal = Date.now();
    const pub = res.public ?? {}; // public part only; `res.private` is never touched or printed
    const p = marks.proving, b = marks.balancing, s = marks.submit;

    console.log(`\n=== call ${i}/${calls}  [${MACHINE}] ===`);
    console.log('timestamps (UTC):');
    console.log(`  call started       ${iso(tStart)}`);
    console.log(`  proving            ${iso(p?.start)}  ->  ${iso(p?.end)}`);
    console.log(`  balancing (DUST)   ${iso(b?.start)}  ->  ${iso(b?.end)}`);
    console.log(`  submit to node     ${iso(s?.start)}  ->  ${iso(s?.end)}`);
    console.log(`  finalized (seen)   ${iso(tFinal)}`);
    console.log('durations:');
    console.log(`  proving                    ${secs(p?.start, p?.end)}`);
    console.log(`  balancing                  ${secs(b?.start, b?.end)}`);
    console.log(`  submit                     ${secs(s?.start, s?.end)}`);
    console.log(`  submit end -> finalized    ${secs(s?.end, tFinal)}`);
    console.log(`  TOTAL start -> finalized   ${secs(tStart, tFinal)}`);
    console.log('chain data (public):');
    console.log(`  txId          ${pub.txId ?? 'n/a'}`);
    console.log(`  txHash        ${pub.txHash ?? 'n/a'}`);
    console.log(`  blockHeight   ${pub.blockHeight ?? 'n/a'}`);
    console.log(`  blockTime     ${pub.blockTimestamp != null ? iso(Number(pub.blockTimestamp)) : 'n/a'}  (raw ${pub.blockTimestamp ?? 'n/a'})`);
    // Fee fields come straight from the indexer record. Unit is TO CONFIRM (not assumed here), so the raw value is printed.
    console.log(`  fees.paidFees       ${pub.fees?.paidFees ?? 'n/a'}  (raw, unit TO CONFIRM; expected to be the DUST amount)`);
    console.log(`  fees.estimatedFees  ${pub.fees?.estimatedFees ?? 'n/a'}  (raw)`);
    if (pub.fees == null) console.log(`  (no fees field on the result; public fields present: ${Object.keys(pub).join(', ')})`);
    console.log(`  DUST balance before this call (raw): ${dustBefore}  (cross-check only: DUST also regenerates over time)`);
  }
  console.log('\nDone. Paste the blocks above back to Claude; no numbers are filled in for you.');
} finally {
  await saveWalletProgress(); // next run resumes from here instead of syncing from zero
  await wallet.stop();
}
