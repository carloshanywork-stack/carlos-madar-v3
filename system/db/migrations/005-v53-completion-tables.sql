-- MADAR V3 Migration 005: V5.3 Completion Tables
-- True autosave optimistic concurrency/idempotency + Workshop change orders,
-- worker reassignment history, and production variances (excess/rework/losses).
-- Additive and idempotent.

ALTER TABLE quotation_draft_autosaves
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS last_operation_id UUID;

CREATE TABLE IF NOT EXISTS workshop_change_orders (
  id UUID PRIMARY KEY,
  workshop_order_id UUID NOT NULL REFERENCES workshop_orders(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  price_delta_piasters BIGINT NOT NULL DEFAULT 0,
  cost_delta_piasters BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_by UUID REFERENCES users(id),
  requested_at TIMESTAMPTZ NOT NULL,
  decided_by UUID REFERENCES users(id),
  decided_at TIMESTAMPTZ,
  decision_note TEXT
);
CREATE INDEX IF NOT EXISTS wk_change_order_idx ON workshop_change_orders(workshop_order_id, requested_at DESC);

CREATE TABLE IF NOT EXISTS workshop_worker_reassignments (
  id UUID PRIMARY KEY,
  workshop_order_id UUID NOT NULL REFERENCES workshop_orders(id),
  from_employee_id UUID REFERENCES employees(id),
  to_employee_id UUID NOT NULL REFERENCES employees(id),
  reason TEXT NOT NULL,
  reassigned_by UUID REFERENCES users(id),
  reassigned_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS wk_reassign_order_idx ON workshop_worker_reassignments(workshop_order_id, reassigned_at DESC);

CREATE TABLE IF NOT EXISTS workshop_production_variances (
  id UUID PRIMARY KEY,
  workshop_order_id UUID NOT NULL REFERENCES workshop_orders(id),
  variance_kind TEXT NOT NULL CHECK (variance_kind IN ('excess_quantity', 'shortage_quantity', 'rework', 'manufacturing_loss')),
  quantity NUMERIC(18,4) NOT NULL CHECK (quantity > 0),
  description TEXT NOT NULL,
  company_cost_piasters BIGINT NOT NULL DEFAULT 0 CHECK (company_cost_piasters >= 0),
  recorded_by UUID REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS wk_variance_order_idx ON workshop_production_variances(workshop_order_id, recorded_at DESC);
