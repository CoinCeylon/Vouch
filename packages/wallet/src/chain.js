// Browser only: connect to the user's Lace (it syncs and pays DUST, open question #21) and submit the claim.
// Same Midnight.js 6 wiring as the P1 Lace page (contracts/lace-deploy/main.js), which ran this circuit on Preprod.
import { findDeployedContract } from '@midnightntwrk/midnight-js-contracts';
import { dappConnectorProofProvider, dappConnectorWalletProviders } from '@midnightntwrk/midnight-js-dapp-connector-proof-provider';
import { FetchZkConfigProvider } from '@midnightntwrk/midnight-js-fetch-zk-config-provider';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { levelPrivateStateProvider } from '@midnightntwrk/midnight-js-level-private-state-provider';
import { CostModel } from '@midnightntwrk/midnight-js-protocol/v9';
import { CompiledContract } from '@midnightntwrk/midnight-js-protocol/v9/compact-js';
import { networks, validatePassword } from '@midnightntwrk/midnight-js-utils';
import { Contract } from '@vouch/credential/generated/vouch-claim.js';
import { decodeClaimState, hexToBytes, toClaimArgs, channelToCode } from '@vouch/credential';
import { WalletError, classifyClaimError } from './flow.js';

const NETWORK_ID = 'preprod';

// The witness hands the circuit the per-request secret from LOCAL private state; it never goes on chain.
const compiled = CompiledContract.make('vouch-claim', Contract).pipe(
  CompiledContract.withWitnesses({ walletSecret: ({ privateState }) => [privateState, privateState.walletSecret] }),
  CompiledContract.withCompiledFileAssets('/'),
);

// Private state only lives for one session: its own IndexedDB database (level adds the 'level-js-' prefix) under a
// random in-memory password. A fixed database name breaks the next session ("The password does not match this store").
// Only databases with our prefix are ever deleted; the P1 Lace page's default database is never touched.
const DB_PREFIX = 'vouch-wallet-';
const idbName = (dbName) => `level-js-${dbName}`;
function dropDatabase(dbName) {
  try { indexedDB.deleteDatabase(idbName(dbName)); } catch (e) { console.warn('[vouch-wallet] could not delete', dbName, e); }
  // Not awaited: deletion finishes once the provider's connection closes (at the latest when the tab closes).
}
async function sweepOldDatabases(keep) {
  const dbs = (await indexedDB.databases?.()) ?? [];
  for (const { name } of dbs) if (name?.startsWith(idbName(DB_PREFIX)) && name !== idbName(keep)) indexedDB.deleteDatabase(name);
}
function sessionPassword() {
  for (;;) {
    const p = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))) + 'aZ9';
    try { validatePassword(p); return p; } catch { /* rare: retry */ }
  }
}

export async function connectLace(blockfrostId) {
  if (!blockfrostId) throw new WalletError('network', 'Blockfrost Midnight Preprod project id is required');
  const wallets = Object.values(window.midnight ?? {}).filter((w) => typeof w?.connect === 'function' && String(w.apiVersion).startsWith('4.'));
  const lace = wallets.find((w) => w.rdns === 'io.lace.wallet') ?? wallets[0];
  if (!lace) throw new WalletError('lace_missing');
  let api;
  try { api = await lace.connect(NETWORK_ID); } catch (e) { throw classifyClaimError(e); }
  const status = await api.getConnectionStatus();
  if (status.status !== 'connected' || status.networkId !== NETWORK_ID) throw new WalletError('lace_network', JSON.stringify(status));
  const dust = await api.getDustBalance();
  if (dust.balance === 0n) throw new WalletError('no_dust');
  const { unshieldedAddress } = await api.getUnshieldedAddress();
  const net = networks.preprod(blockfrostId);
  const { walletProvider, midnightProvider } = await dappConnectorWalletProviders(api);
  const zkConfigProvider = new FetchZkConfigProvider(`${window.location.origin}/zk/vouch-claim`, { fetchFunc: fetch.bind(window) });
  const password = sessionPassword();
  const dbName = `${DB_PREFIX}${crypto.randomUUID()}`;
  await sweepOldDatabases(dbName).catch((e) => console.warn('[vouch-wallet] sweep failed', e));
  return {
    dust: dust.balance,
    dbName,
    providers: {
      privateStateProvider: levelPrivateStateProvider({
        midnightDbName: dbName,
        privateStateStoreName: 'vouch-wallet-private-state', signingKeyStoreName: 'vouch-wallet-signing-keys',
        privateStoragePasswordProvider: () => password, accountId: unshieldedAddress,
      }),
      publicDataProvider: indexerPublicDataProvider({ queryURL: net.indexer.queryURL, subscriptionURL: net.indexer.subscriptionURL }),
      zkConfigProvider,
      proofProvider: await dappConnectorProofProvider(api, zkConfigProvider, CostModel.initialCostModel()),
      walletProvider,
      midnightProvider,
      config: { networkId: NETWORK_ID, ttlSeconds: 3600 },
    },
  };
}

// Proves locally (Lace's proof server) and submits. onPhase('proving' | 'submitted') for the status screen.
export async function submitClaim({ providers, dbName }, { contractAddress, credential, walletSecret, handoff }, onPhase = () => {}) {
  const privateStateId = `vouch-req-${crypto.randomUUID()}`; // one per request, removed afterwards
  const a = toClaimArgs(credential);
  try {
    const found = await findDeployedContract(providers, {
      compiledContract: compiled, contractAddress, privateStateId,
      initialPrivateState: { walletSecret: hexToBytes(walletSecret) },
    });
    onPhase('proving');
    const res = await found.callTx.claim(a.version, a.channel, a.serial, a.holderCommitment, a.expiresAt, a.sig,
      channelToCode(handoff.channel), BigInt(handoff.deadline), hexToBytes(handoff.nonce));
    onPhase('submitted');
    return { txId: res.public?.txId, blockHeight: res.public?.blockHeight };
  } catch (e) {
    throw classifyClaimError(e);
  } finally {
    // Midnight.js 6 scopes private state per contract. Cleanup must never hide the claim's real result.
    try { await providers.privateStateProvider.forContract(contractAddress).remove(privateStateId); }
    catch (e) { console.warn('[vouch-wallet] could not remove per-request private state', e); }
    dropDatabase(dbName);
  }
}

// #33: is this request's receipt on chain with the right channel? Used after a failed or replayed submit, because a
// claim can land even when the wallet saw an error (e.g. the confirmation wait timed out).
export async function findReceipt({ providers }, { contractAddress, expectedReceipt, channel }) {
  const read = await providers.publicDataProvider.queryContractState(contractAddress);
  if (!read) return false;
  return decodeClaimState(read.contractState.serialize()).receipts.get(expectedReceipt) === channelToCode(channel);
}

