# MADAR V3 — System Architecture

- **Frontend (Web):** Vanilla ES modules in `system/apps/web/assets/` (`app.mjs`, `navigation.mjs`, `erp-panels.mjs`, `v2-screens.mjs`, `supervisor-map.mjs`, `gps-track-presentation.mjs`), Arabic RTL, local `IBM Plex Sans Arabic` + `IBM Plex Mono` fonts, Light/Dark themes.
- **API Server:** `system/apps/api/server.mjs` + `system/apps/api/integrations.mjs` (import is inert; requires `--start-local` for local run).
- **Operation Dispatcher:** `system/src/sync/v3-operation-dispatcher.mjs` + `operation-engine.mjs` (idempotent command envelope with `operationId`, `entityType`, `entityId`, `schemaVersion`, `baseVersion`).
- **Domain Services (`system/src/`):**
  - `auth/`: sessions, scrypt hashing, login rate limiting, device management, RBAC seed, audit log
  - `db/`: `local-runtime-database.mjs`, `local-schema-bootstrap.mjs`, `local-schema-migrations.mjs`, `postgres-transaction-adapter.mjs`
  - `finance/`: treasury, sales invoices, offline numbering, workshop materials, offcuts, stock counts, custody settlement, reporting
  - `workshop/`: `owner-policy-v2.mjs`, `sheet-quote-pricing.mjs`, `pricing-calculator.mjs`, `quote-pricing-service.mjs`, `rectangular-cut-planner.mjs`, `quotation-approval-service.mjs`, `work-order-service.mjs`, `packaging-calculator.mjs`
  - `maintenance/`: client master, directory, cycles, assigned work, GPS sessions, radar, trip folders, reports (PDF/PPTX)
  - `payroll/`: calculator, advance plan, database service, run service, payroll admin, payroll query
  - `dashboard/`: command center, overview query, v2 screens
  - `files/`: encrypted local store, transfer service, content review (Defender AMSI), DPAPI key provider
  - `sync/`: local queue, conflict review, approval review, change feed, emergency coordinator
- **Static Isolated Preview:** `system/scripts/build-vercel-preview.mjs` outputs `system/.artifacts/vercel-preview` with `localStorage` shim and real pure calculation modules. `vercel.json` contains no `/api/v3` rewrite.
- **Safety Boundary:** `system/src/safety/boundaries.mjs` restricts paths to `system/` and rejects external DB/deploy env vars.
