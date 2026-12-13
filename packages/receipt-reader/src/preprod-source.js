// The real chain source: Midnight Preprod indexer via Blockfrost (open question #16). Server-side only.
// State reads go through Midnight.js's indexer provider (era-safe); the one thing it does not expose, the transaction
// that wrote a given state, is read with the same `contractAction` GraphQL shape the provider uses, and the txId is
// correlated exactly like the provider does (transaction.identifiers[index of this contract's action]).
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { decodeClaimState } from '@vouch/credential';
import { SourceError, createReader } from './reader.js';

const NETWORKY = /fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|socket|network/i;

// All transactions of one block, with this-and-other contracts' actions and their states (#37: several claims can land
// in one block; the claim is the first of them whose resulting state holds the receipt).
const BLOCK_QUERY = `query VOUCH_BLOCK_TXS($offset: BlockOffset) {
  block(offset: $offset) {
    height
    transactions { contractActions { address state } ... on RegularTransaction { identifiers } }
  }
}`;

const ACTION_QUERY = `query VOUCH_ACTION_AT($address: HexEncoded!, $offset: ContractActionOffset) {
  contractAction(address: $address, offset: $offset) {
    transaction { block { height } contractActions { address } ... on RegularTransaction { identifiers } }
  }
}`;

// Indexer states are hex; the claim-state decoder takes bytes.
const hexToBytesAny = (h) => Uint8Array.from(Buffer.from(String(h).replace(/^0x/, ''), 'hex'));

export function preprodSource({ contractAddress, blockfrostProjectId, queryURL, subscriptionURL, fetch: f = fetch, log = () => {} }) {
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
    actionAt: (height, receipt) => wrap(`action@${height}`, async () => {
      const gql = async (query, variables) => {
        const res = await f(queryURL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }) });
        if (!res.ok) throw new SourceError('indexer_error', `indexer HTTP ${res.status}`);
        const body = await res.json();
        if (body.errors?.length) throw new SourceError('indexer_error', mask(body.errors.map((x) => x.message).join('; ')));
        return body.data;
      };
      // Primary (#37): every transaction of the block that touched this contract, in block order.
      try {
        const block = (await gql(BLOCK_QUERY, { offset: { height } }))?.block;
        if (!block) throw new SourceError('indexer_error', `no block at height ${height}`);
        const ours = [];
        for (const tx of block.transactions ?? []) {
          const i = (tx.contractActions ?? []).findIndex((a) => a.address === contractAddress);
          if (i >= 0 && typeof tx.identifiers?.[i] === 'string') ours.push({ txId: tx.identifiers[i], state: tx.contractActions[i].state });
        }
        if (ours.length === 1) return { txId: ours[0].txId, blockHeight: block.height };
        for (const a of ours) {
          try { if (decodeClaimState(hexToBytesAny(a.state)).receipts.has(receipt)) return { txId: a.txId, blockHeight: block.height }; }
          catch { /* state encoding not decodable here: fall through to the last-action answer below */ }
        }
        if (ours.length > 1) {
          log(`[receipt-reader] ${ours.length} claims in block ${height}; could not tell which published the receipt, using the last`);
          return { txId: ours.at(-1).txId, blockHeight: block.height };
        }
      } catch (e) {
        log(`[receipt-reader] block query failed, falling back to contractAction: ${mask(e?.message ?? e)}`);
      }
      // Fallback (verified on Preprod in P3 S2): the contract's last transaction at or before `height`.
      const tx = (await gql(ACTION_QUERY, { address: contractAddress, offset: { blockOffset: { height } } }))?.contractAction?.transaction;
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
  return createReader({ source: preprodSource({ contractAddress, blockfrostProjectId, log }), contractAddress, minConfirmations, timeoutMs, log });
}
