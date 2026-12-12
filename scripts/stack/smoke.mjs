// npm run stack:smoke  (P6). Drives the running stack in headless Chrome, like a user, with a virtual passkey.
//   default:     site -> passkey sign-in on the SSO -> consent copy -> wallet -> issuer code via the demo inbox ->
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

const full = process.argv.includes('--full');
const sms = process.argv.includes('--sms');
const SITE = 'http://localhost:3001';
const WALLET = 'http://localhost:5173';
const INBOX = 'http://inbox.localhost:3005';
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const step = (t) => console.log(`  ✓ ${t}`);

async function until(check, what, { tries = 150, every = 200 } = {}) {
  for (let i = 0; i < tries; i++) {
    const v = await check().catch(() => undefined);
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
  let id = 0; let buf = ''; const pending = new Map();
  browser.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    buf += chunk; const msgs = buf.split('\0'); buf = msgs.pop();
    for (const m of msgs) {
      const r = JSON.parse(m);
      if (!r.id) continue;
      const p = pending.get(r.id); pending.delete(r.id);
      if (r.error) p.reject(new Error(JSON.stringify(r.error))); else p.resolve(r.result);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const n = ++id; pending.set(n, { resolve, reject });
    browser.stdio[3].write(JSON.stringify({ id: n, method, params, sessionId }) + '\0');
  });
  const attach = async (targetId) => (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  const evalIn = (sid) => async (expr) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: expr, returnByValue: true, userGesture: true, awaitPromise: true }, sid);
    if (exceptionDetails) throw new Error(exceptionDetails.text + ' ' + (exceptionDetails.exception?.description ?? ''));
    return result.value;
  };
  const $ = (s) => 'document.querySelector(' + JSON.stringify(s) + ')';

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const main = await attach(targetId);
  const page = evalIn(main);
  await send('WebAuthn.enable', { enableUI: false }, main);
  await send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } }, main);

  // 1. The site, then sign in with a passkey on the SSO.
  await send('Page.navigate', { url: SITE }, main);
  const login = sms ? 'form[action="/login/sms"] button' : 'form[action="/login/email"] button';
  await until(() => page(`!!${$(login)}`), 'the demo site');
  step(`site ${SITE} is up`);
  await page(`${$(login)}.click()`);
  await until(() => page(`location.host === 'sso.localhost:3000' && typeof SimpleWebAuthnBrowser === 'object' && !!${$('#register')}`), 'the SSO passkey page');
  step('redirected to the SSO at http://sso.localhost:3000');
  await page(`${$('#register')}.click()`);
  await until(async () => /Passkey created/.test(await page(`${$('[role="status"]')}?.textContent`)), 'passkey registration');
  await page(`${$('#authenticate')}.click()`);
  step('passkey created and used');

  // 2. Consent copy (AC-12), then the contact page with the auto finish script (AC-11).
  await until(() => page(`!!${$('button[value="allow"], form[action$="/contact/start"]')}`), 'consent or contact page');
  if (await page(`!!${$('button[value="allow"]')}`)) {
    const text = await page('document.body.innerText');
    assert.match(text, /This site will learn/); assert.match(text, /It will not learn/);
    step('consent page says what the site learns and does not learn');
    await page(`${$('button[value="allow"]')}.click()`);
  }
  await until(() => page(`!!${$('form[action$="/contact/start"]')}`), 'contact page');
  assert.ok(await page(`!!${$('script[src="/contact-poll.js"]')}`), 'contact page loads the poll script');
  assert.match(await page('document.body.innerText'), /It will not learn/);
  await page(`${$('form[action$="/contact/start"]')}.removeAttribute('target'); 0`); // keep one tab: open the wallet here
  const ssoContactUrl = await page('location.href');
  await page(`${$('form[action$="/contact/start"] button')}.click()`);

  // 3. The wallet (hosted mode by default).
  await until(() => page(`location.origin === ${JSON.stringify(WALLET)} && !${$('#s-request')}.hidden`), 'the wallet request step');
  step('wallet opened from the SSO handoff');
  assert.equal(await page(`${$('#steps li.current')}.dataset.step`), '1');
  assert.ok(!(await page(`${$('#clock')}.hidden`)), 'countdown visible');
  const dest = sms ? `+9477${String(Date.now()).slice(-7)}` : `smoke.${Date.now()}@example.test`;
  await page(`${$('#dest')}.value = ${JSON.stringify(dest)}; ${$('#send')}.click(); 0`);
  await until(() => page(`!${$('#s-code')}.hidden`), 'the code step');
  assert.equal(await page(`${$('#inbox-link')}.getAttribute('href')`), INBOX);
  step('issuer accepted the destination; wallet links to the demo inbox');

  // 4. Read the code from the demo inbox list page (a second tab), enter it.
  const { targetId: inboxTarget } = await send('Target.createTarget', { url: INBOX });
  const inbox = evalIn(await attach(inboxTarget));
  const code = await until(async () => {
    const rows = await inbox(`[...document.querySelectorAll('tbody tr')].map(r => r.innerText)`);
    const row = rows?.find((r) => r.includes(dest));
    return row?.match(/\b(\d{6})\b/)?.[1];
  }, 'the code in the demo inbox');
  assert.match(await inbox('document.title'), /Email\/SMS \(demo inbox\)/);
  await send('Target.closeTarget', { targetId: inboxTarget });
  step('code read from the demo inbox list');
  await page(`${$('#code')}.value = ${JSON.stringify(code)}; ${$('#verify')}.click(); 0`);
  const after = await until(() => page(`!${$('#s-prove')}.hidden ? 'prove' : !${$('#s-error')}.hidden ? 'error' : ''`), 'the prove step');
  if (after === 'error') {
    const detail = await page(`${$('#err-detail')}.textContent`);
    if (process.argv.includes('--test-keys') && /bad_credential/.test(detail)) {
      step('wallet refused a credential signed with throwaway test keys (it pins the real issuer keys): correct');
      console.log('\nSmoke test passed (test keys: stops at the pinned key check).');
      process.exit(0);
    }
    throw new Error('wallet error after the code: ' + detail);
  }
  step('code verified, credential checked against the pinned keys');

  // 5. Prove.
  await page(`${$('#prove')}.click(); 0`);
  const outcome = await until(() => page(`!${$('#s-relay')}.hidden ? 'relay' : !${$('#s-done')}.hidden ? 'done' : !${$('#s-error')}.hidden ? 'error' : ''`),
    'the claim outcome', { tries: full ? 900 : 150, every: full ? 1000 : 200 });
  if (outcome === 'error') throw new Error('wallet error: ' + await page(`${$('#err-detail')}.textContent`));
  if (outcome === 'relay') {
    if (full) throw new Error('relay not ready: ' + await page(`${$('#relay-msg')}.textContent`));
    step('relay is not ready (expected without a real sponsor wallet): the wallet says so and offers Lace');
    await page(`${$('#relay-lace')}.click(); 0`);
    await until(() => page(`!${$('#s-prove')}.hidden && !${$('#bf-box')}.hidden`), 'Lace mode in the same page');
    step('switched to Lace mode in the same page, request kept (Lace itself is not driven here)');
    console.log('\nSmoke test passed (up to the relay). Run with --full once the relay reports ready.');
  } else {
    step(`claim finalized on Preprod: ${await page(`${$('#done-detail')}.textContent`)}`);
    // 6. The SSO page finishes by itself, then the site shows the claim.
    await send('Page.navigate', { url: ssoContactUrl }, main);
    const claim = await until(() => page(`location.origin === ${JSON.stringify(SITE)} && ${$('#verification')}?.textContent`), 'the verified site page', { tries: 120, every: 1000 });
    assert.equal(claim, sms ? 'verified_phone_control: true' : 'verified_email_control: true');
    step(`site received ${claim}`);
    console.log('\nFull smoke test passed.');
  }
} finally {
  if (browser && browser.exitCode === null && !browser.signalCode) { const e = once(browser, 'exit'); browser.kill(); await e; }
  if (profile) await rm(profile, { recursive: true, force: true });
}
