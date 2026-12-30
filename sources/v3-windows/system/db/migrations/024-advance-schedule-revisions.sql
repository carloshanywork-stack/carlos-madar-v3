CREATE TABLE IF NOT EXISTS advance_schedule_revisions (
  id UUID PRIMARY KEY,
  advance_id UUID NOT NULL REFERENCES advances(id),
  operation_id UUID NOT NULL UNIQUE,
  reason TEXT NOT NULL,
  previous_schedule JSONB NOT NULL,
  new_schedule JSONB NOT NULL,
  approved_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
