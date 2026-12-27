# MADAR V3 — Current State (V5.3 Continuous Checkpoint)

- **Updated:** 2026-12-27
- **Branch:** `preview/madar-v3-integrated-ui` (base `463b11f`, prior pushed `9010944`, local-only commits `9299650`, `4bd1b5b`, and current V5.3 UI/Review-Fixes commit; ZERO push).
- **Publication Gate:** Per V5.3 isolation rules, **NO push to GitHub, NO Vercel deploy, NO servers/sockets/localhost** performed.
- **Verified Locally:**
  - **105/106** test files executed earlier in isolation (**288/288** effective PASS), plus **7/7 PASS** in V5.3 socket-free acceptance suite (`v53-review-fixes`, `in-process-api-v5`, `v53-full-integration`) + **9/9 PASS** (`command-center`, `web-assets`).
  - `check:syntax`: **249 local modules PASS** · `verify:boundaries`: **PASS** · `build-vercel-preview.mjs`: **PASS**.
  - **All 3 Independent Review Findings FIXED & VERIFIED:**
    1. **D052 (`command-center-service.mjs` + `server.mjs` + `app.mjs`):** `computeWorkshopTargetKpi` wired with `Africa/Cairo` selected-month filtering (`?month=YYYY-MM`), tax/shipping exclusion, cancellation adjustment, and dedicated KPI card inside Command Center.
    2. **D018 (`command-center-service.mjs`):** Fixed wrong `decision_rules` column query (`threshold_value`, `active`, `scope_level`) and removed hardcoded 7-day overdue calculation; alert text reflects configurable delivery-based thresholds.
    3. **D123 (`global-search-service.mjs` + `build-vercel-preview.mjs`):** `rep` search strictly joins `maintenance_cards` + `order_assignments` (`unassigned_at IS NULL AND status IN ('assigned', 'accepted')`); verified across 2 reps + unassigned machine + non-admin financial blocking.
  - **Interactive V5.3 Web UI (`system/apps/web/assets/v5-workflows.mjs` wired into `app.mjs`, `app.css`, `server.mjs`, `build-vercel-preview.mjs`):**
    - Multi-product, multi-material `unifiedPricing` builder + `D061` draft autosave & restore.
    - Inventory revaluation (`D004/005/021`) & material shortages (`D046/090`).
    - Refund obligations liability & treasury payout (`D102`).
    - Attendance CSV import, conflict resolution (`D030/036/044`) & `D006` post-payment salary corrections (`payroll.salary-correction.record`).
    - Workshop defect / carrier loss cases (`D017/028/097`) with full `repair`/`replacement`/`refund`/`carrier_claim` selector & cost entry.
    - Customer merge (`D063/D064`) with real `mergeClients` service & `POST /api/v3/clients/:id/merge` route (atomic transfer + soft-delete + audit log).
    - Table column preferences (`D122`) save + display.
    - Permission-aware topbar global search dropdown (`D123`).
  - **Dynamic Live Control Scan:** **7 files / 10,587 lines / 485 control constructors** (`271` buttons, `24` forms, `36` selects, `154` inputs incl. `3` file inputs) / **0 inline styles**.
- **Honest Remaining Internal Gaps (for next continuous slice):**
  - End-to-end automated interaction sweep of the **485** live control constructors (`FIX-035`) across 3 roles, 2 themes, and 4 widths (using socket-free DOM/static checks under V5.3).
  - Full client phone-change history UI (`D063/D064`) & applying `user_table_preferences` directly to existing `invoices`/`quotations`/`workshop` tables (`D122`).
  - Remaining Phase 08 change-order / manufacturing-loss / reassignment UI controls & Phase 12A Excel `.xlsx` binary parser support (currently CSV/TSV/semicolon).
  - Legacy `D001–D128` matrix status promotion for newly verified UI/API items (`D006`, `D017`, `D018`, `D052`, `D061`, `D063`, `D064`, `D097`, `D122`, `D123`).
- **External Blockers:**
  - 5 socket/Postgres tests excluded under V5.3 (`live-demo-e2e`, `owned-loopback-server`, `cloud-buffer-drain`, `loopback-sync-transport`, `local-runtime-bootstrap`)
  - Native `.cdr` parsing (`FIX-034`)
  - Physical Android device acceptance
  - Local Vercel CLI/auth (`NO_VERCEL_BIN`)
  - Legal tax/labor review & historical V2 migration snapshot
