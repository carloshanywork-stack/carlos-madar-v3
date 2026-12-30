ALTER TABLE material_shortages ADD COLUMN IF NOT EXISTS source_price_id UUID REFERENCES material_prices(id);
ALTER TABLE material_shortages ADD COLUMN IF NOT EXISTS unit_cost_piasters BIGINT CHECK (unit_cost_piasters>0);
ALTER TABLE material_shortages ADD COLUMN IF NOT EXISTS operation_id UUID;
CREATE UNIQUE INDEX IF NOT EXISTS material_shortage_operation ON material_shortages(operation_id) WHERE operation_id IS NOT NULL;
ALTER TABLE workshop_production_variances ADD COLUMN IF NOT EXISTS quality_review_id UUID REFERENCES material_quality_reviews(id);
CREATE UNIQUE INDEX IF NOT EXISTS quality_loss_once ON workshop_production_variances(quality_review_id) WHERE quality_review_id IS NOT NULL;
