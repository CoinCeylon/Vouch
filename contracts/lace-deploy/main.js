// P1 S3/S4 via Lace: deploy contracts/src/minimal.compact to PREPROD and call proveKnowsSecret, with Lace
// balancing (paying DUST), proving (through its configured proof server) and submitting.
// API names read from the installed .d.ts files of: @midnightntwrk/dapp-connector-api 4.1.0,
// @midnightntwrk/midnight-js-dapp-connector-proof-provider 6.0.0, midnight-js-* 6.0.0, compact-runtime 0.22.0,
// and docs.midnight.network/guides/browser-dapp. Anything not confirmed there is marked TO CONFIRM.
//
// SECRETS: the Blockfrost id and the private-state password are read from password boxes, kept in memory only,
// and masked out of every message. The contract secret is random, stays in the browser's encrypted private-state
// store (IndexedDB) and is never shown.

import { Buffer } from 'buffer';
Object.assign(globalThis, { Buffer }); // From the guide: Midnight.js uses the Buffer global; browsers lack it.

import { persistentHash, CompactTypeBytes, ContractState, constructJubjubPoint, jubjubPointX, jubjubPointY } from '@midnight-ntwrk/compact-runtime';
import { deployContract, findDeployedContract } from '@midnightntwrk/midnight-js-contracts';
import { dappConnectorProofProvider, dappConnectorWalletProviders } from '@midnightntwrk/midnight-js-dapp-connector-proof-provider';
import { FetchZkConfigProvider } from '@midnightntwrk/midnight-js-fetch-zk-config-provider';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { levelPrivateStateProvider } from '@midnightntwrk/midnight-js-level-private-state-provider';
import { CostModel } from '@midnightntwrk/midnight-js-protocol/v9';
import { CompiledContract } from '@midnightntwrk/midnight-js-protocol/v9/compact-js';
import { networks, validatePassword } from '@midnightntwrk/midnight-js-utils';
import { Contract, ledger } from '../managed/minimal/contract/index.js';
import { Contract as IssuerContract, ledger as issuerLedger } from '../managed/issuer-check/contract/index.js';
import { Contract as ClaimContract, ledger as claimLedger, pureCircuits as claimPure } from '../managed/vouch-claim/contract/index.js';
import fixture7 from '../test-vectors/s7a-credential.json'; // S7a THROWAWAY TEST-ONLY fixture.
import p3 from '../../packages/credential/deployments/preprod-p3.json'; // P3: A's real issuer PUBLIC keys (no secrets).
import vector from '../test-vectors/s6a-schnorr.json'; // S6a THROWAWAY TEST-ONLY vector; only the public key, message and signature are used.

const NETWORK_ID = 'preprod'; // Preprod only. The page refuses any other network.
const PRIVATE_STATE_ID = 'vouchP1LaceState';
const MACHINE = 'Apple M1, arm64, macOS 15.3.1';

const $ = (id) => document.getElementById(id);
const secrets = () => [$('blockfrost').value.trim(), $('password').value].filter(Boolean);
const mask = (s) => secrets().reduce((t, v) => t.replaceAll(v, '***'), String(s));
const log = (s = '') => { $('log').textContent += mask(s) + '\n'; };
const iso = (ms) => (ms ? new Date(ms).toISOString() : 'n/a');
const secs = (a, b) => (a && b ? `${((b - a) / 1000).toFixed(2)} s` : 'n/a');

// Witness: hands the circuit the secret from LOCAL private state. It never goes on chain.
const compiledContract = CompiledContract.make('vouch-p1-minimal', Contract).pipe(
  CompiledContract.withWitnesses({ secret: ({ privateState }) => [privateState, privateState.secret] }),
  CompiledContract.withCompiledFileAssets('/'), // From the guide: in the browser the ZK files come from FetchZkConfigProvider.
);
// S6c: issuer-check has no witnesses (message and signature are circuit arguments).
const issuerCompiled = CompiledContract.make('vouch-p1-issuer-check', IssuerContract).pipe(
  CompiledContract.withVacantWitnesses,
  CompiledContract.withCompiledFileAssets('/'),
);

let api;          // Lace connected API
let providers;    // Midnight.js providers for the S1 contract (minimal), with timing hooks
let issuerProviders; // same, but ZK files and proving for the S6b contract (issuer-check)
let claimProviders;  // same, for the S7a contract (vouch-claim)
let marks = {};   // phase -> { start, end }

// Times a provider method without changing it (same approach as scripts/call.mjs).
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

async function connect() {
  const [blockfrost, password] = [$('blockfrost').value.trim(), $('password').value];
  if (!blockfrost) throw new Error('Enter the Blockfrost Midnight Preprod project id first.');
  validatePassword(password); // Throws with the rule that failed, before anything touches the chain.

  // From the guide: wallets register under a random key in window.midnight; pick a connector 4.x wallet.
  const wallets = Object.values(window.midnight ?? {}).filter(
    (w) => typeof w?.connect === 'function' && String(w.apiVersion).startsWith('4.'));
  const lace = wallets.find((w) => w.rdns === 'io.lace.wallet') ?? wallets[0];
  if (!lace) throw new Error('No Midnight wallet found in window.midnight. Is Lace installed, unlocked and enabled for this site?');
  log(`Found wallet: ${lace.name} (rdns ${lace.rdns}, connector API ${lace.apiVersion}). Approve the Lace popup...`);

  api = await lace.connect(NETWORK_ID);
  const status = await api.getConnectionStatus();
  if (status.status !== 'connected' || status.networkId !== NETWORK_ID) {
    throw new Error(`Lace is not connected to ${NETWORK_ID} (status ${JSON.stringify(status)}). Switch Lace to Preprod.`);
  }
  const { shieldedAddress } = await api.getShieldedAddresses();
  const { unshieldedAddress } = await api.getUnshieldedAddress();
  const dust = await api.getDustBalance();
  const cfg = await api.getConfiguration();
  log(`Connected to ${status.networkId}.`);
  log(`  unshielded address: ${unshieldedAddress}`);
  log(`  shielded address:   ${shieldedAddress}`);
  log(`  DUST balance (raw): ${dust.balance}  cap: ${dust.cap}`);
  log(`  Lace proof server:  ${cfg.proverServerUri ?? '(not reported)'}`);
  if (dust.balance === 0n) log('  WARNING: DUST is 0, so Lace cannot pay the fee. Deploy will fail until DUST > 0.');

  // Indexer: Blockfrost, because Lace 2.5.2's built-in indexer host answers 410 for Midnight (per the guide).
  const net = networks.preprod(blockfrost);
  const { walletProvider, midnightProvider } = await dappConnectorWalletProviders(api);
  const privateStateProvider = levelPrivateStateProvider({
    privateStateStoreName: 'vouch-p1-private-state',
    signingKeyStoreName: 'vouch-p1-signing-keys',
    privateStoragePasswordProvider: () => password,
    accountId: unshieldedAddress,
  });
  const publicDataProvider = indexerPublicDataProvider({ queryURL: net.indexer.queryURL, subscriptionURL: net.indexer.subscriptionURL });
  // One provider set per compiled contract: each fetches its own keys/zkir from /zk/<name>/ (see vite.config.js).
  const makeProviders = async (name) => {
    const zkConfigProvider = new FetchZkConfigProvider(`${window.location.origin}/zk/${name}`, { fetchFunc: fetch.bind(window) });
    const proofProvider = await dappConnectorProofProvider(api, zkConfigProvider, CostModel.initialCostModel());
    return {
      privateStateProvider,
      publicDataProvider,
      zkConfigProvider,
      proofProvider: wrap(proofProvider, 'proveTx', 'proving'),
      walletProvider: wrap(walletProvider, 'balanceTx', 'balancing'),     // includes your Lace approval click
      midnightProvider: wrap(midnightProvider, 'submitTx', 'submit'),
      config: { networkId: NETWORK_ID, ttlSeconds: 3600 },
    };
  };
  providers = await makeProviders('minimal');
  issuerProviders = await makeProviders('issuer-check');
  claimProviders = await makeProviders('vouch-claim');
  const savedClaim = localStorage.getItem('vouchP1ClaimAddress'); // public address only
  if (savedClaim && !$('address7').value) $('address7').value = savedClaim;
  const savedIssuer = localStorage.getItem('vouchP1IssuerAddress'); // public address only
  if (savedIssuer && !$('address6').value) $('address6').value = savedIssuer;
  $('deploy').disabled = false;
  $('call').disabled = false;
  const saved = localStorage.getItem('vouchP1Address'); // public address only
  if (saved && !$('address').value) $('address').value = saved;
}

function printTimings(title, tStart, tFinal, pub) {
  const p = marks.proving, b = marks.balancing, s = marks.submit;
  log(`\n=== ${title}  [${MACHINE}] ===`);
  log('timestamps (UTC):');
  log(`  started            ${iso(tStart)}`);
  log(`  proving            ${iso(p?.start)}  ->  ${iso(p?.end)}`);
  log(`  balancing (DUST)   ${iso(b?.start)}  ->  ${iso(b?.end)}   (includes your Lace approval click)`);
  log(`  submit to node     ${iso(s?.start)}  ->  ${iso(s?.end)}`);
  log(`  finalized (seen)   ${iso(tFinal)}`);
  log('durations:');
  log(`  proving                    ${secs(p?.start, p?.end)}`);
  log(`  balancing + approval       ${secs(b?.start, b?.end)}`);
  log(`  submit                     ${secs(s?.start, s?.end)}`);
  log(`  submit end -> finalized    ${secs(s?.end, tFinal)}`);
  log(`  TOTAL start -> finalized   ${secs(tStart, tFinal)}`);
  log('chain data (public):');
  for (const k of ['contractAddress', 'txId', 'txHash', 'blockHeight', 'blockTimestamp']) {
    if (pub?.[k] != null) log(`  ${k.padEnd(16)}${pub[k]}`);
  }
  // Raw fee values from the indexer record; unit TO CONFIRM, so nothing is converted.
  log(`  fees.paidFees     ${pub?.fees?.paidFees ?? 'n/a'}  (raw, unit TO CONFIRM)`);
  log(`  fees.estimatedFees ${pub?.fees?.estimatedFees ?? 'n/a'}  (raw)`);
}

async function deploy() {
  const secret = crypto.getRandomValues(new Uint8Array(32)); // Throwaway learning secret. Never shown.
  const commitment = persistentHash(new CompactTypeBytes(32), secret); // Same hash the circuit computes.
  log('\nDeploying: proving via Lace\'s proof server, then Lace asks you to approve and pays DUST...');
  marks = {};
  const t0 = Date.now();
  const deployed = await deployContract(providers, {
    compiledContract,
    privateStateId: PRIVATE_STATE_ID,
    initialPrivateState: { secret },
    args: [commitment],
  });
  const t1 = Date.now();
  const pub = deployed.deployTxData.public;
  printTimings('DEPLOYED (Preprod)', t0, t1, pub);
  log(`  commitment (public, on chain): ${Buffer.from(commitment).toString('hex')}`);
  $('address').value = pub.contractAddress;
  localStorage.setItem('vouchP1Address', pub.contractAddress); // public, safe to keep
}

let callCount = 0;
async function call() {
  const address = $('address').value.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(address)) throw new Error('Contract address must be 64 hex characters.');
  // No initialPrivateState here: the secret is already in this browser's encrypted store from the deploy.
  const found = await findDeployedContract(providers, { compiledContract, contractAddress: address, privateStateId: PRIVATE_STATE_ID });
  const dustBefore = (await api.getDustBalance()).balance;
  log(`\nCalling proveKnowsSecret on ${address} ... approve in Lace when asked.`);
  marks = {};
  const t0 = Date.now();
  const res = await found.callTx.proveKnowsSecret(); // proves, balances, submits, waits for finalization
  const t1 = Date.now();
  printTimings(`call ${++callCount}`, t0, t1, res.public);
  log(`  DUST balance before this call (raw): ${dustBefore}  (cross-check only: DUST regenerates over time)`);
}

// S5: search every public byte we can fetch for the secret. The secret is read from this browser's encrypted
// private state and NEVER printed; only "found / not found" is shown. A positive control (the public commitment,
// which must be found in the contract state) proves the search itself works.
const toHex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');
async function s5Check() {
  const address = $('address').value.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(address)) throw new Error('Contract address must be 64 hex characters.');
  const ps = await providers.privateStateProvider.forContract(address).get(PRIVATE_STATE_ID);
  if (!ps?.secret) throw new Error('No private state for this contract in this browser/account (wrong account, browser or password?).');
  const secret = Uint8Array.from(ps.secret);
  const secretHex = toHex(secret);
  const reversedHex = toHex(Uint8Array.from(secret).reverse()); // in case bytes are stored little-endian

  // 1. Is this really the deployed secret? Recompute the commitment and compare with the on-chain value.
  const read = await providers.publicDataProvider.queryContractState(address);
  if (!read) throw new Error('Contract not found on Preprod.');
  // Decoded with compact-runtime's ContractState: the generated ledger() checks instanceof against its own classes.
  const onChain = ledger(ContractState.deserialize(read.contractState.serialize()).data).commitment;
  const recomputed = persistentHash(new CompactTypeBytes(32), secret);
  log(`\n=== S5 secret check  [${MACHINE}] ===`);
  log(`  secret found in local private state: yes (32 bytes; value not shown)`);
  log(`  hash(secret) equals on-chain commitment: ${toHex(recomputed) === toHex(onChain) ? 'YES (right secret)' : 'NO (stop: wrong secret)'}`);

  // 2. Collect public bytes: contract state, deploy tx, call txs.
  const sources = [['contract state', read.contractState.serialize()]];
  const dep = await providers.publicDataProvider.watchForDeployTxData(address, { maxWaitMs: 30000 });
  sources.push(['deploy tx', dep.tx.serialize()]);
  for (const id of $('txids').value.split(',').map((s) => s.trim()).filter(Boolean)) {
    const rec = await providers.publicDataProvider.watchForTxData(id, { maxWaitMs: 30000 });
    sources.push([`call tx ${id.slice(0, 10)}…`, rec.tx.serialize()]);
  }

  // 3. Search each source (as hex text, so any byte offset matches).
  const commitHex = toHex(onChain);
  log('  source                     bytes   secret   secret(reversed)   commitment (control)');
  for (const [name, bytes] of sources) {
    const h = toHex(bytes);
    const yn = (x) => (h.includes(x) ? 'FOUND' : 'no');
    log(`  ${name.padEnd(26)} ${String(bytes.length).padStart(6)}   ${yn(secretHex).padEnd(8)} ${yn(reversedHex).padEnd(18)} ${yn(commitHex)}`);
  }
}

// --- S6c: issuer-check (pinned TEST issuer key + Jubjub Schnorr check) -----------------------------------------
const testPk = constructJubjubPoint(BigInt(vector.issuerPublicKey.x), BigInt(vector.issuerPublicKey.y));
const testMsg = vector.message.value.map(BigInt);                    // [1, 42]
const testSig = {
  announcement: constructJubjubPoint(BigInt(vector.signature.announcement.x), BigInt(vector.signature.announcement.y)),
  response: BigInt(vector.signature.response),
};

async function deployIssuer() {
  log('\nDeploying issuer-check with the S6a THROWAWAY TEST issuer key pinned... approve in Lace when asked.');
  marks = {};
  const t0 = Date.now();
  const deployed = await deployContract(issuerProviders, { compiledContract: issuerCompiled, args: [testPk] });
  const t1 = Date.now();
  const pub = deployed.deployTxData.public;
  printTimings('S6c DEPLOYED issuer-check (Preprod)', t0, t1, pub);
  // Read the pinned key back from the chain and compare with the test vector.
  const read = await issuerProviders.publicDataProvider.queryContractState(pub.contractAddress);
  const onChain = issuerLedger(ContractState.deserialize(read.contractState.serialize()).data).issuerPk;
  const same = jubjubPointX(onChain) === jubjubPointX(testPk) && jubjubPointY(onChain) === jubjubPointY(testPk);
  log(`  pinned issuerPk on chain equals the S6a test key: ${same ? 'YES' : 'NO'}`);
  $('address6').value = pub.contractAddress;
  localStorage.setItem('vouchP1IssuerAddress', pub.contractAddress); // public, safe to keep
}

let issuerCalls = 0;
async function callIssuer(tampered) {
  const address = $('address6').value.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(address)) throw new Error('issuer-check address must be 64 hex characters.');
  const found = await findDeployedContract(issuerProviders, { compiledContract: issuerCompiled, contractAddress: address });
  const msg = tampered ? [testMsg[0], testMsg[1] + 1n] : testMsg;    // tampered: [1, 43], same signature
  const label = `S6c call ${++issuerCalls} (${tampered ? 'TAMPERED message [1, 43]' : 'valid message [1, 42]'})`;
  log(`\n${label}: proving... ${tampered ? 'expected to be REJECTED' : 'approve in Lace when asked'}.`);
  marks = {};
  const t0 = Date.now();
  try {
    const res = await found.callTx.checkSignature(msg, testSig);
    printTimings(`${label}: ACCEPTED`, t0, Date.now(), res.public);
  } catch (e) {
    const t1 = Date.now();
    log(`\n=== ${label}: REJECTED  [${MACHINE}] ===`);
    log(`  error: ${e?.name ?? 'Error'}: ${e?.message ?? e}`);
    if (e?.cause) log(`  cause: ${e.cause?.message ?? e.cause}`);
    log(`  reached: proving ${marks.proving ? 'yes' : 'no'}, balancing ${marks.balancing ? 'yes' : 'no'}, submit ${marks.submit ? 'yes' : 'no'}; time to failure ${secs(t0, t1)}`);
    if (!tampered) throw e; // a valid call must not fail silently
  }
}

// --- S7a: vouch-claim (holderCommitment, channel, expiry, block time, receipt) -------------------------------------
const CLAIM_STATE_ID = 'vouchP1ClaimState';
const fromHex = (h) => Uint8Array.from(h.match(/../g).map((b) => parseInt(b, 16)));
const fx = {
  pkEmail: constructJubjubPoint(BigInt(fixture7.issuerKeys_TEST_ONLY.email.publicKey.x), BigInt(fixture7.issuerKeys_TEST_ONLY.email.publicKey.y)),
  pkSms: constructJubjubPoint(BigInt(fixture7.issuerKeys_TEST_ONLY.sms.publicKey.x), BigInt(fixture7.issuerKeys_TEST_ONLY.sms.publicKey.y)),
  walletSecret: fromHex(fixture7.wallet_TEST_ONLY.walletSecret_TEST_ONLY),
  nonce: fromHex(fixture7.request.nonce),
  serial: fromHex(fixture7.credential.serial),
  holderCommitment: fromHex(fixture7.credential.holderCommitment),
  expiresAt: BigInt(fixture7.credential.expiresAt),
  sig: {
    announcement: constructJubjubPoint(BigInt(fixture7.credential.signature.announcement.x), BigInt(fixture7.credential.signature.announcement.y)),
    response: BigInt(fixture7.credential.signature.response),
  },
};
// Witness: the wallet secret comes from this browser's encrypted private state, never from the chain.
const claimCompiled = CompiledContract.make('vouch-p1-claim', ClaimContract).pipe(
  CompiledContract.withWitnesses({ walletSecret: ({ privateState }) => [privateState, privateState.walletSecret] }),
  CompiledContract.withCompiledFileAssets('/'),
);

async function deployClaim() {
  log('\nDeploying vouch-claim with the S7a THROWAWAY TEST issuer keys (email + sms) pinned... approve in Lace when asked.');
  marks = {};
  const t0 = Date.now();
  const deployed = await deployContract(claimProviders, {
    compiledContract: claimCompiled,
    privateStateId: CLAIM_STATE_ID,
    initialPrivateState: { walletSecret: fx.walletSecret }, // TEST-ONLY wallet secret from the fixture
    args: [fx.pkEmail, fx.pkSms],
  });
  const pub = deployed.deployTxData.public;
  printTimings('S7a DEPLOYED vouch-claim (Preprod)', t0, Date.now(), pub);
  $('address7').value = pub.contractAddress;
  localStorage.setItem('vouchP1ClaimAddress', pub.contractAddress);
}

// --- P3 S1: vouch-claim with A's REAL issuer public keys pinned ------------------------------------------------------
// No claim is made from this page: the test fixture is signed by the TEST keys and would fail 'bad signature' here.
async function deployP3() {
  const pk = (c) => constructJubjubPoint(BigInt(p3.issuerPublicKeys[c].x), BigInt(p3.issuerPublicKeys[c].y));
  const [pkEmail, pkSms] = [pk('email'), pk('sms')];
  log("\nP3: deploying vouch-claim with A's REAL issuer public keys (email + sms) pinned... approve in Lace when asked.");
  marks = {};
  const t0 = Date.now();
  const deployed = await deployContract(claimProviders, {
    compiledContract: claimCompiled,
    privateStateId: 'vouchP3ClaimState',
    initialPrivateState: { walletSecret: crypto.getRandomValues(new Uint8Array(32)) }, // random, never used: wallets bring their own
    args: [pkEmail, pkSms],
  });
  const pub = deployed.deployTxData.public;
  printTimings('P3 DEPLOYED vouch-claim with real keys (Preprod)', t0, Date.now(), pub);
  $('addressP3').value = pub.contractAddress;
  // Read the keys back from the chain and compare with the file.
  const read = await claimProviders.publicDataProvider.queryContractState(pub.contractAddress);
  const l = claimLedger(ContractState.deserialize(read.contractState.serialize()).data);
  const same = (a, b) => jubjubPointX(a) === jubjubPointX(b) && jubjubPointY(a) === jubjubPointY(b);
  log(`  pinned keys on chain match A's public keys: email ${same(l.issuerPkEmail, pkEmail) ? 'YES' : 'NO'}, sms ${same(l.issuerPkSms, pkSms) ? 'YES' : 'NO'}`);
  log(`  receipts ${l.receipts.size()}, nullifiers ${l.nullifiers.size()} (both should be 0)`);
  log('  NEXT: copy the address into packages/credential/deployments/preprod-p3.json ("contractAddress").');
}

let claimCalls = 0;
const claimTxIds = []; // txIds of accepted claims in this tab, for the privacy check

// S7b privacy check: search public bytes for the private values. Fixture values are TEST-ONLY and are not printed.
async function privacy7() {
  const address = $('address7').value.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(address)) throw new Error('vouch-claim address must be 64 hex characters.');
  const pp = claimProviders.publicDataProvider;
  const read = await pp.queryContractState(address);
  if (!read) throw new Error('Contract not found on Preprod.');
  const sources = [['contract state', read.contractState.serialize()]];
  sources.push(['deploy tx', (await pp.watchForDeployTxData(address, { maxWaitMs: 30000 })).tx.serialize()]);
  for (const id of claimTxIds) sources.push([`claim tx ${id.slice(0, 10)}…`, (await pp.watchForTxData(id, { maxWaitMs: 30000 })).tx.serialize()]);
  if (claimTxIds.length === 0) log('  NOTE: no accepted claim in this tab yet, so no claim tx is searched. Run a valid claim first.');
  const rev = (u8) => Uint8Array.from(u8).reverse();
  const probes = [
    ['walletSecret', fx.walletSecret, 'must be no'],
    ['holderCommitment', fx.holderCommitment, 'must be no'],
    ['serial', fx.serial, 'must be no'],
    ['nonce', fx.nonce, 'info'],
    ['receipt (control)', claimPure.receiptOf(fx.walletSecret, fx.nonce), 'public'],
    ['nullifier (control)', claimPure.nullifierOf(fx.serial, fx.walletSecret), 'public'],
  ];
  log(`\n=== S7b privacy check  [${MACHINE}] ===`);
  log(`  sources: ${sources.map(([n, b]) => `${n} (${b.length} B)`).join(', ')}`);
  log('  value                 expected     ' + sources.map(([n]) => n.slice(0, 16).padEnd(17)).join(''));
  for (const [name, val, exp] of probes) {
    const cells = sources.map(([, b]) => {
      const h = toHex(b);
      return (h.includes(toHex(val)) ? 'FOUND' : h.includes(toHex(rev(val))) ? 'FOUND(rev)' : 'no').padEnd(17);
    });
    log(`  ${name.padEnd(21)} ${exp.padEnd(12)} ${cells.join('')}`);
  }
}
async function claim7(kind) {
  const address = $('address7').value.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(address)) throw new Error('vouch-claim address must be 64 hex characters.');
  const found = await findDeployedContract(claimProviders, { compiledContract: claimCompiled, contractAddress: address, privateStateId: CLAIM_STATE_ID });
  const now = BigInt(Math.floor(Date.now() / 1000));
  const requestedChannel = kind === 'wrongChannel' ? 1n : 0n;            // credential is for email (0)
  const deadline = kind === 'expired' ? fx.expiresAt + 1n : now + 600n;   // expired: deadline after expiresAt
  const label = `S7a claim ${++claimCalls} (${kind}: requestedChannel ${requestedChannel}, deadline ${deadline})`;
  log(`\n${label}: running... ${kind === 'valid' ? 'approve in Lace when asked' : 'expected to be REJECTED'}.`);
  if (kind === 'replay') log('  (same credential, same wallet secret: its nullifier is already in the public set)');
  marks = {};
  const t0 = Date.now();
  try {
    const res = await found.callTx.claim(1n, 0n, fx.serial, fx.holderCommitment, fx.expiresAt, fx.sig, requestedChannel, deadline, fx.nonce);
    printTimings(`${label}: ACCEPTED`, t0, Date.now(), res.public);
    if (res.public?.txId) claimTxIds.push(res.public.txId);
    // Read the published receipt back from public state.
    const expected = claimPure.receiptOf(fx.walletSecret, fx.nonce);
    const read = await claimProviders.publicDataProvider.queryContractState(address);
    const receipts = claimLedger(ContractState.deserialize(read.contractState.serialize()).data).receipts;
    const has = receipts.member(expected);
    log(`  expectedReceipt ${toHex(expected)} in public receipts: ${has ? 'YES' : 'NO'}${has ? `, channel ${receipts.lookup(expected)}` : ''}  (receipts in map: ${receipts.size()})`);
    const nf = claimPure.nullifierOf(fx.serial, fx.walletSecret);
    const nfs = claimLedger(ContractState.deserialize(read.contractState.serialize()).data).nullifiers;
    log(`  nullifier ${toHex(nf)} in public nullifiers: ${nfs.member(nf) ? 'YES' : 'NO'}  (nullifiers in set: ${nfs.size()})`);
  } catch (e) {
    const t1 = Date.now();
    log(`\n=== ${label}: REJECTED  [${MACHINE}] ===`);
    log(`  error: ${e?.name ?? 'Error'}: ${e?.message ?? e}`);
    if (e?.cause) log(`  cause: ${e.cause?.message ?? e.cause}`);
    log(`  reached: proving ${marks.proving ? 'yes' : 'no'}, balancing ${marks.balancing ? 'yes' : 'no'}, submit ${marks.submit ? 'yes' : 'no'}; time to failure ${secs(t0, t1)}`);
    if (kind === 'valid') throw e; // a valid claim must not fail silently
    if (kind === 'replay' && /already used/.test(String(e?.message))) log('  => replay rejected as expected (nullifier already in the public set).');
  }
}

// Buttons: one action at a time; every error is shown in full (masked), never swallowed.
for (const [id, fn] of [['connect', connect], ['deploy', deploy], ['call', call], ['s5', s5Check],
  ['deploy6', deployIssuer], ['valid6', () => callIssuer(false)], ['tampered6', () => callIssuer(true)],
  ['deploy7', deployClaim], ['valid7', () => claim7('valid')], ['wrongch7', () => claim7('wrongChannel')], ['expired7', () => claim7('expired')],
  ['replay7', () => claim7('replay')], ['privacy7', privacy7], ['deployP3', deployP3]]) {
  $(id).addEventListener('click', async () => {
    const buttons = ['connect', 'deploy', 'call', 's5', 'deploy6', 'valid6', 'tampered6', 'deploy7', 'valid7', 'wrongch7', 'expired7', 'replay7', 'privacy7', 'deployP3'].map($);
    buttons.forEach((b) => { b.disabled = true; });
    try { await fn(); } catch (e) {
      log(`\nERROR (${id}): ${e?.name ?? 'Error'}: ${e?.message ?? e}`);
      if (e?.cause) log(`  cause: ${e.cause?.message ?? e.cause}`);
      console.error(e);
    } finally {
      $('connect').disabled = false;
      ['deploy', 'call', 's5', 'deploy6', 'valid6', 'tampered6', 'deploy7', 'valid7', 'wrongch7', 'expired7', 'replay7', 'privacy7', 'deployP3'].forEach((b) => { $(b).disabled = !providers; }); // only after a successful connect
    }
  });
}
log('Ready. Enter the two secrets, then press "Connect Lace".');
