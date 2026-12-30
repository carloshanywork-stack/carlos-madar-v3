ALTER TABLE payroll_adjustments DROP CONSTRAINT IF EXISTS payroll_adjustments_kind_check;
ALTER TABLE payroll_adjustments ADD CONSTRAINT payroll_adjustments_kind_check
  CHECK (kind IN ('overtime','deduction','bonus','absence','correction','approved_overtime'));
