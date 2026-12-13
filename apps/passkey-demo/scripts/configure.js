import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const path = process.argv[2] ?? '.env.vouch.json';
const secret = () => randomBytes(32).toString('base64url');
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const config = {
  issuer: 'http://localhost:3000',
  cookieSecret: secret(),
  subjectSecret: secret(),
  signingKey: { ...privateKey.export({ format: 'jwk' }), kid: secret() },
  clients: [
    { id: 'passkey-sdk', name: 'SDK demo', origin: 'http://127.0.0.1:3001' },
    { id: 'passkey-direct', name: 'Direct OIDC demo', origin: 'http://direct.localhost:3002' },
  ].map(({ id, name, origin }) => ({
    id, name, secret: secret(), redirectUri: origin + '/callback', postLogoutRedirectUri: origin + '/signed-out',
  })),
};
await writeFile(path, JSON.stringify(config, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
console.log('Created ' + path);
