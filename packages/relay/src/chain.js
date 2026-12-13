// P6: the relay's chain side (02-relay.md A and B). The sponsor wallet (WalletFacade, wallet-sdk 2.0.1) syncs, pays DUST
// and submits; the proof server (PROOF_SERVER_URL) builds the proof. PREPROD ONLY.
// Wiring copied from contracts/scripts/lib.mjs (P1) and packages/wallet/src/chain.js, not imported: lib.mjs is bound to
// the P1 `minimal` contract and exits the process on errors. API shapes were read from the installed type definitions.
// Not yet proven end to end for a claim: the S0 spike (spike/s0.mjs) checks this module on Preprod first.
import { mnemonicToSeedSync, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import {
  WalletFacade, WalletSeeds, ShieldedWallet, UnshieldedWallet, DustWallet, PublicKey, createKeystore, NetworkId,
  NoOpTransactionHistoryStorage,
} from '@midnightntwrk/wallet-sdk';
import { createLedger9WalletProvider, createLedger9MidnightProvider } from '@midnightntwrk/midnight-js-types';
import { CompiledContract } from '@midnightntwrk/midnight-js-protocol/v9/compact-js';
import { findDeployedContract } from '@midnightntwrk/midnight-js-contracts';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { httpClientProofProvider } from '@midnightntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnightntwrk/midnight-js-node-zk-config-provider';
import { Contract } from '@vouch/credential/generated/vouch-claim.js';
import { channelToCode, decodeClaimState, hexToBytes, toClaimArgs } from '@vouch/credential';
import { RelayError } from './errors.js';
import { InMemoryPrivateStateProvider } from './private-state.js';
import { loadState, saveState, stateFileFor } from './wallet-state.js';

export const NETWORK_ID = NetworkId.NetworkId.PreProd; // the relay refuses any other network

// A 24-word BIP-39 phrase (what Lace shows) or a raw hex seed. Never echoed.
export function masterSeedFrom(seedText) {
  if (/\s/.test(seedText)) {
    const phrase = seedText.split(/\s+/).join(' ').toLowerCase();
    if (!validateMnemonic(phrase, wordlist)) throw new Error('VOUCH_SPONSOR_SEED looks like a phrase but is not a valid BIP-39 mnemonic (value not shown)');
    return mnemonicToSeedSync(phrase);
  }
  if (/^[0-9a-fA-F]{32,128}$/.test(seedText)) return Uint8Array.from(Buffer.from(seedText, 'hex'));
  throw new Error('VOUCH_SPONSOR_SEED is neither a recovery phrase nor 32 to 128 hex characters (value not shown)');
}

// The claim circuit's witness hands it the per request secret from the relay's in-memory private state.
function compiledClaim(zkDir) {
  return CompiledContract.make('vouch-claim', Contract).pipe(
    CompiledContract.withWitnesses({ walletSecret: ({ privateState }) => [privateState, privateState.walletSecret] }),
    CompiledContract.withCompiledFileAssets(zkDir),
  );
}

// Start the sponsor wallet and return the chain interface the relay core uses (relay.js).
// onLog receives plain status lines (never secrets).
export async function startChain(cfg, { onLog = console.log } = {}) {
  const seeds = WalletSeeds.fromMasterSeed(masterSeedFrom(cfg.seedText));
  const unshieldedKeystore = createKeystore({ kind: 'schnorr', secret: seeds.unshielded }, NETWORK_ID);
  const address = unshieldedKeystore.getBech32Address().asString();
  const configuration = {
    networkId: NETWORK_ID,
    indexerClientConnection: { indexerHttpUrl: cfg.indexerHttpUrl, indexerWsUrl: cfg.indexerWsUrl },
    relayURL: new URL(cfg.nodeWsUrl),
    provingServerUrl: new URL(cfg.proofServer),
    txHistoryStorage: new NoOpTransactionHistoryStorage(),
    costParameters: { feeBlocksMargin: 5 },
  };
  const file = stateFileFor(cfg.stateDir, address);
  const saved = loadState(file, cfg.statePassword);
  const init = (useSaved) => WalletFacade.init({
    configuration,
    shielded: (c) => (useSaved ? ShieldedWallet(c).restore(saved.snapshot.shielded) : ShieldedWallet(c).startWithSeed(seeds.shielded)),
    unshielded: (c) => (useSaved ? UnshieldedWallet(c).restore(saved.snapshot.unshielded)
      : UnshieldedWallet(c).startWithPublicKey(PublicKey.fromKeyStore(unshieldedKeystore))),
    dust: (c) => (useSaved ? DustWallet(c).restore(saved.snapshot.dust) : DustWallet(c).startWithSeed(seeds.dust)),
  });
  let wallet;
  if (saved) {
    try { wallet = await init(true); await wallet.start(seeds); onLog(`[relay]  resuming sponsor wallet from snapshot (${saved.savedAt})`); }
    catch (e) { onLog(`[relay]  snapshot could not be resumed (${e?._tag ?? e?.message}); syncing from zero`); try { await wallet?.stop(); } catch {} wallet = undefined; }
  }
  if (!wallet) { wallet = await init(false); await wallet.start(seeds); onLog('[relay]  syncing sponsor wallet from zero (can take a long time once)'); }

  const save = async () => saveState(file, cfg.statePassword, {
    shielded: await wallet.shielded.serializeState(), unshielded: await wallet.unshielded.serializeState(), dust: await wallet.dust.serializeState(),
  });

  // Live health: DUST from a wallet.state() subscription (02-relay.md A), prover and indexer checked every 30 s.
  const h = { synced: false, dustOk: false, proverOk: false, indexerOk: false, dust: 0n };
  let latest;
  let lastFee = null; // fee of the last balanced claim transaction (DUST raw), or null if unknown
  const sub = wallet.state().subscribe((s) => {
    latest = s;
    try { h.dust = BigInt(s.dust.balance(new Date())); h.dustOk = h.dust >= cfg.minDust; } catch { /* not ready yet */ }
  });

  const zkConfigProvider = new NodeZkConfigProvider(cfg.zkDir);
  const publicDataProvider = indexerPublicDataProvider({ queryURL: cfg.indexerHttpUrl, subscriptionURL: cfg.indexerWsUrl });
  const compiled = compiledClaim(cfg.zkDir);
  const privateStateProvider = new InMemoryPrivateStateProvider();
  let providers;

  async function checkServices() {
    try { h.proverOk = (await fetch(new URL('/version', cfg.proofServer), { signal: AbortSignal.timeout(5000) })).ok; } catch { h.proverOk = false; }
    try { await publicDataProvider.queryContractState(cfg.contractAddress); h.indexerOk = true; } catch { h.indexerOk = false; }
  }
  const checker = setInterval(checkServices, 30_000);
  checker.unref?.();
  void checkServices();

  // Saves every 60 s while syncing, so a stopped first sync is not wasted.
  const saver = setInterval(() => { save().catch(() => {}); }, 60_000);
  saver.unref?.();
  const t0 = Date.now();
  const synced = wallet.waitForSyncedState().then(async (state) => {
    const pk = { coin: state.shielded.coinPublicKey.toHexString(), enc: state.shielded.encryptionPublicKey.toHexString() };
    const walletProvider = createLedger9WalletProvider({
      getCoinPublicKey: () => pk.coin,
      getEncryptionPublicKey: () => pk.enc,
      balanceTx: async (tx, ttl = new Date(Date.now() + 60 * 60 * 1000)) => {
        const handle = wallet.adoptTransaction(tx.serialize(), 'Unbound');
        const recipe = await wallet.balanceUnboundTransaction(handle, { ttl });
        const finalized = await wallet.finalizeRecipe(recipe);
        try { lastFee = await wallet.calculateTransactionFee(finalized); } catch { lastFee = null; } // for S0 / RELAY_FEE_ESTIMATE
        return finalized;
      },
    });
    const midnightProvider = createLedger9MidnightProvider((tx) => wallet.submitTransaction(wallet.adoptTransaction(tx.serialize(), 'Finalized')));
    providers = { privateStateProvider, publicDataProvider, zkConfigProvider, walletProvider, midnightProvider,
      proofProvider: httpClientProofProvider({ url: cfg.proofServer, zkConfigProvider }),
      config: { networkId: NETWORK_ID, ttlSeconds: 3600 } };
    await save();
    h.synced = true;
    onLog(`[relay]  sponsor wallet synced in ${((Date.now() - t0) / 1000).toFixed(0)} s, DUST ${h.dustOk ? 'ok' : 'low'}`);
    return state;
  });
  synced.catch((e) => onLog(`[relay]  sponsor wallet sync failed: ${e?.message}`));

  async function findReceipt({ expectedReceipt, channel, contractAddress = cfg.contractAddress }) {
    const read = await publicDataProvider.queryContractState(contractAddress);
    if (!read) return false;
    return decodeClaimState(read.contractState.serialize()).receipts.get(expectedReceipt) === channelToCode(channel);
  }

  async function claim({ handoff, credential, walletSecret, contractAddress = cfg.contractAddress }, onPhase = () => {}) {
    if (!providers) throw new RelayError('network', 'sponsor wallet not synced');
    if (h.dust < cfg.feeEstimate) throw new RelayError('no_dust', 'sponsor DUST below one fee');
    const privateStateId = `relay-${crypto.randomUUID()}`;
    // Report 'submitting' when the proof server returns the proof.
    const proofProvider = new Proxy(providers.proofProvider, {
      get(t, key) {
        const v = Reflect.get(t, key, t);
        if (key !== 'proveTx' || typeof v !== 'function') return typeof v === 'function' ? v.bind(t) : v;
        return async (...args) => { const out = await v.apply(t, args); onPhase('submitting'); return out; };
      },
    });
    const a = toClaimArgs(credential);
    try {
      const found = await findDeployedContract({ ...providers, proofProvider }, {
        compiledContract: compiled, contractAddress, privateStateId,
        initialPrivateState: { walletSecret: hexToBytes(walletSecret) },
      });
      const res = await found.callTx.claim(a.version, a.channel, a.serial, a.holderCommitment, a.expiresAt, a.sig,
        channelToCode(handoff.channel), BigInt(handoff.deadline), hexToBytes(handoff.nonce));
      return { txId: res.public?.txId, blockHeight: res.public?.blockHeight };
    } finally {
      try { await privateStateProvider.forContract(contractAddress).remove(privateStateId); } catch { /* in memory only */ }
      save().catch(() => {});
    }
  }

  // Before the next claim: wait until the wallet has caught up with the chain again, so it has seen its own spend.
  async function settle() {
    h.synced = false;
    try { await wallet.waitForSyncedState(); } finally { h.synced = true; }
  }

  async function stop() {
    clearInterval(checker); clearInterval(saver); sub.unsubscribe();
    try { await save(); } catch { /* best effort */ }
    await wallet.stop();
  }

  return {
    address, synced,
    health: () => ({ synced: h.synced, dustOk: h.dustOk, proverOk: h.proverOk, indexerOk: h.indexerOk }),
    dust: () => h.dust,
    lastFee: () => lastFee,
    findReceipt, claim, settle, stop,
    _latest: () => latest,
    // Sync progress per wallet part, from the SDK's SyncProgress (applied vs the chain's highest index). Public counters only.
    progress: () => Object.fromEntries(['shielded', 'unshielded', 'dust'].map((k) => {
      const p = latest?.[k]?.progress;
      if (!p) return [k, null];
      const big = (v) => (v == null ? 0n : BigInt(v));
      const target = big(p.highestIndex) > 0n ? big(p.highestIndex) : big(p.highestRelevantIndex);
      let done = false; try { done = p.isStrictlyComplete?.() ?? false; } catch {}
      return [k, { applied: big(p.appliedIndex), target, connected: p.isConnected, done }];
    })),
  };
}
