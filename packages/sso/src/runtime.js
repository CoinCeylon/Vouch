import { listen } from './config.js';
import { createIdentityProvider } from './identity-provider.js';
import { createInternalApp } from './internal.js';
import { openDatabase, startCleanup } from './postgres.js';

// P6: `internal` ({ port, token }) also starts the private receipt status listener for the relay (internal.js).
// `connection` is a connection string or pg options (postgres.js databaseFromEnv).
export async function startProvider(config, port, connection, { internal } = {}) {
  const pool = await openDatabase(connection);
  const servers = [];
  try {
    const server = await listen(createIdentityProvider({ ...config, pool }), port);
    servers.push(server);
    if (internal) servers.push(await listen(createInternalApp({ pool, token: internal.token }), internal.port));
    const cleanup = startCleanup(pool);
    server.once('close', () => {
      clearInterval(cleanup);
      for (const other of servers.slice(1)) other.close();
      void pool.end();
    });
    return server;
  } catch (error) {
    for (const s of servers) s.close();
    await pool.end();
    throw error;
  }
}
