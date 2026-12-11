import { loadConfig } from './config.js';
import { startProvider } from './runtime.js';

const config = await loadConfig();
const port = Number(process.env.PORT ?? (new URL(config.issuer).port || (config.local ? 80 : 3000)));
const server = await startProvider(config, port, process.env.DATABASE_URL);
console.log('Vouch OIDC provider is listening on loopback');
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => server.close());
}
