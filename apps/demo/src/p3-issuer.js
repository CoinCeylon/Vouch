import { randomBytes } from 'node:crypto';
import { issuerKeyFromDecimal, signCredential } from '@vouch/credential';
import { createIssuer, openIssuerDatabase, startIssuerCleanup } from '@vouch/issuer';
import { listen } from '@vouch/sso/config';
import { createInbox } from './wallet.js';

function loadKey(channel) {
  const name = 'VOUCH_ISSUER_SK_' + channel.toUpperCase();
  try {
    return issuerKeyFromDecimal(process.env[name]);
  } catch {
    throw new Error(name + ' must contain a valid nonzero decimal Jubjub scalar');
  }
}

const keys = { email: loadKey('email'), sms: loadKey('sms') };
const origin = 'http://issuer.localhost:3004';
const inboxOrigin = 'http://inbox.localhost:3005';
const inbox = createInbox(inboxOrigin);
const pool = await openIssuerDatabase(process.env.ISSUER_DATABASE_URL);
const cleanup = startIssuerCleanup(pool);
const servers = [];

async function stop() {
  clearInterval(cleanup);
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  await pool.end();
}

try {
  servers.push(await listen(inbox.app, 3005));
  servers.push(await listen(createIssuer({
    pool,
    origin,
    walletOrigin: 'http://localhost:5173',
    otpSecret: randomBytes(32),
    deliver: inbox.deliver,
    signCredential: (input) => signCredential(input, keys[input.channel]),
  }), 3004));
  console.log('Issuer at ' + origin + ', local inbox at ' + inboxOrigin + '/message/<challenge-id>');
} catch (error) {
  await stop();
  throw error;
}
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => void stop());
