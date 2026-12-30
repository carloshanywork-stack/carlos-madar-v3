-- Additive migration 001: Stage 03 Command Center saved layouts and decision rules.
-- Does not alter existing tables, IDs, or the fingerprint of db/design/*.sql.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  description TEXT
);

CREATE TABLE IF NOT EXISTS dashboard_layouts (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id),
  device_scope TEXT NOT NULL,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  layout_json JSONB NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_dashboard_layouts_active
  ON dashboard_layouts (user_id, device_scope)
  WHERE is_active = TRUE AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS ix_dashboard_layouts_owner
  ON dashboard_layouts (user_id, device_scope, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS decision_rules (
  id UUID PRIMARY KEY,
  rule_key TEXT NOT NULL CHECK (rule_key ~ '^[a-z][a-z0-9_.-]{1,63}$'),
  scope_level TEXT NOT NULL CHECK (scope_level IN ('global', 'category', 'material', 'client', 'order')),
  scope_ref TEXT,
  specificity SMALLINT NOT NULL CHECK (specificity BETWEEN 0 AND 4),
  priority INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 1000),
  label TEXT NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 120),
  threshold_value JSONB NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by UUID REFERENCES users(id),
  updated_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((scope_level = 'global' AND scope_ref IS NULL) OR (scope_level <> 'global' AND scope_ref IS NOT NULL AND char_length(btrim(scope_ref)) > 0))
);

CREATE INDEX IF NOT EXISTS ix_decision_rules_lookup
  ON decision_rules (rule_key, scope_level, active, priority DESC);
