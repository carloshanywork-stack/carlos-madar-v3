# MADAR V3 — Test Results (Isolated Execution Log)

| Date | Suite / Command | Result | Isolation | Notes |
|---|---|---|---|---|
| 2026-12-27 | `npm run check:syntax` | **242 local modules PASS** | Static | All new/updated ES modules clean |
| 2026-12-27 | `npm run verify:boundaries` | **PASS** | Static | 3 blocked paths, 3 blocked endpoints |
| 2026-12-27 | `npm run check:db-schema` | **1/1 PASS** | In-memory PGlite | All 4 SQL design drafts valid |
| 2026-12-27 | `test/dashboard/overview-query.test.mjs` | **1/1 PASS** | In-memory PGlite | Isolated from `madar_v3_demo` (`FIX-001/002`) |
| 2026-12-27 | `test/api/live-demo-e2e.test.mjs` | **1/1 PASS** | In-memory PGlite + loopback | Isolated from `madar_v3_demo` (`FIX-001/002`) |
| 2026-12-27 | `test/auth/sessions.test.mjs` + `admin-access.test.mjs` | **PASS** | In-memory PGlite | `D009` direct new-device login + rep device superseding + revocation |
| 2026-12-27 | `test/auth/rbac-privacy-audit.test.mjs` | **1/1 PASS** | In-memory PGlite | Zero leaks to `operations` / `rep` |
| 2026-12-27 | `test/acceptance/v5-policy-acceptance.test.mjs` | **6/6 PASS** | Pure domain | `D011/012/018/019/027/033/034/037/039/040/043/046/050/051/052/102`, cutting 1–30 + 85% (17/20), Scenario D & E |
| 2026-12-27 | `test/acceptance/phase13-sync-and-recovery.test.mjs` | **3/3 PASS** | In-memory PGlite | `D007` open/reopen periods + audit, attendance Excel/conflicts/`D006`, 2-DB restore parity + `operation_id` replay guard |
| 2026-12-27 | `test/workshop/quotation-approval.test.mjs` | **1/1 PASS** | In-memory PGlite | Wired with `unified-pricing-engine.mjs` & `D050` low-margin guard |
| 2026-12-27 | `test/workshop/sheet-quote-pricing.test.mjs` | **4/4 PASS** | Pure domain | Quote-level commercial rounding (`158000`, `1400000` exact) |
| 2026-12-27 | `test/finance/sales-invoice-service.test.mjs` | **7/7 PASS** | In-memory PGlite | *Note:* legacy overpayment test still present — scheduled for `D001` alignment |
| 2026-12-27 | `test/payroll/calculator.test.mjs` + `payroll-admin.test.mjs` | **5/5 PASS** | Pure domain + PGlite | `D037` full-only default enforced |
| 2026-12-27 | `build-vercel-preview.mjs` + `verify-preview-workflows.mjs` | **PASS** | Local intercepted preview (0 external requests) | Deposit, `workshop_quote` source, numbering, manual allocation, CIB cycle, multi-material quote |

*Honesty note:* Remaining historical 105-file suite tests outside this list were not re-executed in this session; physical Android devices, native `.cdr`, and live Vercel authenticated browser QA remain separate/blocked.
