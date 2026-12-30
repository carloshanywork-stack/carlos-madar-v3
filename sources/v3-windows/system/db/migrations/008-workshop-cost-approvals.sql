CREATE TABLE IF NOT EXISTS workshop_cost_approvals (
  id UUID PRIMARY KEY,
  sequence_number BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  workshop_order_id UUID NOT NULL REFERENCES workshop_orders(id),
  action TEXT NOT NULL CHECK (action IN ('finalized','reopened')),
  revenue_piasters BIGINT NOT NULL,
  cost_piasters BIGINT NOT NULL CHECK (cost_piasters >= 0),
  reason TEXT NOT NULL,
  actor_id UUID NOT NULL REFERENCES users(id),
  operation_id UUID NOT NULL UNIQUE,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS workshop_cost_approval_order_idx
  ON workshop_cost_approvals(workshop_order_id, sequence_number DESC);
