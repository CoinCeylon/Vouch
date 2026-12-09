import { VouchError } from '@vouch/sdk';
import { consume, expireEntries, opaque, page, safeError, sameOrigin, site, ttl } from '@vouch/sso/http';

export async function createReferenceApp({ issuer, id, secret, redirectUri, postLogoutRedirectUri, createClient }) {
  const appOrigin = new URL(redirectUri).origin;
  const pending = new Map();
  const sessions = new Map();
  expireEntries(pending, sessions);

  const client = await createClient({
    issuer: new URL(issuer), clientId: id, clientSecret: secret, redirectUri: new URL(redirectUri),
    postLogoutRedirectUri: new URL(postLogoutRedirectUri), allowLoopbackHttp: true,
    transactions: {
      async save(state, browserBinding, record) {
        pending.set(state, { browserBinding, record, expires: record.expiresAt });
      },
      async take(state, browserBinding) {
        if (pending.get(state)?.browserBinding !== browserBinding) return undefined;
        return consume(pending, state)?.record;
      },
    },
  });

  const app = site(appOrigin, [issuer]);
  const cookie = { httpOnly: true, sameSite: 'lax', path: '/' };
  function readCookie(req, name) {
    return req.headers.cookie?.match(new RegExp('(?:^|; *)' + name + '=([A-Za-z0-9_-]{43})(?=;|$)'))?.[1];
  }

  app.get('/', (req, res) => {
    const session = sessions.get(readCookie(req, 'app_session'));
    if (session?.expires > Date.now()) {
      return page(res, 'Signed in', '<p>Pairwise account ID <code>' + session.subject + '</code></p>'
        + '<form method="post" action="/login/fresh"><button>Use a fresh passkey</button></form>'
        + '<form method="post" action="/logout"><button>Sign out</button></form>');
    }
    page(res, 'Reference app', '<form method="post" action="/login"><button>Sign in</button></form>');
  });

  app.post(['/login', '/login/fresh'], sameOrigin(appOrigin), async (req, res) => {
    const browserBinding = readCookie(req, 'app_login') ?? opaque();
    const target = await client.beginSignIn({ browserBinding, forceReauth: req.path === '/login/fresh' });
    res.cookie('app_login', browserBinding, { ...cookie, maxAge: ttl });
    res.redirect(303, target.href);
  });

  app.get('/callback', async (req, res) => {
    try {
      const callbackUrl = new URL(redirectUri);
      callbackUrl.search = req.originalUrl.slice(req.path.length);
      const result = await client.completeSignIn({ callbackUrl, browserBinding: readCookie(req, 'app_login') });
      if (!/^[A-Za-z0-9_-]{43}$/.test(result.subject)) throw new Error('Invalid subject');
      sessions.delete(readCookie(req, 'app_session'));
      const session = opaque();
      sessions.set(session, { ...result, expires: Date.now() + 3600_000 });
      res.cookie('app_session', session, { ...cookie, maxAge: 3600_000 });
      res.redirect(303, '/');
    } catch (error) {
      const denial = (error instanceof VouchError && error.code === 'access_denied') || error.error === 'access_denied';
      page(res.status(denial ? 403 : 400), denial ? 'Sign-in denied' : 'Sign-in failed',
        '<p><a href="/">Return to the app</a></p>');
    }
  });

  app.post('/logout', sameOrigin(appOrigin), (req, res) => {
    const session = consume(sessions, readCookie(req, 'app_session'));
    res.clearCookie('app_session', cookie);
    res.clearCookie('app_login', cookie);
    res.redirect(303, session ? client.logout({ logoutHint: session.logoutHint }).href : '/signed-out');
  });
  app.get('/signed-out', (_req, res) => page(res, 'Signed out', '<p><a href="/">Return to the app</a></p>'));
  app.use(safeError);
  return app;
}
