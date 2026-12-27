ALTER TABLE workshop_orders ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ;
ALTER TABLE workshop_orders ADD COLUMN IF NOT EXISTS manufacturing_started_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS workshop_material_issues (
  id UUID PRIMARY KEY,
  workshop_order_id UUID NOT NULL REFERENCES workshop_orders(id),
  material_id UUID NOT NULL REFERENCES materials(id),
  planned_quantity NUMERIC(18,4) NOT NULL CHECK (planned_quantity>0),
  issued_quantity NUMERIC(18,4) NOT NULL CHECK (issued_quantity>=0),
  shortage_id UUID REFERENCES material_shortages(id),
  status TEXT NOT NULL CHECK (status IN ('open','reconciled')),
  actual_consumed NUMERIC(18,4), scrap_quantity NUMERIC(18,4), returned_quantity NUMERIC(18,4),
  reconciliation JSONB, reconciled_by UUID REFERENCES users(id), reconciled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(workshop_order_id,material_id), CHECK (issued_quantity<=planned_quantity)
);
CREATE INDEX IF NOT EXISTS workshop_material_issues_open_idx ON workshop_material_issues(material_id,status);
