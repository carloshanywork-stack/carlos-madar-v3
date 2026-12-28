CREATE TABLE IF NOT EXISTS attendance_payroll_approvals (
  id UUID PRIMARY KEY,
  attendance_id UUID NOT NULL UNIQUE REFERENCES attendance_records(id),
  decision TEXT NOT NULL CHECK (decision IN ('present','unpaid_leave','paid_leave','rest_or_holiday','review_resolved')),
  absence_piasters BIGINT NOT NULL CHECK (absence_piasters >= 0),
  late_piasters BIGINT NOT NULL CHECK (late_piasters >= 0),
  overtime_piasters BIGINT NOT NULL CHECK (overtime_piasters >= 0),
  reason TEXT NOT NULL,
  operation_id UUID NOT NULL UNIQUE,
  approved_by UUID NOT NULL REFERENCES users(id),
  approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS attendance_policies (
  scope_key TEXT PRIMARY KEY,
  employee_id UUID REFERENCES employees(id),
  work_date DATE,
  shift_start TEXT NOT NULL,
  shift_end TEXT NOT NULL,
  grace_minutes INTEGER NOT NULL CHECK (grace_minutes BETWEEN 0 AND 480),
  rest_day BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO attendance_policies (scope_key,shift_start,shift_end,grace_minutes) VALUES ('company','09:00','17:00',10)
  ON CONFLICT (scope_key) DO NOTHING;
