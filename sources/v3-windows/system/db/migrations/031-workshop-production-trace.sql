CREATE TABLE IF NOT EXISTS workshop_sheet_settlements (
  id UUID PRIMARY KEY, workshop_order_id UUID NOT NULL REFERENCES workshop_orders(id),
  purchase_id UUID NOT NULL REFERENCES workshop_material_purchases(id), sheet_index INTEGER NOT NULL CHECK(sheet_index>=0),
  geometry JSONB NOT NULL, consumption_allocation_id UUID NOT NULL REFERENCES workshop_material_cost_allocations(id),
  consumed_piasters BIGINT NOT NULL CHECK(consumed_piasters>=0), remainder_piasters BIGINT NOT NULL CHECK(remainder_piasters>=0),
  operation_id UUID NOT NULL UNIQUE, recorded_by UUID NOT NULL REFERENCES users(id), recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(purchase_id,sheet_index)
);
CREATE TABLE IF NOT EXISTS workshop_production_events (
  id UUID PRIMARY KEY, workshop_order_id UUID NOT NULL REFERENCES workshop_orders(id), quote_item_id UUID NOT NULL REFERENCES quote_items(id),
  kind TEXT NOT NULL CHECK(kind IN ('produced','rework_open','rework_close')), quantity NUMERIC(18,4) NOT NULL CHECK(quantity>0),
  cycle_id UUID, reason TEXT NOT NULL CHECK(length(trim(reason))>=3), operation_id UUID NOT NULL UNIQUE,
  recorded_by UUID NOT NULL REFERENCES users(id), recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK((kind='produced' AND cycle_id IS NULL) OR (kind<>'produced' AND cycle_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS workshop_rework_open_once ON workshop_production_events(cycle_id) WHERE kind='rework_open';
CREATE UNIQUE INDEX IF NOT EXISTS workshop_rework_close_once ON workshop_production_events(cycle_id) WHERE kind='rework_close';
CREATE TABLE IF NOT EXISTS workshop_rework_cost_reviews (
  cycle_id UUID PRIMARY KEY, workshop_order_id UUID NOT NULL REFERENCES workshop_orders(id),
  allocation_id UUID UNIQUE REFERENCES workshop_material_cost_allocations(id), reason TEXT NOT NULL CHECK(length(trim(reason))>=3),
  reviewed_by UUID NOT NULL REFERENCES users(id), operation_id UUID NOT NULL UNIQUE, reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS workshop_production_scope (
  change_order_id UUID PRIMARY KEY REFERENCES workshop_change_orders(id), quote_item_id UUID NOT NULL REFERENCES quote_items(id),
  approved_by UUID NOT NULL REFERENCES users(id), operation_id UUID NOT NULL UNIQUE, reason TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workshop_customer_material_receipts (
  component_id UUID PRIMARY KEY REFERENCES item_components(id), workshop_order_id UUID NOT NULL REFERENCES workshop_orders(id),
  quantity NUMERIC(18,4) NOT NULL CHECK(quantity>0), recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
