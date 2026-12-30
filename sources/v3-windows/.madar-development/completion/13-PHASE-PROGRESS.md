# MADAR V3 — Phase Progress (Honest Separated Readiness States — 2026-12-27)

> Historical phase table. Current local evidence and limitations are in [20-LOCAL-TAKEOVER-STATUS.md](20-LOCAL-TAKEOVER-STATUS.md). Browser preview checks use synthetic responses; full acceptance is pending.

## Current local scope

| Phase | Current evidence and remaining work |
|---|---|
| 00–01 | Local memory and test isolation updated; socket and persistent DB tests excluded. |
| 02 | Additive migrations through 013 and permission checks exercised in disposable PGlite. No live migration. |
| 03 | Client lifecycle and merge services tested locally. Full role/device UI acceptance remains open. |
| 04 | Revaluation, quality holds, unit conversion and independent remainders tested locally. Irregular pieces require manual review. |
| 05 | Fixed-orientation rectangular planning and limited shared-sheet allocation tested. Native CDR and general mixed-geometry sharing remain open. |
| 06–07 | Versioned policy, multi-material quote, presentation and deposit conversion tested through an intercepted real handler. No live document delivery. |
| 08 | Scheduling, holds, final cost approval, change orders and quantity checks tested locally. Full interactive lifecycle coverage remains open. |
| 09 | Treasury, expenses, recurring obligations, report snapshots and debt aging tested in memory. Legal/accounting review remains open. |
| 10 | Maintenance contracts and synthetic flows tested. Physical Android/GPS verification remains blocked. |
| 11 | Command center and KPI tests run locally; no live data or external notifications. |
| 12A–12B | Payroll and attendance tested in memory; preview navigated 33 screens. Exhaustive control effects and device acceptance remain open. |
| 13 | Snapshot parity, queue and transfer tests cover local behavior. Real network recovery is outside scope. |
| 14 | Local suites and intercepted browser flows run. Screen discovery and five recorded control effects do not establish full FIX-035 closure. |
| 15 | Local handoff only. No deployment, push or production acceptance. |

| Phase | Code Implemented | Verified Locally | Isolated Browser | Vercel | Physical Device | Owner Accepted | Notes |
|---|---|---|---|---|---|---|---|
| 00 | YES | YES | N/A | N/A | N/A | Pending | All 20 `completion/` docs + clean UTF-8 TAP `evidence/` |
| 01 | YES | YES | YES (`verify-preview-workflows`) | N/A | N/A | Pending | `FIX-001/002/003/004/015` verified |
| 02 | YES (core) | YES (`D009`, Mig `003`) | N/A | N/A | N/A | Pending | Runtime DDL removed (`FIX-028`), `D009` direct login verified |
| 03 | YES | YES (`mergeClients` + history) | YES (`verify-v53-browser-e2e` + `verify-core-dialogs`) | N/A | N/A | Pending | Client search, dup scan, merge & phone history verified |
| 04 | YES | YES (`v5-persistence-e2e` w/ Mig `004`+`005`) | YES (reval + shortages selectors) | N/A | N/A | Pending | `material_prices` real catalog wired; cost hidden from `operations` |
| 05 | PARTIAL | YES (grid/85% + Cut Plan) | YES (`blob:` SVG preview) | N/A | N/A | Pending | Native `.cdr` binary parsing BLOCKED (`FIX-034`) |
| 06 | YES | YES (`v53-goal-corrections`) | YES (multi-product, 300/200 ship, stale guard) | N/A | N/A | Pending | Real catalog dropdowns, debounced autosave + reload recovery |
| 07 | YES | YES (atomic conversion + guard) | YES (`verify-preview-workflows` + `verify-v53-browser-e2e`) | N/A | N/A | Pending | `QUOTE_CALC_MISMATCH` (409) rejects stale totals |
| 08 | YES | YES (Mig `005` + `stage10`) | YES (change orders, reassignment, variances, defects) | N/A | N/A | Pending | Cost fields strictly redacted from `operations` |
| 09 | YES | YES (`D001`, `D007`, `D018`, `D102`) | YES (Treasury receipt/expense + refunds link) | N/A | N/A | Pending | Zero overpayment; continuous open months; configurable aging |
| 10 | YES (local) | YES (contracts & tests) | YES (CIB cycle + Supervisor Radar + Catalog) | N/A | BLOCKED | Pending | Physical device/GPS acceptance external |
| 11 | YES | YES (`command-center-service`) | YES (KPI card + workshop toggle + customizer) | N/A | N/A | Pending | Cairo month filtering; clean Arabic labels (no `D052`) |
| 12A | YES | YES (offline `.xlsx` + `D006`) | YES (CSV/conflict + salary correction selectors) | N/A | N/A | Pending | `jszip` offline parser (`401/403/200`) |
| 12B | YES | YES (2-rep `D123` + `D122`) | YES (search dropdown + `invoices` column hiding) | N/A | N/A | Pending | 0 tech codes / 0 UUID labels / 0 inline styles |
| 13 | YES | YES (PGlite parity + transfer) | N/A | N/A | N/A | Pending | 2-DB parity + `operation_id` replay + `file-transfer` & `local-queue` |
| 14 | YES (local) | **YES (300/300 UTF-8 TAP, 107/112)** | **YES (38 flows + 33/33 screens)** | NO | BLOCKED | Pending | 5 socket/Postgres tests excluded under V5.3 policy |
| 15 | YES (local only) | YES | BLOCKED (no Vercel CLI/auth) | NO | N/A | Pending | V5.3 local-only; zero push/deploy performed after `9010944` |

## Current local integration review

See [21-LOCAL-INTEGRATION-REVIEW.md](21-LOCAL-INTEGRATION-REVIEW.md) for the current evidence boundaries, changes and unresolved acceptance. Earlier readiness labels in this document are historical. The traceability inventory is not proof of complete acceptance.
# V5.4.2 follow-up

Local follow-up implemented draft recovery, transfer retries, mixed rectangular remainder review and additional UI journey checks. The 112-file guarded regression passed 307/307. Full individual acceptance remains open. See [22-V542-FOLLOWUP-REVIEW.md](22-V542-FOLLOWUP-REVIEW.md) and `evidence/local-acceptance-review-v542.json` for scope and remaining evidence.
