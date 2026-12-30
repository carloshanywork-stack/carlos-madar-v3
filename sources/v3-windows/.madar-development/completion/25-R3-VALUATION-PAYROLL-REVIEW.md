# R3 — Inventory valuation and payroll corrections

Evidence: [focused offline regression](evidence/local-r3-financial-effects.log). Five test files, 10 tests passed. Tests use synthetic in-memory PGlite and in-process handlers. The payroll recovery test exercises the actual dialog event handlers with a synthetic DOM. This is not visual browser acceptance.

| Decision | Verified scope and remaining work |
|---|---|
| D004 / D005 / D021 | Latest recorded purchase price revalues remaining matching stock and rectangular reusable offcuts. Previously issued cost and approved reference prices remain unchanged. Tests cover the 1,000 to 1,400 example, a price decrease, unit validation, repeated posting and independent valuation records. Unknown costs or missing dimensions require review. Irregular offcut geometry remains outside this verification. |
| D057 | Value adjustments are separate from cash and sales. Posting requires explicitly approved inventory/offcut and gain/loss mappings. Missing mappings leave an independently visible pending record. Tests check balanced journals and no treasury movement; no accounts are invented. |
| D006 | The paid payroll line offers cash return or deduction from a later payroll. Tests exercise both UI submissions through the dispatcher, repeat operations, cap recoveries, check treasury and later payroll effects, and confirm original payroll snapshots remain unchanged. A prepared target month is rejected. Approved account mappings are required. Legacy unlinked correction requests are rejected. |
| D029–D036 / D040–D044 | Added editable attendance policies, employee/date exceptions and reviewed financial approvals. Focused tests cover policy precedence, grace minutes, duplicate import, conflict resolution, approval and the next payroll. Individual acceptance for every leave, holiday, missing-record and post-payment path remains partial. |

Migrations 020–022 add valuation, recovery and attendance records. They have been exercised only against synthetic in-memory databases. No persistent database, server, network, deployment or push was used. Other acceptance claims remain unchanged.

Next, verify remaining attendance and payroll branches individually, including zero-net runs and leave/holiday decisions, and retain separate evidence for each. Review pending accounting mappings before any real posting.
