# MADAR V3 — Handoff (V5.3 Local-Only Checkpoint)

- **Branch:** `preview/madar-v3-integrated-ui`
- **Isolation Status:** **STRICT SERVER-FREE LOCAL ONLY** — zero sockets/listeners, zero localhost/loopback requests, zero remote Git/push/Vercel/V2/Ubuntu access.
- **Static Socket Audit (5 blocked files NOT executed under V5.3):**
  1. `system/test/api/live-demo-e2e.test.mjs` (`server.listen(0)`) — covered instead by socket-free `test/acceptance/in-process-api-v5.test.mjs`!
  2. `system/test/safety/owned-loopback-server.test.mjs` (`occupant.listen(0)`)
  3. `system/test/sync/cloud-buffer-drain.test.mjs` (`listen(0)`)
  4. `system/test/sync/loopback-sync-transport.test.mjs` (`listen(4174)`)
  5. `system/test/db/local-runtime-bootstrap.test.mjs` (`new Pool` to `127.0.0.1:55432`)
- **Verified In This V5.3 Run (Latest Batch — `D030` `.xlsx` + `D063/D064` History + `D122` Real Table Binding):**
  - **D030 (`xlsx-attendance-parser.mjs`):** Pure offline `.xlsx` parser via already-installed `jszip` (`POST /api/v3/payroll/attendance/parse-xlsx` 401/403/200) + file input in `v5-workflows.mjs` Attendance tab.
  - **D063/D064 (`client-master-service.mjs`):** `listClientPhoneHistory` + `GET /api/v3/clients/:id/phone-history` + duplicate review & phone/merge history UI in `v5-workflows.mjs` Merge tab.
  - **D122 (`app.mjs` + `v5-workflows.mjs` + `app.css`):** `applyTableColumnPreferences` bound directly to the 3 primary tables (`invoices`, `workshop_orders`, `quotations`) with `data-col-key` attributes, `.is-col-hidden` CSS, and cache invalidation on save.
  - **Tests:** `v53-batch2-features` (**3/3 PASS**) + `v53-review-fixes` (**3/3 PASS**) + `in-process-api-v5` (**1/1 PASS**) + `v53-full-integration` (**3/3 PASS**) + `command-center` (**4/4 PASS**) + `web-assets` (**5/5 PASS**); `check:syntax` (**251 modules PASS**); `verify:boundaries` (**PASS**); `build-vercel-preview.mjs` (**PASS**).
  - **Live Control Inventory:** 7 `.mjs` files / 10,658 lines / **490** control constructors (`273` buttons, `25` forms, `36` selects, `156` inputs incl. `4` file inputs) / **0 inline styles** / **0 hardcoded localhost URLs**.
- **Exact Remaining Internal Work / Genuine Isolation Limits:**
  - `verify-preview-workflows.mjs` uses local HTTP serving (check before running under strict V5.3 socket-free policy) — full interactive Playwright sweep of the **490** controls (`FIX-035`) across 3 roles, 2 themes, and 4 widths requires a socket-free route-intercept harness (e.g. `page.route('https://madar-preview.invalid/**')`) OR owner authorization for local preview serving.
  - Remaining Phase 08 specialized UI forms (change-order / reassignment history / manufacturing-loss sub-screens) & PDF/print visual parity audit.
- **External Blockers:** Native `.cdr` (`FIX-034`), physical Android devices, live Vercel Preview deployment, legal tax/labor review, historical V2 snapshot, and the 5 socket/Postgres-dependent tests above.
