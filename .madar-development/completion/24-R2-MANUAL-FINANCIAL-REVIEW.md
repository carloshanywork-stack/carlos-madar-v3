# R2 financial review

Evidence is in [local-r2-financial-effects.log](evidence/local-r2-financial-effects.log). The four named test files use disposable PGlite, real service handlers and, for payroll, the operation dispatcher. No server or browser was used. This is a scoped review, with no change to global acceptance counts.

| Decision | Evidence and remaining scope |
|---|---|
| D004 | Partial. Inventory tests read actual and reference prices separately; workshop allocations retain their purchase cost. Latest-price costing for all remaining stock and future issues still needs reconciliation. |
| D005 | Verified for stored rectangular offcuts with known sheet dimensions and a current sheet/piece purchase price. Both purchase paths update stored value and preserve original cost and dated deltas. The explicit operation rejects an unrecorded price and non-admin actors. Missing dimensions or incompatible units create a review audit on purchase; review resolution and irregular-area accuracy remain open. |
| D021 | Partial. Posted workshop allocations stay unchanged after a new purchase, and a new allocation uses its own purchase price. Central inventory issues still use proportional ledger value; the latest-price policy for remaining stock is unresolved. |
| D022 | Partial. Cash advance and payroll reject insufficient treasury; rereads confirm no payment or balance change. Independent employee custody balances and repeated advances/returns are checked. Other payout types need individual checks. |
| D037 | Verified for the tested payroll path. Partial payment and insufficient treasury are rejected; full payment changes treasury once. |
| D116 | Verified for the tested payroll payment. Same-operation replay and a second payment with a new operation ID leave one payment and the same treasury balance. |
| D006 | Partial. Existing payroll test rejects settlement after full payment. Recovery of an overpayment through a future deduction or cash return remains to be tested end to end. |
| D029, D030, D031, D032, D033, D034, D035, D036, D038, D039, D040, D041, D042, D043, D044, D045, D109 | No new acceptance claim. These attendance, salary and entitlement rules were not individually exercised in this batch. |
| D046, D047, D102, D106 | No new acceptance claim. Shortage, offcut loss, refund liability and cash-count variance require separate effect checks. |

Next review should reconcile D004/D021 for stock valuation without rewriting issued costs, then verify D006 and the remaining payroll paths. The current purchase-triggered offcut revaluation does not post a separate general-ledger valuation journal. Accounting treatment and any required journal remain open.
