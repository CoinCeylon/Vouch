/* global SimpleWebAuthnBrowser */
// Our provider serves this script, and it runs in the user's browser on the
// provider's origin. The browser calls the user's authenticator, which keeps
// the private key and handles PIN or biometric verification.
const status = document.querySelector('[role="status"]');
const buttons = document.querySelectorAll('button');

// The provider creates and stores the challenge. The browser asks the
// authenticator to respond and sends that response back for verification.
async function post(path, body) {
  const response = await fetch(location.pathname + '/' + path, {
    method: 'POST',
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error('Passkey request failed');
  if (response.status !== 204) return response.json();
}

for (const button of buttons) {
  button.addEventListener('click', async () => {
    for (const item of buttons) item.disabled = true;
    status.textContent = '';
    try {
      const optionsJSON = await post(button.id + '/options');
      if (button.id === 'register') {
        const credential = await SimpleWebAuthnBrowser.startRegistration({ optionsJSON });
        await post('register/verify', credential);
        status.textContent = 'Passkey created. Choose Use a passkey to sign in.';
      } else {
        const credential = await SimpleWebAuthnBrowser.startAuthentication({ optionsJSON });
        const { next } = await post('authenticate/verify', credential);
        // Resume the provider flow in the browser so consent and the app
        // callback can happen through normal redirects.
        location.assign(next);
      }
    } catch {
      status.textContent = 'The passkey operation did not complete. Try again.';
    } finally {
      for (const item of buttons) item.disabled = false;
    }
  });
}
