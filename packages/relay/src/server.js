// P6: the relay (container command). Hosted prover and fee sponsor: runs each claim on the server with Vouch's own
// sponsor wallet, after asking the SSO that the receipt belongs to a live sign in. PREPROD ONLY.
// Settings and secrets: src/config.js. The Blockfrost id is masked in every log line (SDK clients print it in URLs).
import { createServer } from 'node:http';
import { redactConsole } from '@vouch/credential';
import { readRelayConfig } from './config.js';
import { createRelay } from './relay.js';
import { createRelayApp } from './http.js';
import { createSsoClient } from './sso-client.js';

const cfg = readRelayConfig();
redactConsole([cfg.blockfrost, cfg.seedText, cfg.statePassword, cfg.internalToken]);

const { startChain } = await import('./chain.js'); // loaded after the console is masked
const chain = await startChain(cfg);
const relay = createRelay({
  chain, sso: createSsoClient({ url: cfg.ssoInternalUrl, token: cfg.internalToken }), pinnedKeys: cfg.pinnedKeys, domainIssuer: cfg.domainIssuer, claimSeconds: cfg.claimSeconds,
});
const server = createServer(createRelayApp({ relay, host: cfg.host, walletOrigin: cfg.walletOrigin }));
server.listen(cfg.port, process.env.VOUCH_LISTEN_HOST ?? '127.0.0.1', () =>
  console.log(`[relay]  listening on ${cfg.port}, contract ${cfg.contractAddress.slice(0, 4)}…${cfg.contractAddress.slice(-4)}, sponsor ${chain.address.slice(0, 12)}…`));

async function shutdown() {
  server.close();
  relay.close();
  try { await chain.stop(); } finally { process.exit(0); }
}
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => void shutdown());
