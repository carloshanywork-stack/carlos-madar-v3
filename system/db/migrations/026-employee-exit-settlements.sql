CREATE TABLE IF NOT EXISTS employee_exit_settlements (
  id UUID PRIMARY KEY,
  employee_id UUID NOT NULL UNIQUE REFERENCES employees(id),
  exit_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','approved','closed')),
  method TEXT CHECK (method IN ('no_outstanding','cash_return','final_salary_deduction')),
  reason TEXT NOT NULL,
  requested_by UUID NOT NULL REFERENCES users(id),
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  operation_id UUID NOT NULL UNIQUE,
  decision_operation_id UUID UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
