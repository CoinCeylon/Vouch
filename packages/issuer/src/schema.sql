CREATE TABLE IF NOT EXISTS issuer_challenges (
  id text PRIMARY KEY,
  channel text NOT NULL CHECK (channel IN ('email', 'sms')),
  commitment text NOT NULL,
  code_digest text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  consumed_at timestamptz
);

CREATE TABLE IF NOT EXISTS issuer_deliveries (
  destination_digest text NOT NULL,
  ip_digest text NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS issuer_deliveries_destination ON issuer_deliveries (destination_digest, sent_at);
CREATE INDEX IF NOT EXISTS issuer_deliveries_ip ON issuer_deliveries (ip_digest, sent_at);
