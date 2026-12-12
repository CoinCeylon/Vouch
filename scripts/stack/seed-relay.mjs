// npm run stack:seed-relay  (P6). Copies the sponsor wallet snapshot made by the S0 spike (packages/relay/.relay-state)
// into the relay's Docker volume (relay-wallet-state), so the relay container starts from it instead of syncing from zero.
// The snapshot is encrypted; the container must get the SAME VOUCH_SPONSOR_STATE_PASSWORD at stack:up.
// Run it while the relay container is stopped. --force replaces a snapshot already in the volume.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO, compose, composeEnv } from './lib.mjs';
import { loadState } from '../../packages/relay/src/wallet-state.js';

const SRC = path.resolve(process.env.RELAY_STATE_DIR ?? path.join(REPO, 'packages/relay/.relay-state'));
const force = process.argv.includes('--force');
const fail = (msg) => { console.error(msg); process.exit(1); };

let files;
try { files = readdirSync(SRC).filter((f) => /^[0-9a-f]{24}\.enc\.json$/.test(f)); } catch { files = []; }
if (files.length === 0) fail(`No snapshot in ${SRC}. Run the S0 spike first (SPIKE_SYNC_ONLY=1 npm run relay:spike).`);

// Check the password now, so a mismatch shows up here and not as a relay that cannot start.
const password = process.env.VOUCH_SPONSOR_STATE_PASSWORD;
for (const f of files) {
  if (!password) { console.log(`  note  ${f}: VOUCH_SPONSOR_STATE_PASSWORD not set here, so the password was not checked`); continue; }
  try {
    const { savedAt } = loadState(path.join(SRC, f), password);
    console.log(`  OK    ${f} opens with this password (saved ${savedAt})`);
  } catch { fail(`  FIX   ${f} does not open with this VOUCH_SPONSOR_STATE_PASSWORD. Type the one you used for the spike.`); }
}

const running = compose(['ps', '--status', 'running', '-q', 'relay'], { capture: true });
if (running.out.trim()) fail('The relay container is running. Stop it first: docker compose stop relay (or npm run stack:down).');

for (const f of files) {
  // Piped through stdin as the container's own user, so the file in the volume is owned by it and stays 0600.
  const sh = `set -e; if [ -e /data/${f} ] && [ "$FORCE" != 1 ]; then echo exists; exit 3; fi; `
    + `cat > /data/${f}.tmp; chmod 600 /data/${f}.tmp; mv /data/${f}.tmp /data/${f}`;
  const r = spawnSync('docker', ['compose', '-f', path.join(REPO, 'compose.yaml'), 'run', '--rm', '--no-deps', '-T',
    '-e', `FORCE=${force ? 1 : 0}`, '--entrypoint', 'sh', 'relay', '-c', sh], {
    cwd: REPO, env: composeEnv(), input: readFileSync(path.join(SRC, f)), stdio: ['pipe', 'pipe', 'pipe'], encoding: 'utf8',
  });
  if (r.status === 3) fail(`  FIX   the volume already has ${f}. Run again with --force to replace it (npm run stack:seed-relay -- --force).`);
  if (r.status !== 0) fail(`  FIX   could not copy ${f} into the volume:\n${(r.stderr || '').trim().split('\n').slice(-5).join('\n')}`);
  console.log(`  OK    ${f} copied into the relay-wallet-state volume`);
}
console.log('\nNext: npm run stack:up (with the same VOUCH_SPONSOR_STATE_PASSWORD). The relay starts from this snapshot.');
