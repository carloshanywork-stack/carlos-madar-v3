CREATE TABLE IF NOT EXISTS payroll_overpayment_recoveries (
  id UUID PRIMARY KEY,
  original_line_id UUID NOT NULL REFERENCES payroll_lines(id),
  employee_id UUID NOT NULL REFERENCES employees(id),
  amount_piasters BIGINT NOT NULL CHECK (amount_piasters > 0),
  method TEXT NOT NULL CHECK (method IN ('future_salary_deduction','cash_return_to_treasury')),
  effective_month TEXT NOT NULL,
  correction_date DATE NOT NULL,
  reason TEXT NOT NULL,
  operation_id UUID NOT NULL UNIQUE,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  recognition_journal_id UUID NOT NULL REFERENCES journal_entries(id)
);
CREATE TABLE IF NOT EXISTS payroll_overpayment_applications (
  id UUID PRIMARY KEY,
  recovery_id UUID NOT NULL REFERENCES payroll_overpayment_recoveries(id),
  payroll_line_id UUID REFERENCES payroll_lines(id),
  amount_piasters BIGINT NOT NULL CHECK (amount_piasters > 0),
  kind TEXT NOT NULL CHECK (kind IN ('salary_deduction','cash_return')),
  operation_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (recovery_id,payroll_line_id),
  CHECK ((kind='salary_deduction' AND payroll_line_id IS NOT NULL) OR (kind='cash_return' AND payroll_line_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS payroll_recovery_cash_once ON payroll_overpayment_applications(recovery_id) WHERE kind='cash_return';
