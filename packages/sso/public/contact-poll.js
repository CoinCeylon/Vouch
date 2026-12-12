// P6 (AC-11): the contact page finishes by itself. Polls the status endpoint every 3 seconds; when the receipt is on
// chain it submits the existing "Check verification" form. Without JavaScript the button still works.
(() => {
  const status = document.getElementById('contact-status');
  const url = status?.dataset.statusUrl;
  const form = [...document.forms].find((f) => f.action.endsWith('/check'));
  if (!url || !form) return;
  let done = false;
  async function poll() {
    if (done) return;
    try {
      const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
      const body = res.ok ? await res.json() : null;
      if (body?.state === 'ready') { done = true; status.textContent = 'Verified on chain. Finishing sign-in…'; form.submit(); return; }
      if (body?.state === 'expired') { done = true; status.textContent = 'Time is up for this request. Start the sign-in again.'; return; }
      if (body?.state === 'waiting' && !status.textContent) status.textContent = 'Waiting for the wallet… this page continues by itself.';
    } catch { /* keep polling: the button still works */ }
    setTimeout(poll, 3000);
  }
  setTimeout(poll, 3000);
})();
