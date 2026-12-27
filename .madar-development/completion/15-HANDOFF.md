# MADAR V3 — Handoff (V5.3 Local-Only Checkpoint)

- **Branch:** `preview/madar-v3-integrated-ui`
- **Isolation Status:** **STRICT SERVER-FREE LOCAL ONLY** — zero sockets/listeners, zero localhost/loopback requests, zero remote Git/push/Vercel/V2/Ubuntu access.
- **Static Socket Audit (5 blocked files NOT executed under V5.3):**
  1. `system/test/api/live-demo-e2e.test.mjs` (`server.listen(0)`) — covered instead by socket-free `test/acceptance/in-process-api-v5.test.mjs`!
  2. `system/test/safety/owned-loopback-server.test.mjs` (`occupant.listen(0)`)
  3. `system/test/sync/cloud-buffer-drain.test.mjs` (`listen(0)`)
  4. `system/test/sync/loopback-sync-transport.test.mjs` (`listen(4174)`)
  5. `system/test/db/local-runtime-bootstrap.test.mjs` (`new Pool` to `127.0.0.1:55432`)
- **Verified In This V5.3 Run (Review Fixes + Interactive UI Batch):**
  - **Finding 1 (`D052`):** `command-center-service.mjs` wired with `computeWorkshopTargetKpi` + Cairo month filtering (`?month=YYYY-MM` in `server.mjs`); KPI card rendered in `renderOverviewConsole` (`app.mjs`).
  - **Finding 2 (`D018`):** Fixed `decision_rules` query columns (`threshold_value`, `active`, `scope_level`) in `command-center-service.mjs`; zero hardcoded 7-day threshold.
  - **Finding 3 (`D123`):** `global-search-service.mjs` restricts `rep` strictly to assigned machines via `order_assignments` → `maintenance_cards` → `machines`; verified with 2 reps + unassigned machine.
  - **D063/D064:** Implemented `mergeClients` in `client-master-service.mjs` (atomic record transfer + soft-delete + `audit_log`) and wired `POST /api/v3/clients/:id/merge` in `integrations.mjs`, `server.mjs`, `build-vercel-preview.mjs`.
  - **D006:** Implemented `recordSalaryCorrection` in `v5-persistence-service.mjs`, registered `payroll.salary-correction.record` in `v3-operation-dispatcher.mjs`, added UI in `v5-workflows.mjs`.
  - **Interactive Web UI:** Wired `v5-workflows.mjs` (8 role-scoped tabs incl. `D061` draft autosave+restore, `D017/D028/D097` defect decision selector + cost input, `D122` table prefs save+display) + `attachGlobalSearchResults` into `app.mjs`, `app.css` (0 inline styles), `server.mjs` (`GET /api/v3/v5/overview`), and `build-vercel-preview.mjs` (11 V5 sync ops, zero fake-success fallback).
  - **Bug fixed during test:** Preview shim shortage `cost_status` aligned to DB CHECK constraint `('estimated_last_known', 'unknown')`.
  - **Tests:** `v53-review-fixes` (**3/3 PASS**) + `in-process-api-v5` (**1/1 PASS**) + `v53-full-integration` (**3/3 PASS**) + `command-center` (**4/4 PASS**) + `web-assets` (**5/5 PASS**); `check:syntax` (**249 modules PASS**); `verify:boundaries` (**PASS**); `build-vercel-preview.mjs` (**PASS**).
  - **Live Control Inventory:** 7 `.mjs` files / 10,587 lines / **485** control constructors / **0 inline styles**.
- **Exact Remaining Internal Work (for next local continuation):**
  - Apply saved `user_table_preferences` (`D122`) dynamically inside existing `invoices`/`quotations`/`workshop` tables.
  - Add client phone-change history read API + UI (`D063/D064`).
  - Add `.xlsx` workbook import helper (using existing dependencies if present offline) for attendance import alongside CSV/TSV (`D030`).
  - Promote verified rows in `03-REQUIREMENTS-MATRIX.md` and run socket-free structural verification over remaining UI controls (`FIX-035`).
- **External Blockers:** Native `.cdr` (`FIX-034`), physical Android devices, live Vercel Preview deployment, legal tax/labor review, historical V2 snapshot, and the 5 socket/Postgres-dependent tests above.
