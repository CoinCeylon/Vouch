import { createPrivateKey } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export async function loadConfig(env = process.env) {
  // P6: VOUCH_CONFIG_FILE is the Compose secret path; VOUCH_CONFIG stays for local runs.
  const file = env.VOUCH_CONFIG ?? env.VOUCH_CONFIG_FILE;
  if (!file) throw new Error('VOUCH_CONFIG must name the local provider configuration file');
  const config = JSON.parse(await readFile(file, 'utf8'));
  const issuer = new URL(config.issuer);
  // P6: *.localhost names (sso.localhost) are loopback and secure contexts in browsers, like localhost.
  const local = issuer.protocol === 'http:' && (issuer.hostname === 'localhost' || issuer.hostname.endsWith('.localhost'));
  if ((!local && issuer.protocol !== 'https:') || issuer.href !== issuer.origin + '/') {
    throw new Error('Set issuer to an HTTPS origin or an explicit localhost HTTP origin');
  }
  if (!Array.isArray(config.clients) || !config.clients.length) throw new Error('Register at least one client');
  const ids = new Set();
  for (const client of config.clients) {
    if (typeof client.id !== 'string' || !client.id || ids.has(client.id)
        || typeof client.name !== 'string' || typeof client.secret !== 'string' || client.secret.length < 32) {
      throw new Error('Client IDs must be distinct and each client needs a name and strong secret');
    }
    ids.add(client.id);
    for (const value of [client.redirectUri, client.postLogoutRedirectUri]) {
      const url = new URL(value);
      const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost');
      if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:' && loopback))
        || url.search || url.hash || url.username || url.password || url.href !== value) {
        throw new Error('Use exact HTTPS client URLs or loopback HTTP URLs for local development');
      }
    }
  }
  if (typeof config.cookieSecret !== 'string' || typeof config.subjectSecret !== 'string'
      || config.cookieSecret.length < 32 || config.subjectSecret.length < 32
      || config.cookieSecret === config.subjectSecret) {
    throw new Error('Provide distinct cookie and pairwise-subject secrets of at least 32 characters');
  }
  const rpID = config.rpID ?? issuer.hostname;
  if (rpID !== issuer.hostname) throw new Error('rpID must match the issuer hostname');
  const privateKey = createPrivateKey({ key: config.signingKey, format: 'jwk' });
  if (privateKey.asymmetricKeyType !== 'rsa' || privateKey.asymmetricKeyDetails.modulusLength < 2048
      || typeof config.signingKey.kid !== 'string' || !config.signingKey.kid) {
    throw new Error('Configure an RSA signing key of at least 2048 bits with a stable kid');
  }
  return {
    issuer: issuer.origin, local, rpID, clients: config.clients, cookieSecret: config.cookieSecret,
    subjectSecret: config.subjectSecret, trustProxy: !local,
    signingKey: { ...privateKey.export({ format: 'jwk' }), kid: config.signingKey.kid, alg: 'RS256', use: 'sig' },
  };
}

// P6: VOUCH_LISTEN_HOST lets a container listen on 0.0.0.0; local runs stay on loopback.
export function listen(app, port, host = process.env.VOUCH_LISTEN_HOST ?? '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, () => resolve(server));
    server.once('error', reject);
  });
}
