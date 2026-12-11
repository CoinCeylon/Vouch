import { createPreprodReader } from '@vouch/receipt-reader/preprod';
import { listen, loadConfig } from '@vouch/sso/config';
import { startProvider } from '@vouch/sso/runtime';
import { createContactDemoApp } from './relying-app.js';

const config = await loadConfig();
if (!config.local) throw new Error('The P3 launcher requires a localhost HTTP SSO origin');

const appOrigin = 'http://127.0.0.1:3001';
const client = config.clients.find(({ id }) => id === 'passkey-sdk');
if (client?.redirectUri !== appOrigin + '/callback') {
  throw new Error('Use the generated local demo configuration');
}

const { VOUCH_CONTRACT_ADDRESS, BLOCKFROST_PROJECT_ID, DATABASE_URL } = process.env;
if (Boolean(VOUCH_CONTRACT_ADDRESS) !== Boolean(BLOCKFROST_PROJECT_ID)) {
  throw new Error('Set both VOUCH_CONTRACT_ADDRESS and BLOCKFROST_PROJECT_ID for Preprod receipt checks');
}
const contractAddress = VOUCH_CONTRACT_ADDRESS || 'local-no-chain';
const receiptReader = VOUCH_CONTRACT_ADDRESS
  ? createPreprodReader({ contractAddress, blockfrostProjectId: BLOCKFROST_PROJECT_ID })
  : { async check() { return { status: 'unavailable', reason: 'network_error' }; } };

const provider = await startProvider({
  ...config,
  contact: { walletOrigin: 'http://localhost:5173', contractAddress, receiptReader },
}, Number(new URL(config.issuer).port || 80), DATABASE_URL);

try {
  const demo = await listen(await createContactDemoApp({ client, issuer: config.issuer, direct: false }), 3001);
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => {
      demo.close();
      provider.close();
    });
  }
  console.log('SSO at ' + config.issuer + ', open ' + appOrigin + ' and choose Verify email');
} catch (error) {
  provider.close();
  throw error;
}
