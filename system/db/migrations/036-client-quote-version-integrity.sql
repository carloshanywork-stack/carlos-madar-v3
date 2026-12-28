ALTER TABLE quote_versions ADD COLUMN IF NOT EXISTS client_id UUID REFERENCES clients(id);
ALTER TABLE quote_versions ADD COLUMN IF NOT EXISTS client_branch_id UUID REFERENCES client_branches(id);
ALTER TABLE quote_versions ADD COLUMN IF NOT EXISTS presented_at TIMESTAMPTZ;
UPDATE quote_versions v SET client_id=q.client_id FROM quotations q WHERE q.id=v.quotation_id AND v.client_id IS NULL;
UPDATE quote_versions SET presented_at=created_at WHERE presented_at IS NULL AND status IN ('presented','approved','rejected');
CREATE INDEX IF NOT EXISTS ix_quote_version_client ON quote_versions(client_id);
