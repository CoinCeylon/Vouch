const status = document.querySelector('[role="status"]');
const start = document.querySelector('#start');
const verify = document.querySelector('#verify');
const inbox = document.querySelector('#inbox');
const fragment = new URLSearchParams(location.hash.slice(1));
const token = fragment.get('token');
const sso = fragment.get('sso');
history.replaceState(null, '', location.pathname);

async function post(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error('Request failed (' + response.status + ')');
  return response.status === 204 ? undefined : response.json();
}

async function digest(...values) {
  const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(values)));
  return hex(new Uint8Array(buffer));
}

function hex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function run() {
  const config = await (await fetch('/configuration')).json();
  if (sso !== config.ssoOrigin || !token) throw new Error('Unknown SSO origin or missing handoff token.');
  const request = await post('/local/prepare', { token });
  const walletSecret = hex(crypto.getRandomValues(new Uint8Array(32)));
  const holderCommitment = await digest('local-holder', walletSecret);
  const expectedReceipt = await digest('local-receipt', walletSecret, request.nonce);

  let challenge;
  let credential;
  let registered = false;
  document.querySelector('#channel').textContent = 'Verify ' + (request.channel === 'email' ? 'an email address' : 'a phone number in international format');
  start.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = start.querySelector('button');
    button.disabled = true;
    try {
      challenge = await post(config.issuerOrigin + '/v1/challenges', {
        channel: request.channel, destination: document.querySelector('#destination').value, holderCommitment,
      });
      inbox.href = config.inboxOrigin + '/message/' + encodeURIComponent(challenge.id);
      inbox.hidden = false;
      verify.hidden = false;
      status.textContent = 'Open the local inbox to read your code.';
    } catch (error) {
      status.textContent = error.message;
      button.disabled = false;
    }
  });

  verify.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = verify.querySelector('button');
    button.disabled = true;
    try {
      credential ??= await post(config.issuerOrigin + '/v1/challenges/' + encodeURIComponent(challenge.id) + '/verify',
        { code: document.querySelector('#code').value });
      if (!registered) {
        await post(sso + '/v1/handoff/' + encodeURIComponent(token) + '/receipt', { expectedReceipt });
        registered = true;
      }
      await post('/local/prove', { token, walletSecret, credential, expectedReceipt });
      status.textContent = 'Demo proof finalized. Return to the sign-in tab and choose Check verification.';
    } catch (error) {
      status.textContent = error.message;
      button.disabled = false;
    }
  });
}

run().catch((error) => { status.textContent = error.message; });
