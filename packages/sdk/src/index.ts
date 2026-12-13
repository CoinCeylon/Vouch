import * as oidc from 'openid-client';

export type ContactChannel = 'email' | 'sms';
export type ContactVerification = ContactChannel | 'email_domain';
const contactScopes = { email: 'verified_email_control', sms: 'verified_phone_control', email_domain: 'verified_email_domain' };

export interface LoginTransaction {
  verifier: string;
  nonce: string;
  forceReauth: boolean;
  verification?: ContactVerification;
  expiresAt: number;
}

export interface TransactionStore {
  save(state: string, browserBinding: string, transaction: LoginTransaction): Promise<void>;
  /** Delete and return the transaction only if both state and browser binding match. */
  take(state: string, browserBinding: string): Promise<LoginTransaction | undefined>;
}

export interface VouchClientConfig {
  issuer: URL;
  clientId: string;
  clientSecret: string;
  redirectUri: URL;
  postLogoutRedirectUri: URL;
  transactions: TransactionStore;
  allowLoopbackHttp?: boolean;
}

export interface SignInResult {
  issuer: string;
  subject: string;
  authenticatedAt: number;
  logoutHint: string;
  verification?: ContactVerification;
}

export class VouchError extends Error {
  constructor(public readonly code: 'access_denied' | 'invalid_callback' | 'provider_unavailable', cause?: unknown) {
    super(code, { cause });
    this.name = 'VouchError';
  }
}

export async function createVouchClient(options: VouchClientConfig) {
  const { issuer, clientId, clientSecret, transactions } = options;
  const redirectUri = options.redirectUri.href;
  const postLogoutRedirectUri = options.postLogoutRedirectUri.href;
  const loopback = (url: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || url.hostname.endsWith('.localhost');
  for (const url of [issuer, options.redirectUri, options.postLogoutRedirectUri]) {
    if (url.username || url.password || url.hash || (url.protocol !== 'https:'
      && !(options.allowLoopbackHttp && url.protocol === 'http:' && loopback(url)))) {
      throw new TypeError('OIDC URLs must use HTTPS or explicitly enabled loopback HTTP');
    }
  }
  if (options.redirectUri.search || options.postLogoutRedirectUri.search || issuer.search) {
    throw new TypeError('Configure OIDC URLs without query parameters');
  }

  let client: oidc.Configuration;
  try {
    client = await oidc.discovery(issuer, clientId, clientSecret, oidc.ClientSecretBasic(clientSecret), {
      execute: options.allowLoopbackHttp && issuer.protocol === 'http:'
        ? [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks]
        : [oidc.enableNonRepudiationChecks],
    });
  } catch (cause) {
    throw new VouchError('provider_unavailable', cause);
  }

  return {
    async beginSignIn({ browserBinding, forceReauth = false, verification }: {
      browserBinding: string; forceReauth?: boolean; verification?: ContactVerification;
    }): Promise<URL> {
      if (verification !== undefined && verification !== 'email' && verification !== 'sms' && verification !== 'email_domain') {
        throw new TypeError('Unknown contact verification');
      }
      if (!browserBinding) throw new TypeError('A browser binding is required');
      const state = oidc.randomState();
      const verifier = oidc.randomPKCECodeVerifier();
      const nonce = oidc.randomNonce();
      const codeChallenge = await oidc.calculatePKCECodeChallenge(verifier);
      const lifetime = verification ? 900_000 : 300_000;
      await transactions.save(state, browserBinding, { verifier, nonce, forceReauth, verification, expiresAt: Date.now() + lifetime });
      return oidc.buildAuthorizationUrl(client, {
        redirect_uri: redirectUri, response_type: 'code', scope: verification ? 'openid ' + contactScopes[verification] : 'openid',
        code_challenge_method: 'S256', code_challenge: codeChallenge, nonce, state,
        ...(forceReauth ? { prompt: 'login', max_age: '0' } : {}),
      });
    },

    async completeSignIn({ callbackUrl, browserBinding }: { callbackUrl: URL; browserBinding: string }): Promise<SignInResult> {
      const callback = new URL(callbackUrl);
      const states = callback.searchParams.getAll('state');
      callback.search = '';
      const state = states[0];
      if (callback.href !== redirectUri || !browserBinding || states.length !== 1 || !state) {
        throw new VouchError('invalid_callback');
      }
      const transaction = await transactions.take(state, browserBinding);
      if (!transaction || transaction.expiresAt <= Date.now()) throw new VouchError('invalid_callback');
      try {
        const tokens = await oidc.authorizationCodeGrant(client, callbackUrl, {
          expectedState: state, expectedNonce: transaction.nonce, pkceCodeVerifier: transaction.verifier,
          ...(transaction.forceReauth ? { maxAge: 0 } : {}),
        });
        const claims = tokens.claims();
        if (!tokens.id_token || !claims?.sub || !Number.isInteger(claims.auth_time) || claims.auth_time === undefined) {
          throw new VouchError('invalid_callback');
        }
        const verification = transaction.verification;
        if (verification && claims[contactScopes[verification]] !== true) {
          throw new VouchError('invalid_callback');
        }
        return { issuer: claims.iss, subject: claims.sub, authenticatedAt: claims.auth_time, logoutHint: tokens.id_token,
          ...(verification && { verification }) };
      } catch (cause) {
        if (cause instanceof VouchError) throw cause;
        if (cause instanceof oidc.AuthorizationResponseError && cause.error === 'access_denied') {
          throw new VouchError('access_denied', cause);
        }
        const code = cause instanceof oidc.ClientError ? cause.code : undefined;
        if (cause instanceof TypeError || code === 'OAUTH_TIMEOUT' || code === 'OAUTH_RESPONSE_IS_NOT_CONFORM') {
          throw new VouchError('provider_unavailable', cause);
        }
        throw new VouchError('invalid_callback', cause);
      }
    },

    logout({ logoutHint }: { logoutHint: string }): URL {
      return oidc.buildEndSessionUrl(client, { id_token_hint: logoutHint, post_logout_redirect_uri: postLogoutRedirectUri });
    },
  };
}
