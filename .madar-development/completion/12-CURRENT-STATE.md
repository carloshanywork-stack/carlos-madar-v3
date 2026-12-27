# MADAR V3 — Current State

- **Updated:** 2026-12-27
- **Branch:** `preview/madar-v3-integrated-ui` (base `463b11f` preserved)
- **Status:** Major V5 foundations implemented and **VERIFIED LOCALLY** in isolated in-memory PGlite / pure-domain suites (`35/35` focused checks passing in this run + `239` syntax modules + `verify:boundaries` + `check:db-schema`).
- **Remaining Work Before Full 16-Phase Sign-off:**
  - Wire `unified-pricing-engine.mjs` directly into the quotation UI and `quotation-approval-service.mjs` persistence layer (`D019/D020/D050/D051`).
  - Wire `D007` continuous open periods across all 9 services currently checking `ACCOUNTING_PERIOD_CLOSED` (plus audit versioning on prior-month edits).
  - Wire `D018` delivery-based aging directly into `listOverdueSalesInvoices` / `reminders` queries & Command Center.
  - Wire `inventory-valuation.mjs` into `workshop-material-service.mjs` / `offcut-service.mjs` DB tables.
  - Implement attendance Excel import/conflict UI + post-disbursement salary adjustment workflows (`D030–D045`, `D006`).
  - Complete Phase 13 sync/recovery replay & Phase 14 full action inventory (`FIX-035`) + full 105+ test file run.
  - Blocked/external: `FIX-034` native `.cdr`, physical Android devices, V2 historical snapshot, legal tax treatment review, and Vercel/GitHub publishing (requires `APPROVE GITHUB AND VERCEL PREVIEW`).
