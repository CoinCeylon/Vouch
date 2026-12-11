// Wallet config (browser). Override with VITE_* variables in packages/wallet/.env.local (never commit secrets; nothing
// here is secret). Defaults are the P2 dev setup: fake A on :5175 and the P1 S7b contract with the TEST-ONLY keys.
import keys from '@vouch/credential/fixtures/test-issuer-keys.json';

const env = import.meta.env ?? {};
const list = (s) => String(s).split(',').map((x) => x.trim()).filter(Boolean);

export const config = Object.freeze({
  network: 'preprod',                                                     // Preprod only
  // Exact origins (SHARED.md §3a): B's dev fake A, and A's fake handoff (packages/sso/fixtures/fake-handoff, port 3003).
  ssoAllowlist: list(env.VITE_SSO_ALLOWLIST ?? 'http://localhost:5175,http://127.0.0.1:3003'),
  issuerOrigin: env.VITE_ISSUER_ORIGIN ?? 'http://localhost:5175',
  contractAddress: env.VITE_CONTRACT_ADDRESS ?? '6b9438404b113615f5a259b8887983e68b5db0d7082f16045765858fc9fbb1ac',
  // Public keys PINNED in that contract. Defaults: TEST-ONLY fixture keys (same as the S7b deploy).
  pinnedKeys: {
    email: env.VITE_ISSUER_PK_EMAIL ? JSON.parse(env.VITE_ISSUER_PK_EMAIL) : keys.email.publicKey,
    sms: env.VITE_ISSUER_PK_SMS ? JSON.parse(env.VITE_ISSUER_PK_SMS) : keys.sms.publicKey,
  },
  usingTestKeys: !env.VITE_ISSUER_PK_EMAIL,
});
