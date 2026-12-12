// P6: the issuer and its demo inbox (container command; 04-issuer.md). Stands for an outside organisation.
//   VOUCH_ISSUER_SK_EMAIL, VOUCH_ISSUER_SK_SMS (or _FILE)   issuer signing keys, decimal Jubjub scalars. Never printed.
//   ISSUER_OTP_SECRET (or _FILE)                           64 hex; random per start if unset (local runs only)
//   ISSUER_DATABASE_URL, or PGHOST/PGPORT/PGUSER/PGDATABASE + ISSUER_DB_PASSWORD_FILE
//   VOUCH_WALLET_ORIGIN (http://localhost:5173), VOUCH_LISTEN_HOST
import { randomBytes } from 'node:crypto';
import { issuerKeyFromDecimal, signCredential } from '@vouch/credential';
import { createIssuer, openIssuerDatabase, startIssuerCleanup } from '@vouch/issuer';
import { listen } from '@vouch/sso/config';
import { databaseFromEnv } from '@vouch/sso/postgres';
import { createInbox } from './wallet.js';
import { secret } from './env.js';

function loadKey(channel) {
  const name = 'VOUCH_ISSUER_SK_' + channel.toUpperCase();
  try {
    return issuerKeyFromDecimal(secret(name));
  } catch {
    throw new Error(name + ' must contain a valid nonzero decimal Jubjub scalar');
  }
}

const keys = { email: loadKey('email'), sms: loadKey('sms') };
const otpHex = secret('ISSUER_OTP_SECRET');
if (otpHex !== undefined && !/^[0-9a-f]{64,}$/i.test(otpHex)) throw new Error('ISSUER_OTP_SECRET must be at least 64 hex characters');
const otpSecret = otpHex ? Buffer.from(otpHex, 'hex') : randomBytes(32);
const origin = 'http://issuer.localhost:3004';
const inboxOrigin = 'http://inbox.localhost:3005';
const inbox = createInbox(inboxOrigin, true);
const pool = await openIssuerDatabase(await databaseFromEnv(process.env, { urlVar: 'ISSUER_DATABASE_URL', passwordFileVar: 'ISSUER_DB_PASSWORD_FILE' }));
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
    pool, origin, walletOrigin: process.env.VOUCH_WALLET_ORIGIN ?? 'http://localhost:5173', otpSecret,
    deliver: inbox.deliver, signCredential: (input) => signCredential(input, keys[input.channel]),
  }), 3004));
  console.log(`[issuer] ready at ${origin}, demo inbox at ${inboxOrigin}`);
} catch (error) {
  await stop();
  throw error;
}
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => void stop());
