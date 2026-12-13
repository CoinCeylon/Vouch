import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const issuer = 'http://localhost:3000';
const sdk = 'http://127.0.0.1:3001';
const direct = 'http://direct.localhost:3002';
async function until(check, description) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await check();
    if (result) return result;
    await delay(100);
  }
  throw new Error('Timed out waiting for ' + description);
}

async function startDemo() {
  server = spawn(process.execPath, ['apps/demo/src/main.js'], { stdio: 'inherit' });
  await until(async () => (await fetch(sdk).catch(() => null))?.ok, 'demo startup');
}
async function stopDemo() {
  if (server?.exitCode !== null) return;
  const exited = new Promise((resolve) => server.once('exit', resolve));
  server.kill();
  await exited;
}

let server;
let browser;
let profile;
try {
  await startDemo();
  const metadata = await (await fetch(issuer + '/.well-known/openid-configuration')).json();
  assert.equal(metadata.issuer, issuer);
  assert.ok(metadata.code_challenge_methods_supported.includes('S256'));
  profile = await mkdtemp('/tmp/vouch-chromium-');
  browser = spawn(process.env.CHROMIUM_PATH ?? 'chromium', [
    '--headless', '--disable-gpu', '--disable-background-networking', '--no-first-run',
    '--no-default-browser-check', '--remote-debugging-pipe',
    '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  let requestId = 0;
  let buffer = '';
  const pending = new Map();
  browser.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    buffer += chunk;
    const messages = buffer.split('\0');
    buffer = messages.pop();
    for (const message of messages) {
      const response = JSON.parse(message);
      if (!response.id) continue;
      const request = pending.get(response.id);
      pending.delete(response.id);
      if (response.error) request.reject(new Error(JSON.stringify(response.error)));
      else request.resolve(response.result);
    }
  });
  browser.on('exit', (code) => {
    for (const request of pending.values()) request.reject(new Error('Chromium exited with code ' + code));
  });
  function send(method, params = {}, sessionId) {
    const id = ++requestId;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const page = (method, params) => send(method, params, sessionId);
  async function evaluate(expression) {
    const { result, exceptionDetails } = await page('Runtime.evaluate', { expression, returnByValue: true, userGesture: true });
    if (exceptionDetails) throw new Error(exceptionDetails.text);
    return result.value;
  }
  const read = (selector) => evaluate('document.querySelector(' + JSON.stringify(selector) + ')?.textContent');
  await page('WebAuthn.enable', { enableUI: false });
  await page('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
    isUserVerified: true, automaticPresenceSimulation: true,
  } });
  function sessionFor(id) {
    return async (expression) => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression, returnByValue: true, userGesture: true,
      }, id);
      if (exceptionDetails) throw new Error(exceptionDetails.text);
      return result.value;
    };
  }
  const select = (selector) => 'document.querySelector(' + JSON.stringify(selector) + ')';
  async function tap(selector) { await evaluate(select(selector) + '.click()'); }
  async function consent() {
    await until(() => evaluate('!!' + select('button[value="allow"], form[action$="/contact/start"]')), 'consent or contact prompt');
    if (await read('button[value="allow"]')) await tap('button[value="allow"]');
  }
  async function contact(channel, destination) {
    await until(() => read('form[action$="/contact/start"] button'), 'contact prompt');
    await tap('form[action$="/contact/check"] button');
    await until(async () => (await read('[role="status"]'))?.includes('Finish the steps'), 'wait without claim');
    await tap('form[action$="/contact/start"] button');
    const target = await until(async () => {
      const { targetInfos } = await send('Target.getTargets');
      return targetInfos.find(({ url }) => url.startsWith('http://wallet.localhost:3003/'));
    }, 'wallet window');
    const { sessionId: walletId } = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
    const wallet = sessionFor(walletId);
    await until(() => wallet(select('#channel') + '?.textContent'), 'wallet preparation');
    await wallet(select('#destination') + '.value = ' + JSON.stringify(destination));
    await wallet(select('#start button') + '.click()');
    const link = await until(() => wallet(select('#inbox') + '?.getAttribute("href")'), 'local inbox link');
    const { targetId: inboxTarget } = await send('Target.createTarget', { url: link });
    const { sessionId: inboxId } = await send('Target.attachToTarget', { targetId: inboxTarget, flatten: true });
    const inbox = sessionFor(inboxId);
    const code = await until(() => inbox(select('#code') + '?.textContent'), 'inbox code');
    assert.match(code, /^[0-9]{6}$/);
    await send('Target.closeTarget', { targetId: inboxTarget });
    await wallet(select('#code') + '.value = ' + JSON.stringify(code));
    const walletCommand = (method, params) => send(method, params, walletId);
    await walletCommand('Network.enable');
    await walletCommand('Network.setBlockedURLs', { urls: ['*/local/prove'] });
    await wallet(select('#verify button') + '.click()');
    await until(async () => (await wallet(select('[role="status"]') + '?.textContent'))?.includes('Failed to fetch'),
      'blocked proof after receipt registration');
    await tap('form[action$="/contact/check"] button');
    assert.match(await until(async () => {
      const status = await read('[role="status"]');
      return status?.includes('still pending') && status;
    }, 'pending reader result'), /still pending/);
    await walletCommand('Network.setBlockedURLs', { urls: [] });
    await wallet(select('#verify button') + '.click()');
    await until(async () => {
      const status = await wallet(select('[role="status"]') + '?.textContent');
      if (status?.startsWith('Request failed')) throw new Error(status);
      return status?.startsWith('Demo proof finalized');
    }, 'proof completion');
    await send('Target.closeTarget', { targetId: target.targetId });
    await tap('form[action$="/contact/check"] button');
    const claim = await until(() => read('#verification'), 'verified callback');
    assert.equal(claim, channel === 'email' ? 'verified_email_control: true' : 'verified_phone_control: true');
    console.log('Browser passed the ' + channel + ' from passkey sign-in through the contact claim.');
  }

  await page('Page.navigate', { url: sdk });
  await until(() => read('form[action="/login/email"] button'), 'SDK app');
  await tap('form[action="/login/email"] button');
  await until(() => evaluate('typeof SimpleWebAuthnBrowser === "object" && !!document.querySelector("#register")'), 'passkey prompt');
  await tap('#register');
  assert.match(await until(() => read('[role="status"]'), 'passkey registration'), /Passkey created/);
  await tap('#authenticate');
  await consent();
  await contact('email', 'test@example.test');

  await tap('form[action="/login"] button');
  await until(async () => (await evaluate('location.origin')) === sdk && !!await read('code') && !await read('#verification'), 'ordinary login without claim');
  await tap('form[action="/login/email"] button');
  await consent();
  await until(() => read('form[action$="/contact/cancel"] button'), 'new verification prompt');
  await tap('form[action$="/contact/cancel"] button');
  await until(async () => await read('h1') === 'Sign-in denied', 'consent denial');
  console.log('Browser verified fresh contact consent and no claim on an ordinary sign-in.');

  const login = await fetch(sdk + '/login/email', { method: 'POST', headers: { Origin: sdk }, redirect: 'manual' });
  assert.equal(login.status, 303);
  const binding = login.headers.get('set-cookie').match(/contact_login=([^;]+)/)[1];
  await page('Network.setCookie', { name: 'contact_login', value: binding, url: sdk, httpOnly: true });
  const signInOnly = new URL(login.headers.get('location'));
  signInOnly.searchParams.set('scope', 'openid');
  await page('Page.navigate', { url: signInOnly.href });
  await until(async () => await read('h1') === 'Sign-in failed', 'missing claim rejection');
  console.log('The SDK rejected a signed ID token without the requested contact claim.');

  await page('Page.navigate', { url: direct });
  await until(() => read('form[action="/login/sms"] button'), 'direct app');
  await tap('form[action="/login/sms"] button');
  await consent();
  await contact('sms', '+12025550142');
} finally {
  if (browser && browser.exitCode === null && !browser.signalCode) {
    const exited = once(browser, 'exit');
    browser.kill();
    await exited;
  }
  if (profile) await rm(profile, { recursive: true, force: true });
  await stopDemo();
}
