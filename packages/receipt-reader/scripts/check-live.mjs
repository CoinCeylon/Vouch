// P3-S2: check the REAL reader against Preprod. Read-only; needs only BLOCKFROST_PROJECT_ID (read -s).
//   npm run check-live [-- <contractAddress>]      default: the P1 S7b contract the P2 wallet runs claimed on
import { preprodSource } from '../src/preprod-source.js';
import { createReader, releasesClaim } from '../src/index.js';

const contractAddress = (process.argv[2] ?? '6b9438404b113615f5a259b8887983e68b5db0d7082f16045765858fc9fbb1ac').trim();
const id = process.env.BLOCKFROST_PROJECT_ID?.trim();
if (!id) {
  console.error('ERROR: BLOCKFROST_PROJECT_ID is not set.\n  Type it with:  read -s BLOCKFROST_PROJECT_ID && export BLOCKFROST_PROJECT_ID');
  process.exit(1);
}
// txIds the wallet showed on screen in P2 (S7 dev fake, then A's fake handoff).
const WALLET_TX = {
  '00556636e70d118095fb4a01a6bf038a7db5a49a54add5687963fe22425b25baee': 'P2 S7 (dev fake)',
  '00994a3799cb13466bf6e74c3aece2b6cbe9905558b7cc75f5326aaeaa3f55e916': "P2 via A's fake handoff",
};
const source = preprodSource({ contractAddress, blockfrostProjectId: id, log: (l) => console.log(l.replaceAll(id, '***')) });
const reader = createReader({ source, contractAddress, log: (l) => console.log(l.replaceAll(id, '***')) });
const q = (o) => ({ network: 'preprod', contractAddress, ...o });
const NAMES = ['email', 'sms'];
let ok = true;
const expect = (label, got, want) => {
  const pass = got.status === want;
  ok &&= pass;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${label.padEnd(44)} ${JSON.stringify(got)}`);
};

const t0 = Date.now();
const tip = await source.tipHeight();
const receipts = await source.receiptsAt();
console.log(`contract ${contractAddress}\ntip ${tip}, deploy ${await source.deployHeight()}, receipts on chain: ${receipts?.size ?? 'none'}\n`);
for (const [r, ch] of receipts ?? []) {
  const t = Date.now();
  const res = await reader.check(q({ expectedReceipt: r, channel: NAMES[Number(ch)] }));
  expect(`${r.slice(0, 12)}… right channel (${NAMES[Number(ch)]})`, res, 'finalized');
  if (releasesClaim(res)) console.log(`     ${WALLET_TX[res.txId] ?? 'other claim (e.g. P1)'}; ${tip - res.blockHeight + 1} blocks deep; ${Date.now() - t} ms`);
  expect(`${r.slice(0, 12)}… wrong channel`, await reader.check(q({ expectedReceipt: r, channel: NAMES[1 - Number(ch)] })), 'pending');
}
expect('made-up receipt', await reader.check(q({ expectedReceipt: 'ab'.repeat(32), channel: 'email' })), 'pending');
expect('wrong network', await reader.check(q({ expectedReceipt: 'ab'.repeat(32), channel: 'email', network: 'mainnet' })), 'unavailable');
expect('other contract address', await reader.check(q({ expectedReceipt: 'ab'.repeat(32), channel: 'email', contractAddress: 'cd'.repeat(32) })), 'unavailable');
console.log(`\n${ok ? 'ALL OK' : 'SOME CHECKS FAILED'} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(ok ? 0 : 1);
