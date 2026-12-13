import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { chromePath, composeSupported, hostIssue, isWSL } from './host.mjs';

function fixture(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'vouch-stack-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function run(name, dir) {
  const result = spawnSync(process.execPath, [path.join(import.meta.dirname, name + '.mjs')], {
    encoding: 'utf8', env: { PATH: dir, VOUCH_P6_DIR: path.join(dir, 'private') },
  });
  if (result.error) throw result.error;
  return result;
}

test('detect WSL kernels and Windows Node', () => {
  assert.ok(isWSL('5.15.153.1-microsoft-standard-WSL2'));
  assert.ok(isWSL('4.19.128-Microsoft'));
  assert.equal(isWSL('6.8.0-generic'), false);
  assert.match(hostIssue('win32'), /Ubuntu/);
  assert.equal(hostIssue('linux', '/usr/bin/npm'), undefined);
});

test('Compose version floor and Docker Desktop suffix', () => {
  for (const v of ['2.23.0', 'v2.27.1-desktop.2', '5.0.0']) assert.ok(composeSupported(v));
  for (const v of ['', 'invalid', '1.29.2', '2.22.9']) assert.equal(composeSupported(v), false);
});

test('missing Docker gives a diagnostic without a stack trace', t => {
  const r = run('preflight', fixture(t));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Docker CLI missing/);
  assert.equal(r.stderr, '');
});

test('preflight diagnoses Windows containers and outdated Compose', t => {
  const dir = fixture(t);
  writeFileSync(path.join(dir, 'docker'), '#!/bin/sh\nif [ "$1" = info ]; then echo windows 28; else echo 2.22.1; fi\n', { mode: 0o700 });
  const r = run('preflight', dir);
  assert.match(r.stdout, /Switch Docker Desktop to Linux containers/);
  assert.match(r.stdout, /Compose 2.23/);
});

test('browser lookup honors explicit path and executable permissions', t => {
  const dir = fixture(t);
  const file = path.join(dir, 'chromium');
  writeFileSync(file, '', { mode: 0o600 });
  assert.throws(() => chromePath({ PATH: dir }, 'linux'), /CHROME_PATH/);
  chmodSync(file, 0o700);
  assert.equal(chromePath({ PATH: dir }, 'linux'), file);
  assert.equal(chromePath({ PATH: dir, CHROME_PATH: process.execPath }), process.execPath);
});

test('init restores owner-only access without rotating existing secrets', t => {
  const dir = fixture(t);
  const folder = path.join(dir, 'private');
  assert.equal(run('init', dir).status, 0);
  const files = readdirSync(folder);
  assert.equal(files.length, 5);
  const contents = () => files.map(f => readFileSync(path.join(folder, f)));
  const before = contents();
  chmodSync(folder, 0o750);
  assert.match(run('preflight', dir).stdout, /chmod 700/);
  const result = run('init', dir);
  assert.equal(result.status, 0);
  assert.equal(statSync(folder).mode & 0o777, 0o700);
  assert.ok(contents().every((file, i) => file.equals(before[i])));
  assert.match(result.stdout, /Nothing to do/);
});
