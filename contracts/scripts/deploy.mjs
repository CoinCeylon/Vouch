// P1-S3: deploy contracts/src/minimal.compact to Midnight PREPROD.
// Run from contracts/:  npm run deploy
// It makes a fresh random 32-byte secret, keeps it ONLY in the local encrypted private-state store,
// and puts only persistentHash(secret) on chain via the constructor.

import { randomBytes } from 'node:crypto';
import { persistentHash, CompactTypeBytes } from '@midnight-ntwrk/compact-runtime';
import { deployContract } from '@midnightntwrk/midnight-js-contracts';
import { readConfig, buildWallet, syncAndReport, buildProviders, compiledContract, PRIVATE_STATE_ID, saveWalletProgress } from './lib.mjs';

const cfg = readConfig(); // Exits with a clear error if any required env var is missing.
const { wallet, unshieldedKeystore } = await buildWallet(cfg);
try {
  const state = await syncAndReport(wallet);
  const providers = buildProviders(cfg, wallet, state, unshieldedKeystore);

  const secret = new Uint8Array(randomBytes(32)); // Throwaway learning secret. Never printed.
  const commitment = persistentHash(new CompactTypeBytes(32), secret); // Same hash the circuit computes.

  console.log('Deploying (proving + submitting + waiting for finalization)...');
  const t0 = Date.now();
  const deployed = await deployContract(providers, {
    compiledContract,
    privateStateId: PRIVATE_STATE_ID,
    initialPrivateState: { secret },
    args: [commitment],
  });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);

  const pub = deployed.deployTxData.public; // Only the public part is ever printed.
  console.log('\n=== DEPLOYED (Preprod) ===');
  console.log('contractAddress:', pub.contractAddress);
  console.log('txId:          ', pub.txId);
  console.log('blockHeight:   ', pub.blockHeight);
  console.log(`deploy wall time: ${secs} s  (Apple M1, arm64, macOS 15.3.1)`);
  console.log('commitment (public, on chain):', Buffer.from(commitment).toString('hex'));
} finally {
  await saveWalletProgress(); // next run resumes from here instead of syncing from zero
  await wallet.stop();
}
