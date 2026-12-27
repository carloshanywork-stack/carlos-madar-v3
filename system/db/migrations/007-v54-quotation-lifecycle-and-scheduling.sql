-- MADAR V3 Migration 007: V5.4 quotation lifecycle (revision/clone/rejection)
-- and workshop scheduling (manual delivery deadline, urgency, customer holds).
-- Additive and idempotent. Preserves existing rows, IDs, and history.

DO $$
DECLARE
  constraint_name TEXT;
BEGIN
  FOR constraint_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'quote_versions'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE quote_versions DROP CONSTRAINT %I', constraint_name);
  END LOOP;
  ALTER TABLE quote_versions
    ADD CONSTRAINT quote_versions_status_check
    CHECK (status IN ('draft', 'presented', 'approved', 'superseded', 'cancelled', 'rejected'));
END $$;

ALTER TABLE quotations
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cloned_from_id UUID REFERENCES quotations(id);

ALTER TABLE workshop_orders
  ADD COLUMN IF NOT EXISTS delivery_deadline DATE,
  ADD COLUMN IF NOT EXISTS is_urgent BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS urgent_changed_by UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS urgent_changed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS on_hold BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS workshop_order_holds (
  id UUID PRIMARY KEY,
  workshop_order_id UUID NOT NULL REFERENCES workshop_orders(id),
  reason TEXT NOT NULL,
  hold_days INTEGER NOT NULL CHECK (hold_days >= 0),
  original_deadline DATE NOT NULL,
  proposed_deadline DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending_admin_approval', 'approved', 'rejected')),
  requested_by UUID REFERENCES users(id),
  requested_at TIMESTAMPTZ NOT NULL,
  decided_by UUID REFERENCES users(id),
  decided_at TIMESTAMPTZ,
  decision_note TEXT,
  operation_id UUID NOT NULL UNIQUE
);

CREATE INDEX IF NOT EXISTS wk_order_holds_order_idx
  ON workshop_order_holds(workshop_order_id, requested_at DESC);

INSERT INTO schema_migrations (version, description)
VALUES ('007-v54-quotation-lifecycle-and-scheduling', 'V5.4 quotation revision/clone/rejection and workshop scheduling/holds')
ON CONFLICT (version) DO NOTHING;
