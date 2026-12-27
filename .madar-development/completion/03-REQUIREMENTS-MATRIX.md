# MADAR V3 — Requirements Traceability Matrix

Status vocabulary: `NOT STARTED`, `IN PROGRESS`, `PARTIALLY IMPLEMENTED`, `IMPLEMENTED`, `VERIFIED LOCALLY`, `VERIFIED IN PREVIEW`, `BLOCKED`, `REQUIRES OWNER DECISION`, `REQUIRES PHYSICAL DEVICE`, `DEFERRED`, `OUT OF SCOPE`.

| ID | Phase | Primary Files | Status | Evidence / Next Action |
|---|---|---|---|---|
| FIX-001 / FIX-002 | 01 | `system/test/dashboard/overview-query.test.mjs`, `system/test/api/live-demo-e2e.test.mjs` | IN PROGRESS | Converting both from `madar_v3_demo` to isolated in-memory PGlite fixtures |
| FIX-003 / FIX-004 | 01 | `system/scripts/build-vercel-preview.mjs`, `system/apps/web/assets/app.mjs` | IN PROGRESS | Remove simulated success fallback for unsupported commands; verify rejected ops never report success |
| FIX-005 / FIX-006 | 01/09 | `system/src/finance/sales-invoice-service.mjs`, `treasury-service.mjs` | PARTIALLY IMPLEMENTED | Server guards exist; add explicit concurrency & boundary tests |
| FIX-007 / FIX-008 | 01/06 | `system/src/workshop/sheet-quote-pricing.mjs`, `owner-policy-v2.mjs` | IN PROGRESS | Eliminate unit-level ceiling & float arithmetic; apply single quote-level rounding |
| FIX-009 / FIX-010 / FIX-011 / FIX-012 | 06 | `system/src/workshop/unified-pricing-engine.mjs` (to build), `sheet-quote-pricing.mjs`, `quotation-approval-service.mjs` | IN PROGRESS | Consolidate pricing rules, support multi-product quotes, remove arbitrary 100/50 caps |
| FIX-013 / FIX-014 | 06/07 | `system/src/workshop/quotation-approval-service.mjs` | IN PROGRESS | Enforce authoritative deposit exemption & margin `<25%` approval with reason |
| FIX-015 / FIX-016 | 01/07 | `system/scripts/build-vercel-preview.mjs`, `quotation-approval-service.mjs` | PARTIALLY IMPLEMENTED | Fix source classification & unique sequence numbering |
| FIX-017 | 09 | `system/src/finance/sales-invoice-service.mjs`, `command-center-service.mjs` | IN PROGRESS | Base debt aging on actual delivery event instead of only `due_date` |
| FIX-018 / FIX-019 / FIX-020 / FIX-021 / FIX-022 / FIX-023 / FIX-024 / FIX-025 | 08 | `system/src/workshop/work-order-service.mjs`, `finance/workshop-material-service.mjs` | PARTIALLY IMPLEMENTED | Reconcile supervisor vs worker, start-only issue, shortages, quality photo & rework, returns |
| FIX-026 | 10 | `system/apps/web/assets/app.mjs`, `maintenance/cycle-service.mjs` | PARTIALLY IMPLEMENTED | Complete CIB cycle seed & creation flow |
| FIX-027 | 11 | `system/src/dashboard/command-center-service.mjs` | PARTIALLY IMPLEMENTED | Isolate net workshop billed sales excluding tax & shipping (`D052`) |
| FIX-028 / FIX-029 | 02 | `maintenance-catalog-service.mjs`, `trip-folder-service.mjs`, `db/migrations/` | IN PROGRESS | Move runtime DDL into versioned migrations; reconcile table inventory |
| FIX-030 | 02 | `auth/sessions.mjs`, `auth/device-approval.mjs`, `apps/api/` | IN PROGRESS | Align with `D009` direct new-device login while preserving revocation & RBAC |
| FIX-031 / FIX-032 | 12A/09 | `src/payroll/`, `src/finance/` | IN PROGRESS | Enforce `D037/D039/D043/D006` in payroll; recurring obligations & partial payments |
| FIX-033 | 13 | `src/sync/`, isolated restore tests | NOT STARTED | Full replay/conflict/restore verification |
| FIX-034 | 05 | `src/workshop/cut-plan-service.mjs` | BLOCKED | Native `.cdr` binary parsing unverified; keep file & offer manual entry |
| FIX-035 | 14 | `system/apps/web/assets/` | NOT STARTED | Rebuild full action inventory and test business effects |
| FIX-036 | 00–14 | All services | IN PROGRESS | Reconcile `D007`, `D009`, `D004/005/021`, `D037/039/043` |
| SCENARIO A–H | 14 | Full integration test suite | NOT STARTED | Updated as each scenario test passes |
