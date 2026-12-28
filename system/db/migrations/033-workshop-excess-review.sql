CREATE TABLE IF NOT EXISTS workshop_excess_reviews (
  production_event_id UUID PRIMARY KEY REFERENCES workshop_production_events(id),
  quantity NUMERIC(18,4) NOT NULL CHECK(quantity>0), reviewed_by UUID REFERENCES users(id),
  review_reason TEXT, review_operation_id UUID UNIQUE, reviewed_at TIMESTAMPTZ,
  CHECK((reviewed_by IS NULL AND review_reason IS NULL AND reviewed_at IS NULL AND review_operation_id IS NULL) OR
    (reviewed_by IS NOT NULL AND length(trim(review_reason))>=3 AND reviewed_at IS NOT NULL AND review_operation_id IS NOT NULL))
);
