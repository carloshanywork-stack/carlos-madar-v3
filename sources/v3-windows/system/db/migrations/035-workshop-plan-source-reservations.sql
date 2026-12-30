CREATE TABLE IF NOT EXISTS workshop_cut_plan_sources (
  plan_id UUID NOT NULL REFERENCES workshop_cut_plan_revisions(id), sheet_index INTEGER NOT NULL CHECK(sheet_index>=0),
  material_id UUID NOT NULL REFERENCES materials(id), source_kind TEXT NOT NULL CHECK(source_kind IN ('purchase','offcut')),
  purchase_id UUID REFERENCES workshop_material_purchases(id), purchase_sheet_index INTEGER,
  offcut_id UUID REFERENCES offcuts(id), allocation_id UUID REFERENCES offcut_allocations(id),
  source_quantity NUMERIC(18,4) NOT NULL CHECK(source_quantity>0), source_value_piasters BIGINT,
  status TEXT NOT NULL CHECK(status IN ('reserved','released','settled')),
  PRIMARY KEY(plan_id,sheet_index), CHECK((source_kind='purchase' AND purchase_id IS NOT NULL AND purchase_sheet_index IS NOT NULL AND offcut_id IS NULL AND allocation_id IS NULL)
    OR (source_kind='offcut' AND offcut_id IS NOT NULL AND allocation_id IS NOT NULL AND purchase_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS workshop_plan_purchase_active ON workshop_cut_plan_sources(purchase_id,purchase_sheet_index)
  WHERE source_kind='purchase' AND status IN ('reserved','settled');
CREATE UNIQUE INDEX IF NOT EXISTS workshop_plan_offcut_active ON workshop_cut_plan_sources(offcut_id)
  WHERE source_kind='offcut' AND status IN ('reserved','settled');
-- Preserve purchase reservations made by the preceding saved-plan version.
-- Conflicting active historical plans must be reviewed before this migration can complete.
INSERT INTO workshop_cut_plan_sources(plan_id,sheet_index,material_id,source_kind,purchase_id,purchase_sheet_index,source_quantity,status)
SELECT p.id,(s.value->>'sheetIndex')::integer,(s.value->>'materialId')::uuid,'purchase',
  (s.value->'source'->>'purchaseId')::uuid,(s.value->'source'->>'sheetIndex')::integer,1,
  CASE WHEN EXISTS(SELECT 1 FROM workshop_sheet_settlements t WHERE t.cut_plan_revision_id=p.id
    AND t.cut_plan_sheet_index=(s.value->>'sheetIndex')::integer) THEN 'settled' ELSE 'reserved' END
FROM workshop_cut_plan_revisions p CROSS JOIN LATERAL jsonb_array_elements(p.plan->'sheets') s(value)
WHERE p.status IN ('selected','consumed') AND s.value->'source'->>'purchaseId' IS NOT NULL
ON CONFLICT (plan_id,sheet_index) DO NOTHING;
ALTER TABLE offcut_cut_confirmations ADD COLUMN IF NOT EXISTS cut_plan_revision_id UUID REFERENCES workshop_cut_plan_revisions(id);
ALTER TABLE offcut_cut_confirmations ADD COLUMN IF NOT EXISTS cut_plan_sheet_index INTEGER;
ALTER TABLE offcut_cut_confirmations ADD COLUMN IF NOT EXISTS geometry_review JSONB;
CREATE UNIQUE INDEX IF NOT EXISTS workshop_offcut_plan_confirmation ON offcut_cut_confirmations(cut_plan_revision_id,cut_plan_sheet_index)
  WHERE cut_plan_revision_id IS NOT NULL;
