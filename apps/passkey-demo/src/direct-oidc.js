import * as oidc from 'openid-client';

// This app uses OIDC discovery and the upstream client directly.
export async function createDirectClient({ issuer, clientId, clientSecret, redirectUri, postLogoutRedirectUri, transactions }) {
  const client = await oidc.discovery(issuer, clientId, clientSecret, oidc.ClientSecretBasic(clientSecret), {
    execute: [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks],
  });
  return {
    async beginSignIn({ browserBinding, forceReauth }) {
      const state = oidc.randomState();
      const nonce = oidc.randomNonce();
      const verifier = oidc.randomPKCECodeVerifier();
      await transactions.save(state, browserBinding, { verifier, nonce, forceReauth, expiresAt: Date.now() + 300_000 });
      return oidc.buildAuthorizationUrl(client, {
        response_type: 'code', scope: 'openid', redirect_uri: redirectUri.href, state, nonce,
        code_challenge_method: 'S256', code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        ...(forceReauth ? { prompt: 'login', max_age: '0' } : {}),
      });
    },
    async completeSignIn({ callbackUrl, browserBinding }) {
      const states = callbackUrl.searchParams.getAll('state');
      if (states.length !== 1 || !browserBinding) throw new Error('Invalid callback');
      const [state] = states;
      const pending = await transactions.take(state, browserBinding);
      if (!pending) throw new Error('Invalid callback');
      const tokens = await oidc.authorizationCodeGrant(client, callbackUrl, {
        expectedState: state, expectedNonce: pending.nonce, pkceCodeVerifier: pending.verifier,
        ...(pending.forceReauth ? { maxAge: 0 } : {}),
      });
      const claims = tokens.claims();
      if (!tokens.id_token || !claims?.sub || !Number.isInteger(claims.auth_time)) throw new Error('Missing claims');
      return { subject: claims.sub, authenticatedAt: claims.auth_time, logoutHint: tokens.id_token };
    },
    logout({ logoutHint }) {
      return oidc.buildEndSessionUrl(client, {
        id_token_hint: logoutHint, post_logout_redirect_uri: postLogoutRedirectUri.href,
      });
    },
  };
}
