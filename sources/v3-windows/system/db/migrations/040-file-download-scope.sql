-- Existing downloads have no trustworthy entity binding and must be restarted.
ALTER TABLE file_transfers ADD COLUMN IF NOT EXISTS scope_entity_type TEXT;
ALTER TABLE file_transfers ADD COLUMN IF NOT EXISTS scope_entity_id UUID;
ALTER TABLE file_transfers ADD CONSTRAINT file_transfer_scope_pair CHECK (
  (scope_entity_type IS NULL AND scope_entity_id IS NULL) OR
  (direction='download' AND scope_entity_type IS NOT NULL AND scope_entity_type IN ('visit','maintenance_card','sales_invoice','workshop_order','quotation_version')
    AND scope_entity_id IS NOT NULL)
);
