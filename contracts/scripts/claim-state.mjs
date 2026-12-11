// P2-S7: print the PUBLIC receipts and nullifiers of a deployed vouch-claim contract. PREPROD ONLY, read-only.
// Run from contracts/:   node scripts/claim-state.mjs [contractAddress]     (default: the P1 S7b contract)
// Needs only BLOCKFROST_PROJECT_ID (read -s). Use it to see whether a wallet claim landed (counts go up by one).
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { ContractState } from '@midnight-ntwrk/compact-runtime';
import { ledger } from '../managed/vouch-claim/contract/index.js';

const address = (process.argv[2] ?? '6b9438404b113615f5a259b8887983e68b5db0d7082f16045765858fc9fbb1ac').trim();
const id = process.env.BLOCKFROST_PROJECT_ID?.trim();
if (!id) {
  console.error('ERROR: BLOCKFROST_PROJECT_ID is not set.\n  Type it with:  read -s BLOCKFROST_PROJECT_ID && export BLOCKFROST_PROJECT_ID');
  process.exit(1);
}
const q = `project_id=${encodeURIComponent(id)}`;
const pd = indexerPublicDataProvider({
  queryURL: `https://midnight-preprod.blockfrost.io/api/v0?${q}`,
  subscriptionURL: `wss://midnight-preprod.blockfrost.io/api/v0/ws?${q}`,
});
try {
  const read = await pd.queryContractState(address);
  if (!read) { console.log('No contract at this address on Preprod.'); process.exit(1); }
  const s = ledger(ContractState.deserialize(read.contractState.serialize()).data);
  const hex = (u8) => Buffer.from(u8).toString('hex');
  console.log(`contract ${address}`);
  console.log(`receipts (${s.receipts.size()}):`);
  for (const [r, ch] of s.receipts) console.log(`  ${hex(r)}  channel ${ch}`);
  console.log(`nullifiers (${s.nullifiers.size()}):`);
  for (const n of s.nullifiers) console.log(`  ${hex(n)}`);
} catch (e) {
  console.error(`ERROR: ${String(e?.message ?? e).replaceAll(id, '***')}`);
  process.exit(1);
}
