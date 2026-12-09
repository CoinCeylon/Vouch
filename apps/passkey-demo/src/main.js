import { createVouchClient } from '@vouch/sdk';
import { listen, loadConfig } from '@vouch/sso/config';
import { startProvider } from '@vouch/sso/runtime';
import { createDirectClient } from './direct-oidc.js';
import { createReferenceApp } from './reference-app.js';

const config = await loadConfig();
if (!config.local) throw new Error('The passkey demo launcher is for localhost');
const demos = [
  { id: 'passkey-sdk', origin: 'http://127.0.0.1:3001', createClient: createVouchClient },
  { id: 'passkey-direct', origin: 'http://direct.localhost:3002', createClient: createDirectClient },
];
const servers = [];
try {
  if (!process.argv.includes('--external-provider')) {
    servers.push(await startProvider(config, Number(new URL(config.issuer).port || 80), process.env.DATABASE_URL));
  }
  for (const { id, origin, createClient } of demos) {
    const client = config.clients.find((entry) => entry.id === id);
    if (client?.redirectUri !== origin + '/callback' || client.postLogoutRedirectUri !== origin + '/signed-out') {
      throw new Error('Use the generated local configuration for the demo apps');
    }
    const app = await createReferenceApp({ ...client, issuer: config.issuer, createClient });
    servers.push(await listen(app, Number(new URL(origin).port)));
    console.log('Open ' + id + ' at ' + origin);
  }
} catch (error) {
  for (const server of servers) server.close();
  throw error;
}

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    for (const server of servers) server.close();
  });
}
