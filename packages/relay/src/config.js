// P6: relay settings. Secrets come from NAME (local runs) or NAME_FILE (Compose secret); none is ever printed.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import p3 from '@vouch/credential/deployments/preprod-p3.json' with { type: 'json' };

import { parseDomainIssuerProfile } from '@vouch/credential/domain-profile';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export function secret(name, env = process.env) {
  if (env[name]) return env[name].trim();
  const file = env[name + '_FILE'];
  return file ? readFileSync(file, 'utf8').trim() : undefined;
}
function required(name, env, hint) {
  const v = secret(name, env);
  if (!v) throw new Error(`Set ${name} or ${name}_FILE. ${hint}`);
  return v;
}

export function readRelayConfig(env = process.env) {
  const domainIssuer = parseDomainIssuerProfile(secret('VOUCH_DOMAIN_ISSUER_PROFILE', env));
  const domainKey = domainIssuer?.issuerPublicKey;
  if (domainIssuer && (domainIssuer.contractAddress === p3.contractAddress ||
      Object.values(p3.issuerPublicKeys).some((key) => key.x === domainKey.x && key.y === domainKey.y))) {
    throw new Error('Domain issuer requires its own key and contract');
  }
  const blockfrost = required('BLOCKFROST_PROJECT_ID', env, 'Type it with: read -s BLOCKFROST_PROJECT_ID && export BLOCKFROST_PROJECT_ID');
  const q = `project_id=${encodeURIComponent(blockfrost)}`;
  const num = (name, dflt) => { const v = env[name] ?? dflt; if (!/^\d+$/.test(String(v))) throw new Error(`${name} must be a whole number`); return v; };
  return {
    seedText: required('VOUCH_SPONSOR_SEED', env, 'Type the sponsor wallet recovery phrase with: read -s VOUCH_SPONSOR_SEED && export VOUCH_SPONSOR_SEED'),
    statePassword: required('VOUCH_SPONSOR_STATE_PASSWORD', env, 'Type a state password (16+ characters) with: read -s VOUCH_SPONSOR_STATE_PASSWORD && export VOUCH_SPONSOR_STATE_PASSWORD'),
    internalToken: required('RELAY_INTERNAL_TOKEN', env, 'The same 64+ hex token the SSO has (stack:up makes one per start).'),
    blockfrost,
    indexerHttpUrl: `https://midnight-preprod.blockfrost.io/api/v0?${q}`,
    indexerWsUrl: `wss://midnight-preprod.blockfrost.io/api/v0/ws?${q}`,
    nodeWsUrl: `wss://rpc.midnight-preprod.blockfrost.io?${q}`,
    proofServer: env.PROOF_SERVER_URL ?? 'http://localhost:6300',
    zkDir: path.resolve(env.ZK_DIR ?? path.join(HERE, '../../../contracts/managed/vouch-claim')),
    stateDir: path.resolve(env.RELAY_STATE_DIR ?? path.join(HERE, '../.relay-state')),
    ssoInternalUrl: env.SSO_INTERNAL_URL ?? 'http://127.0.0.1:3100',
    port: Number(env.RELAY_PORT ?? 3006),
    host: env.RELAY_HOST_HEADER ?? 'relay.localhost:3006',
    walletOrigin: env.VOUCH_WALLET_ORIGIN ?? 'http://localhost:5173',
    // Defaults from P1 S7 (a vouch-claim claim cost about 0.42 tDUST and took about 71 s with Lace). S0 replaces them.
    claimSeconds: Number(num('RELAY_CLAIM_SECONDS', 60)),
    feeEstimate: BigInt(num('RELAY_FEE_ESTIMATE', '420000000000000')),
    minDust: BigInt(num('RELAY_MIN_DUST', '2100000000000000')),
    contractAddress: p3.contractAddress, // fixed: never taken from a request or the environment
    pinnedKeys: p3.issuerPublicKeys,
    domainIssuer,
  };
}
