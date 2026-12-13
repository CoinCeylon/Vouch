import { randomBytes } from 'node:crypto';
import { createIssuer, openIssuerDatabase, startIssuerCleanup } from '@vouch/issuer';
import { listen, loadConfig } from '@vouch/sso/config';
import { startProvider } from '@vouch/sso/runtime';
import { createContactDemoApp } from './relying-app.js';
import { createProofStub } from './stubs.js';
import { createInbox, createWallet } from './wallet.js';

const config = await loadConfig();
if (!config.local) throw new Error('The contact demo only runs against a localhost HTTP provider');
const issuerOrigin = 'http://issuer.localhost:3004';
const walletOrigin = 'http://wallet.localhost:3003';
const inboxOrigin = 'http://inbox.localhost:3005';
const contractAddress = 'local-contact-demo';
const stub = createProofStub({ contractAddress });
const inbox = createInbox(inboxOrigin);
const demos = [
  { id: 'passkey-sdk', origin: 'http://127.0.0.1:3001', direct: false },
  { id: 'passkey-direct', origin: 'http://direct.localhost:3002', direct: true },
];

const ssoDatabase = new URL(process.env.DATABASE_URL);
const issuerDatabase = new URL(process.env.ISSUER_DATABASE_URL);
if (ssoDatabase.pathname === issuerDatabase.pathname) {
  throw new Error('Use separate database names for the SSO provider and issuer');
}
const issuerPool = await openIssuerDatabase(issuerDatabase.href);
const issuerCleanup = startIssuerCleanup(issuerPool);
const receiptCleanup = setInterval(stub.cleanup, 60_000).unref();
const servers = [];

async function stop() {
  clearInterval(issuerCleanup);
  clearInterval(receiptCleanup);
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  await issuerPool.end();
}

try {
  const localProvider = { ...config, contact: { walletOrigin, contractAddress, receiptReader: stub.receiptReader } };
  servers.push(await startProvider(localProvider, Number(new URL(config.issuer).port || 80), ssoDatabase.href));
  servers.push(await listen(inbox.app, 3005));
  servers.push(await listen(createIssuer({ pool: issuerPool, origin: issuerOrigin, walletOrigin,
    otpSecret: randomBytes(32), deliver: inbox.deliver, signCredential: stub.signCredential }), 3004));
  servers.push(await listen(createWallet({ origin: walletOrigin, ssoOrigin: config.issuer,
    issuerOrigin, inboxOrigin, submit: stub.submit }), 3003));
  for (const { id, origin, direct } of demos) {
    const client = config.clients.find((item) => item.id === id);
    if (client?.redirectUri !== origin + '/callback') throw new Error('Use the generated local demo configuration');
    servers.push(await listen(await createContactDemoApp({ client, issuer: config.issuer, direct }), Number(new URL(origin).port)));
    console.log('Open ' + id + ' at ' + origin);
  }
} catch (error) {
  await stop();
  throw error;
}
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => void stop());
