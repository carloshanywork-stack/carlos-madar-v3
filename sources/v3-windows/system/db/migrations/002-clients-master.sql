-- Additive migration 002: Stage 04 Client master phones, unlimited branches/addresses.
-- Does not alter existing tables, IDs, or the fingerprint of db/design/*.sql.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  description TEXT
);

CREATE TABLE IF NOT EXISTS client_phones (
  id UUID PRIMARY KEY,
  client_id UUID NOT NULL REFERENCES clients(id),
  raw_phone TEXT NOT NULL,
  normalized_phone TEXT NOT NULL UNIQUE,
  label TEXT,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_client_phones_client
  ON client_phones (client_id, is_primary DESC, created_at ASC);

CREATE TABLE IF NOT EXISTS client_branches (
  id UUID PRIMARY KEY,
  client_id UUID NOT NULL REFERENCES clients(id),
  label TEXT NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 120),
  address TEXT NOT NULL CHECK (char_length(btrim(address)) BETWEEN 1 AND 500),
  notes TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_client_branches_client
  ON client_branches (client_id, active DESC, created_at ASC);
