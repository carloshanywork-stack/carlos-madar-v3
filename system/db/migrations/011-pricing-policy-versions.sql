-- Immutable pricing policy versions. Activation is the highest version number.
CREATE TABLE IF NOT EXISTS pricing_policy_versions (
  version INTEGER PRIMARY KEY CHECK (version > 0),
  config JSONB NOT NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reason TEXT NOT NULL
);
