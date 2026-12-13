// P6: private receipt status API for Vouch's relay (P6-T01 index "Relay to SSO", 01-sso.md B).
// Runs on its own port (VOUCH_INTERNAL_PORT, container 3100) on the private vouch-internal network, never published.
// No Host check (the relay calls it as sso:3100); a bearer token instead, because the SSO container also sits on the
// site's network.
import { readFileSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import express from 'express';

const maskHex = (h) => (typeof h === 'string' && h.length > 8 ? `${h.slice(0, 4)}…${h.slice(-4)}` : '***');

// VOUCH_INTERNAL_TOKEN (value, local runs) or VOUCH_INTERNAL_TOKEN_FILE (Compose secret). Undefined: not configured.
export function internalTokenFromEnv(env = process.env) {
  const raw = env.VOUCH_INTERNAL_TOKEN ?? (env.VOUCH_INTERNAL_TOKEN_FILE ? readFileSync(env.VOUCH_INTERNAL_TOKEN_FILE, 'utf8') : undefined);
  if (raw === undefined) return undefined;
  const token = raw.trim();
  if (!/^[0-9a-fA-F]{64,}$/.test(token)) throw new Error('The internal token must be at least 64 hex characters');
  return token;
}

export function createInternalApp({ pool, token, log = console.log }) {
  if (typeof token !== 'string' || !/^[0-9a-fA-F]{64,}$/.test(token)) throw new Error('The internal token must be at least 64 hex characters');
  const expected = Buffer.from(token);
  const authorized = (header) => {
    const m = /^Bearer (\S+)$/.exec(header ?? '');
    if (!m) return false;
    const got = Buffer.from(m[1]);
    return got.length === expected.length && timingSafeEqual(got, expected);
  };

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => (authorized(req.get('authorization')) ? next() : res.sendStatus(401)));
  app.post('/internal/v1/receipts/status', express.json({ limit: '1kb' }), async (req, res) => {
    const receipt = req.body?.expectedReceipt;
    if (typeof receipt !== 'string' || !/^[a-f0-9]{64}$/.test(receipt)) return res.sendStatus(400);
    const { rows: [row] } = await pool.query(
      `SELECT channel, issuer_id, nonce, deadline, grant_id, deadline > extract(epoch from now()) AS live
       FROM vouch_contact_requests WHERE receipt = $1`, [receipt],
    );
    const status = !row ? 'unknown' : row.grant_id ? 'completed' : row.live ? 'pending' : 'expired';
    log(`[sso]    receipt status ${maskHex(receipt)} -> ${status}`);
    if (status !== 'pending') return res.json({ status });
    res.json({ status, channel: row.channel, deadline: Number(row.deadline), nonce: row.nonce,
      ...(row.issuer_id === 'domain-policy' && { issuerId: row.issuer_id }) });
  });
  app.use((_req, res) => res.sendStatus(404));
  app.use((_err, _req, res, _next) => res.sendStatus(500));
  return app;
}
