import { createHash, randomBytes } from 'node:crypto';
import express from 'express';
import { errors, interactionPolicy } from 'oidc-provider';
import { opaque, page, sameOrigin } from './http.js';

// P6: one masked line per step (06-evidence.md). Hex ids show only their first and last 4 characters.
const maskHex = (h) => (typeof h === 'string' && h.length > 8 ? `${h.slice(0, 4)}…${h.slice(-4)}` : '***');
const esc = (v) => String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

// P6 (AC-12): what the site learns and what it does not, on the consent and contact pages.
export function learnsBlock(channel) {
  if (channel === 'email_domain') return '<p>This site will learn that your email address meets the domain issuer’s policy. It will not receive your email address or its domain.</p>';
  const thing = channel === 'sms' ? 'a verified phone number' : channel === 'email' ? 'a verified email address' : undefined;
  const raw = channel === 'sms' ? 'your phone number' : channel === 'email' ? 'your email address' : 'your email address or phone number';
  return '<p><strong>This site will learn:</strong> ' + (thing ? 'that you control ' + thing + ', and ' : '')
    + 'an ID that only this site sees.</p><p><strong>It will not learn:</strong> ' + raw
    + ', the other sites you use, or anything about your wallet.</p>';
}

export const contactClaims = { email: 'verified_email_control', sms: 'verified_phone_control', email_domain: 'verified_email_domain' };
export const contactScopes = Object.values(contactClaims);
const promptName = 'contact_verification';
const handoff = '/v1/handoff/:token';
const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export function verificationFor(scope = '') {
  const scopes = new Set(scope.split(' '));
  const matches = Object.keys(contactClaims).filter((kind) => scopes.has(contactClaims[kind]));
  if (matches.length > 1) throw new errors.InvalidScope('Request one contact verification scope at a time');
  return matches[0];
}

function routeFor(kind) {
  return kind === 'email_domain'
    ? { channel: 'email', issuerId: 'domain-policy' }
    : { channel: kind, issuerId: 'contact-otp' };
}

// graceSeconds (P6, #43): the contract refuses claims after the deadline (blockTimeLt), so a finalized receipt landed in
// time. A check that arrives after the deadline is still granted within this window, but only for a finalized receipt.
export function createContactVerification({ pool, origin, walletOrigin, contractAddress, receiptReader, domainIssuer,
  graceSeconds = Number(process.env.CONTACT_GRACE_SECONDS ?? 600), clientName = (id) => id, log = console.log }) {
  if (!Number.isSafeInteger(graceSeconds) || graceSeconds < 0) throw new Error('CONTACT_GRACE_SECONDS must be a whole number of seconds');
  if (domainIssuer && (!domainIssuer.contractAddress || domainIssuer.contractAddress === contractAddress ||
      typeof domainIssuer.receiptReader?.check !== 'function')) {
    throw new Error('Domain verification needs a distinct pinned contract and receipt reader');
  }
  const wallet = new URL(walletOrigin);
  const local = new URL(origin).protocol === 'http:';
  const localWallet = local && wallet.protocol === 'http:' &&
    (wallet.hostname === 'localhost' || wallet.hostname.endsWith('.localhost'));
  if (wallet.href !== wallet.origin + '/' || wallet.origin === origin ||
      (wallet.protocol !== 'https:' && !localWallet) ||
      !contractAddress || typeof receiptReader?.check !== 'function') {
    throw new Error('Contact verification needs a distinct wallet origin, pinned contract, and receipt reader');
  }

  async function verifiedChannel(grantId, account, sessionUid, client) {
    if (!grantId || !sessionUid) return undefined;
    const { rows: [record] } = await pool.query(
      `SELECT channel, issuer_id FROM vouch_contact_requests WHERE grant_id = $1
       AND account_id = $2 AND session_uid = $3 AND client_id = $4`,
      [grantId, account, sessionUid, client],
    );
    return record?.issuer_id === 'domain-policy' ? 'email_domain' : record?.channel;
  }

  const policy = interactionPolicy.base();
  policy.add(new interactionPolicy.Prompt({ name: promptName }, new interactionPolicy.Check(
    'contact_verification_required', 'Contact verification is required', async (ctx) => {
      const channel = verificationFor(ctx.oidc.params.scope);
      if (!channel) return false;
      const { result, grant, session, client } = ctx.oidc;
      const grantId = result?.contactVerification?.grantId;
      return !grantId || grantId !== grant.jti ||
        await verifiedChannel(grantId, session.accountId, session.uid, client.clientId) !== channel;
    },
  )));

  async function requestForToken(token) {
    const { rows: [record] } = await pool.query(
      `SELECT interaction_id, channel, issuer_id, nonce, deadline, receipt,
              deadline <= extract(epoch from now()) AS expired
       FROM vouch_contact_requests WHERE token_digest = $1`, [hashToken(token)],
    );
    return record;
  }

  async function requestForInteraction(uid, session, params, kind) {
    const { channel, issuerId } = routeFor(kind);
    const { rows: [row] } = await pool.query(
      `SELECT receipt, grant_id, deadline, deadline <= extract(epoch from now()) AS expired,
              deadline + $6 > extract(epoch from now()) AS in_grace
       FROM vouch_contact_requests WHERE interaction_id = $1 AND account_id = $2
       AND session_uid = $3 AND client_id = $4 AND channel = $5 AND issuer_id = $7`,
      [uid, session.accountId, session.uid, params.client_id, channel, graceSeconds, issuerId],
    );
    return row;
  }

  // Reader results are cached 5 s per interaction so polling does not hammer the indexer. The check form asks fresh.
  const readCache = new Map();
  async function readReceipt(uid, expectedReceipt, kind, { fresh = false } = {}) {
    const { channel, issuerId } = routeFor(kind);
    const target = issuerId === 'domain-policy' ? domainIssuer : { contractAddress, receiptReader };
    if (!target) return { status: 'unavailable' };
    const hit = readCache.get(uid);
    if (!fresh && hit && hit.receipt === expectedReceipt && Date.now() - hit.at < 5_000) return hit.result;
    let result;
    try {
      result = await target.receiptReader.check({ expectedReceipt, channel, network: 'preprod', contractAddress: target.contractAddress });
    } catch {
      result = { status: 'unavailable' };
    }
    readCache.set(uid, { at: Date.now(), receipt: expectedReceipt, result });
    if (readCache.size > 1000) readCache.delete(readCache.keys().next().value);
    return result;
  }

  function cors(req, res, next) {
    res.vary('Origin');
    if (req.get('Origin') !== undefined && req.get('Origin') !== wallet.origin) return res.sendStatus(403);
    if (req.get('Origin') === wallet.origin) res.set('Access-Control-Allow-Origin', wallet.origin);
    next();
  }

  function mount(app, provider, details) {
    const action = '/interaction/:uid/contact';
    app.options([handoff, handoff + '/receipt'], cors, (_req, res) => res.set({
      'Access-Control-Allow-Methods': 'GET, POST',
      'Access-Control-Allow-Headers': 'Content-Type',
    }).sendStatus(204));

    app.get(handoff, cors, async (req, res) => {
      const row = await requestForToken(req.params.token);
      if (!row) return res.sendStatus(404);
      if (row.expired || row.receipt) return res.sendStatus(410);
      res.json({ version: 1, handoffToken: req.params.token, channel: row.channel,
        nonce: row.nonce, deadline: Number(row.deadline), ssoOrigin: origin,
        ...(row.issuer_id === 'domain-policy' && { issuerId: row.issuer_id }) });
    });

    app.post(handoff + '/receipt', cors, express.json({ limit: '1kb' }), async (req, res) => {
      const row = await requestForToken(req.params.token);
      if (!row) return res.sendStatus(404);
      if (row.expired || row.receipt) return res.sendStatus(410);
      const receipt = req.body?.expectedReceipt;
      if (typeof receipt !== 'string' || !/^[a-f0-9]{64}$/.test(receipt)) return res.sendStatus(400);
      try {
        const { rowCount } = await pool.query(
          `WITH registered AS (
             UPDATE vouch_contact_requests SET receipt = $2 WHERE interaction_id = $1
             AND token_digest = $3 AND receipt IS NULL AND deadline > extract(epoch from now())
             RETURNING receipt
           )
           INSERT INTO vouch_contact_receipt_reservations (digest) SELECT receipt FROM registered`,
          [row.interaction_id, receipt, hashToken(req.params.token)],
        );
        if (rowCount) log(`[sso]    receipt registered ${maskHex(receipt)}`);
        res.sendStatus(rowCount ? 204 : 410);
      } catch (error) {
        if (error.code !== '23505') throw error;
        res.sendStatus(409);
      }
    });

    app.post(action + '/start', sameOrigin(origin), async (req, res) => {
      const { uid, session, params } = await details(req, res, promptName);
      const token = opaque();
      const kind = verificationFor(params.scope);
      if (!kind || (kind === 'email_domain' && !domainIssuer)) return res.sendStatus(400);
      const { channel, issuerId } = routeFor(kind);
      const { rowCount } = await pool.query(
        `INSERT INTO vouch_contact_requests
           (interaction_id, token_digest, account_id, session_uid, client_id, channel, nonce, deadline, issuer_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, floor(extract(epoch from now())) + 300, $8)
         ON CONFLICT (interaction_id) DO UPDATE SET token_digest = excluded.token_digest
         WHERE vouch_contact_requests.receipt IS NULL AND vouch_contact_requests.deadline > extract(epoch from now())
           AND vouch_contact_requests.account_id = excluded.account_id
           AND vouch_contact_requests.client_id = excluded.client_id
           AND vouch_contact_requests.session_uid = excluded.session_uid
           AND vouch_contact_requests.channel = excluded.channel
           AND vouch_contact_requests.issuer_id = excluded.issuer_id`,
        [uid, hashToken(token), session.accountId, session.uid, params.client_id, channel,
          randomBytes(32).toString('hex'), issuerId],
      );
      if (!rowCount) return page(res.status(409), 'Handoff already started', '<p>Return to the sign-in tab to check verification or start a new sign-in.</p>');
      log(`[sso]    sign in started for site "${clientName(params.client_id)}" (${verificationFor(params.scope)})`);
      const target = new URL('/handoff', wallet);
      target.hash = new URLSearchParams({ token, sso: origin }).toString();
      res.redirect(303, target.href);
    });

    app.post(action + '/cancel', sameOrigin(origin), async (req, res) => {
      await details(req, res, promptName);
      return provider.interactionFinished(req, res, { error: 'access_denied' }, { mergeWithLastSubmission: false });
    });

    // P6 (AC-11): the contact page polls this and submits the check form by itself once the receipt is finalized.
    app.get(action + '/status', async (req, res) => {
      const { uid, session, params } = await details(req, res, promptName);
      const channel = verificationFor(params.scope);
      const row = await requestForInteraction(uid, session, params, channel);
      if (!row) return res.json({ state: 'waiting' });
      if (row.expired && !(row.receipt && row.in_grace)) return res.json({ state: 'expired' });
      if (row.grant_id) return res.json({ state: 'ready' });
      if (!row.receipt) return res.json({ state: 'waiting', ...(req.query.clock === '1' && {deadline:Number(row.deadline)}) });
      const result = await readReceipt(uid, row.receipt, channel);
      if (result?.status === 'finalized') return res.json({ state: 'ready' });
      res.json({ state: row.expired ? 'expired' : 'waiting' });
    });

    app.post(action + '/check', sameOrigin(origin), async (req, res) => {
      const { uid, session, params } = await details(req, res, promptName);
      const channel = verificationFor(params.scope);
      const row = await requestForInteraction(uid, session, params, channel);
      const complete = (grantId) => provider.interactionFinished(req, res, {
        consent: { grantId }, contactVerification: { grantId },
      }, { mergeWithLastSubmission: true });
      const expired = () => provider.interactionFinished(req, res, {
        error: 'access_denied', error_description: 'Contact verification expired',
      }, { mergeWithLastSubmission: false });
      // #43: past the deadline, only a registered receipt still inside the grace window is looked at again.
      if (row?.expired && !(row.receipt && row.in_grace)) return expired();
      if (row?.grant_id) return complete(row.grant_id);
      if (!row?.receipt) return render(res, params.scope, uid, 'Finish the steps in the wallet, then check again.');

      const result = await readReceipt(uid, row.receipt, channel, { fresh: true });
      if (result?.status !== 'finalized' && row.expired) return expired();
      if (result?.status !== 'finalized') {
        return render(res, params.scope, uid, result?.status === 'pending'
          ? 'The receipt is still pending.' : 'The receipt reader is unavailable. Try checking again.');
      }

      const grant = new provider.Grant({ accountId: session.accountId, clientId: params.client_id });
      grant.addOIDCScope('openid ' + contactClaims[channel]);
      const grantId = await grant.save();
      const { rowCount } = await pool.query(
        `UPDATE vouch_contact_requests SET grant_id = $2, completed_at = now()
         WHERE interaction_id = $1 AND grant_id IS NULL AND deadline + $3 > extract(epoch from now())`,
        [uid, grantId, graceSeconds],
      );
      if (rowCount) {
        log(`[sso]    receipt ${maskHex(row.receipt)} found on chain, grant given`);
        return complete(grantId);
      }
      await grant.destroy();
      const { rows: [updated] } = await pool.query(
        'SELECT grant_id FROM vouch_contact_requests WHERE interaction_id = $1', [uid],
      );
      return updated?.grant_id ? complete(updated.grant_id) : expired();
    });
  }

  function render(res, scope, uid, status = '') {
    const kind = verificationFor(scope);
    const label = kind === 'sms' ? 'phone number' : 'email address';
    const headline = kind === 'email_domain' ? 'Verify approved email domain' : 'Verify your ' + label;
    const explanation = kind === 'email_domain' ? 'Your address must meet the domain issuer’s policy.'
      : 'The app will receive a confirmation that you control this ' + label + '.';
    const path = '/interaction/' + encodeURIComponent(uid) + '/contact/';
    return page(res, headline, '<p>' + explanation + '</p>' + learnsBlock(kind) + '<p role="status" id="contact-status" data-status-url="'
      + esc(path + 'status') + '">' + status + '</p>'
      + '<form method="post" action="' + path + 'start" target="_blank" rel="noopener"><button>Open wallet</button></form>'
      + '<form method="post" action="' + path + 'check"><button>Check verification</button></form>'
      + '<form method="post" action="' + path + 'cancel"><button>Cancel verification</button></form>'
      + '<script defer src="/contact-poll.js"></script>');
  }

  return { policy, promptName, verifiedChannel, mount, render, graceSeconds };
}
