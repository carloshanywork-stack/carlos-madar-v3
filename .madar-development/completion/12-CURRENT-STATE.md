# MADAR V3 — Current State

- **Updated:** 2026-12-27
- **Branch:** `preview/madar-v3-integrated-ui` (base `463b11f` preserved; local commit `3acaf26` + this final V5 slice pushed ONLY to `origin/preview/madar-v3-integrated-ui`).
- **Completed & Verified Locally in This Run:**
  - Phase 00: 20 permanent completion docs + `evidence/`.
  - Phase 01: `madar_v3_demo` test isolation (`FIX-001/002`), preview fake-success removal (`FIX-003`), `submitV3SyncOperation` rejection check (`FIX-004`), `workshop_quote` source & `work_order_id` linking (`FIX-015`).
  - Phase 02: Migration `003` + runtime DDL removal (`FIX-028`), `D009` direct new-device login (`FIX-030`).
  - Core Engines & Wiring: `unified-pricing-engine.mjs` (`D002/003/011/012/019/020/027/050/051/052`), `sheet-quote-pricing.mjs` (no 100 cap, no float `1.05`, no unit-ceiling drift), `quotation-approval-service.mjs` (no 50 cap, `unifiedPricing`, `assertLowMarginApproval`), `open-period.mjs` (`D007` wired across all 10 finance/payroll/workshop sites), `inventory-valuation.mjs` (`D004/005/021/046`), `refund-obligation.mjs` (`D102`), `computeDeliveryDebtAging` (`D018`), `workshop-target-kpi.mjs` (`D052`), `calculator.mjs` (`D033/034/037/039/040/043`), `attendance-service.mjs` (`D029–D036/D040–D044/D006`), `phase13-sync-and-recovery.test.mjs`.
- **Remaining / External Blockers:**
  - Align legacy `overpaid` invoice test/flow in `sales-invoice-service.test.mjs` with `D001`.
  - Wire full web UI screens for attendance Excel upload, multi-product `unifiedPricing` builder, and remaining 176 untested button business-effects (`FIX-035`).
  - `FIX-034` native `.cdr`, physical Android devices, legal tax treatment review for shipping/returns, historical V2 snapshot/mapping.
  - Vercel CLI/authentication unavailable locally (`NO_VERCEL_BIN`, no auth token/json); GitHub preview branch pushed for automatic Vercel Preview build if connected.
