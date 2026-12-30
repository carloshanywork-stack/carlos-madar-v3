-- Classification is explicit. Existing categories remain unclassified until reviewed.
ALTER TABLE expense_categories ADD COLUMN is_fixed BOOLEAN;
ALTER TABLE accounts ADD COLUMN is_fixed_expense BOOLEAN;
