// P1-S5: print what is PUBLIC about the contract and one transaction. PREPROD ONLY.
// Run from contracts/:
//   node scripts/read.mjs <contractAddress> [txId]
// With no txId it reads the deploy transaction. With a txId (printed by call.mjs) it reads that call.
// Needs only BLOCKFROST_PROJECT_ID (read -s). No seed, no wallet, no sync, no password, so it is quick.
// It prints data as the chain holds it and does NOT interpret it. B reads it and decides.

import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { Transaction } from '@midnightntwrk/ledger-v9';
// The generated ledger() checks `instanceof` against compact-runtime's own classes, so the state must be decoded
// with compact-runtime's ContractState (onchain-runtime-v4), not ledger-v9's (fix after 'expected instance of ChargedState').
import { ContractState } from '@midnight-ntwrk/compact-runtime';
import { ledger } from '../managed/minimal/contract/index.js';

const address = (process.argv[2] ?? process.env.VOUCH_CONTRACT_ADDRESS ?? '').trim();
const txId = (process.argv[3] ?? '').trim();
if (!/^[0-9a-fA-F]{64}$/.test(address)) {
  console.error('ERROR: give the contract address (64 hex characters) as the first argument:\n  node scripts/read.mjs <contractAddress> [txId]');
  process.exit(1);
}
const id = process.env.BLOCKFROST_PROJECT_ID;
if (!id || !id.trim()) {
  console.error('ERROR: BLOCKFROST_PROJECT_ID is not set.\n  Type it with:  read -s BLOCKFROST_PROJECT_ID && export BLOCKFROST_PROJECT_ID');
  process.exit(1);
}
const q = `project_id=${encodeURIComponent(id.trim())}`;
const publicData = indexerPublicDataProvider({
  queryURL: `https://midnight-preprod.blockfrost.io/api/v0?${q}`,
  subscriptionURL: `wss://midnight-preprod.blockfrost.io/api/v0/ws?${q}`,
});
const json = (v) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x instanceof Uint8Array ? `0x${Buffer.from(x).toString('hex')}` : x), 2);

try {
  console.log('=== 1. Contract public state (what the ledger holds) ===');
  const read = await publicData.queryContractState(address);
  if (!read) {
    console.log('No contract found at this address on Preprod.');
  } else {
    console.log('protocolVersion:', read.protocolVersion);
    const state = ledger(ContractState.deserialize(read.contractState.serialize()).data);
    console.log('ledger fields as decoded by the generated contract code:');
    console.log(json(state)); // For this contract: just `commitment`.
  }

  console.log(`\n=== 2. Public data of the ${txId ? 'transaction ' + 'you named' : 'deploy transaction'} ===`);
  const rec = txId
    ? await publicData.watchForTxData(txId, { maxWaitMs: 30000 })
    : await publicData.watchForDeployTxData(address, { maxWaitMs: 30000 });
  const { tx, ...fields } = rec; // everything except the transaction body, printed first
  console.log('indexer record (fields):');
  console.log(json(fields));

  console.log('\n=== 3. The transaction body as the chain sees it ===');
  try {
    const decoded = tx.deserialize({ v9: Transaction }); // TO CONFIRM: exact decode call; shape taken from the SDK type docs
    console.log(decoded.toString(false)); // Ledger's own readable dump: contract actions, entry points, proof sizes.
  } catch (e) {
    console.log(`Could not decode the transaction body (${e.message}). The fields above are still valid.`);
  }
} catch (e) {
  console.error(`ERROR: ${String(e.message).split(id.trim()).join('***')}`);
  process.exitCode = 1;
} finally {
  try { await publicData.dispose?.(); } catch {}
  process.exit(process.exitCode ?? 0);
}
