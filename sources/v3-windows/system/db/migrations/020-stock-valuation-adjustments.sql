-- Value-only movements never change quantities, cash, sales, or historical issues.
CREATE TABLE IF NOT EXISTS stock_valuation_adjustments (
  id UUID PRIMARY KEY,
  material_id UUID NOT NULL REFERENCES materials(id),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  source_id UUID NOT NULL,
  operation_id UUID NOT NULL,
  quantity NUMERIC(18,4) NOT NULL CHECK (quantity > 0),
  unit_price_piasters BIGINT NOT NULL CHECK (unit_price_piasters > 0),
  previous_piasters BIGINT NOT NULL CHECK (previous_piasters >= 0),
  new_piasters BIGINT NOT NULL CHECK (new_piasters >= 0),
  delta_piasters BIGINT NOT NULL,
  valued_at TIMESTAMPTZ NOT NULL,
  actor_id UUID NOT NULL REFERENCES users(id),
  posting_status TEXT NOT NULL CHECK (posting_status IN ('pending_mapping','posted')),
  journal_id UUID REFERENCES journal_entries(id),
  UNIQUE (source_id, material_id, warehouse_id),
  CHECK (new_piasters = previous_piasters + delta_piasters)
);
CREATE INDEX IF NOT EXISTS stock_valuation_position_idx ON stock_valuation_adjustments(warehouse_id,material_id);
ALTER TABLE inventory_revaluation_history ADD COLUMN IF NOT EXISTS posting_status TEXT NOT NULL DEFAULT 'pending_mapping'
  CHECK (posting_status IN ('pending_mapping','posted'));
ALTER TABLE inventory_revaluation_history ADD COLUMN IF NOT EXISTS journal_id UUID REFERENCES journal_entries(id);
