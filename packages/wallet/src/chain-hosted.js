// P6 hosted mode: Vouch's relay proves, pays and submits the claim (P6-T01 index "Wallet to relay", 03-wallet.md A).
// No DOM and no Midnight.js here, so it runs in Node tests; fetch and sleep are injected. The wallet secret and the
// credential go to the relay once, in the POST body, and are never stored here.
import { WalletError } from './flow.js';

const TIMEOUT_MS = 15_000;
const POLL_MS = 2_000;

// Relay answers before a job exists -> wallet message keys (02-relay.md B).
const POST_ERRORS = {
  bad_request: 'bad_credential', receipt_not_live: 'receipt_rejected', credential_invalid: 'bad_credential',
  too_late: 'too_late', rate_limited: 'relay_rate_limited', not_ready: 'relay_not_ready',
};
// Relay job codes -> wallet message keys.
const JOB_CODES = {
  too_late: 'too_late', claim_deadline: 'claim_deadline', already_claimed: 'already_used', claim_rejected: 'claim_rejected',
  no_dust: 'relay_no_dust', network: 'network', claim_failed: 'claim_failed',
};

async function call(f, url, init = {}) {
  try { return await f(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }); } catch (e) {
    throw new WalletError('network', e?.name === 'TimeoutError' ? `relay did not answer within ${TIMEOUT_MS / 1000} s` : String(e?.message ?? e));
  }
}

// GET /health -> 'ready' | 'syncing' | 'low_dust' | 'unavailable'. Any failure to reach the relay is 'unavailable'.
export async function relayHealth(relayOrigin, { fetch: f = fetch } = {}) {
  try {
    const res = await call(f, `${relayOrigin}/health`);
    const b = await res.json().catch(() => null);
    return { status: typeof b?.status === 'string' ? b.status : 'unavailable', queue: Number(b?.queue ?? 0) };
  } catch { return { status: 'unavailable', queue: 0 }; }
}

async function post(f, relayOrigin, body) {
  const res = await call(f, `${relayOrigin}/v1/claims`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const b = await res.json().catch(() => ({}));
  if ((res.status === 202 || res.status === 409) && typeof b.claimId === 'string') return b; // 409: keep polling the existing job
  const key = POST_ERRORS[b.error] ?? (res.status === 429 ? 'relay_rate_limited' : res.status >= 500 ? 'relay_not_ready' : 'claim_failed');
  throw new WalletError(key, `relay ${res.status} ${b.error ?? ''}`.trim());
}

// Post the claim, then poll until it is finalized or failed. onPhase('queued', {position}) | ('proving') | ('submitting').
// A 404 while polling means the relay restarted and lost the job: post the same inputs once more (the relay checks the
// chain first, so this never pays twice).
export async function claimViaRelay({ relayOrigin }, { handoff, expectedReceipt, walletSecret, credential }, onPhase = () => {},
  { fetch: f = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), maxPolls = 600 } = {}) {
  const body = { handoff: { channel: handoff.channel, deadline: handoff.deadline, nonce: handoff.nonce }, expectedReceipt, walletSecret, credential };
  let job = await post(f, relayOrigin, body);
  let reposted = false;
  onPhase('queued', { position: job.position ?? 1 });
  for (let i = 0; i < maxPolls; i++) {
    await sleep(POLL_MS);
    const res = await call(f, `${relayOrigin}/v1/claims/${encodeURIComponent(job.claimId)}`);
    if (res.status === 404) {
      if (reposted) throw new WalletError('claim_failed', 'relay lost the claim twice');
      reposted = true;
      job = await post(f, relayOrigin, body);
      continue;
    }
    if (res.status !== 200) throw new WalletError('network', `relay ${res.status}`);
    const s = await res.json().catch(() => ({}));
    if (s.state === 'queued') onPhase('queued', { position: s.position });
    else if (s.state === 'proving' || s.state === 'submitting') onPhase(s.state);
    else if (s.state === 'finalized') return { txId: s.txId, blockHeight: s.blockHeight };
    else if (s.state === 'failed') throw new WalletError(JOB_CODES[s.code] ?? 'claim_failed', `relay ${s.code}`);
  }
  throw new WalletError('network', 'relay did not finish in time');
}
