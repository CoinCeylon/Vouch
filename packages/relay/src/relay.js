// P6: the relay's core (02-relay.md B to E): guards, duplicate rule, time rule, queue, rate limits, health.
// No HTTP and no Midnight.js here: `chain` and `sso` are injected, so every rule is unit tested with fakes.
//
//   chain.health()                      -> { synced, dustOk, proverOk, indexerOk }
//   chain.findReceipt({ expectedReceipt, channel })            -> boolean (already on chain?)
//   chain.claim({ handoff, credential, walletSecret }, onPhase) -> { txId, blockHeight }; onPhase('submitting')
//   chain.settle()                      -> resolves when the wallet has seen its own last spend (before the next job)
//   sso.status(expectedReceipt)         -> { status, channel?, deadline?, nonce? }; throws if the SSO is unreachable
import { randomUUID } from 'node:crypto';
import {
  ClaimCheckError, MIN_SECONDS_TO_CLAIM, assertTimeToClaim, checkCredential, holderCommitmentOf, isHex32, receiptOf,
  validateCredential,
} from '@vouch/credential';
import { RelayError, mapClaimError } from './errors.js';

const KEEP_FINISHED_MS = 10 * 60_000;
const mask = (h) => `${h.slice(0, 4)}…${h.slice(-4)}`;

export function createRelay({
  chain, sso, pinnedKeys, domainIssuer, now = () => Date.now(), log = console.log,
  claimSeconds = 60, perIp = { max: 10, windowMs: 15 * 60_000 }, global = { max: 30, windowMs: 60 * 60_000 },
  settleTimeoutMs = 60_000,
}) {
  const jobs = new Map();        // claimId -> job
  const byReceipt = new Map();   // expectedReceipt -> claimId
  const queue = [];              // claimIds waiting
  let running = null;            // job being worked on
  let settling = false;          // waiting for the wallet to see the last spend
  const accepted = [];           // { at, ip } for rate limits
  const nowSec = () => Math.floor(now() / 1000);

  function status() {
    const h = chain.health();
    if (!h.synced || settling) return 'syncing';
    if (!h.proverOk || !h.indexerOk) return 'unavailable';
    if (!h.dustOk) return 'low_dust';
    return 'ready';
  }
  const health = () => ({ status: status(), queue: queue.length + (running ? 1 : 0) });

  function rateLimited(ip) {
    const t = now();
    while (accepted.length && t - accepted[0].at > Math.max(perIp.windowMs, global.windowMs)) accepted.shift();
    const inGlobal = accepted.filter((a) => t - a.at < global.windowMs);
    if (inGlobal.length >= global.max) return Math.ceil((global.windowMs - (t - inGlobal[0].at)) / 1000);
    const mine = accepted.filter((a) => a.ip === ip && t - a.at < perIp.windowMs);
    if (mine.length >= perIp.max) return Math.ceil((perIp.windowMs - (t - mine[0].at)) / 1000);
    return 0;
  }

  // Seconds to wait before a new job would start: what is left of the running job plus the queued ones.
  function waitSeconds() {
    const left = running ? Math.max(0, claimSeconds - (now() - running.startedAt) / 1000) : 0;
    return Math.ceil(left + queue.length * claimSeconds);
  }

  function shapeOk(b) {
    const h = b?.handoff;
    if (!h || !['email', 'sms'].includes(h.channel) || !Number.isSafeInteger(h.deadline) || !isHex32(h.nonce)) return false;
    if (!isHex32(b.expectedReceipt) || !isHex32(b.walletSecret)) return false;
    try { validateCredential(b.credential); } catch { return false; }
    return true;
  }

  // POST /v1/claims. Returns { status, body } for the HTTP layer. Guards in the order of 02-relay.md C.
  async function submit(body, ip) {
    const s = status();
    if (s !== 'ready') return { status: 503, body: { error: 'not_ready', status: s } };
    const retryAfter = rateLimited(ip);
    if (retryAfter) return { status: 429, body: { error: 'rate_limited', retryAfter } };
    if (!shapeOk(body)) return { status: 400, body: { error: 'bad_request' } };
    const { handoff, expectedReceipt, walletSecret } = body;
    if (receiptOf(walletSecret, handoff.nonce) !== expectedReceipt) return { status: 403, body: { error: 'receipt_not_live' } };

    // From here the caller is proven to know the secret, so returning an existing claim id is safe.
    const existing = jobs.get(byReceipt.get(expectedReceipt));
    if (existing && existing.state !== 'failed') return { status: 409, body: { error: 'duplicate', claimId: existing.id } };

    let live;
    try { live = await sso.status(expectedReceipt); } catch { return { status: 503, body: { error: 'not_ready', status: 'sso_unreachable' } }; }
    if (live?.status !== 'pending' || live.channel !== handoff.channel || live.deadline !== handoff.deadline || live.nonce !== handoff.nonce) {
      return { status: 403, body: { error: 'receipt_not_live' } };
    }
    const isDomain = live.issuerId === 'domain-policy';
    if (isDomain ? !domainIssuer || live.channel !== 'email' : live.issuerId !== undefined && live.issuerId !== 'contact-otp') {
      return { status: 403, body: { error: 'receipt_not_live' } };
    }
    const targetKeys = isDomain ? { email: domainIssuer.issuerPublicKey } : pinnedKeys;
    const contractAddress = isDomain ? domainIssuer.contractAddress : undefined;
    const credential = validateCredential(body.credential);
    try {
      checkCredential(credential, { handoff, holderCommitment: holderCommitmentOf(walletSecret), pinnedKeys: targetKeys });
    } catch (e) {
      if (e instanceof ClaimCheckError) return { status: 422, body: { error: 'credential_invalid' } };
      throw e;
    }
    try { assertTimeToClaim(handoff, nowSec, waitSeconds()); } catch (e) {
      if (e instanceof ClaimCheckError) return { status: 410, body: { error: 'too_late' } };
      throw e;
    }

    const job = { id: randomUUID(), state: 'queued', expectedReceipt, channel: handoff.channel,
      input: { ...(contractAddress && { contractAddress }), handoff: { channel: handoff.channel, deadline: handoff.deadline, nonce: handoff.nonce }, credential, walletSecret } };
    jobs.set(job.id, job);
    byReceipt.set(expectedReceipt, job.id);
    queue.push(job.id);
    accepted.push({ at: now(), ip });
    const position = queue.length; // 1 = the next job to run
    log(`[relay]  claim ${mask(job.id.replaceAll('-', ''))} queued (position ${queue.length})`);
    void pump();
    return { status: 202, body: { claimId: job.id, position } };
  }

  // GET /v1/claims/:id
  function get(id) {
    const job = jobs.get(id);
    if (!job) return { status: 404, body: { error: 'unknown' } };
    if (job.state === 'queued') return { status: 200, body: { state: 'queued', position: queue.indexOf(id) + 1 } };
    if (job.state === 'finalized') return { status: 200, body: { state: 'finalized', txId: job.txId, blockHeight: job.blockHeight } };
    if (job.state === 'failed') return { status: 200, body: { state: 'failed', code: job.code } };
    return { status: 200, body: { state: job.state } };
  }

  function finish(job, fields) {
    Object.assign(job, fields);
    job.input = null; // drop the wallet secret and the credential
    job.finishedAt = now();
    const short = mask(job.id.replaceAll('-', ''));
    log(job.state === 'finalized'
      ? `[relay]  claim ${short} finalized${job.blockHeight ? ` at block ${job.blockHeight}` : ''}`
      : `[relay]  claim ${short} failed (${job.code})`);
  }

  async function runJob(job) {
    const { input } = job;
    job.startedAt = now();
    try {
      assertTimeToClaim(input.handoff, nowSec);
    } catch {
      return finish(job, { state: 'failed', code: 'too_late' });
    }
    const receiptQuery = { expectedReceipt: job.expectedReceipt, channel: job.channel,
      ...(input.contractAddress && { contractAddress: input.contractAddress }) };
    try {
      // Already on chain (a retry after a restart, or a claim that landed despite an error)? Spend nothing.
      if (await chain.findReceipt(receiptQuery)) {
        return finish(job, { state: 'finalized' });
      }
    } catch { /* indexer hiccup: go on and let the claim decide */ }
    job.state = 'proving';
    try {
      const out = await chain.claim(input, (phase) => { if (phase === 'submitting') job.state = 'submitting'; });
      return finish(job, { state: 'finalized', txId: out?.txId, blockHeight: out?.blockHeight, spent: true });
    } catch (e) {
      const code = mapClaimError(e);
      if (['already_claimed', 'network', 'claim_failed'].includes(code)) {
        try {
          if (await chain.findReceipt(receiptQuery)) return finish(job, { state: 'finalized', spent: true });
        } catch { /* fall through to the error */ }
      }
      return finish(job, { state: 'failed', code, spent: code !== 'too_late' });
    }
  }

  let pumping = false;
  async function pump() {
    if (pumping) return;
    pumping = true;
    try {
      while (queue.length) {
        const job = jobs.get(queue.shift());
        if (!job) continue;
        running = job;
        try { await runJob(job); } finally { running = null; }
        if (job.spent) {
          // Wait until the wallet has seen this spend, so the next claim does not reuse the same DUST.
          settling = true;
          try { await Promise.race([chain.settle(), new Promise((r) => setTimeout(r, settleTimeoutMs).unref?.())]); }
          catch { /* health stays syncing until chain.health says synced */ }
          finally { settling = false; }
        }
        sweep();
      }
    } finally { pumping = false; }
  }

  function sweep() {
    const t = now();
    for (const [id, job] of jobs) {
      if (job.finishedAt && t - job.finishedAt > KEEP_FINISHED_MS) {
        jobs.delete(id);
        if (byReceipt.get(job.expectedReceipt) === id) byReceipt.delete(job.expectedReceipt);
      }
    }
  }
  const sweeper = setInterval(sweep, 60_000);
  sweeper.unref?.();

  return { submit, get, health, idle: async () => { while (pumping) await new Promise((r) => setTimeout(r, 5)); }, close: () => clearInterval(sweeper), _jobs: jobs };
}

export { MIN_SECONDS_TO_CLAIM, RelayError };
