import { accessSync, constants, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function isWSL(release = os.release()) {
  return /microsoft|wsl/i.test(release);
}

export function hostIssue(platform = process.platform, npm = process.env.npm_execpath ?? '') {
  if (platform === 'win32' || (isWSL() && /^\/mnt\/[a-z]\//i.test(npm)))
    return 'Run from Ubuntu in WSL2 with Linux Node.js 22.12+ and npm. Check type -a node npm.';
}

export function composeSupported(version) {
  const match = /^v?(\d+)\.(\d+)(?:\.|$)/.exec(version);
  return Boolean(match && (+match[1] > 2 || (+match[1] === 2 && +match[2] >= 23)));
}

export function chromePath(env = process.env, platform = process.platform) {
  const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];
  const paths = (env.PATH || '').split(path.delimiter).filter(Boolean)
    .flatMap(dir => names.map(name => path.join(dir, name)));
  if (platform === 'darwin') paths.unshift('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  for (const file of env.CHROME_PATH ? [env.CHROME_PATH] : paths) {
    try {
      accessSync(file, constants.X_OK);
      if (statSync(file).isFile()) return file;
    } catch { /* Try the next executable. */ }
  }
  throw new Error('Set CHROME_PATH to an executable Chrome or Chromium path. In WSL2 install the Linux browser inside Ubuntu.');
}
