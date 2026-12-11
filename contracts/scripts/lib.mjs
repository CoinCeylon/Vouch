// P1 shared helper: builds the throwaway script wallet and the Midnight.js providers. PREPROD ONLY.
// Versions: Midnight.js 6.0.0, @midnightntwrk/wallet-sdk 2.0.1, compact-runtime 0.22.0, Compact 0.37.0 (ledger 9).
// API shapes below were read from the installed type definitions (node_modules/*.d.ts) and the
// docs page guides/node-server-wallet. Anything not confirmed there is marked TO CONFIRM.
//
// SECRETS: the seed, the Blockfrost project id and the private-state password come ONLY from
// environment variables that B types with `read -s`. They are never printed, logged or written to disk.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mnemonicToSeedSync, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import {
  WalletFacade,
  WalletSeeds,
  ShieldedWallet,
  UnshieldedWallet,
  DustWallet,
  PublicKey,
  createKeystore,
  NetworkId,
  NoOpTransactionHistoryStorage,
} from '@midnightntwrk/wallet-sdk';
import { createLedger9WalletProvider, createLedger9MidnightProvider } from '@midnightntwrk/midnight-js-types';
import { CompiledContract } from '@midnightntwrk/midnight-js-protocol/v9/compact-js';
import { levelPrivateStateProvider } from '@midnightntwrk/midnight-js-level-private-state-provider';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { httpClientProofProvider } from '@midnightntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnightntwrk/midnight-js-node-zk-config-provider';
import { Contract } from '../managed/minimal/contract/index.js';
import { stateFileFor, loadState, saveState } from './wallet-state.mjs';

export const NETWORK_ID = NetworkId.NetworkId.PreProd; // 'preprod'. This script refuses any other network.
export const PRIVATE_STATE_ID = 'vouchP1MinimalState'; // Name under which the local (encrypted) private state is stored.
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const MANAGED_DIR = path.resolve(HERE, '../managed/minimal'); // Compiler output from S2.

// --- env handling -----------------------------------------------------------------------------
function requireEnv(name, hint) {
  const v = process.env[name];
  if (!v || v.trim() === '') {
    console.error(`ERROR: environment variable ${name} is not set.\n  ${hint}`);
    process.exit(1);
  }
  return v.trim();
}

export function readConfig() {
  const seedText = requireEnv('VOUCH_SCRIPT_SEED',
    'Type the THROWAWAY script wallet seed with:  read -s VOUCH_SCRIPT_SEED && export VOUCH_SCRIPT_SEED');
  const blockfrost = requireEnv('BLOCKFROST_PROJECT_ID',
    'Type your Blockfrost "Midnight Preprod" project id with:  read -s BLOCKFROST_PROJECT_ID && export BLOCKFROST_PROJECT_ID');
  const password = requireEnv('VOUCH_PRIVATE_STATE_PASSWORD',
    'Type a local private-state password (16+ chars, 3 of: lower/upper/digit/symbol) with:  read -s VOUCH_PRIVATE_STATE_PASSWORD && export VOUCH_PRIVATE_STATE_PASSWORD');
  const proofServer = process.env.PROOF_SERVER_URL || 'http://localhost:6300';
  // Preprod endpoints from docs guides/networks-and-environments (Blockfrost-hosted since 2026-11-18).
  const q = `project_id=${encodeURIComponent(blockfrost)}`;
  return {
    seedText,
    password,
    proofServer,
    indexerHttpUrl: `https://midnight-preprod.blockfrost.io/api/v0?${q}`,
    indexerWsUrl: `wss://midnight-preprod.blockfrost.io/api/v0/ws?${q}`,
    nodeWsUrl: `wss://rpc.midnight-preprod.blockfrost.io?${q}`,
  };
}

// Accepts a 24-word BIP-39 phrase (what Lace shows) or a raw hex seed. Never echoes it back.
function masterSeedFrom(seedText) {
  if (/\s/.test(seedText)) {
    const phrase = seedText.split(/\s+/).join(' ').toLowerCase();
    if (!validateMnemonic(phrase, wordlist)) {
      console.error('ERROR: VOUCH_SCRIPT_SEED looks like a phrase but is not a valid BIP-39 mnemonic. (Value not shown.)');
      process.exit(1);
    }
    return mnemonicToSeedSync(phrase); // 64 bytes
  }
  if (/^[0-9a-fA-F]{32,128}$/.test(seedText)) return Uint8Array.from(Buffer.from(seedText, 'hex'));
  console.error('ERROR: VOUCH_SCRIPT_SEED is neither a mnemonic nor 32-128 hex chars. (Value not shown.)');
  process.exit(1);
}

// --- wallet -----------------------------------------------------------------------------------
export async function buildWallet(cfg) {
  const seeds = WalletSeeds.fromMasterSeed(masterSeedFrom(cfg.seedText));
  const unshieldedKeystore = createKeystore({ kind: 'schnorr', secret: seeds.unshielded }, NETWORK_ID);
  const configuration = {
    networkId: NETWORK_ID,
    indexerClientConnection: { indexerHttpUrl: cfg.indexerHttpUrl, indexerWsUrl: cfg.indexerWsUrl },
    relayURL: new URL(cfg.nodeWsUrl),
    provingServerUrl: new URL(cfg.proofServer),
    txHistoryStorage: new NoOpTransactionHistoryStorage(),
    costParameters: { feeBlocksMargin: 5 }, // TO CONFIRM: value. Docs elide it; type requires feeBlocksMargin.
  };
  // Resume from the encrypted saved state if there is one (see wallet-state.mjs), else start fresh from the seed.
  const file = stateFileFor(unshieldedKeystore.getBech32Address().asString());
  let saved = null;
  try { saved = loadState(file, cfg.password); } catch (e) { console.error(`ERROR: ${e.message}`); process.exit(1); }
  const init = (useSaved) => WalletFacade.init({
    configuration,
    shielded: (c) => (useSaved ? ShieldedWallet(c).restore(saved.snapshot.shielded) : ShieldedWallet(c).startWithSeed(seeds.shielded)),
    unshielded: (c) => (useSaved ? UnshieldedWallet(c).restore(saved.snapshot.unshielded)
      : UnshieldedWallet(c).startWithPublicKey(PublicKey.fromKeyStore(unshieldedKeystore))),
    dust: (c) => (useSaved ? DustWallet(c).restore(saved.snapshot.dust) : DustWallet(c).startWithSeed(seeds.dust)),
  });
  let wallet;
  if (saved) {
    try {
      wallet = await init(true);
      await wallet.start(seeds);
      console.log(`Resuming from saved wallet state (saved ${saved.savedAt}).`);
    } catch (e) {
      // e.g. Wallet.SnapshotSyncMismatch: the SDK's own advice is to start from the seed instead.
      console.log(`Saved wallet state could not be resumed (${e?._tag ?? e?.message}); syncing from zero instead.`);
      try { await wallet?.stop(); } catch {}
      wallet = undefined;
    }
  }
  if (!wallet) {
    wallet = await init(false);
    await wallet.start(seeds);
  }
  // Save function used during sync, at the end of a run, and on Ctrl-C.
  saveProgress = async () => {
    const snapshot = {
      shielded: await wallet.shielded.serializeState(),
      unshielded: await wallet.unshielded.serializeState(),
      dust: await wallet.dust.serializeState(),
    };
    return saveState(file, cfg.password, snapshot);
  };
  // Ctrl-C: save progress first, then exit, so a stopped run is not wasted.
  process.once('SIGINT', async () => {
    console.log('\nCtrl-C: saving wallet progress before exit...');
    try { console.log(`Saved (${await saveProgress()}).`); } catch (e) { console.log(`Could not save: ${e?.message}`); }
    process.exit(130);
  });
  return { wallet, unshieldedKeystore };
}

let saveProgress = async () => null;
// Scripts call this at the end of a run (before wallet.stop()) so the next run resumes from here.
export async function saveWalletProgress() {
  try { const at = await saveProgress(); if (at) console.log(`Wallet progress saved (${at}).`); }
  catch (e) { console.log(`Could not save wallet progress: ${e?.message}`); }
}

export async function syncAndReport(wallet) {
  const t0 = Date.now();
  console.log('Syncing wallet with Preprod (can take minutes on first run)...');
  // Progress line every 15 s, and an encrypted save every 60 s. Field names from the SDK types; TO CONFIRM at run time.
  let latest;
  let ticks = 0;
  const sub = wallet.state().subscribe((s) => { latest = s; });
  const ticker = setInterval(async () => {
    if (!latest) return;
    // applied / highest (chain) / highestRelevant / highestRelevantWallet. The first run showed `highestIndex` = 0,
    // so all candidates are printed until the right "target" field is known.
    const p = (x) => (x ? [x.appliedIndex ?? x.appliedId, x.highestIndex ?? x.highestTransactionId, x.highestRelevantIndex, x.highestRelevantWalletIndex]
      .map((v) => (v == null ? '-' : String(v))).join('/') : 'n/a');
    console.log(`[sync ${((Date.now() - t0) / 1000).toFixed(0)} s] shielded ${p(latest.shielded?.progress)}  unshielded ${p(latest.unshielded?.progress)}  dust ${p(latest.dust?.progress)}`);
    if (++ticks % 4 === 0) {
      try { await saveProgress(); console.log(`[sync] progress saved (encrypted)`); } catch (e) { console.log(`[sync] save failed: ${e?.message}`); }
    }
  }, 15000);
  const state = await wallet.waitForSyncedState();
  clearInterval(ticker); sub.unsubscribe();
  await saveWalletProgress();
  console.log(`Sync done in ${((Date.now() - t0) / 1000).toFixed(1)} s (Apple M1, arm64, macOS 15.3.1)`);
  // TO CONFIRM: Balance shape from dust.balance(Date). Printed raw so B sees exactly what the SDK returns.
  console.log('DUST balance (raw, smallest unit):', String(state.dust.balance(new Date())));
  return state;
}

// --- providers --------------------------------------------------------------------------------
export function buildProviders(cfg, wallet, state, unshieldedKeystore) {
  const zkConfigProvider = new NodeZkConfigProvider(MANAGED_DIR);
  const walletProvider = createLedger9WalletProvider({
    getCoinPublicKey: () => state.shielded.coinPublicKey.toHexString(),
    getEncryptionPublicKey: () => state.shielded.encryptionPublicKey.toHexString(),
    // Pays the fee in DUST: adopt the unbound tx, balance it, finalize it. (Shape from docs node-server-wallet.)
    balanceTx: async (tx, ttl = new Date(Date.now() + 60 * 60 * 1000)) => {
      const handle = wallet.adoptTransaction(tx.serialize(), 'Unbound');
      const recipe = await wallet.balanceUnboundTransaction(handle, { ttl });
      return wallet.finalizeRecipe(recipe); // TO CONFIRM: finalized handle satisfies TransactionAnswer (has serialize()).
    },
  });
  const midnightProvider = createLedger9MidnightProvider((tx) =>
    wallet.submitTransaction(wallet.adoptTransaction(tx.serialize(), 'Finalized')));
  return {
    privateStateProvider: levelPrivateStateProvider({
      midnightDbName: 'midnight-level-db', // Local folder (gitignored). Holds the ENCRYPTED private state, i.e. the secret.
      privateStateStoreName: 'vouch-p1-private-state',
      signingKeyStoreName: 'vouch-p1-signing-keys',
      privateStoragePasswordProvider: () => cfg.password,
      accountId: unshieldedKeystore.getBech32Address().asString(),
    }),
    publicDataProvider: indexerPublicDataProvider({ queryURL: cfg.indexerHttpUrl, subscriptionURL: cfg.indexerWsUrl }),
    zkConfigProvider,
    proofProvider: httpClientProofProvider({ url: cfg.proofServer, zkConfigProvider }),
    walletProvider,
    midnightProvider,
    config: { networkId: NETWORK_ID, ttlSeconds: 3600 },
  };
}

// --- contract ---------------------------------------------------------------------------------
// Witness: hands the circuit the secret from LOCAL private state. It never goes on chain.
const witnesses = {
  secret: ({ privateState }) => [privateState, privateState.secret],
};

export const compiledContract = CompiledContract.make('vouch-p1-minimal', Contract).pipe(
  CompiledContract.withWitnesses(witnesses),
  CompiledContract.withCompiledFileAssets(MANAGED_DIR),
);
