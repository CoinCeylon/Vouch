// P6: asks the SSO's private listener whether a receipt is live (P6-T01 index "Relay to SSO").
export function createSsoClient({ url, token, fetch: f = fetch, timeoutMs = 5000 }) {
  return {
    async status(expectedReceipt) {
      const res = await f(new URL('/internal/v1/receipts/status', url), {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ expectedReceipt }), signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 401) throw new Error('SSO refused the relay token (401): sso and relay must hold the same token');
      if (!res.ok) throw new Error(`SSO internal API answered ${res.status}`);
      return res.json();
    },
  };
}
