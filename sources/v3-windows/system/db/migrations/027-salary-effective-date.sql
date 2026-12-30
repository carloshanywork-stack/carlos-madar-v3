ALTER TABLE salary_history ADD COLUMN IF NOT EXISTS effective_date DATE;
UPDATE salary_history SET effective_date=(effective_month||'-01')::date WHERE effective_date IS NULL;
ALTER TABLE salary_history DROP CONSTRAINT IF EXISTS salary_history_employee_id_effective_month_key;
CREATE OR REPLACE FUNCTION salary_history_fill_effective_date() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.effective_date IS NULL THEN NEW.effective_date := (NEW.effective_month||'-01')::date; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS salary_history_effective_date_fill ON salary_history;
CREATE TRIGGER salary_history_effective_date_fill BEFORE INSERT OR UPDATE ON salary_history
  FOR EACH ROW EXECUTE FUNCTION salary_history_fill_effective_date();
ALTER TABLE salary_history ALTER COLUMN effective_date SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS salary_history_employee_effective_date_idx ON salary_history (employee_id,effective_date);
