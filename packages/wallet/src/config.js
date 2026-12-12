// Wallet config (browser). Override with VITE_* variables in packages/wallet/.env.local (never commit secrets; nothing
// here is secret). Two profiles:
//   dev (default): B's fake A on :5175 and the P1 S7b contract with the THROWAWAY TEST-ONLY keys.
//   p3 (VITE_PROFILE=p3): A's real SSO and issuer, and the P3 contract with A's real issuer PUBLIC keys pinned.
//   p6 (VITE_PROFILE=p6): the Docker stack (P6-T01). Same contract and keys as p3, SSO at sso.localhost, hosted mode
//      (Vouch's relay proves and pays) by default; ?chain=lace at page load switches to Lace.
import testKeys from '@vouch/credential/fixtures/test-issuer-keys.json';
import p3 from '@vouch/credential/deployments/preprod-p3.json';

const env = import.meta.env ?? {};
const list = (s) => String(s).split(',').map((x) => x.trim()).filter(Boolean);
const profile = ['p3', 'p6'].includes(env.VITE_PROFILE) ? env.VITE_PROFILE : 'dev';

const defaults = profile === 'p6' ? {
  ssoAllowlist: 'http://sso.localhost:3000,http://localhost:3000',
  issuerOrigin: 'http://issuer.localhost:3004',
  contractAddress: p3.contractAddress,
  keys: p3.issuerPublicKeys,
  chainMode: 'hosted',
} : profile === 'p3' ? {
  ssoAllowlist: 'http://localhost:3000',                 // A's P3 SSO (exact origin, SHARED.md §3a)
  issuerOrigin: 'http://issuer.localhost:3004',          // A's P3 issuer
  contractAddress: p3.contractAddress,
  keys: p3.issuerPublicKeys,
} : {
  ssoAllowlist: 'http://localhost:5175,http://127.0.0.1:3003', // B's dev fake A, A's fake handoff
  issuerOrigin: 'http://localhost:5175',
  contractAddress: '6b9438404b113615f5a259b8887983e68b5db0d7082f16045765858fc9fbb1ac',
  keys: { email: testKeys.email.publicKey, sms: testKeys.sms.publicKey },
};

export const config = Object.freeze({
  profile,
  network: 'preprod',                                                     // Preprod only
  ssoAllowlist: list(env.VITE_SSO_ALLOWLIST ?? defaults.ssoAllowlist),
  issuerOrigin: env.VITE_ISSUER_ORIGIN ?? defaults.issuerOrigin,
  contractAddress: env.VITE_CONTRACT_ADDRESS ?? defaults.contractAddress,
  // Public keys PINNED in that contract. The wallet pre-checks the credential against these, never the credential's own key.
  pinnedKeys: {
    email: env.VITE_ISSUER_PK_EMAIL ? JSON.parse(env.VITE_ISSUER_PK_EMAIL) : defaults.keys.email,
    sms: env.VITE_ISSUER_PK_SMS ? JSON.parse(env.VITE_ISSUER_PK_SMS) : defaults.keys.sms,
  },
  usingTestKeys: profile === 'dev' && !env.VITE_ISSUER_PK_EMAIL,
  // P6: 'hosted' (relay proves and pays) or 'lace'. Only the p6 profile defaults to hosted.
  chainMode: (env.VITE_CHAIN_MODE ?? defaults.chainMode ?? 'lace') === 'hosted' ? 'hosted' : 'lace',
  relayOrigin: env.VITE_RELAY_ORIGIN ?? 'http://relay.localhost:3006',
  inboxOrigin: env.VITE_INBOX_ORIGIN ?? 'http://inbox.localhost:3005',
});
