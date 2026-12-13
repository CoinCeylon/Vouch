import { readFile } from 'node:fs/promises';
import { parseDomainIssuerProfile } from '@vouch/credential/domain-profile';

export async function loadDomainIssuerProfile(env = process.env) {
  const raw = env.VOUCH_DOMAIN_ISSUER_PROFILE_FILE
    ? await readFile(env.VOUCH_DOMAIN_ISSUER_PROFILE_FILE, 'utf8')
    : env.VOUCH_DOMAIN_ISSUER_PROFILE;
  return parseDomainIssuerProfile(raw);
}
