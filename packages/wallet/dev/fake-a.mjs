// DEV ONLY: a stand-in for Engineer A's SSO handoff (SHARED.md §3a) and issuer (§3b "Issuer side"), so the wallet can
// be built and tested before A's fake handoff (packages/sso/fixtures/fake-handoff/) lands. Not A's code; replace with
// A's fixture or the real services at P3. Signs with the THROWAWAY TEST-ONLY email key from @vouch/credential fixtures.
//
// Handoff (§3a):  GET  /v1/handoff/:token            200 HandoffRequest | 404 | 410
//                 POST /v1/handoff/:token/receipt    204 | 400 | 404 | 409 | 410     (403 if Origin is not the wallet)
// Issuer:         POST /v1/challenges                {channel, destination, holderCommitment} -> 201 {id, expiresAt} | 400
//                 POST /v1/challenges/:id/verify     {code} -> 200 CredentialV1 | 400 (wrong/expired/used/out of tries)
//                 Same shapes as A's issuer (packages/issuer/src/index.js on a/contact-verification, 4f34c30; #31).
// Dev helpers:    GET  /dev/start?channel=email&ttl=300   -> 302 to the wallet with a fresh handoff
//                 GET  /dev/inbox                         -> codes "sent" (the fake inbox)
//                 GET  /dev/state                         -> handoffs and registered receipts
import { createServer } from 'node:http';
import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { decodeCredential, issuerKeyFromDecimal, signCredential } from '@vouch/credential';

const require = createRequire(import.meta.url);
const KEYS = JSON.parse(readFileSync(require.resolve('@vouch/credential/fixtures/test-issuer-keys.json'), 'utf8'));
const HEX32 = /^[0-9a-f]{64}$/;
const CODE_TTL = 300, CODE_ATTEMPTS = 5, CRED_TTL = 600; // from docs/plan and open question #12

export function createFakeA({ walletOrigin, now = () => Math.floor(Date.now() / 1000), log = console.log } = {}) {
  const handoffs = new Map();   // token -> { request, used, receipt }
  const challenges = new Map(); // id -> { destination, holderCommitment, code, expires, attempts, used }
  const inbox = [];
  const sk = { email: issuerKeyFromDecimal(KEYS.email.secretKey_TEST_ONLY), sms: issuerKeyFromDecimal(KEYS.sms.secretKey_TEST_ONLY) };
  let origin = ''; // this server's own origin, set on listen

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    res.end(body === undefined ? '' : JSON.stringify(body));
  };
  const body = async (req) => {
    let s = '';
    for await (const c of req) { s += c; if (s.length > 10_000) throw new Error('too large'); }
    try { return JSON.parse(s); } catch { return undefined; }
  };
  const live = (h) => !h.used && now() < h.request.deadline;

  function newHandoff(channel = 'email', ttl = 300) {
    const token = randomBytes(24).toString('base64url');
    const request = { version: 1, handoffToken: token, channel, nonce: randomBytes(32).toString('hex'), deadline: now() + ttl, ssoOrigin: origin };
    handoffs.set(token, { request, used: false, receipt: null });
    return { token, url: `${walletOrigin}/handoff#token=${token}&sso=${encodeURIComponent(origin)}` };
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname.split('/').filter(Boolean);
    const reqOrigin = req.headers.origin;
    const cors = reqOrigin === walletOrigin
      ? { 'Access-Control-Allow-Origin': walletOrigin, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' }
      : {};
    if (p[0] === 'dev') {
      if (p[1] === 'start') {
        const { url: to } = newHandoff(url.searchParams.get('channel') ?? 'email', Number(url.searchParams.get('ttl') ?? 300));
        res.writeHead(302, { Location: to }); return res.end();
      }
      if (p[1] === 'inbox') return send(res, 200, inbox.slice(-20), cors);
      if (p[1] === 'state') return send(res, 200, [...handoffs.values()].map((h) => ({ ...h.request, used: h.used, receipt: h.receipt })), cors);
      return send(res, 404, { error: 'not_found' });
    }
    // §3a: a browser Origin (including preflight) that is not the wallet origin gets 403.
    if (reqOrigin !== undefined && reqOrigin !== walletOrigin) return send(res, 403, { error: 'origin_not_allowed' });
    if (req.method === 'OPTIONS') return send(res, 204, undefined, cors);

    if (p[0] === 'v1' && p[1] === 'handoff' && p[2]) {
      const h = handoffs.get(p[2]);
      if (req.method === 'GET' && p.length === 3) {
        if (!h) return send(res, 404, { error: 'unknown_token' }, cors);
        if (!live(h)) return send(res, 410, { error: 'expired_or_used' }, cors);
        return send(res, 200, h.request, cors);
      }
      if (req.method === 'POST' && p[3] === 'receipt' && p.length === 4) {
        const b = await body(req);
        if (!b || !HEX32.test(b.expectedReceipt ?? '')) return send(res, 400, { error: 'malformed' }, cors);
        if (!h) return send(res, 404, { error: 'unknown_token' }, cors);
        if (!live(h)) return send(res, 410, { error: 'expired_or_used' }, cors);
        const taken = [...handoffs.values()].some((o) => o !== h && o.receipt === b.expectedReceipt && now() < o.request.deadline);
        if (taken) return send(res, 409, { error: 'receipt_reserved' }, cors);
        h.used = true; h.receipt = b.expectedReceipt;
        log(`[fake-A] receipt registered for ${p[2].slice(0, 6)}…: ${b.expectedReceipt}`);
        return send(res, 204, undefined, cors);
      }
    }
    if (p[0] === 'v1' && p[1] === 'challenges' && req.method === 'POST') {
      const b = await body(req);
      if (p.length === 2) {
        if (!b || b.channel !== 'email' || typeof b.destination !== 'string' || !b.destination.includes('@') || !HEX32.test(b.holderCommitment ?? '')) {
          return send(res, 400, { error: 'malformed' }, cors);
        }
        const id = randomBytes(12).toString('base64url');
        const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
        challenges.set(id, { holderCommitment: b.holderCommitment, code, expires: now() + CODE_TTL, attempts: CODE_ATTEMPTS, used: false });
        inbox.push({ to: b.destination, code, at: now() });
        log(`[fake-A] code for ${b.destination}: ${code}`);
        return send(res, 201, { id, expiresAt: now() + CODE_TTL }, cors);
      }
      if (p.length === 4 && p[3] === 'verify') {
        const c = challenges.get(p[2]);
        if (!b || typeof b.code !== 'string' || !/^\d{6}$/.test(b.code)) return send(res, 400, undefined, cors);
        if (!c || c.used || c.attempts <= 0 || now() >= c.expires) return send(res, 400, undefined, cors);
        c.attempts -= 1;
        if (b.code !== c.code) return send(res, 400, undefined, cors);
        c.used = true; // consume BEFORE signing (SHARED.md §3b)
        const credential = signCredential({ channel: 'email', holderCommitment: c.holderCommitment, expiresAt: now() + CRED_TTL }, sk.email);
        decodeCredential(JSON.stringify(credential));
        return send(res, 200, credential, cors);
      }
    }
    return send(res, 404, { error: 'not_found' }, cors);
  }

  const server = createServer((req, res) => handle(req, res).catch((e) => send(res, 500, { error: String(e?.message ?? e) })));
  return {
    server, newHandoff, inbox, handoffs,
    listen(port = 0, host = 'localhost') {
      return new Promise((ok) => server.listen(port, host, () => { origin = `http://localhost:${server.address().port}`; ok(origin); }));
    },
    close: () => new Promise((ok) => server.close(ok)),
  };
}
