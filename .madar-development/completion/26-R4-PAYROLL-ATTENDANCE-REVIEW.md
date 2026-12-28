# R4 — Payroll and attendance review

Evidence: [focused offline regression](evidence/local-r4-payroll.log), 11 tests passed. Synthetic in-memory PGlite and in-process dispatch only. The attendance approval helper executes shipped event handlers against a synthetic DOM. This does not establish visual browser acceptance or multi-connection PostgreSQL concurrency.

| Decision | Verified scope and limitations |
|---|---|
| D029 | Attendance deductions require review and approval; approval affects the payroll snapshot. |
| D030 | Manual attendance and offline import deduplicate records. Existing conflicting entries remain until resolved. |
| D031 | Company schedule and employee/date overrides are applied to proposals. |
| D032 | Configurable grace periods and employee overrides are used. |
| D033 | Only late minutes beyond grace enter the proposed deduction. |
| D034 | Fixed monthly salary, daily rate based on 30; partial periods are bounded by the monthly salary. |
| D035 | Approved paid and unpaid leave affect the proposed payroll differently. |
| D036 | Incomplete attendance stays under review until resolved. |
| D037 | Full cash payout only, with sufficient treasury balance. The former partial-payment exception is rejected. |
| D038 | Full or scheduled advance recovery; revisions preserve prior paid amounts and are audited. |
| D039 | Excess deductions or advance obligations block preparation until reviewed. |
| D040 | Delay deductions use actual excess minutes and configured working time. |
| D041 | Overtime needs an explicit approved amount before inclusion. |
| D042 | Weekly rest and approved paid leave do not generate absence deductions. |
| D043 | Approved zero-net settlement creates no cash voucher or cash movement. Concurrent attempts in the in-memory harness do not duplicate settlement. |
| D044 | Conflicting imports preserve the existing record until review; duplicate imports do not duplicate attendance. |
| D045 | Dated salary history is retained. Prepared periods reject direct historical edits; manual day-31 entitlement requires a recorded approval reason. |
| D109 | Mid-month hire and dated salary changes are calculated under the 30-day basis; ambiguous day-31 changes require manual review. |
| D110 | Exit settlement waits for an approved recovery choice. Cash return requires approved account mappings; final-salary recovery is scheduled separately. |
| D111 | A new advance with an existing balance requires explicit acknowledgment; the balance is shown. |
| D112 | Approved paid or unpaid permission affects the proposed deduction. |
| D113 | Company holidays follow the approved calendar policy. |
| D114 | Holiday work is reviewed for an explicitly approved amount. |
| D115 | Bonus is a separate approved adjustment with a reason. |
| D116 | Replays cannot pay the same payroll twice; documented recovery paths retain original snapshots. |

Migrations 023–028 were exercised on synthetic databases. Accounting postings requiring unknown mappings remain blocked. UI coverage is scoped to the exercised handlers and is not a complete visual or control-by-control acceptance. Physical browser acceptance, real multi-connection concurrency and production accounting approval remain unverified. No server, external connection, persistent database, deployment or push was used.
