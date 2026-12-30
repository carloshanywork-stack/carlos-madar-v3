CREATE TABLE IF NOT EXISTS workshop_shipment_financial_events (
  id UUID PRIMARY KEY, delivery_id UUID NOT NULL REFERENCES workshop_shipment_details(delivery_id),
  kind TEXT NOT NULL CHECK(kind IN ('receipt_link','cost_approve','carrier_payment','compensation_approve','compensation_receive','reversal')),
  amount_piasters BIGINT NOT NULL CHECK(amount_piasters>0),
  parent_id UUID REFERENCES workshop_shipment_financial_events(id),
  payment_id UUID REFERENCES payments(id), invoice_id UUID REFERENCES invoices(id),
  case_id UUID REFERENCES workshop_defect_cases(id), journal_id UUID REFERENCES journal_entries(id),
  treasury_entry_id UUID REFERENCES treasury_entries(id), reason TEXT NOT NULL,
  approved_by UUID NOT NULL REFERENCES users(id), operation_id UUID NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS shipment_reversal_once ON workshop_shipment_financial_events(parent_id) WHERE kind='reversal';
CREATE OR REPLACE VIEW active_workshop_shipment_events AS
 SELECT e.* FROM workshop_shipment_financial_events e WHERE e.kind<>'reversal'
 AND NOT EXISTS(SELECT 1 FROM workshop_shipment_financial_events r WHERE r.kind='reversal' AND r.parent_id=e.id);
ALTER TABLE workshop_cost_approvals ADD COLUMN IF NOT EXISTS other_income_piasters BIGINT NOT NULL DEFAULT 0 CHECK(other_income_piasters>=0);
