CREATE TABLE IF NOT EXISTS attendance_calendar_rules (
  scope_key TEXT PRIMARY KEY,
  employee_id UUID REFERENCES employees(id),
  rule_kind TEXT NOT NULL CHECK (rule_kind IN ('weekly_rest','official_holiday')),
  work_date DATE,
  weekday INTEGER CHECK (weekday BETWEEN 1 AND 7),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  reason TEXT NOT NULL,
  updated_by UUID NOT NULL REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((rule_kind='weekly_rest' AND weekday IS NOT NULL AND work_date IS NULL) OR
         (rule_kind='official_holiday' AND work_date IS NOT NULL AND weekday IS NULL AND employee_id IS NULL))
);
ALTER TABLE attendance_payroll_approvals DROP CONSTRAINT IF EXISTS attendance_payroll_approvals_decision_check;
ALTER TABLE attendance_payroll_approvals ADD CONSTRAINT attendance_payroll_approvals_decision_check
  CHECK (decision IN ('present','unpaid_leave','paid_leave','rest_or_holiday','review_resolved','paid_permission','unpaid_permission','holiday_work'));
ALTER TABLE attendance_payroll_approvals ADD COLUMN IF NOT EXISTS permission_minutes INTEGER NOT NULL DEFAULT 0 CHECK (permission_minutes BETWEEN 0 AND 1440);
