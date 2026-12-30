CREATE TABLE IF NOT EXISTS workshop_cut_plan_revisions (
  id UUID PRIMARY KEY, workshop_order_id UUID NOT NULL REFERENCES workshop_orders(id),
  quote_version_id UUID NOT NULL REFERENCES quote_versions(id), revision INTEGER NOT NULL CHECK(revision>0),
  status TEXT NOT NULL CHECK(status IN ('selected','superseded','rejected','consumed')),
  plan JSONB NOT NULL, reason TEXT NOT NULL, created_by UUID NOT NULL REFERENCES users(id),
  operation_id UUID NOT NULL UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(workshop_order_id,revision)
);
CREATE UNIQUE INDEX IF NOT EXISTS workshop_one_selected_cut_plan ON workshop_cut_plan_revisions(workshop_order_id) WHERE status='selected';
ALTER TABLE workshop_sheet_settlements ADD COLUMN IF NOT EXISTS cut_plan_revision_id UUID REFERENCES workshop_cut_plan_revisions(id);
ALTER TABLE workshop_sheet_settlements ADD COLUMN IF NOT EXISTS cut_plan_sheet_index INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS workshop_settled_plan_sheet ON workshop_sheet_settlements(cut_plan_revision_id,cut_plan_sheet_index)
  WHERE cut_plan_revision_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS workshop_cut_plan_confirmations (
  plan_id UUID NOT NULL REFERENCES workshop_cut_plan_revisions(id), sheet_index INTEGER NOT NULL CHECK(sheet_index>=0),
  operation_id UUID NOT NULL UNIQUE, confirmed_by UUID NOT NULL REFERENCES users(id), measurements JSONB NOT NULL,
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY(plan_id,sheet_index)
);
ALTER TABLE offcut_allocations ADD COLUMN IF NOT EXISTS manual_placement JSONB;
