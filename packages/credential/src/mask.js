// P6: masking for log lines, so a log shows what a party knows without the raw value (P6-T01 06-evidence.md).
// email jane.doe@gmail.com -> j***@g***.com, phone +94771234567 -> +94*******67, hex id -> 3f2a…9c1d.

export function maskEmail(email) {
  const m = /^([^@\s])[^@\s]*@([^@\s.])[^@\s]*\.([^@\s]+)$/.exec(String(email ?? ''));
  if (!m) return '***';
  const tld = m[3].split('.').pop();
  return `${m[1]}***@${m[2]}***.${tld}`;
}

export function maskPhone(phone) {
  const s = String(phone ?? '');
  if (!/^\+[0-9]{8,15}$/.test(s)) return '***';
  return s.slice(0, 3) + '*'.repeat(s.length - 5) + s.slice(-2);
}

export const maskDestination = (channel, destination) => (channel === 'sms' ? maskPhone(destination) : maskEmail(destination));

export function maskHex(hex) {
  const s = String(hex ?? '');
  return /^[0-9a-fA-F]{9,}$/.test(s) ? `${s.slice(0, 4)}…${s.slice(-4)}` : '***';
}

// Replace every occurrence of each secret in console output. Used for the Blockfrost id, which SDK clients print
// inside WebSocket URLs (project_id=...). Returns a function that restores the original console.
export function redactConsole(secrets, c = console) {
  const list = secrets.filter((v) => typeof v === 'string' && v.length >= 8);
  if (!list.length) return () => {};
  const scrub = (v) => {
    if (typeof v === 'string') { let s = v; for (const x of list) s = s.split(x).join('***'); return s; }
    if (v instanceof Error) { const e = new Error(scrub(v.message)); e.name = v.name; e.stack = scrub(v.stack ?? ''); return e; }
    if (v && typeof v === 'object') { try { return JSON.parse(scrub(JSON.stringify(v))); } catch { return v; } }
    return v;
  };
  const orig = {};
  for (const k of ['log', 'info', 'warn', 'error', 'debug']) {
    orig[k] = c[k];
    c[k] = (...args) => orig[k].apply(c, args.map(scrub));
  }
  return () => { for (const k of Object.keys(orig)) c[k] = orig[k]; };
}

// E.164 phone check, shared by the wallet and the issuer.
export const E164 = /^\+[1-9][0-9]{7,14}$/;
