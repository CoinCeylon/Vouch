// DEV ONLY. Starts the fake A (handoff + issuer) on http://localhost:5175 for the wallet at VOUCH_WALLET_ORIGIN.
//   npm run fake-a     then open http://localhost:5175/dev/start
import { createFakeA } from './fake-a.mjs';
const walletOrigin = process.env.VOUCH_WALLET_ORIGIN ?? 'http://localhost:5173';
const fake = createFakeA({ walletOrigin });
const origin = await fake.listen(Number(process.env.VOUCH_FAKE_A_PORT ?? 5175));
console.log(`[fake-A] DEV ONLY, TEST-ONLY issuer key. Listening on ${origin} for wallet ${walletOrigin}`);
console.log(`[fake-A] Start a flow: ${origin}/dev/start   (codes are printed here and at ${origin}/dev/inbox)`);
