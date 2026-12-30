CREATE TABLE IF NOT EXISTS material_quality_reviews (
  id UUID PRIMARY KEY,
  purchase_id UUID REFERENCES workshop_material_purchases(id),
  offcut_id UUID REFERENCES offcuts(id),
  quantity NUMERIC(18,4),
  value_piasters BIGINT NOT NULL CHECK (value_piasters >= 0),
  observations JSONB NOT NULL DEFAULT '{}'::jsonb,
  reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','released','scrapped')),
  reported_by UUID NOT NULL REFERENCES users(id),
  reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  report_operation_id UUID NOT NULL UNIQUE,
  decided_by UUID REFERENCES users(id),
  decided_at TIMESTAMPTZ,
  decision_reason TEXT,
  decision_operation_id UUID UNIQUE,
  CHECK ((purchase_id IS NOT NULL AND offcut_id IS NULL AND quantity > 0)
      OR (purchase_id IS NULL AND offcut_id IS NOT NULL AND quantity IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS material_quality_one_pending_offcut
  ON material_quality_reviews(offcut_id) WHERE status='pending' AND offcut_id IS NOT NULL;
