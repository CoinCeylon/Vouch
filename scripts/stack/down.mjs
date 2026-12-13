// npm run stack:down  (P6). Stops the stack and keeps the volumes (databases, the sponsor wallet snapshot).
// npm run stack:down -- --wipe  also removes the volumes, after asking (the sponsor wallet then syncs from zero).
import { createInterface } from 'node:readline/promises';
import { compose } from './lib.mjs';

if (process.argv.includes('--wipe')) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = await rl.question('Remove the databases and the sponsor wallet snapshot too? The next start syncs the wallet from zero. Type yes: ');
  rl.close();
  if (a.trim() !== 'yes') { console.log('Not wiped.'); process.exit(0); }
  process.exit(compose(['down', '-v']).code);
}
process.exit(compose(['down']).code);
