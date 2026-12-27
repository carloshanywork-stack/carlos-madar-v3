-- Immutable financial report versions for comparing later adjustments.
CREATE TABLE IF NOT EXISTS financial_report_snapshots (
  id UUID PRIMARY KEY,
  filters JSONB NOT NULL,
  report_json JSONB NOT NULL,
  reason TEXT NOT NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  operation_id UUID NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS financial_report_snapshots_created ON financial_report_snapshots(created_at DESC);
