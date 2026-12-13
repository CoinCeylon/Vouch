// P6: the relay's HTTP API (P6-T01 index "Wallet to relay"). CORS for the wallet origin only, no credentials.
// Every route except GET /health checks the Host header (relay.localhost:3006 by default).
import express from 'express';

export function createRelayApp({ relay, host = 'relay.localhost:3006', walletOrigin = 'http://localhost:5173' }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    if (req.method === 'GET' && req.path === '/health') return next(); // Docker healthcheck calls it as localhost
    if (req.get('host') !== host) return res.sendStatus(400);
    res.vary('Origin');
    const origin = req.get('Origin');
    if (origin !== undefined && origin !== walletOrigin) return res.sendStatus(403);
    if (origin === walletOrigin) res.set('Access-Control-Allow-Origin', walletOrigin);
    next();
  });
  app.get('/health', (req, res) => {
    if (req.get('Origin') === walletOrigin) res.set('Access-Control-Allow-Origin', walletOrigin);
    res.json(relay.health());
  });
  app.options(['/v1/claims', '/v1/claims/:id'], (_req, res) => res.set({
    'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600',
  }).sendStatus(204));
  app.post('/v1/claims', express.json({ limit: '8kb' }), async (req, res) => {
    const out = await relay.submit(req.body, req.socket.remoteAddress ?? 'unknown');
    res.status(out.status).json(out.body);
  });
  app.get('/v1/claims/:id', (req, res) => {
    const out = relay.get(req.params.id);
    res.status(out.status).json(out.body);
  });
  app.use((_req, res) => res.sendStatus(404));
  // Never echo the request (it holds the wallet secret) in an error.
  app.use((err, _req, res, _next) => res.status(err?.status === 400 || err?.type === 'entity.parse.failed' ? 400 : 500)
    .json({ error: err?.type === 'entity.parse.failed' ? 'bad_request' : 'internal' }));
  return app;
}
