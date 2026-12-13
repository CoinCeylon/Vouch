ALTER TABLE vouch_contact_requests
  ADD COLUMN IF NOT EXISTS issuer_id text NOT NULL DEFAULT 'contact-otp'
  CHECK (issuer_id = 'contact-otp' OR (issuer_id = 'domain-policy' AND channel = 'email'));
