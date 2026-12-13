CREATE TABLE IF NOT EXISTS vouch_contact_requests (
  interaction_id text PRIMARY KEY,
  token_digest text NOT NULL UNIQUE,
  account_id text NOT NULL,
  session_uid text NOT NULL,
  client_id text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('email', 'sms')),
  nonce text NOT NULL,
  deadline bigint NOT NULL,
  receipt text,
  grant_id text UNIQUE,
  completed_at timestamptz,
  CHECK ((grant_id IS NULL) = (completed_at IS NULL))
);

CREATE INDEX IF NOT EXISTS vouch_contact_expiry ON vouch_contact_requests (deadline);

-- Keep only the digest reserved after the request expires.
CREATE TABLE IF NOT EXISTS vouch_contact_receipt_reservations (
  digest text PRIMARY KEY
);
