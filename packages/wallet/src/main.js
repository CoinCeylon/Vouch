// Wallet UI: one page with a step bar over flow.js. The walletSecret and credential live in this tab's memory only and
// are dropped on success, expiry or a terminal error. The Blockfrost id (Lace mode only) is read at the prove step and
// never stored.
// P6: two chain modes. 'hosted' (default in the p6 profile): Vouch's relay proves and pays (chain-hosted.js).
// 'lace': the P3 path, unchanged (chain.js). ?chain=lace is read at page load only; during a request the mode switches
// in place, keeping the request, because a reload would lose it (the handoff link is gone from the address bar).
import './polyfill.js';
import { config } from './config.js';
import {
  MIN_SECONDS_TO_CLAIM, RETRYABLE, WalletError, assertTimeToClaim, checkCredential, fetchHandoff, newRequestSecrets,
  parseHandoffFragment, registerReceipt, requestCode, secondsLeft, verifyCode,
} from './flow.js';
import { claimViaRelay, relayHealth } from './chain-hosted.js';

const $ = (id) => document.getElementById(id);
const SCREENS = ['s-request', 's-code', 's-prove', 's-working', 's-relay', 's-done', 's-error'];
const STEP_OF = { 's-request': 1, 's-code': 2, 's-prove': 3, 's-working': 3, 's-relay': 3, 's-done': 4 };
let step = 1;
function show(id) {
  SCREENS.forEach((s) => { $(s).hidden = s !== id; });
  if (STEP_OF[id]) step = STEP_OF[id];
  for (const li of $('steps').children) {
    const n = Number(li.dataset.step);
    li.className = id === 's-done' || n < step ? 'done' : n === step ? 'current' : '';
  }
}
const status = (t) => { $('status').textContent = t; };

let mode = new URLSearchParams(location.search).get('chain') === 'lace' ? 'lace' : config.chainMode;
let req = null;      // { link, handoff, secrets, challengeId, credential, receiptRegistered }
let timer = null;

function setMode(m) {
  mode = m;
  $('bf-box').hidden = mode !== 'lace';
  $('prove-text-lace').hidden = mode !== 'lace';
  $('prove-text-hosted').hidden = mode === 'lace';
  $('use-lace').parentElement.hidden = mode === 'lace';
  $('prove').textContent = mode === 'lace' ? 'Prove and submit with Lace' : 'Prove';
}

function forget() { if (req) { req.secrets = null; req.credential = null; } }
function fail(e, { retry } = {}) {
  const we = e instanceof WalletError ? e : new WalletError('claim_failed', String(e?.message ?? e));
  console.error('[vouch-wallet]', we.code, we.detail ?? '');
  $('err-msg').textContent = we.message;
  $('err-detail').textContent = we.detail !== undefined ? `Details: ${we.code} (${we.detail})` : `Details: ${we.code}`;
  $('retry').hidden = !retry;
  $('retry').onclick = retry ?? null;
  if (!retry) { forget(); clearInterval(timer); }
  show('s-error');
  status(''); // the error box has its own title
}
const busy = async (btn, fn) => { btn.disabled = true; try { await fn(); } finally { btn.disabled = false; } };

function tick() {
  const left = secondsLeft(req.handoff);
  $('countdown').textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'expired';
  $('clock').classList.toggle('hurry', left < 120);
  if (left <= 0 && $('s-done').hidden && $('s-working').hidden) fail(new WalletError('expired'));
  const before = !$('s-request').hidden || !$('s-code').hidden || !$('s-prove').hidden;
  $('warn').hidden = !(before && left > 0 && left < MIN_SECONDS_TO_CLAIM + 45);
  $('warn').textContent = left < MIN_SECONDS_TO_CLAIM ? 'Not enough time left to make the proof. Go back to the site and start again.'
    : 'Less than 2 minutes left. Make the proof now: it takes about a minute.';
  $('prove').disabled = left < MIN_SECONDS_TO_CLAIM;
}

async function start() {
  setMode(mode);
  $('testkeys').hidden = !config.usingTestKeys;
  if (!/^[0-9a-f]{64}$/.test(config.contractAddress ?? '')) {
    fail(new WalletError('bad_config', `no contract address for profile ${config.profile}`));
    return;
  }
  if (!location.hash) { status('Open this wallet from a site that uses Vouch.'); return; }
  try {
    const link = parseHandoffFragment(location.hash, config.ssoAllowlist);
    history.replaceState(null, '', location.pathname); // drop the token from the address bar
    status('Reading the sign-in request…');
    const handoff = await fetchHandoff(link);
    req = { link, handoff, secrets: newRequestSecrets(handoff) };
    const phone = handoff.channel === 'sms';
    $('req-title').textContent = `${new URL(handoff.ssoOrigin).host} asks you to prove you control ${phone ? 'a phone number' : 'an email address'}.`;
    $('dest-label').textContent = phone ? 'Phone number' : 'Email address';
    $('dest').type = phone ? 'tel' : 'email';
    $('dest').autocomplete = phone ? 'tel' : 'email';
    $('dest-hint').hidden = !phone;
    $('code-label').textContent = `Enter the 6-digit code we sent to your ${phone ? 'phone' : 'email'}`;
    $('clock').hidden = false;
    timer = setInterval(tick, 1000); tick();
    status('Enter where to send the code.');
    show('s-request');
  } catch (e) { fail(e); }
}

async function sendCode() {
  try {
    req.challengeId = await requestCode(config.issuerOrigin, req.handoff.channel, $('dest').value.trim(), req.secrets.holderCommitment);
    if (config.profile === 'p6') { $('inbox-link').href = config.inboxOrigin; $('inbox-line').hidden = false; }
    status('Enter the code.');
    show('s-code'); $('code').focus();
  } catch (e) {
    if (['bad_destination', 'bad_phone', 'network', 'issuer_error', 'rate_limited'].includes(e.code)) fail(e, { retry: () => show('s-request') });
    else fail(e);
  }
}

async function verify() {
  try {
    const cred = await verifyCode(config.issuerOrigin, req.challengeId, $('code').value);
    req.credential = checkCredential(cred, { handoff: req.handoff, holderCommitment: req.secrets.holderCommitment, pinnedKeys: config.pinnedKeys });
    $('dest').value = ''; $('code').value = '';
    status('Make the proof.');
    show('s-prove');
  } catch (e) {
    // The code screen has a 'New code' button, so retrying the code entry covers both wrong and expired codes.
    if (['code_rejected', 'network', 'issuer_error'].includes(e.code)) { fail(e, { retry: () => { $('code').value = ''; show('s-code'); } }); return; }
    fail(e);
  }
}

function showDone(text) {
  $('bf').value = '';
  forget(); clearInterval(timer);
  $('done-detail').textContent = text;
  status(''); // the done box has its own title
  show('s-done');
}

const working = (t, d = '') => { $('work-title').textContent = t; $('work-detail').textContent = d; show('s-working'); };

async function ensureRegistered() {
  if (req.receiptRegistered) return;
  assertTimeToClaim(req.handoff);
  working('Registering this request with the site…');
  await registerReceipt(req.link, req.secrets.expectedReceipt); // consumes the token (SHARED.md §3a)
  req.receiptRegistered = true;
}

function relayDown(message) {
  $('relay-msg').textContent = message ?? new WalletError('relay_not_ready').message;
  status(''); // the relay box has its own title
  show('s-relay');
}

async function proveHosted() {
  try {
    assertTimeToClaim(req.handoff);
    working('Checking Vouch\'s prover…');
    const h = await relayHealth(config.relayOrigin);
    if (h.status !== 'ready') { relayDown(); return; }
    await ensureRegistered();
    const t0 = Date.now();
    working('Sending your proof request…');
    const out = await claimViaRelay({ relayOrigin: config.relayOrigin }, {
      handoff: req.handoff, expectedReceipt: req.secrets.expectedReceipt, walletSecret: req.secrets.walletSecret, credential: req.credential,
    }, (phase, d) => {
      if (phase === 'queued') working(d?.position > 1 ? `In line, position ${d.position}` : 'Next in line…', 'Vouch\'s prover runs one proof at a time.');
      else if (phase === 'proving') working('Building your proof', 'About 30 seconds.');
      else if (phase === 'submitting') working('Sending to Midnight', 'Waiting for the next block, about 20 seconds.');
    });
    showDone(`Transaction ${out.txId ?? '(id not reported)'}${out.blockHeight ? `, block ${out.blockHeight}` : ''}, ${((Date.now() - t0) / 1000).toFixed(1)} s.`);
  } catch (e) {
    if (['relay_not_ready', 'relay_no_dust'].includes(e?.code)) { relayDown(e.message); return; }
    fail(e, RETRYABLE.has(e?.code) && secondsLeft(req.handoff) > 0 ? { retry: () => show('s-prove') } : undefined);
  }
}

async function proveLace() {
  const bf = $('bf').value.trim();
  let chain, ctx;
  try {
    assertTimeToClaim(req.handoff);
    working('Connecting to Lace…', 'Approve the connection in Lace if asked.');
    chain = await import('./chain.js'); // loaded late: the Midnight.js bundle is large
    ctx = await chain.connectLace(bf);
    await ensureRegistered();
    working('Making the proof on this computer…', 'This takes about 30 seconds. Then approve the transaction in Lace.');
    const t0 = Date.now();
    const out = await chain.submitClaim(ctx, {
      contractAddress: config.contractAddress, credential: req.credential, walletSecret: req.secrets.walletSecret, handoff: req.handoff,
    }, (phase) => { if (phase === 'proving') working('Making the proof and submitting…', 'Approve the transaction in Lace when it asks.'); });
    showDone(`Transaction ${out.txId ?? '(id not reported)'}${out.blockHeight ? `, block ${out.blockHeight}` : ''}, ${((Date.now() - t0) / 1000).toFixed(1)} s.`);
  } catch (e) {
    // #33: the claim can land even though the wallet saw an error. Check the chain before reporting a failure.
    if (ctx && req.receiptRegistered && ['claim_failed', 'already_used', 'network', 'lace_locked'].includes(e?.code)) {
      try {
        working('Checking whether the proof reached the chain…');
        if (await chain.findReceipt(ctx, { contractAddress: config.contractAddress, expectedReceipt: req.secrets.expectedReceipt, channel: req.handoff.channel })) {
          showDone('Your proof is on chain (found after the wallet reported an error).');
          return;
        }
      } catch (checkError) { console.warn('[vouch-wallet] receipt check failed', checkError); }
    }
    // Lace/network problems can be retried while time remains; the receipt stays registered and is reused.
    fail(e, RETRYABLE.has(e?.code) && secondsLeft(req.handoff) > 0 ? { retry: () => show('s-prove') } : undefined);
  }
}

const prove = () => (mode === 'lace' ? proveLace() : proveHosted());
// Same page, same request: the secret, nonce and credential are reused, so Lace produces the same receipt.
function switchToLace() { setMode('lace'); status('Lace mode.'); show('s-prove'); }

$('send').onclick = () => busy($('send'), sendCode);
$('verify').onclick = () => busy($('verify'), verify);
$('resend').onclick = () => show('s-request');
$('prove').onclick = () => busy($('prove'), prove);
$('use-lace').onclick = (ev) => { ev.preventDefault(); switchToLace(); };
$('relay-retry').onclick = () => busy($('relay-retry'), prove);
$('relay-lace').onclick = switchToLace;
window.addEventListener('hashchange', () => location.reload()); // a new handoff link always starts fresh
start();
