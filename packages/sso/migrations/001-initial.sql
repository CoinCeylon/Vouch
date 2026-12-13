CREATE TABLE IF NOT EXISTS vouch_accounts (
  id text PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS vouch_passkeys (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES vouch_accounts(id),
  public_key bytea NOT NULL,
  counter bigint NOT NULL,
  revision bigint NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS vouch_ceremonies (
  interaction_id text PRIMARY KEY,
  ceremony text NOT NULL,
  account_id text NOT NULL,
  challenge text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS vouch_ceremonies_expiry ON vouch_ceremonies(expires_at);

CREATE TABLE IF NOT EXISTS vouch_oidc (
  model text NOT NULL,
  id text NOT NULL,
  payload jsonb NOT NULL,
  expires_at timestamptz,
  consumed_at bigint,
  PRIMARY KEY (model, id)
);
CREATE INDEX IF NOT EXISTS vouch_oidc_uid ON vouch_oidc(model, (payload->>'uid'));
CREATE INDEX IF NOT EXISTS vouch_oidc_user_code ON vouch_oidc(model, (payload->>'userCode'));
CREATE INDEX IF NOT EXISTS vouch_oidc_grant ON vouch_oidc((payload->>'grantId'));
CREATE INDEX IF NOT EXISTS vouch_oidc_expiry ON vouch_oidc(expires_at);
