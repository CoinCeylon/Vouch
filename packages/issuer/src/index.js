import { createHmac, randomBytes, randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import express from 'express';
import pg from 'pg';

export async function openIssuerDatabase(connectionString) {
  if (!connectionString) throw new Error('ISSUER_DATABASE_URL is required');
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 5_000 });
  pool.on('error', () => console.error('Issuer database idle connection failed'));
  try {
    await pool.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
    return pool;
  } catch (error) {
    await pool.end();
    throw error;
  }
}

const otpSeconds = 300;

function normalize(channel, destination) {
  if (typeof destination !== 'string') return undefined;
  const value = destination.trim();
  if (channel === 'email' && value.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) return value.toLowerCase();
  if (channel === 'sms' && /^\+[1-9][0-9]{7,14}$/.test(value)) return value;
  return undefined;
}

export function createIssuer({ pool, origin, walletOrigin, otpSecret, deliver, signCredential }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  const mac = (...parts) => createHmac('sha256', otpSecret).update(JSON.stringify(parts)).digest('hex');

  app.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.vary('Origin');
    if (req.get('host') !== new URL(origin).host) return res.sendStatus(400);
    const browser = req.get('Origin');
    if (browser !== undefined && browser !== walletOrigin) return res.sendStatus(403);
    if (browser === walletOrigin) res.set('Access-Control-Allow-Origin', walletOrigin);
    next();
  });
  app.options(['/v1/challenges', '/v1/challenges/:id/verify'], (_req, res) => res.set({
    'Access-Control-Allow-Methods': 'POST',
    'Access-Control-Allow-Headers': 'Content-Type',
  }).sendStatus(204));
  app.use(express.json({ limit: '2kb' }));

  app.post('/v1/challenges', async (req, res) => {
    const { channel, holderCommitment } = req.body ?? {};
    const destination = normalize(channel, req.body?.destination);
    if (!destination || typeof holderCommitment !== 'string' || !/^[a-f0-9]{64}$/.test(holderCommitment)) {
      return res.sendStatus(400);
    }
    const id = randomBytes(32).toString('base64url');
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const destinationDigest = mac('destination', channel, destination);
    const ipDigest = mac('ip', req.ip);
    const db = await pool.connect();
    let expiresAt;
    try {
      await db.query('BEGIN');
      for (const key of [destinationDigest, ipDigest].sort()) {
        await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [key]);
      }
      const { rows: [counts] } = await db.query(
        `SELECT count(*) FILTER (WHERE destination_digest = $1)::int AS destination,
                count(*) FILTER (WHERE ip_digest = $2)::int AS ip
         FROM issuer_deliveries WHERE sent_at > now() - interval '15 minutes'
           AND (destination_digest = $1 OR ip_digest = $2)`, [destinationDigest, ipDigest],
      );
      if (counts.destination >= 5 || counts.ip >= 30) {
        await db.query('ROLLBACK');
        return res.sendStatus(429);
      }
      const { rows: [challenge] } = await db.query(
        `INSERT INTO issuer_challenges (id, channel, commitment, code_digest, expires_at)
         VALUES ($1, $2, $3, $4, now() + $5 * interval '1 second') RETURNING expires_at`,
        [id, channel, holderCommitment, mac('otp', id, code), otpSeconds],
      );
      expiresAt = Math.floor(challenge.expires_at.getTime() / 1000);
      await db.query('INSERT INTO issuer_deliveries (destination_digest, ip_digest) VALUES ($1, $2)', [destinationDigest, ipDigest]);
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally {
      db.release();
    }
    try {
      await deliver({ id, channel, destination, code, expiresAt });
    } catch {
      await pool.query('DELETE FROM issuer_challenges WHERE id = $1', [id]);
      return res.sendStatus(503);
    }
    res.status(201).json({ id, expiresAt });
  });

  app.post('/v1/challenges/:id/verify', async (req, res) => {
    const { id } = req.params;
    const { code } = req.body ?? {};
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return res.sendStatus(400);
    const { rows: [record] } = await pool.query(
      `UPDATE issuer_challenges SET attempts = attempts + 1,
         consumed_at = CASE WHEN code_digest = $2 THEN now() ELSE NULL END
       WHERE id = $1 AND expires_at > now() AND consumed_at IS NULL AND attempts < 5
       RETURNING channel, commitment, consumed_at IS NOT NULL AS verified`,
      [id, mac('otp', id, code)],
    );
    if (!record?.verified) return res.sendStatus(400);
    const credential = await signCredential({ channel: record.channel,
      holderCommitment: record.commitment, expiresAt: Math.floor(Date.now() / 1000) + 600 });
    res.json(credential);
  });

  app.use((_error, _req, res, _next) => res.sendStatus(_error.status === 400 ? 400 : 503));
  return app;
}

export function startIssuerCleanup(pool) {
  return setInterval(async () => {
    try {
      await pool.query("DELETE FROM issuer_challenges WHERE expires_at <= now()");
      await pool.query("DELETE FROM issuer_deliveries WHERE sent_at <= now() - interval '15 minutes'");
    } catch {
      console.error('Issuer expiry cleanup failed');
    }
  }, 60_000).unref();
}
