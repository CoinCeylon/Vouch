import { listen } from './config.js';
import { createIdentityProvider } from './identity-provider.js';
import { openDatabase, startCleanup } from './postgres.js';

export async function startProvider(config, port, connectionString) {
  const pool = await openDatabase(connectionString);
  try {
    const server = await listen(createIdentityProvider({ ...config, pool }), port);
    const cleanup = startCleanup(pool);
    server.once('close', () => {
      clearInterval(cleanup);
      void pool.end();
    });
    return server;
  } catch (error) {
    await pool.end();
    throw error;
  }
}
