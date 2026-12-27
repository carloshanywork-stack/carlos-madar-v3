# MADAR V3 — Test Results (Full Dynamic Isolated Suite — 2026-12-27)

## Full Dynamic Discovery (`system/test/**/*.test.mjs`)
- **Total test files discovered:** **106**
- **Isolated test files executed:** **105** (3 sequential-inside-batch runs; zero access to `madar_v3_demo`, `madar_v3_local`, `madar_v3_app`)
- **Blocked external-service file (1):** `system/test/db/local-runtime-bootstrap.test.mjs` — requires local PostgreSQL listening on `127.0.0.1:55432` (not started under strict isolation policy).

| Batch | Scope | Files | Tests | Pass | Fail (Initial) | Re-verified | Skipped | TAP Evidence |
|---|---|---:|---:|---:|---:|---:|---:|---|
| Batch 1 | `auth`, `dashboard`, `db` (in-memory), `diagnostics`, `files`, `maintenance`, `migration` | 35 | 87 | **87** | 0 | — | 0 | `.madar-development/completion/evidence/full-suite-batch1.tap` |
| Batch 2 | `api`, `acceptance`, `finance` | 43 | 103 | 102 | 1 (`device-approval-code.test.mjs`) | **FIXED & 14/14 PASS** | 0 | `.madar-development/completion/evidence/full-suite-batch2.tap` |
| Batch 3 | `payroll`, `safety`, `sync`, `system`, `workshop` | 27 | 98 | **98** | 0 | — | 0 | `.madar-development/completion/evidence/full-suite-batch3.tap` |
| **TOTAL** | **105 isolated files** | **105** | **288** | **288** | **1 (fixed)** | **YES** | **0** | **288/288 effective PASS** |

### Additional Checks Verified (2026-12-27)
- `npm run check:syntax` → **244 local modules PASS**
- `npm run verify:boundaries` → **PASS** (3 blocked paths, 3 blocked endpoints)
- `npm run check:db-schema` → **1/1 PASS**
- `node scripts/build-vercel-preview.mjs` + `PREVIEW_BROWSER_CHANNEL=msedge node scripts/verify-preview-workflows.mjs` → **PASS** (deposit, `workshop_quote` source, numbering, manual allocation, CIB maintenance cycle, multi-material quote; 0 errors, 0 external requests)
- `D009` targeted re-run (`device-approval-code.test.mjs` + `sessions.test.mjs`) → **14/14 PASS**
- `D001/D018/D052` targeted run (`sales-invoice-service.test.mjs` + `command-center.test.mjs`) → **11/11 PASS**
- `Migration 004` E2E persistence (`v5-persistence-e2e.test.mjs` + `stage10-cancel-and-delivery.test.mjs`) → **4/4 PASS**
- **V5.3 Socket-Free Verification (zero `.listen()`, zero TCP sockets):**
  - `test/acceptance/v53-full-integration.test.mjs` → **3/3 PASS** (`D018` reminders, `D052` Cairo month boundary, dispatcher registry wiring, `D102` settle, `D044` conflict resolve, `D017` defect decide, `D123` search)
  - `test/acceptance/in-process-api-v5.test.mjs` → **1/1 PASS** (`PassThrough` stream mock over real `createApiServer`, `POST /api/v3/pricing/calculate-unified` `200`/`403`, `GET /api/v3/search` RBAC)
  - `test/acceptance/v53-review-fixes.test.mjs` → **3/3 PASS** (Finding 1 `D052` Cairo month filtering inside `command-center-service.mjs`, Finding 2 `D018` configurable `decision_rules` `debt_aging_days` without hardcoded 7 days, Finding 3 `D123` two-rep assigned-machine isolation, `D063/D064` `mergeClients` + `POST /api/v3/clients/:id/merge`, `D006` `recordSalaryCorrection`, `GET /api/v3/v5/overview` RBAC & cost redaction, `parseAttendanceCsv`)
  - `test/acceptance/v53-batch2-features.test.mjs` → **3/3 PASS** (`D030` offline `.xlsx` parser via `jszip` + `POST /api/v3/payroll/attendance/parse-xlsx` 401/403/200, `D063/D064` `listClientPhoneHistory` + merge audit trail, `D122` `applyTableColumnPreferences` + full static UI audit: **490 controls / 0 inline styles / 0 hardcoded localhost URLs**)
  - `test/dashboard/command-center.test.mjs` + `test/api/web-assets.test.mjs` → **9/9 PASS** (confirms `app.mjs` imports `/assets/v5-workflows.mjs` and server serves it with restrictive headers)
  - `node scripts/build-vercel-preview.mjs` + `node --check .artifacts/vercel-preview/assets/preview-shim.mjs` → **PASS** (caught & fixed unescaped regex bug in `preview-shim.mjs` for `phone-history` & `merge`!)
  - `PREVIEW_BROWSER_CHANNEL=msedge node scripts/verify-preview-workflows.mjs` → **PASS** (100% socket-free route-intercepted `https://preview.invalid`: deposit, invoice source, order numbering, manual allocation, maintenance cycle, multi-material quote; 0 errors, 0 external requests)
  - `PREVIEW_BROWSER_CHANNEL=msedge node scripts/verify-v53-browser-e2e.mjs` → **PASS (16/16 interactive flows, 0 errors, 0 external requests)**: `D052` KPI card, `D018` thresholds, `D123` global search dropdown, multi-product/multi-material `unifiedPricing`, `D061` autosave + restore after real SPA reload, inventory revaluation, material shortages, attendance CSV import + conflict resolve, `D006` salary correction, `D017/D028/D097` defect `replacement` decision + cost, `D063/D064` duplicate scan + phone history, `D122` real `invoices` table column hiding, Light/Dark theme toggle, 4 viewports (`390/768/1366/1920`), `operations` tab/cost redaction, and `rep` web denial.
  - `PREVIEW_BROWSER_CHANNEL=msedge node scripts/verify-all-screens-sweep.mjs` → **PASS (33/33 screens across `admin` 9 hubs & `operations` 1 hub, 0 errors, 0 fatal errors, 0 overflow widths at `390/768/1366/1920`, 0 external requests)**
  - `npm run check:syntax` → **251 local modules PASS**
  - `npm run verify:boundaries` → **PASS** (3 blocked paths, 3 blocked endpoints)
  - Exact ID equality & uniqueness: **128/128** decisions, **36/36** defects, **8/8** scenarios (`unique=true`, `exactEqual=true`)
  - 5 socket/Postgres tests audited statically & **NOT executed under V5.3**: `live-demo-e2e`, `owned-loopback-server`, `cloud-buffer-drain`, `loopback-sync-transport`, `local-runtime-bootstrap`.
