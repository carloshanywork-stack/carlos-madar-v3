# MADAR V3 — Changelog

## 2026-12-27 — Phases 00, 01, 02 (partial), 04/05/06/09/11/12A Core Policy Engines
- **Phase 00:** Created permanent memory directory `.madar-development/completion/` (20 docs + `evidence/`).
- **Phase 01:**
  - Created `system/test/helpers/synthetic-demo-db.mjs` (in-memory PGlite fixture).
  - Isolated `overview-query.test.mjs` and `live-demo-e2e.test.mjs` from `madar_v3_demo` (`FIX-001/002`).
  - Removed simulated `{ status: 'applied', simulated: true }` and empty-object `{}` fallbacks in `build-vercel-preview.mjs` (`FIX-003`), added strict overpayment & treasury balance checks, fixed `source: 'workshop_quote'` (`FIX-015`), and fixed invoice linking by `work_order_id`.
  - Updated `submitV3SyncOperation` in `system/apps/web/assets/app.mjs` to reject non-`'applied'` command responses (`FIX-004`).
- **Phase 02:**
  - Created `system/db/migrations/003-maintenance-catalog-and-folders.sql` and removed runtime `ALTER TABLE`/`CREATE TABLE` DDL from `maintenance-catalog-service.mjs` and `trip-folder-service.mjs` (`FIX-028`).
  - Implemented `D009` direct new-device login in `system/src/auth/sessions.mjs` (auto-approving valid devices with audit logging, atomically superseding prior active `rep-android` device to preserve `devices_one_rep_approved_idx`, keeping blocked/revoked device denials & rate limits). Updated `sessions.test.mjs` and `admin-access.test.mjs`.
- **Phases 04, 05, 06, 09, 11, 12A Core Domain Modules:**
  - Created `system/src/workshop/unified-pricing-engine.mjs` (pure `BigInt` piasters, multi-product, line & quote discounts, single quote-level commercial rounding `D011/D012`, proportional largest-remainder allocation `D051`, shipping isolation `D027`, configurable `shippingTaxable`, workshop KPI `D052`, `<25%` margin approval guard `D050/FIX-014`).
  - Updated `system/src/workshop/sheet-quote-pricing.mjs` to remove hardcoded `100`-material cap (`FIX-012`), eliminate binary float `1.05`, and use single quote-level commercial rounding (`FIX-008`).
  - Created `system/src/finance/inventory-valuation.mjs` (`D004/D005/D021/D046`).
  - Created `system/src/finance/refund-obligation.mjs` (`D022/D102`).
  - Added `computeDeliveryDebtAging` to `system/src/finance/sales-invoice-service.mjs` (`D018/FIX-017`).
  - Created `system/src/dashboard/workshop-target-kpi.mjs` (`D052/FIX-027`).
  - Updated `system/src/payroll/calculator.mjs` with `D037` full-only default payment enforcement, `calculateLateDeductionPiasters` (`D033/D040`), and `evaluatePayrollApprovalGate` (`D039/D043`).
  - Added `system/test/acceptance/v5-policy-acceptance.test.mjs` verifying all exact V5 regression fixtures.

## Current local integration review

See [21-LOCAL-INTEGRATION-REVIEW.md](21-LOCAL-INTEGRATION-REVIEW.md) for the current evidence boundaries, changes and unresolved acceptance. Earlier readiness labels in this document are historical. The traceability inventory is not proof of complete acceptance.
