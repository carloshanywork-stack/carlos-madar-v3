# MADAR V3 — Test Results (Isolated Execution Log)

| Date | Suite / Command | Result | Isolation | Notes |
|---|---|---|---|---|
| 2026-12-27 | `test/dashboard/overview-query.test.mjs` | **1/1 PASS** | In-memory PGlite (`synthetic-demo-db.mjs`) | Eliminated `madar_v3_demo` dependency (`FIX-001/002`) |
| 2026-12-27 | `test/api/live-demo-e2e.test.mjs` | **1/1 PASS** | In-memory PGlite + ephemeral loopback | Eliminated `madar_v3_demo` dependency (`FIX-001/002`) |
| 2026-12-27 | `test/auth/sessions.test.mjs` | **7/7 subtests PASS** | In-memory PGlite | Verifies `D009` direct new-device login + rep device superseding + revocation |
| 2026-12-27 | `test/auth/admin-access.test.mjs` | **2/2 PASS** | In-memory PGlite | Updated for `D009` |
| 2026-12-27 | `test/auth/rbac-privacy-audit.test.mjs` | **1/1 PASS** | In-memory PGlite | Zero financial leaks to `operations`/`rep` |
| 2026-12-27 | `test/acceptance/v5-policy-acceptance.test.mjs` | **6/6 PASS** | Pure domain (no DB) | Exact V5 fixtures: 600/400/94/17/865/848/84.80/949.80, rounding boundaries, `<25%` approval, 1/5/8/9/10/15/25/30 + 85% (17/20), Scenario D (500/700/+200), Scenario E (9000/300/16m=10/`D037`/`D039`/`D043`), `D018`, `D102`, `D052` |
| 2026-12-27 | `test/workshop/sheet-quote-pricing.test.mjs` | **4/4 PASS** | Pure domain | Verified quote-level rounding (`158000`, `1400000` exact, zero unit-ceiling drift) |
| 2026-12-27 | `test/payroll/calculator.test.mjs` | **4/4 PASS** | Pure domain | `D037` full-only default enforced; legacy partial requires explicit opt-in |
| 2026-12-27 | `test/workshop/owner-policy-v2.test.mjs` | **4/4 PASS** | Pure domain | `exact-85-inclusive`, ×3/×1, comparator |
| 2026-12-27 | `test/workshop/quotation-approval.test.mjs` | **1/1 PASS** | In-memory PGlite | Atomic idempotent conversion |
| 2026-12-27 | `test/workshop/stage10-cancel-and-delivery.test.mjs` | **3/3 PASS** | In-memory PGlite | Both cancel paths + mandatory quality photo |
| 2026-12-27 | `npm run check:syntax` | **239 local modules PASS** | Static | Zero syntax errors |
| 2026-12-27 | `npm run verify:boundaries` | **PASS** | Static | 3 blocked paths, 3 blocked endpoints |
| 2026-12-27 | `npm run check:db-schema` | **1/1 PASS** | In-memory PGlite | All 4 SQL design drafts valid |
| 2026-12-27 | `node scripts/build-vercel-preview.mjs` | **PASS** | Local static artifact | Includes `unified-pricing-engine.mjs`; zero simulated success fallback (`FIX-003`) |
| 2026-12-27 | `PREVIEW_BROWSER_CHANNEL=msedge node scripts/verify-preview-workflows.mjs` | **PASS** | Intercepted local static preview (0 external requests) | Deposit, invoice source (`workshop_quote`), order numbering, manual allocation, CIB maintenance cycle, multi-material quote with `D011/D012` UI/server parity |

*Note:* Full historical 105-file suite and physical Android device tests were NOT re-run in this slice. Do not cite 100% full-suite completion until Phase 14 runs every test file cleanly.
