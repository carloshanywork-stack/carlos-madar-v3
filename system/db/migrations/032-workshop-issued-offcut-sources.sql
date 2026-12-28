CREATE TABLE IF NOT EXISTS workshop_issued_offcut_sources (
  issue_id UUID NOT NULL REFERENCES workshop_material_issues(id), allocation_id UUID NOT NULL UNIQUE REFERENCES offcut_allocations(id),
  source_quantity NUMERIC(18,4) NOT NULL CHECK(source_quantity>0), source_value_piasters BIGINT NOT NULL CHECK(source_value_piasters>=0),
  PRIMARY KEY(issue_id,allocation_id)
);
