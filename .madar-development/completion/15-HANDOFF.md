# MADAR V3 — Handoff (V5.1 Continuation Checkpoint)

- **Branch:** `preview/madar-v3-integrated-ui`
- **Verified Local Baseline:** `288/288` isolated tests effective PASS (`105/106` files; 1 Postgres-55432 test blocked) + `244` syntax modules + `verify:boundaries` + `check:db-schema` + Playwright isolated preview workflows PASS.
- **Exact Next Implementation Steps (Internal UI/API Completion):**
  1. Expose HTTP/operation routes in `system/apps/api/integrations.mjs` & `v3-operation-dispatcher.mjs` for `v5-persistence-service.mjs` functions (revaluation history, shortages, refund obligation settlement, attendance batch import/conflicts, defect cases, table prefs, draft autosave).
  2. Add web UI panels in `system/apps/web/assets/` for: multi-product `unifiedPricing` quote builder, attendance Excel import & conflict review, `refund_obligations` list/payout, `inventory_revaluation_history`, `workshop_defect_cases`, global permission-aware search (`D123`), and table column customization (`D122`).
  3. Rebuild & run automated Playwright interaction sweep across the **478** discovered control constructors (`FIX-035`) in Light/Dark × `390/768/1366/1920` for all 3 roles.
  4. Do NOT push to GitHub or deploy to Vercel until explicit separate publication authorization is received.
