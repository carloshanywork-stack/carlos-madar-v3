CREATE TABLE IF NOT EXISTS recurring_expense_rules (
  id UUID PRIMARY KEY,
  category_id UUID NOT NULL REFERENCES expense_categories(id),
  description TEXT NOT NULL,
  start_month TEXT NOT NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS recurring_expense_rates (
  rule_id UUID NOT NULL REFERENCES recurring_expense_rules(id),
  effective_month TEXT NOT NULL,
  amount_piasters BIGINT NOT NULL CHECK (amount_piasters > 0),
  actor_id UUID NOT NULL REFERENCES users(id),
  operation_id UUID NOT NULL UNIQUE,
  PRIMARY KEY (rule_id, effective_month)
);
CREATE TABLE IF NOT EXISTS recurring_expense_obligations (
  id UUID PRIMARY KEY,
  rule_id UUID NOT NULL REFERENCES recurring_expense_rules(id),
  due_month TEXT NOT NULL,
  amount_piasters BIGINT NOT NULL CHECK (amount_piasters > 0),
  paid_piasters BIGINT NOT NULL DEFAULT 0 CHECK (paid_piasters >= 0 AND paid_piasters <= amount_piasters),
  UNIQUE (rule_id, due_month)
);
CREATE TABLE IF NOT EXISTS recurring_expense_payments (
  id UUID PRIMARY KEY,
  obligation_id UUID NOT NULL REFERENCES recurring_expense_obligations(id),
  expense_id UUID NOT NULL UNIQUE REFERENCES expenses(id),
  amount_piasters BIGINT NOT NULL CHECK (amount_piasters > 0),
  operation_id UUID NOT NULL UNIQUE
);
