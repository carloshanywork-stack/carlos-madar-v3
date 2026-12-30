CREATE TABLE IF NOT EXISTS workshop_quality_decisions (
  id UUID PRIMARY KEY,
  workshop_order_id UUID NOT NULL REFERENCES workshop_orders(id),
  decision TEXT NOT NULL CHECK (decision IN ('approved','rework')),
  photo_file_id UUID REFERENCES files(id),
  reason TEXT NOT NULL CHECK (length(trim(reason)) >= 3),
  decided_by UUID NOT NULL REFERENCES users(id),
  operation_id UUID NOT NULL UNIQUE,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (decision <> 'approved' OR photo_file_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS workshop_quality_decisions_order_idx
  ON workshop_quality_decisions(workshop_order_id, decided_at DESC);
INSERT INTO role_permissions (role_id, permission_id)
  SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
  WHERE r.code='operations' AND p.code='file.upload'
  ON CONFLICT DO NOTHING;
