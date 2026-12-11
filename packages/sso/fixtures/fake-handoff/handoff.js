import { randomBytes } from 'node:crypto';
import express from 'express';
import { opaque, site } from '../../src/http.js';

const handoffPath = '/v1/handoff/:handoffToken';
const receiptPath = handoffPath + '/receipt';

export function createFakeHandoff({ ssoOrigin, walletOrigin, now = Date.now }) {
  const request = {
    version: 1,
    handoffToken: opaque(),
    channel: 'email',
    nonce: randomBytes(32).toString('hex'),
    deadline: Math.floor(now() / 1000) + 300,
    ssoOrigin,
  };
  const walletUrl = new URL('/handoff', walletOrigin);
  walletUrl.hash = new URLSearchParams({ token: request.handoffToken, sso: ssoOrigin }).toString();

  const app = site(ssoOrigin);
  app.set('etag', false);
  let registeredReceipt;

  function allowWallet(req, res, next) {
    res.vary('Origin');
    const origin = req.get('Origin');
    if (origin !== undefined && origin !== walletOrigin) return res.sendStatus(403);
    if (origin === walletOrigin) res.set('Access-Control-Allow-Origin', walletOrigin);
    next();
  }

  function checkToken(req, res, next) {
    if (req.params.handoffToken !== request.handoffToken) return res.sendStatus(404);
    if (registeredReceipt !== undefined || now() >= request.deadline * 1000) return res.sendStatus(410);
    next();
  }

  app.options([handoffPath, receiptPath], allowWallet, (_req, res) => {
    res.set('Access-Control-Allow-Methods', 'GET, POST');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.sendStatus(204);
  });
  app.get(handoffPath, allowWallet, checkToken, (_req, res) => res.json(request));

  // Parse before checking the token so validation and consumption run together,
  // even when two requests finish reading their bodies at the same time.
  app.post(receiptPath, allowWallet, express.json({ limit: '1kb' }), checkToken, (req, res) => {
    const expectedReceipt = req.body?.expectedReceipt;
    if (typeof expectedReceipt !== 'string' || !/^[a-f0-9]{64}$/.test(expectedReceipt)) {
      return res.sendStatus(400);
    }
    registeredReceipt = expectedReceipt;
    res.sendStatus(204);
  });
  app.use((_error, _req, res, _next) => res.sendStatus(400));

  return { app, walletUrl };
}
