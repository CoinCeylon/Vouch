// P6: the old contact demo site alone, as the placeholder relying site until A's site exists (01-sso.md F).
// It has only its own client secret, never the SSO config.
//   SITE_CLIENT_ID (demo-site), SITE_CLIENT_SECRET or _FILE, SITE_ORIGIN (http://localhost:3001),
//   VOUCH_ISSUER (http://sso.localhost:3000), VOUCH_LISTEN_HOST
import { listen } from '@vouch/sso/config';
import { createContactDemoApp } from './relying-app.js';
import { required } from './env.js';

const origin = new URL(process.env.SITE_ORIGIN ?? 'http://localhost:3001').origin;
const issuer = process.env.VOUCH_ISSUER ?? 'http://sso.localhost:3000';
const client = {
  id: process.env.SITE_CLIENT_ID ?? 'demo-site', secret: required('SITE_CLIENT_SECRET'),
  redirectUri: origin + '/callback', postLogoutRedirectUri: origin + '/signed-out',
};

// The SSO may still be starting: retry discovery for up to a minute.
let app;
for (let attempt = 1; ; attempt++) {
  try { app = await createContactDemoApp({ client, issuer, direct: false }); break; } catch (error) {
    if (attempt >= 30) throw error;
    console.log(`[site]   waiting for the SSO at ${issuer} (${attempt})`);
    await new Promise((r) => setTimeout(r, 2000));
  }
}
const server = await listen(app, Number(new URL(origin).port || 80));
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close());
console.log(`[site]   demo site at ${origin}, signing in through ${issuer}`);
