function validOrigin(value) {
  if (typeof value !== 'string') return false;
  const url = URL.parse(value);
  return url?.origin === value && (url.protocol === 'https:' ||
    (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname.endsWith('.localhost'))));
}

export function parseDomainIssuerProfile(raw) {
  if (!raw) return undefined;
  const profile = JSON.parse(raw);
  const key = profile?.issuerPublicKey;
  if (!validOrigin(profile?.issuerOrigin) || !validOrigin(profile?.inboxOrigin) ||
      profile.issuerOrigin === profile.inboxOrigin ||
      typeof profile.contractAddress !== 'string' || !/^[a-f0-9]{64}$/.test(profile.contractAddress) ||
      typeof key?.x !== 'string' || typeof key?.y !== 'string' ||
      !/^\d{1,78}$/.test(key.x) || !/^\d{1,78}$/.test(key.y)) {
    throw new Error('Invalid domain issuer profile');
  }
  return { issuerOrigin: profile.issuerOrigin, inboxOrigin: profile.inboxOrigin,
    contractAddress: profile.contractAddress, issuerPublicKey: { x: key.x, y: key.y } };
}
