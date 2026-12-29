# MADAR V3 — Test Results (Fresh Clean UTF-8 TAP Rerun — 2026-12-27)

> [R20 review](42-R20-INDIVIDUAL-ACCEPTANCE-REVIEW.md) records 42/42 focused
> guarded tests and 350 syntax checks. See the [log](evidence/local-r20-offline.log).

> [R19 offline draft and interface review](41-R19-OFFLINE-DRAFT-UI-REVIEW.md)
> passed 27/27 focused guarded tests, 10/10 R18 recorder checks and 345 syntax
> checks. The default test command runs the curated offline suite.

> [R18 offline transfer recovery](40-R18-OFFLINE-TRANSFER-RECOVERY-REVIEW.md)
> passed 10/10 focused guarded tests. Synthetic handler and in-memory restore
> evidence only. See the review for the legacy scanner run and limits.

> [R17 field maintenance](39-R17-FIELD-MAINTENANCE-REVIEW.md) — 14/14 guarded
> tests passed. [Results](evidence/local-r17-field-maintenance.log).

> [R16 offline financial interactions](evidence/local-r16-financial-interactions.log):
> 13/13 passed. See [R16 review](38-R16-FINANCIAL-INTERACTION-REVIEW.md) for limits.

> [R15 offline journey](evidence/local-r15-workshop-journey.log): 2/2 passed.
> See [R15 review](37-R15-MULTIPRODUCT-JOURNEY-REVIEW.md) for scope and limits.

> [R14 focused evidence](evidence/local-r14-account-mapping.log): 5/5 offline
> tests passed. Guarded inventory and receipt regression passed 5/5, and
> sales/settlement/payroll regression passed 16/16. See
> [R14 review](36-R14-ACCOUNT-MAPPING-REVIEW.md) for acceptance limits.

> [R13 focused evidence](evidence/local-r13-shipment-finance.log): 3/3
> offline tests passed, including R12 regression. Synthetic DOM only.

> The results below are historical. See [20-LOCAL-TAKEOVER-STATUS.md](20-LOCAL-TAKEOVER-STATUS.md) and the V5.4 evidence files for the current local runs, exclusions and fixture corrections.
> [R12 focused results](34-R12-WORKSHOP-CHANGE-DELIVERY-REVIEW.md) include the
> workshop journey, scheduling regression and source-bound control inventory.

## Full Dynamic Discovery (`system/test/**/*.test.mjs`)
- **Total test files discovered:** **112**
- **Isolated test files executed:** **107** (3 sequential-inside-batch UTF-8 TAP runs; zero sockets, zero localhost, zero access to persistent DBs)
- **Excluded under V5.3 strict socket/Postgres isolation (5):**
  1. `test/api/live-demo-e2e.test.mjs` (`server.listen(0)`) — replaced by socket-free `test/acceptance/in-process-api-v5.test.mjs`
  2. `test/safety/owned-loopback-server.test.mjs` (`occupant.listen(0)`)
  3. `test/sync/cloud-buffer-drain.test.mjs` (`listen(0)`)
  4. `test/sync/loopback-sync-transport.test.mjs` (`listen(4174)`)
  5. `test/db/local-runtime-bootstrap.test.mjs` (Postgres `127.0.0.1:55432`)

| Batch | Files | Tests | Pass | Fail (Initial) | Re-verified | Skipped | UTF-8 TAP Evidence |
|---|---:|---:|---:|---:|---:|---:|---|
| Batch 1 | 36 | 93 | 92 | 1 (`v5-persistence-e2e.test.mjs` — missing Migration 005) | **FIXED & 1/1 PASS** | 0 | `.madar-development/completion/evidence/v53-rerun-batch-1.tap` + `v53-rerun-v5-persistence-e2e.tap` |
| Batch 2 | 36 | 86 | **86** | 0 | — | 0 | `.madar-development/completion/evidence/v53-rerun-batch-2.tap` |
| Batch 3 | 35 | 121 | **121** | 0 | — | 0 | `.madar-development/completion/evidence/v53-rerun-batch-3.tap` |
| **TOTAL** | **107** | **300** | **300** | **1 (fixed)** | **YES** | **0** | **300/300 effective PASS (clean UTF-8 TAP)** |

*Note on historical TAP discrepancy:* The earlier `full-suite-batch{1,2,3}.tap` files were written in UTF-16LE by PowerShell redirection (so plain UTF-8 regex checks reported empty matches). They remain untouched as historical records; all current counts above are backed directly by the fresh UTF-8 `v53-rerun-batch-{1,2,3}.tap` and `v53-rerun-v5-persistence-e2e.tap` files generated via `system/scripts/run-isolated-tap-suite.mjs`.

## Additional Automated & Socket-Free Browser Verification (2026-12-27)
- `npm run check:syntax` → **255 local modules PASS**
- `npm run verify:boundaries` → **PASS** (3 blocked paths, 3 blocked endpoints)
- `node scripts/build-vercel-preview.mjs` + `node --check .artifacts/vercel-preview/assets/preview-shim.mjs` → **PASS**
- `test/acceptance/v53-goal-corrections.test.mjs` → **4/4 PASS** (shipping `300 - 200 = 100 EGP`, stale calc rejection across 7 edits, Migration 005 autosave retry/conflict/isolation + change orders + reassignment history + variances + real DB catalogs, zero tech codes/UUIDs/inline styles)
- `PREVIEW_BROWSER_CHANNEL=msedge node scripts/verify-preview-workflows.mjs` → **PASS** (6 core workflows, 0 errors, 0 external requests)
- `PREVIEW_BROWSER_CHANNEL=msedge node scripts/verify-v53-browser-e2e.mjs` → **PASS (17/17 interactive flows, 0 errors, 0 external requests)** — includes true debounced autosave (no button click) + SPA reload recovery, independent 300/200 shipping, stale calc invalidation, real catalog dropdowns, change orders/reassignment/variances, revaluation, shortages, attendance CSV/conflict + salary correction, defects, dups/phone history, `invoices` column prefs hiding, 4 viewports, 3 roles
- `PREVIEW_BROWSER_CHANNEL=msedge node scripts/verify-core-dialogs-e2e.mjs` → **PASS (15/15 flows, 0 errors, 0 external requests)** — Light/Dark theme toggle, Command Center toggle + customizer dialog, Treasury receipt (500.00) + expense (150.00), contextual shortcuts (Treasury/Workshop/Quotations), Cut Plan `blob:` preview, status filters, directory search, Admin sub-tabs, Health, Notifications, Supervisor Radar, Maintenance Catalog
- `PREVIEW_BROWSER_CHANNEL=msedge node scripts/verify-all-screens-sweep.mjs` → **PASS (33/33 screens across 9 `admin` hubs & `operations`, 0 errors, 0 overflow at `390/768/1366/1920`, 0 external requests)**
- Exact matrix ID check (`03-REQUIREMENTS-MATRIX.md`): **128/128** decisions, **36/36** defects, **8/8** scenarios (`unique=true`, `exactEqual=true`)

## Current local integration review

See [21-LOCAL-INTEGRATION-REVIEW.md](21-LOCAL-INTEGRATION-REVIEW.md) for the current evidence boundaries, changes and unresolved acceptance. Earlier readiness labels in this document are historical. The traceability inventory is not proof of complete acceptance.
# V5.4.2 follow-up results

The final selected offline regression passed 307/307 across 112 files with no failures or skips. See `evidence/offline-v542-verified-regression.log` and [22-V542-FOLLOWUP-REVIEW.md](22-V542-FOLLOWUP-REVIEW.md) for exclusions and limitations. Syntax passed for 297 modules, boundaries passed, and the in-memory schema test passed.
