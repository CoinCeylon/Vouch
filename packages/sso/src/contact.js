import { createHash, randomBytes } from 'node:crypto';
import express from 'express';
import { errors, interactionPolicy } from 'oidc-provider';
import { opaque, page, sameOrigin } from './http.js';

export const contactClaims = { email: 'verified_email_control', sms: 'verified_phone_control' };
export const contactScopes = Object.values(contactClaims);
const promptName = 'contact_verification';
const handoff = '/v1/handoff/:token';
const hashToken = (token) => createHash('sha256').update(token).digest('hex');

function channelFor(scope = '') {
  const scopes = new Set(scope.split(' '));
  const email = scopes.has(contactClaims.email);
  const sms = scopes.has(contactClaims.sms);
  if (email && sms) throw new errors.InvalidScope('Request one contact verification scope at a time');
  return email ? 'email' : sms ? 'sms' : undefined;
}

export function createContactVerification({ pool, origin, walletOrigin, contractAddress, receiptReader }) {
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
      `SELECT channel FROM vouch_contact_requests WHERE grant_id = $1
       AND account_id = $2 AND session_uid = $3 AND client_id = $4`,
      [grantId, account, sessionUid, client],
    );
    return record?.channel;
  }

  const policy = interactionPolicy.base();
  policy.add(new interactionPolicy.Prompt({ name: promptName }, new interactionPolicy.Check(
    'contact_verification_required', 'Contact verification is required', async (ctx) => {
      const channel = channelFor(ctx.oidc.params.scope);
      if (!channel) return false;
      const { result, grant, session, client } = ctx.oidc;
      const grantId = result?.contactVerification?.grantId;
      return !grantId || grantId !== grant.jti ||
        await verifiedChannel(grantId, session.accountId, session.uid, client.clientId) !== channel;
    },
  )));

  async function requestForToken(token) {
    const { rows: [record] } = await pool.query(
      `SELECT interaction_id, channel, nonce, deadline, receipt,
              deadline <= extract(epoch from now()) AS expired
       FROM vouch_contact_requests WHERE token_digest = $1`, [hashToken(token)],
    );
    return record;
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
        nonce: row.nonce, deadline: Number(row.deadline), ssoOrigin: origin });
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
        res.sendStatus(rowCount ? 204 : 410);
      } catch (error) {
        if (error.code !== '23505') throw error;
        res.sendStatus(409);
      }
    });

    app.post(action + '/start', sameOrigin(origin), async (req, res) => {
      const { uid, session, params } = await details(req, res, promptName);
      const token = opaque();
      const { rowCount } = await pool.query(
        `INSERT INTO vouch_contact_requests
           (interaction_id, token_digest, account_id, session_uid, client_id, channel, nonce, deadline)
         VALUES ($1, $2, $3, $4, $5, $6, $7, floor(extract(epoch from now())) + 300)
         ON CONFLICT (interaction_id) DO UPDATE SET token_digest = excluded.token_digest
         WHERE vouch_contact_requests.receipt IS NULL AND vouch_contact_requests.deadline > extract(epoch from now())
           AND vouch_contact_requests.account_id = excluded.account_id
           AND vouch_contact_requests.client_id = excluded.client_id
           AND vouch_contact_requests.session_uid = excluded.session_uid`,
        [uid, hashToken(token), session.accountId, session.uid, params.client_id, channelFor(params.scope),
          randomBytes(32).toString('hex')],
      );
      if (!rowCount) return page(res.status(409), 'Handoff already started', '<p>Return to the sign-in tab to check verification or start a new sign-in.</p>');
      const target = new URL('/handoff', wallet);
      target.hash = new URLSearchParams({ token, sso: origin }).toString();
      res.redirect(303, target.href);
    });

    app.post(action + '/cancel', sameOrigin(origin), async (req, res) => {
      await details(req, res, promptName);
      return provider.interactionFinished(req, res, { error: 'access_denied' }, { mergeWithLastSubmission: false });
    });

    app.post(action + '/check', sameOrigin(origin), async (req, res) => {
      const { uid, session, params } = await details(req, res, promptName);
      const channel = channelFor(params.scope);
      const { rows: [row] } = await pool.query(
        `SELECT receipt, grant_id, deadline <= extract(epoch from now()) AS expired
         FROM vouch_contact_requests WHERE interaction_id = $1 AND account_id = $2
         AND session_uid = $3 AND client_id = $4 AND channel = $5`,
        [uid, session.accountId, session.uid, params.client_id, channel],
      );
      const complete = (grantId) => provider.interactionFinished(req, res, {
        consent: { grantId }, contactVerification: { grantId },
      }, { mergeWithLastSubmission: true });
      const expired = () => provider.interactionFinished(req, res, {
        error: 'access_denied', error_description: 'Contact verification expired',
      }, { mergeWithLastSubmission: false });
      if (row?.expired) return expired();
      if (row?.grant_id) return complete(row.grant_id);
      if (!row?.receipt) return render(res, params.scope, uid, 'Finish the steps in the wallet, then check again.');

      let result;
      try {
        result = await receiptReader.check({ expectedReceipt: row.receipt, channel, network: 'preprod', contractAddress });
      } catch {
        result = { status: 'unavailable' };
      }
      if (result?.status !== 'finalized') {
        return render(res, params.scope, uid, result?.status === 'pending'
          ? 'The receipt is still pending.' : 'The receipt reader is unavailable. Try checking again.');
      }

      const grant = new provider.Grant({ accountId: session.accountId, clientId: params.client_id });
      grant.addOIDCScope('openid ' + contactClaims[channel]);
      const grantId = await grant.save();
      const { rowCount } = await pool.query(
        `UPDATE vouch_contact_requests SET grant_id = $2, completed_at = now()
         WHERE interaction_id = $1 AND grant_id IS NULL AND deadline > extract(epoch from now())`,
        [uid, grantId],
      );
      if (rowCount) return complete(grantId);
      await grant.destroy();
      const { rows: [updated] } = await pool.query(
        'SELECT grant_id FROM vouch_contact_requests WHERE interaction_id = $1', [uid],
      );
      return updated?.grant_id ? complete(updated.grant_id) : expired();
    });
  }

  function render(res, scope, uid, status = '') {
    const label = channelFor(scope) === 'email' ? 'email address' : 'phone number';
    const path = '/interaction/' + encodeURIComponent(uid) + '/contact/';
    return page(res, 'Verify your ' + label, '<p>The app will receive a confirmation that you control this '
      + label + '.</p><p role="status">' + status + '</p>'
      + '<form method="post" action="' + path + 'start" target="_blank" rel="noopener"><button>Open wallet</button></form>'
      + '<form method="post" action="' + path + 'check"><button>Check verification</button></form>'
      + '<form method="post" action="' + path + 'cancel"><button>Cancel verification</button></form>');
  }

  return { policy, promptName, verifiedChannel, mount, render };
}
