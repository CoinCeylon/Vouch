import { listen } from '../../src/config.js';
import { createFakeHandoff } from './handoff.js';

const port = Number(process.env.FAKE_HANDOFF_PORT ?? 3003);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('FAKE_HANDOFF_PORT must be a TCP port between 1 and 65535');
}
const wallet = new URL(process.env.WALLET_ORIGIN ?? 'http://localhost:5173');
if (!['http:', 'https:'].includes(wallet.protocol) || wallet.username || wallet.password ||
    wallet.href !== wallet.origin + '/') {
  throw new Error('WALLET_ORIGIN must be an HTTP or HTTPS origin');
}
const ssoOrigin = 'http://127.0.0.1:' + port;
const { app, walletUrl } = createFakeHandoff({ ssoOrigin, walletOrigin: wallet.origin });
const server = await listen(app, port);
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close());
}
console.log('Fake handoff listening at ' + ssoOrigin);
console.log('Open this wallet URL within five minutes: ' + walletUrl.href);
