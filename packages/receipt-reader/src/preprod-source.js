// The real chain source: Midnight Preprod indexer via Blockfrost (open question #16). Server-side only.
// State reads go through Midnight.js's indexer provider (era-safe); the one thing it does not expose, the transaction
// that wrote a given state, is read with the same `contractAction` GraphQL shape the provider uses, and the txId is
// correlated exactly like the provider does (transaction.identifiers[index of this contract's action]).
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { decodeClaimState } from '@vouch/credential';
import { SourceError, createReader } from './reader.js';

const NETWORKY = /fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|socket|network/i;

const ACTION_QUERY = `query VOUCH_ACTION_AT($address: HexEncoded!, $offset: ContractActionOffset) {
  contractAction(address: $address, offset: $offset) {
    transaction { block { height } contractActions { address } ... on RegularTransaction { identifiers } }
  }
}`;

export function preprodSource({ contractAddress, blockfrostProjectId, queryURL, subscriptionURL, fetch: f = fetch }) {
  if (!queryURL) {
    if (!blockfrostProjectId) throw new Error('preprodSource needs blockfrostProjectId (or queryURL/subscriptionURL)');
    const q = `project_id=${encodeURIComponent(blockfrostProjectId)}`;
    queryURL = `https://midnight-preprod.blockfrost.io/api/v0?${q}`;
    subscriptionURL = `wss://midnight-preprod.blockfrost.io/api/v0/ws?${q}`;
  }
  const secret = blockfrostProjectId;
  const mask = (s) => (secret ? String(s).replaceAll(secret, '***') : String(s));
  const wrap = async (what, fn) => {
    try { return await fn(); } catch (e) {
      if (e instanceof SourceError) throw e;
      const msg = mask(`${what}: ${e?.message ?? e}${e?.cause ? ` (${e.cause.message ?? e.cause})` : ''}`);
      throw new SourceError(NETWORKY.test(msg) ? 'network_error' : 'indexer_error', msg);
    }
  };
  const pd = indexerPublicDataProvider({ queryURL, subscriptionURL });
  let deploy;

  return {
    tipHeight: () => wrap('tip', async () => {
      const b = await pd.queryBlock();
      if (!b) throw new SourceError('indexer_error', 'indexer reports no latest block');
      return b.height;
    }),
    deployHeight: () => wrap('deploy', async () => {
      deploy ??= (await pd.watchForDeployTxData(contractAddress, { maxWaitMs: 15_000 })).blockHeight;
      return deploy;
    }),
    receiptsAt: (height) => wrap(`state@${height ?? 'latest'}`, async () => {
      const read = await pd.queryContractState(contractAddress, height === undefined ? undefined : { type: 'blockHeight', blockHeight: height });
      if (!read) return null;
      return decodeClaimState(read.contractState.serialize()).receipts;
    }),
    actionAt: (height) => wrap(`action@${height}`, async () => {
      const res = await f(queryURL, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: ACTION_QUERY, variables: { address: contractAddress, offset: { blockOffset: { height } } } }),
      });
      if (!res.ok) throw new SourceError('indexer_error', `indexer HTTP ${res.status}`);
      const body = await res.json();
      if (body.errors?.length) throw new SourceError('indexer_error', mask(body.errors.map((x) => x.message).join('; ')));
      const tx = body.data?.contractAction?.transaction;
      if (!tx) throw new SourceError('indexer_error', `no contract action at height ${height}`);
      const i = tx.contractActions.findIndex((a) => a.address === contractAddress);
      const txId = i >= 0 ? tx.identifiers?.[i] : undefined;
      if (typeof txId !== 'string' || !txId) throw new SourceError('indexer_error', 'transaction identifier missing for this contract');
      return { txId, blockHeight: tx.block.height };
    }),
  };
}

// Convenience: the real reader for A's SSO backend.
export function createPreprodReader({ contractAddress, blockfrostProjectId, minConfirmations, timeoutMs, log }) {
  return createReader({ source: preprodSource({ contractAddress, blockfrostProjectId }), contractAddress, minConfirmations, timeoutMs, log });
}
