# MADAR V3 — Handoff

- **Branch:** `preview/madar-v3-integrated-ui`
- **Next Recommended Execution Slice:**
  1. Wire `calculateUnifiedQuote` + `assertLowMarginApproval` into `quotation-approval-service.mjs` and the web quotation workspace (replacing legacy single-product `sheetPricing` restriction `FIX-011`).
  2. Update the 9 services checking `ACCOUNTING_PERIOD_CLOSED` to auto-open/allow continuous open months with full audit history per `D007`.
  3. Wire `revalueRemainingAndOffcuts` into `workshop-material-service.mjs` & `offcut-service.mjs` DB tables.
  4. Wire `computeDeliveryDebtAging` into `listOverdueSalesInvoices` & `command-center-service.mjs`.
  5. Build attendance/Excel import/conflict UI + post-disbursement salary adjustment workflows (`D030–D045`, `D006`).
  6. Run full isolated test suite + rebuild complete UI control inventory (`FIX-035`) + isolated recovery rehearsal (Phase 13).
- **Hard Guardrails:** Never touch `madar_v3_demo`, `madar_v3_local`, `madar_v3_app`, `main`, Ubuntu, V2, or publish externally without `APPROVE GITHUB AND VERCEL PREVIEW`.
