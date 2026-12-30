-- MADAR V3 Migration 004: V5 persistent tables for revaluation, refund liabilities,
-- attendance/conflicts, shortages, defect review cases, table prefs, and draft autosaves.
-- Additive and idempotent.

CREATE TABLE IF NOT EXISTS inventory_revaluation_history (
  id UUID PRIMARY KEY,
  material_id UUID NOT NULL REFERENCES materials(id),
  offcut_id UUID,
  valuation_basis TEXT NOT NULL CHECK (valuation_basis = 'last_purchase_price'),
  original_cost_piasters BIGINT NOT NULL CHECK (original_cost_piasters >= 0),
  previous_value_piasters BIGINT NOT NULL CHECK (previous_value_piasters >= 0),
  revalued_value_piasters BIGINT NOT NULL CHECK (revalued_value_piasters >= 0),
  delta_piasters BIGINT NOT NULL,
  last_purchase_price_piasters BIGINT NOT NULL CHECK (last_purchase_price_piasters > 0),
  revalued_at TIMESTAMPTZ NOT NULL,
  actor_id UUID REFERENCES users(id),
  operation_id UUID NOT NULL
);
CREATE INDEX IF NOT EXISTS inv_reval_material_idx ON inventory_revaluation_history(material_id, revalued_at DESC);

CREATE TABLE IF NOT EXISTS material_shortages (
  id UUID PRIMARY KEY,
  workshop_order_id UUID REFERENCES workshop_orders(id),
  material_id UUID NOT NULL REFERENCES materials(id),
  shortage_quantity NUMERIC(18,4) NOT NULL CHECK (shortage_quantity > 0),
  cost_status TEXT NOT NULL CHECK (cost_status IN ('estimated_last_known', 'unknown')),
  estimated_cost_piasters BIGINT CHECK (estimated_cost_piasters IS NULL OR estimated_cost_piasters > 0),
  status TEXT NOT NULL CHECK (status IN ('open', 'resolved')),
  recorded_by UUID REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ,
  resolution_note TEXT
);
CREATE INDEX IF NOT EXISTS mat_shortage_status_idx ON material_shortages(status, recorded_at DESC);

CREATE TABLE IF NOT EXISTS refund_obligations (
  id UUID PRIMARY KEY,
  client_id UUID REFERENCES clients(id),
  invoice_id UUID REFERENCES invoices(id),
  workshop_order_id UUID REFERENCES workshop_orders(id),
  amount_piasters BIGINT NOT NULL CHECK (amount_piasters > 0),
  paid_piasters BIGINT NOT NULL DEFAULT 0 CHECK (paid_piasters >= 0 AND paid_piasters <= amount_piasters),
  status TEXT NOT NULL CHECK (status IN ('pending', 'settled', 'cancelled')),
  reason TEXT NOT NULL,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL,
  settled_at TIMESTAMPTZ,
  operation_id UUID NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS refund_oblig_status_idx ON refund_obligations(status, created_at DESC);

CREATE TABLE IF NOT EXISTS attendance_records (
  id UUID PRIMARY KEY,
  employee_id UUID NOT NULL REFERENCES employees(id),
  work_date DATE NOT NULL,
  check_in TEXT,
  check_out TEXT,
  day_status TEXT NOT NULL CHECK (day_status IN ('present', 'present_with_review', 'needs_review', 'absent_proposed', 'paid_leave', 'unpaid_leave', 'rest_or_holiday', 'holiday_work_needs_review')),
  proposed_absence_piasters BIGINT NOT NULL DEFAULT 0 CHECK (proposed_absence_piasters >= 0),
  proposed_late_piasters BIGINT NOT NULL DEFAULT 0 CHECK (proposed_late_piasters >= 0),
  proposed_overtime_minutes INTEGER NOT NULL DEFAULT 0 CHECK (proposed_overtime_minutes >= 0),
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL,
  UNIQUE (employee_id, work_date)
);

CREATE TABLE IF NOT EXISTS attendance_import_conflicts (
  id UUID PRIMARY KEY,
  employee_id UUID NOT NULL REFERENCES employees(id),
  work_date DATE NOT NULL,
  existing_check_in TEXT,
  existing_check_out TEXT,
  imported_check_in TEXT,
  imported_check_out TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending_review', 'kept_existing', 'accepted_imported')),
  resolved_by UUID REFERENCES users(id),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS workshop_defect_cases (
  id UUID PRIMARY KEY,
  workshop_order_id UUID NOT NULL REFERENCES workshop_orders(id),
  case_kind TEXT NOT NULL CHECK (case_kind IN ('manufacturing_defect', 'carrier_loss', 'post_delivery_complaint')),
  product_label TEXT NOT NULL,
  affected_quantity NUMERIC(18,4) NOT NULL CHECK (affected_quantity > 0),
  reason TEXT NOT NULL,
  decision TEXT CHECK (decision IN ('repair', 'replacement', 'refund', 'carrier_claim')),
  company_cost_piasters BIGINT NOT NULL DEFAULT 0 CHECK (company_cost_piasters >= 0),
  status TEXT NOT NULL CHECK (status IN ('open', 'decided', 'closed')),
  evidence_file_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL,
  decided_by UUID REFERENCES users(id),
  decided_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS user_table_preferences (
  user_id UUID NOT NULL REFERENCES users(id),
  table_key TEXT NOT NULL,
  columns_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, table_key)
);

CREATE TABLE IF NOT EXISTS quotation_draft_autosaves (
  user_id UUID NOT NULL REFERENCES users(id),
  draft_key TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, draft_key)
);
