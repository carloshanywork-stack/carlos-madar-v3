CREATE TABLE IF NOT EXISTS workshop_shipment_details (
  delivery_id UUID PRIMARY KEY REFERENCES deliveries(id),
  carrier_name TEXT NOT NULL,
  cost_piasters BIGINT NOT NULL CHECK (cost_piasters >= 0),
  collected_piasters BIGINT NOT NULL CHECK (collected_piasters >= 0),
  tracking_number TEXT,
  recorded_by UUID NOT NULL REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE workshop_defect_cases ADD COLUMN IF NOT EXISTS quote_item_id UUID REFERENCES quote_items(id);
ALTER TABLE workshop_defect_cases ADD COLUMN IF NOT EXISTS delivery_id UUID REFERENCES deliveries(id);
ALTER TABLE workshop_defect_cases ADD COLUMN IF NOT EXISTS refund_net_piasters BIGINT NOT NULL DEFAULT 0 CHECK (refund_net_piasters >= 0);
ALTER TABLE workshop_defect_cases ADD COLUMN IF NOT EXISTS refund_settlement_id UUID REFERENCES financial_settlements(id);
ALTER TABLE workshop_change_orders ADD COLUMN IF NOT EXISTS proposed_quote_item_id UUID REFERENCES quote_items(id);
ALTER TABLE workshop_change_orders ADD COLUMN IF NOT EXISTS pricing_confirmed BOOLEAN NOT NULL DEFAULT TRUE;
