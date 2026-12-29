# R14 — Account mapping review

## Scope and evidence

The [focused offline log](evidence/local-r14-account-mapping.log) records 5/5
passing tests. They cover the starter catalog, the actual mapping form and
rejection banner in a synthetic DOM, carrier posting, stock valuation and
payroll posting. The guarded inventory and receipt regression run passed 5/5.
The guarded sales invoice, financial settlement, custody settlement and full
payroll admin test files passed 16/16.
Syntax passed for 327 modules and the static boundary check passed.

- D008: the starter chart remains editable. Starter mappings are unapproved.
  The account form filters active accounts by the required type and requires
  explicit review, approval and a reason. Changes record the previous mapping,
  new mapping, actor and reason in the audit log.
- D057: a rejected posting identifies the missing mapping in Arabic for an
  administrator and links to the selected mapping in account settings. Other
  roles do not receive mapping details. Invalid, inactive and unapproved
  mappings prevent posting. A new attempt after approval posts once; replaying
  the old rejection or successful operation cannot create another posting.
- Carrier tests cover shipping expense, payable, compensation receivable and
  compensation income. Stock tests cover valuation gains and losses, unchanged
  historical journal lines and cash. Payroll tests cover missing expense mapping
  and a reviewed retry. No real accounts are chosen automatically.

The source-bound synthetic control inventory records 34/759 observed effects.
This does not establish browser visual acceptance or approval of real account
assignments. The owner must review actual account mappings before live use.
The wider matrix retains its outstanding browser and operational checks.
