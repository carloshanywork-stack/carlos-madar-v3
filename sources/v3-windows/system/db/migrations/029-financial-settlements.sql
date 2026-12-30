CREATE TABLE IF NOT EXISTS financial_settlements (
  id UUID PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('payment_reversal','payment_reallocation','sales_return')),
  source_id UUID NOT NULL, reason TEXT NOT NULL, actor_id UUID NOT NULL REFERENCES users(id),
  operation_id UUID NOT NULL UNIQUE, details JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS payment_reversal_once ON financial_settlements(source_id) WHERE kind='payment_reversal';
CREATE TABLE IF NOT EXISTS payment_allocation_adjustments (
  id UUID PRIMARY KEY, settlement_id UUID NOT NULL REFERENCES financial_settlements(id),
  payment_id UUID NOT NULL REFERENCES payments(id), invoice_id UUID NOT NULL REFERENCES invoices(id),
  delta_piasters BIGINT NOT NULL CHECK (delta_piasters<>0), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS payment_adjustments_invoice ON payment_allocation_adjustments(invoice_id,payment_id);
CREATE OR REPLACE VIEW effective_payment_allocations AS
  SELECT payment_id,invoice_id,payment_id AS id,SUM(amount)::bigint AS amount_piasters FROM (
    SELECT payment_id,invoice_id,amount_piasters AS amount FROM payment_allocations
    UNION ALL SELECT payment_id,invoice_id,delta_piasters FROM payment_allocation_adjustments
  ) a GROUP BY payment_id,invoice_id HAVING SUM(amount)>0;
CREATE TABLE IF NOT EXISTS sales_return_notes (
  id UUID PRIMARY KEY REFERENCES financial_settlements(id), invoice_id UUID NOT NULL REFERENCES invoices(id),
  net_piasters BIGINT NOT NULL CHECK (net_piasters>=0), tax_piasters BIGINT NOT NULL CHECK (tax_piasters>=0),
  debt_offset_piasters BIGINT NOT NULL CHECK (debt_offset_piasters>=0),
  refund_piasters BIGINT NOT NULL CHECK (refund_piasters>=0), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (net_piasters+tax_piasters=debt_offset_piasters+refund_piasters AND net_piasters+tax_piasters>0)
);
ALTER TABLE refund_obligations ADD COLUMN IF NOT EXISTS return_note_id UUID REFERENCES sales_return_notes(id);
ALTER TABLE refund_obligations ADD COLUMN IF NOT EXISTS liability_journal_id UUID REFERENCES journal_entries(id);
CREATE UNIQUE INDEX IF NOT EXISTS refund_return_note_once ON refund_obligations(return_note_id) WHERE return_note_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS treasury_counts (
  id UUID PRIMARY KEY, operation_id UUID NOT NULL UNIQUE, book_piasters BIGINT NOT NULL,
  counted_piasters BIGINT NOT NULL CHECK (counted_piasters>=0), variance_piasters BIGINT NOT NULL,
  reason TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('pending','posted','matched')),
  counted_by UUID NOT NULL REFERENCES users(id), counted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_by UUID REFERENCES users(id), approval_reason TEXT, approval_operation_id UUID UNIQUE,
  CHECK (variance_piasters=counted_piasters-book_piasters)
);
