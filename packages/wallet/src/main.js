// Wallet UI: a small state machine over flow.js. The walletSecret and credential live in this tab's memory only and
// are dropped on success, expiry or a terminal error. The Blockfrost id is read at the prove step and never stored.
import './polyfill.js';
import { config } from './config.js';
import {
  WalletError, assertTimeToClaim, checkCredential, fetchHandoff, newRequestSecrets, parseHandoffFragment,
  registerReceipt, requestCode, secondsLeft, verifyCode,
} from './flow.js';

const $ = (id) => document.getElementById(id);
const SCREENS = ['s-request', 's-code', 's-prove', 's-working', 's-done', 's-error'];
const show = (id) => SCREENS.forEach((s) => { $(s).hidden = s !== id; });
const status = (t) => { $('status').textContent = t; };

let req = null;      // { link, handoff, secrets, challengeId, credential, receiptRegistered }
let timer = null;

function forget() { if (req) { req.secrets = null; req.credential = null; } }
function fail(e, { retry } = {}) {
  const we = e instanceof WalletError ? e : new WalletError('claim_failed', String(e?.message ?? e));
  console.error('[vouch-wallet]', we.code, we.detail ?? '', e);
  $('err-msg').textContent = we.message;
  $('err-detail').textContent = we.detail !== undefined ? `Details: ${we.code} (${we.detail})` : `Details: ${we.code}`;
  $('retry').hidden = !retry;
  $('retry').onclick = retry ?? null;
  if (!retry) { forget(); clearInterval(timer); }
  show('s-error');
  status('Stopped.');
}
const busy = async (btn, fn) => { btn.disabled = true; try { await fn(); } finally { btn.disabled = false; } };

function tick() {
  const left = secondsLeft(req.handoff);
  $('countdown').textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'expired';
  if (left <= 0 && $('s-done').hidden && $('s-working').hidden) fail(new WalletError('expired'));
}

async function start() {
  $('testkeys').hidden = !config.usingTestKeys;
  if (!location.hash) { status('Open this wallet from a site that uses Vouch.'); return; }
  try {
    const link = parseHandoffFragment(location.hash, config.ssoAllowlist);
    history.replaceState(null, '', location.pathname); // drop the token from the address bar
    status('Reading the sign-in request…');
    const handoff = await fetchHandoff(link);
    req = { link, handoff, secrets: newRequestSecrets(handoff) };
    $('req-title').textContent = `${new URL(handoff.ssoOrigin).host} asks you to prove you control an ${handoff.channel === 'email' ? 'email address' : 'phone number'}.`;
    timer = setInterval(tick, 1000); tick();
    status('Step 1 of 3: verify your email.');
    show('s-request');
  } catch (e) { fail(e); }
}

async function sendCode() {
  try {
    req.challengeId = await requestCode(config.issuerOrigin, req.handoff.channel, $('dest').value.trim(), req.secrets.holderCommitment);
    status('Step 1 of 3: enter the code.');
    show('s-code'); $('code').focus();
  } catch (e) {
    if (['bad_destination', 'network', 'issuer_error', 'rate_limited'].includes(e.code)) fail(e, { retry: () => show('s-request') });
    else fail(e);
  }
}

async function verify() {
  try {
    const cred = await verifyCode(config.issuerOrigin, req.challengeId, $('code').value);
    req.credential = checkCredential(cred, { handoff: req.handoff, holderCommitment: req.secrets.holderCommitment, pinnedKeys: config.pinnedKeys });
    $('dest').value = ''; $('code').value = '';
    status('Step 2 of 3: make the proof.');
    show('s-prove');
  } catch (e) {
    // The code screen has a 'New code' button, so retrying the code entry covers both wrong and expired codes.
    if (['code_rejected', 'network', 'issuer_error'].includes(e.code)) { fail(e, { retry: () => { $('code').value = ''; show('s-code'); } }); return; }
    fail(e);
  }
}

async function prove() {
  const bf = $('bf').value.trim();
  const working = (t, d = '') => { $('work-title').textContent = t; $('work-detail').textContent = d; show('s-working'); };
  try {
    assertTimeToClaim(req.handoff);
    working('Connecting to Lace…', 'Approve the connection in Lace if asked.');
    const chain = await import('./chain.js'); // loaded late: the Midnight.js bundle is large
    const ctx = await chain.connectLace(bf);
    if (!req.receiptRegistered) {
      assertTimeToClaim(req.handoff);
      working('Registering this request with the site…');
      await registerReceipt(req.link, req.secrets.expectedReceipt); // consumes the token (SHARED.md §3a)
      req.receiptRegistered = true;
    }
    working('Making the proof on this computer…', 'This takes about 30 seconds. Then approve the transaction in Lace.');
    const t0 = Date.now();
    const out = await chain.submitClaim(ctx, {
      contractAddress: config.contractAddress, credential: req.credential, walletSecret: req.secrets.walletSecret, handoff: req.handoff,
    }, (phase) => { if (phase === 'proving') working('Making the proof and submitting…', 'Approve the transaction in Lace when it asks.'); });
    $('bf').value = '';
    forget(); clearInterval(timer);
    $('done-detail').textContent = `Transaction ${out.txId ?? '(id not reported)'}${out.blockHeight ? `, block ${out.blockHeight}` : ''}, ${((Date.now() - t0) / 1000).toFixed(1)} s.`;
    status('Step 3 of 3: done.');
    show('s-done');
  } catch (e) {
    // Lace/network problems can be retried while time remains; the receipt stays registered and is reused.
    const retryable = ['lace_missing', 'lace_network', 'no_dust', 'network', 'claim_failed'].includes(e?.code);
    fail(e, retryable && secondsLeft(req.handoff) > 0 ? { retry: () => show('s-prove') } : undefined);
  }
}

$('send').onclick = () => busy($('send'), sendCode);
$('verify').onclick = () => busy($('verify'), verify);
$('resend').onclick = () => show('s-request');
$('prove').onclick = () => busy($('prove'), prove);
window.addEventListener('hashchange', () => location.reload()); // a new handoff link always starts fresh
start();
