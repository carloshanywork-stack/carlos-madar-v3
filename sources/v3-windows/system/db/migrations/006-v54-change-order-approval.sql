-- MADAR V3 Migration 006: V5.4 change-order customer approval and quantity delta.
-- Additive and idempotent. Does not alter existing rows, IDs, or design schema fingerprints.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  description TEXT
);

ALTER TABLE workshop_change_orders
  ADD COLUMN IF NOT EXISTS quantity_delta NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS customer_approval_status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS customer_approval_note TEXT,
  ADD COLUMN IF NOT EXISTS customer_approved_by UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS customer_approved_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'workshop_change_orders'::regclass
      AND conname = 'workshop_change_orders_customer_approval_status_check'
  ) THEN
    ALTER TABLE workshop_change_orders
      ADD CONSTRAINT workshop_change_orders_customer_approval_status_check
      CHECK (customer_approval_status IN ('pending', 'approved', 'rejected'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS wk_change_order_customer_idx
  ON workshop_change_orders(workshop_order_id, customer_approval_status);

INSERT INTO schema_migrations (version, description)
VALUES ('006-v54-change-order-approval', 'V5.4 change order customer approval and quantity deltas')
ON CONFLICT (version) DO NOTHING;
