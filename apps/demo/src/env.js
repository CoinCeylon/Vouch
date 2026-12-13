// P6: read a secret from NAME (local runs) or NAME_FILE (a Compose secret at /run/secrets/...). Never logged.
import { readFileSync } from 'node:fs';

export function secret(name, env = process.env) {
  if (env[name]) return env[name].trim();
  const file = env[name + '_FILE'];
  return file ? readFileSync(file, 'utf8').trim() : undefined;
}

export function required(name, env = process.env) {
  const value = secret(name, env);
  if (!value) throw new Error(`Set ${name} or ${name}_FILE`);
  return value;
}
