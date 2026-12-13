import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { errors } from 'oidc-provider';

// P6: a database setting is either a connection string (local runs) or pg options with the password read from a
// Compose secret file, so no password sits in an environment value (05-stack.md).
export async function databaseFromEnv(env = process.env, { urlVar = 'DATABASE_URL', passwordFileVar = 'SSO_DB_PASSWORD_FILE' } = {}) {
  if (env[urlVar]) return env[urlVar];
  const file = env[passwordFileVar];
  if (!env.PGHOST || !file) return undefined;
  return {
    host: env.PGHOST, port: Number(env.PGPORT ?? 5432), user: env.PGUSER, database: env.PGDATABASE,
    password: (await readFile(file, 'utf8')).trim(),
  };
}

export async function openDatabase(connection) {
  if (!connection) throw new Error('DATABASE_URL is required');
  const options = typeof connection === 'string' ? { connectionString: connection } : connection;
  const pool = new pg.Pool({ ...options, connectionTimeoutMillis: 5_000 });
  pool.on('error', () => console.error('PostgreSQL idle connection failed'));
  try {
    const connection = await pool.connect();
    try {
      await connection.query('BEGIN');
      await connection.query('SELECT pg_advisory_xact_lock(1903456001)');
      for (const file of ['001-initial.sql', '002-contact.sql', '003-contact-issuer.sql']) {
        await connection.query(await readFile(new URL('../migrations/' + file, import.meta.url), 'utf8'));
      }
      await connection.query('COMMIT');
    } catch (error) {
      await connection.query('ROLLBACK');
      throw error;
    } finally {
      connection.release();
    }
    return pool;
  } catch (error) {
    await pool.end();
    throw error;
  }
}

const grantModels = ['AccessToken', 'AuthorizationCode', 'RefreshToken', 'DeviceCode',
  'BackchannelAuthenticationRequest', 'PreAuthorizedCode'];

export function createAdapter(pool) {
  return (model) => ({
    async upsert(id, payload, expiresIn) {
      await pool.query(
        `INSERT INTO vouch_oidc (model, id, payload, expires_at)
         VALUES ($1, $2, $3, now() + $4::double precision * interval '1 second')
         ON CONFLICT (model, id) DO UPDATE
         SET payload = excluded.payload, expires_at = excluded.expires_at`,
        [model, id, payload, expiresIn ?? null],
      );
    },
    async find(id) {
      const { rows } = await pool.query(
        `SELECT payload, consumed_at FROM vouch_oidc WHERE model = $1 AND id = $2
         AND (expires_at IS NULL OR expires_at > now())`, [model, id],
      );
      const row = rows[0];
      if (!row) return undefined;
      return row.consumed_at === null ? row.payload : { ...row.payload, consumed: Number(row.consumed_at) };
    },
    async findByUid(uid) {
      const { rows } = await pool.query(
        "SELECT payload FROM vouch_oidc WHERE model = $1 AND payload->>'uid' = $2 AND expires_at > now()",
        [model, uid],
      );
      return rows[0]?.payload;
    },
    async findByUserCode(userCode) {
      const { rows } = await pool.query(
        "SELECT id FROM vouch_oidc WHERE model = $1 AND payload->>'userCode' = $2 AND expires_at > now()",
        [model, userCode],
      );
      return rows[0] && this.find(rows[0].id);
    },
    async consume(id) {
      const { rowCount } = await pool.query(
        `UPDATE vouch_oidc SET consumed_at = extract(epoch from now())::bigint
         WHERE model = $1 AND id = $2 AND consumed_at IS NULL AND expires_at > now()`,
        [model, id],
      );
      if (!rowCount) throw new errors.InvalidGrant('Grant is expired or already consumed');
    },
    async destroy(id) {
      await pool.query('DELETE FROM vouch_oidc WHERE model = $1 AND id = $2', [model, id]);
    },
    async revokeByGrantId(grantId) {
      await pool.query("DELETE FROM vouch_oidc WHERE model = ANY($1) AND payload->>'grantId' = $2", [grantModels, grantId]);
    },
  });
}

export function startCleanup(pool) {
  const timer = setInterval(async () => {
    try {
      await pool.query('DELETE FROM vouch_ceremonies WHERE expires_at <= now()');
      await pool.query('DELETE FROM vouch_oidc WHERE expires_at <= now()');
      await pool.query(`DELETE FROM vouch_contact_requests
        WHERE deadline < extract(epoch from now()) - 3600`);
    } catch {
      console.error('SSO expiry cleanup failed');
    }
  }, 60_000);
  timer.unref();
  return timer;
}
