import { opaque } from './http.js';
import { createIdentityProvider } from './identity-provider.js';
import { createReferenceApp } from './reference-app.js';

// Local entry point. Both servers run in one process on separate loopback
// origins. Different hostnames keep browser cookies scoped to each server.
const issuer = 'http://localhost:3000';
const appOrigin = 'http://127.0.0.1:3001';
const registration = {
  issuer,
  clientId: 'reference-app',
  clientSecret: opaque(),
  redirect: appOrigin + '/callback',
};

async function listen(site, port) {
  await new Promise((resolve, reject) => {
    const server = site.listen(port, '127.0.0.1', resolve);
    server.once('error', reject);
  });
}

await listen(createIdentityProvider(registration), 3000);
await listen(await createReferenceApp({ ...registration, appOrigin }), 3001);
console.log('Open the reference app at ' + appOrigin);
