// P2-S2: copy the compiled vouch-claim contract module into packages/credential/src/generated/, so A's issuer and the
// wallet run the contract's OWN pure circuits (credentialMessage, holderCommitmentOf, receiptOf, nullifierOf).
// managed/ is gitignored; the copy is committed. Run from contracts/ after `npm run compile:s7a`:  npm run sync:credential
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '../managed/vouch-claim/contract');
const DST = path.resolve(HERE, '../../packages/credential/src/generated');
mkdirSync(DST, { recursive: true });
for (const [from, to] of [['index.js', 'vouch-claim.js'], ['index.d.ts', 'vouch-claim.d.ts']]) {
  copyFileSync(path.join(SRC, from), path.join(DST, to));
  const sha = createHash('sha256').update(readFileSync(path.join(DST, to))).digest('hex');
  console.log(`${to.padEnd(18)} sha256 ${sha}`);
}
console.log(`Copied to ${path.relative(process.cwd(), DST)}`);
