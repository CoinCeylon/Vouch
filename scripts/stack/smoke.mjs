// npm run stack:smoke  (P6). Drives the running stack in headless Chrome, like a user, with a virtual passkey.
//   default:     site -> sign in with a passkey -> verify from the signed-in page -> consent copy -> wallet -> issuer code via the demo inbox ->
//                prove. If the relay is not ready it checks the relay message and the in-page switch to Lace.
//   --full:      needs a ready relay (real sponsor wallet, Blockfrost id, A's issuer keys). Waits for the claim on
//                Preprod, the SSO page finishing by itself, and the site showing verified_email_control: true.
//   --sms:       same with a phone number (verified_phone_control).
//   --test-keys: the stack runs with throwaway issuer test keys, so the wallet must refuse the credential; stop there.
// CHROME_PATH overrides the browser. Prints only public data.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { chromePath } from './host.mjs';

const full = process.argv.includes('--full');
const sms = process.argv.includes('--sms');
const SITE = 'http://localhost:3001';
const WALLET = 'http://localhost:5173';
const INBOX = 'http://inbox.localhost:3005';
const chrome = chromePath();
const step = (t) => console.log(`  ✓ ${t}`);

async function until(check, what, { tries = 150, every = 200 } = {}) {
  for (let i = 0; i < tries; i++) {
    const v = await check().catch(error => {
      if (browser.exitCode !== null || browser.signalCode) throw error;
    });
    if (v) return v;
    await delay(every);
  }
  throw new Error('Timed out waiting for ' + what);
}

let browser, profile;
try {
  profile = await mkdtemp(path.join(tmpdir(), 'vouch-smoke-'));
  browser = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--remote-debugging-pipe', '--user-data-dir=' + profile, 'about:blank'],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  await once(browser, 'spawn');
  let id = 0; let buf = ''; const pending = new Map();
  const closed = new Error('Chrome exited early. Check CHROME_PATH and run the browser as a regular user.');
  browser.once('exit', () => {
    for (const request of pending.values()) request.reject(closed);
    pending.clear();
  });
  browser.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    buf += chunk; const msgs = buf.split('\0'); buf = msgs.pop();
    for (const m of msgs) {
      const r = JSON.parse(m);
      if (!r.id) continue;
      const p = pending.get(r.id); pending.delete(r.id);
      if (!p) continue;
      if (r.error) p.reject(new Error(JSON.stringify(r.error))); else p.resolve(r.result);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    if (browser.exitCode !== null || browser.signalCode) return reject(closed);
    const n = ++id; pending.set(n, { resolve, reject });
    browser.stdio[3].write(JSON.stringify({ id: n, method, params, sessionId }) + '\0');
  });
  const attach = async (targetId) => (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  const evalIn = (sid) => async (expr) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: expr, returnByValue: true, userGesture: true, awaitPromise: true }, sid);
    if (exceptionDetails) throw new Error(exceptionDetails.text + ' ' + (exceptionDetails.exception?.description ?? ''));
    return result.value;
  };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const main = await attach(targetId);
  const page = evalIn(main);
  await send('WebAuthn.enable', { enableUI: false }, main);
  await send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } }, main);

  async function click(read, label) {
    const selector = `[...document.querySelectorAll('#design button:not(:disabled)')].find(b =>
      b.getClientRects().length && b.textContent.trim().includes(${JSON.stringify(label)}))`;
    await until(() => read('!!' + selector), label);
    await read(selector + '.click()');
  }
  await send('Page.navigate', { url: SITE }, main);
  // 1. Sign in with a new passkey. The site then shows its "Unlock more" verification buttons.
  await click(page, 'Sign in');
  await until(() => page("location.host === 'sso.localhost:3000'"), 'SSO');
  await click(page, 'Create a passkey');
  await click(page, 'Continue');
  await until(() => page('/Stays private/i.test(document.body.innerText)'), 'sign-in consent');
  await click(page, 'Allow');
  await until(() => page(`location.origin === '${SITE}' &&
    JSON.parse(decodeURIComponent(document.querySelector('#design').dataset.state)).signedInAs === 'signin'`),
    'signed in on the site');
  step('passkey sign-in on the site');
  // 2. Verify from the signed-in page, using the same passkey.
  await click(page, sms ? 'Verify phone' : 'Verify email');
  await until(() => page("location.host === 'sso.localhost:3000'"), 'SSO (verify)');
  // Vouch may reuse the SSO session and show consent at once, or ask for the passkey again.
  const next = await until(() => page(`/Stays private/i.test(document.body.innerText) ? 'consent'
    : [...document.querySelectorAll('#design button:not(:disabled)')].some(b => /already have a passkey|Use a passkey/.test(b.textContent)) ? 'passkey' : ''`), 'consent or passkey page');
  if (next === 'passkey') {
    if (await page(`[...document.querySelectorAll('#design button')].some(b => b.textContent.includes('already have a passkey'))`))
      await click(page, 'I already have a passkey');
    await click(page, 'Use a passkey');
    await until(() => page('/Stays private/i.test(document.body.innerText)'), 'consent');
  }
  assert.match(await page('document.body.innerText'), /will receive/i);
  await click(page, 'Allow and verify');
  step('passkey sign-in and consent for the verification');
  await click(page, 'Open Vouch Wallet');
  const target = await until(async () => (await send('Target.getTargets')).targetInfos
    .find(t => t.url.startsWith(WALLET + '/')), 'wallet tab');
  const walletSession = await attach(target.targetId);
  const wallet = evalIn(walletSession);
  const phone = '7700900' + String(Date.now()).slice(-3);
  const dest = sms ? '+94' + phone : 'smoke.' + Date.now() + '@example.test';
  async function type(selector, text) {
    await until(() => wallet(`!!document.querySelector('${selector}:enabled')`), selector);
    await wallet(`document.querySelector('${selector}').focus()`);
    await send('Input.insertText', { text }, walletSession);
  }
  await type(sms ? '#design input[type=tel]' : '#design input[type=email]', sms ? phone : dest);
  await click(wallet, 'Send code');
  await until(() => wallet("!!document.querySelector('#design input[autocomplete=one-time-code]')"), 'code entry');
  await click(wallet, 'Open demo inbox');
  const inboxTarget = await until(async () => (await send('Target.getTargets')).targetInfos
    .find(t => t.url.startsWith(INBOX + '/')), 'inbox tab');
  const inbox = evalIn(await attach(inboxTarget.targetId));
  const code = await until(() => inbox(`(() => {
    const article = document.querySelector('article');
    if (article?.textContent.includes(${JSON.stringify(dest)}))
      return [...article.querySelectorAll('span')].find(el => /^\\d{6}$/.test(el.textContent))?.textContent;
  })()`), 'matching inbox message');
  await send('Target.closeTarget', { targetId: inboxTarget.targetId });
  await type('#design input[autocomplete=one-time-code]', code);
  step('entered the matching simulated delivery code');
  const state = () => wallet('window.vouchWalletView.state().wallet');
  await until(async () => ['ready', 'recovery'].includes(await state()), 'credential check');
  if (process.argv.includes('--test-keys')) {
    assert.equal(await state(), 'recovery');
    assert.ok(await wallet("document.getElementById('err-detail').textContent.includes('bad_credential')"));
    step('wallet rejected the throwaway signing key');
  } else {
    assert.equal(await state(), 'ready', 'credential rejected');
    await click(wallet, 'Submit verification');
    await until(async () => ['success', 'recovery'].includes(await state()), 'proof result',
      { tries: full ? 900 : 150, every: full ? 1000 : 200 });
    if (await state() === 'recovery') {
      assert.ok(!full && await wallet("!document.getElementById('s-relay').hidden"), 'proof failed');
      await click(wallet, 'Use Lace instead');
      await until(async () => await state() === 'lace', 'Lace option');
      step('relay unavailable, switched to Lace without submitting');
    } else {
      await send('Page.bringToFront', {}, main);
      await until(() => page(`location.origin === '${SITE}' &&
        JSON.parse(decodeURIComponent(document.querySelector('#design').dataset.state)).signedInAs === '${sms ? 'phone' : 'email'}'`),
        'verified site session', { tries: 120, every: 1000 });
      step('claim finalized and verified site session established');
    }
  }
  console.log('Smoke test passed.');
} finally {
  if (browser?.pid && browser.exitCode === null && !browser.signalCode) {
    const exited = once(browser, 'exit');
    browser.kill();
    await exited;
  }
  if (profile) await rm(profile, { recursive: true, force: true });
}
