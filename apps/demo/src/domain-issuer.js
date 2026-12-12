import { issuerKeyFromDecimal, signCredential } from '@vouch/credential';
import { createIssuer, openIssuerDatabase, parseAllowedEmailDomains, startIssuerCleanup } from '@vouch/issuer';
import { listen } from '@vouch/sso/config';
import { databaseFromEnv } from '@vouch/sso/postgres';
import { required } from './env.js';
import { createInbox } from './wallet.js';

const allowedEmailDomains = parseAllowedEmailDomains(process.env.ISSUER_ALLOWED_EMAIL_DOMAINS).join(',');
const otpHex = required('ISSUER_OTP_SECRET');
if (!/^[a-f0-9]{64}$/i.test(otpHex)) throw new Error('ISSUER_OTP_SECRET must be 64 hex characters');
let key;
try {
  key = issuerKeyFromDecimal(required('VOUCH_DOMAIN_ISSUER_SK'));
} catch {
  throw new Error('VOUCH_DOMAIN_ISSUER_SK must contain a nonzero decimal Jubjub scalar');
}

const origin = new URL(process.env.ISSUER_ORIGIN ?? 'http://domain-issuer.localhost:3007').origin;
const inboxOrigin = new URL(process.env.ISSUER_INBOX_ORIGIN ?? 'http://domain-inbox.localhost:3008').origin;
const walletOrigin = new URL(process.env.VOUCH_WALLET_ORIGIN ?? 'http://localhost:5173').origin;
const inbox = createInbox(inboxOrigin, true);
const pool = await openIssuerDatabase(await databaseFromEnv(process.env, {
  urlVar: 'ISSUER_DATABASE_URL', passwordFileVar: 'ISSUER_DB_PASSWORD_FILE',
}));
const cleanup = startIssuerCleanup(pool);
const servers = [];

async function stop() {
  clearInterval(cleanup);
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  await pool.end();
}

try {
  const issuer = createIssuer({ pool, origin, walletOrigin, allowedEmailDomains,
    otpSecret: Buffer.from(otpHex, 'hex'), deliver: inbox.deliver,
    signCredential: (input) => signCredential(input, key) });
  servers.push(await listen(inbox.app, Number(process.env.ISSUER_INBOX_PORT ?? 3008)));
  servers.push(await listen(issuer, Number(process.env.ISSUER_PORT ?? 3007)));
  console.log(`[domain-issuer] ready at ${origin}, demo inbox at ${inboxOrigin}`);
} catch (error) {
  await stop();
  throw error;
}
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => void stop());
