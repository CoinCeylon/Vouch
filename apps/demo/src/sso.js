// P6: the SSO alone (container command; 01-sso.md F). The old demo site runs on its own (site.js).
//   VOUCH_CONFIG or VOUCH_CONFIG_FILE      provider config (client secrets, cookie and subject secrets, signing key)
//   DATABASE_URL, or PGHOST/PGPORT/PGUSER/PGDATABASE + SSO_DB_PASSWORD_FILE
//   BLOCKFROST_PROJECT_ID or _FILE           Preprod receipt checks (masked in every log line)
//   VOUCH_CONTRACT_ADDRESS                   default: the P3 contract (preprod-p3.json)
//   VOUCH_WALLET_ORIGIN                      default http://localhost:5173
//   VOUCH_INTERNAL_TOKEN or _FILE, VOUCH_INTERNAL_PORT (3100)   private receipt status API for the relay
//   VOUCH_LISTEN_HOST                        127.0.0.1 locally, 0.0.0.0 in the container
import p3 from '@vouch/credential/deployments/preprod-p3.json' with { type: 'json' };
import { redactConsole } from '@vouch/credential';
import { createPreprodReader } from '@vouch/receipt-reader/preprod';
import { loadConfig } from '@vouch/sso/config';
import { internalTokenFromEnv } from '@vouch/sso/internal';
import { databaseFromEnv } from '@vouch/sso/postgres';
import { startProvider } from '@vouch/sso/runtime';
import { required } from './env.js';
import { loadDomainIssuerProfile } from './domain-profile.js';

const blockfrostProjectId = required('BLOCKFROST_PROJECT_ID');
redactConsole([blockfrostProjectId]); // the reader's WebSocket URL carries it as project_id

const config = await loadConfig();
const contractAddress = process.env.VOUCH_CONTRACT_ADDRESS || p3.contractAddress;
if (!/^[0-9a-f]{64}$/.test(contractAddress)) throw new Error('VOUCH_CONTRACT_ADDRESS must be 64 hex characters');
const receiptReader = createPreprodReader({ contractAddress, blockfrostProjectId });
const domainProfile = await loadDomainIssuerProfile();
if (domainProfile && (domainProfile.contractAddress === contractAddress ||
    Object.values(p3.issuerPublicKeys).some((key) => key.x === domainProfile.issuerPublicKey.x &&
      key.y === domainProfile.issuerPublicKey.y))) {
  throw new Error('Domain issuer requires its own key and contract');
}
const domainIssuer = domainProfile && {
  contractAddress: domainProfile.contractAddress,
  receiptReader: createPreprodReader({ contractAddress: domainProfile.contractAddress, blockfrostProjectId }),
};
const connection = await databaseFromEnv();
const token = internalTokenFromEnv();
const names = new Map(config.clients.map(({ id, name }) => [id, name]));

const server = await startProvider({
  ...config,
  contact: {
    designed: true,
    walletOrigin: process.env.VOUCH_WALLET_ORIGIN ?? 'http://localhost:5173', contractAddress, receiptReader,
    domainIssuer,
    clientName: (id) => names.get(id) ?? id,
  },
}, Number(new URL(config.issuer).port || 80), connection,
token ? { internal: { port: Number(process.env.VOUCH_INTERNAL_PORT ?? 3100), token } } : {});

for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close());
console.log(`[sso]    ready at ${config.issuer} (contract ${contractAddress.slice(0, 4)}…${contractAddress.slice(-4)}, `
  + `internal API ${token ? 'on' : 'off'})`);
