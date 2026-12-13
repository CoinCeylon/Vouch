// Saves and loads the script wallet's sync progress, ENCRYPTED, so a stopped run does not start syncing from zero.
//
// What is saved: the three wallets' `serializeState()` snapshots. Checked in P1-S3 (scratch test, random seed):
// they hold public keys and addresses, not the seed and not the shielded secret keys. After a sync they also hold
// the wallet's coin data (private, though not a key), which is why the file is encrypted.
//
// Where: contracts/managed/wallet-state/ (contracts/managed/ is already gitignored). The file name is a hash of the
// wallet address, so it does not reveal the address. File mode 600 (only your user can read it).
// Encryption: AES-256-GCM, key = scrypt(VOUCH_PRIVATE_STATE_PASSWORD, random salt). The password is never stored.
// To force a fresh sync, delete the folder: rm -rf contracts/managed/wallet-state

import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../managed/wallet-state');

export function stateFileFor(walletAddress) {
  const name = createHash('sha256').update(`vouch-p1-wallet-state:${walletAddress}`).digest('hex').slice(0, 24);
  return path.join(DIR, `${name}.enc.json`);
}

export function saveState(file, password, snapshot) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = scryptSync(password, salt, 32);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(snapshot), 'utf8'), cipher.final()]);
  const record = {
    format: 'vouch-p1-wallet-state-v1 (AES-256-GCM, scrypt)',
    savedAt: new Date().toISOString(),
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: ct.toString('base64'),
  };
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(record), { mode: 0o600 });
  renameSync(tmp, file); // atomic replace: a crash mid-write never leaves a half-written state file
  return record.savedAt;
}

export function loadState(file, password) {
  if (!existsSync(file)) return null;
  const r = JSON.parse(readFileSync(file, 'utf8'));
  try {
    const key = scryptSync(password, Buffer.from(r.salt, 'base64'), 32);
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(r.iv, 'base64'));
    d.setAuthTag(Buffer.from(r.tag, 'base64'));
    const pt = Buffer.concat([d.update(Buffer.from(r.data, 'base64')), d.final()]);
    return { savedAt: r.savedAt, snapshot: JSON.parse(pt.toString('utf8')) };
  } catch {
    throw new Error('Could not decrypt the saved wallet state: wrong VOUCH_PRIVATE_STATE_PASSWORD, or the file is damaged. '
      + 'Use the same password as before, or delete contracts/managed/wallet-state/ to sync from zero.');
  }
}
