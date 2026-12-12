// P6: encrypted snapshot of the sponsor wallet's sync progress, so a restart does not sync from zero.
// Copied from contracts/scripts/wallet-state.mjs with the directory as a parameter (RELAY_STATE_DIR, container: /data
// on the relay-wallet-state volume). AES-256-GCM, key = scrypt(password, random salt). The password is never stored.
// The snapshot holds public keys, addresses and coin data, never the seed.
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function stateFileFor(dir, walletAddress) {
  const name = createHash('sha256').update(`vouch-relay-wallet-state:${walletAddress}`).digest('hex').slice(0, 24);
  return path.join(dir, `${name}.enc.json`);
}

export function saveState(file, password, snapshot) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', scryptSync(password, salt, 32), iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(snapshot), 'utf8'), cipher.final()]);
  const record = {
    format: 'vouch-relay-wallet-state-v1 (AES-256-GCM, scrypt)', savedAt: new Date().toISOString(),
    salt: salt.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: ct.toString('base64'),
  };
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(record), { mode: 0o600 });
  renameSync(tmp, file);
  return record.savedAt;
}

export function loadState(file, password) {
  if (!existsSync(file)) return null;
  const r = JSON.parse(readFileSync(file, 'utf8'));
  try {
    const d = createDecipheriv('aes-256-gcm', scryptSync(password, Buffer.from(r.salt, 'base64'), 32), Buffer.from(r.iv, 'base64'));
    d.setAuthTag(Buffer.from(r.tag, 'base64'));
    const pt = Buffer.concat([d.update(Buffer.from(r.data, 'base64')), d.final()]);
    return { savedAt: r.savedAt, snapshot: JSON.parse(pt.toString('utf8')) };
  } catch {
    throw new Error('Could not decrypt the saved sponsor wallet state: wrong VOUCH_SPONSOR_STATE_PASSWORD, or the file is damaged. '
      + 'Use the same password as before, or remove the relay-wallet-state volume to sync from zero.');
  }
}
