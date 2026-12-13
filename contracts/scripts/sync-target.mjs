// Read-only helper: asks the Preprod indexer how many shielded (zswap) and dust ledger events exist,
// so we can compare with the wallet's "[sync …]" counts. Sends no transaction, needs no seed.
// Usage: node scripts/sync-target.mjs   (needs BLOCKFROST_PROJECT_ID in the shell, typed with read -s)
import { createClient } from 'graphql-ws';

const key = process.env.BLOCKFROST_PROJECT_ID;
if (!key) {
  console.error('Missing BLOCKFROST_PROJECT_ID. Type it with: read -s BLOCKFROST_PROJECT_ID && export BLOCKFROST_PROJECT_ID');
  process.exit(1);
}
const url = `wss://midnight-preprod.blockfrost.io/api/v0/ws?project_id=${key}`;
const mask = (s) => String(s).replaceAll(key, '***');

// Same subscriptions the wallet SDK uses for its "tip" (wallet-sdk-indexer-client gql: ZswapEventTip / DustLedgerEventTip).
const QUERIES = {
  shielded: 'subscription($id: Int) { zswapLedgerEvents(id: $id) { id maxId } }',
  dust: 'subscription($id: Int) { dustLedgerEvents(id: $id) { id maxId } }',
};

const client = createClient({ url, webSocketImpl: globalThis.WebSocket, lazy: true, retryAttempts: 0 });

// Take the first event from the start of the timeline; every event carries maxId = the latest event id.
const firstMaxId = (query) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no reply within 30 s')), 30_000);
    let done = false;
    const stop = client.subscribe(
      { query, variables: { id: 0 } },
      {
        next: (msg) => {
          if (done) return;
          if (msg.errors) { done = true; clearTimeout(timer); stop(); reject(new Error(JSON.stringify(msg.errors))); return; }
          const ev = Object.values(msg.data ?? {})[0];
          if (ev?.maxId != null) { done = true; clearTimeout(timer); stop(); resolve(ev.maxId); }
        },
        error: (e) => { clearTimeout(timer); reject(e instanceof Error ? e : new Error(String(e?.reason ?? e?.code ?? e))); },
        complete: () => {},
      },
    );
  });

try {
  for (const [name, q] of Object.entries(QUERIES)) {
    console.log(`${name.padEnd(8)} latest event id on Preprod (maxId): ${await firstMaxId(q)}`);
  }
  console.log(`checked at ${new Date().toISOString()}`);
} catch (e) {
  console.error('Indexer query failed:', mask(e?.message ?? e));
  process.exitCode = 1;
} finally {
  await client.dispose();
}
