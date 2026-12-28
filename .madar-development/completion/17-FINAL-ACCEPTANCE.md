# MADAR V3 — Final Acceptance Checklist (`SCENARIO A–H`)

> Historical checklist. Full current acceptance is pending. See [20-LOCAL-TAKEOVER-STATUS.md](20-LOCAL-TAKEOVER-STATUS.md) for local evidence and limits. Preview flow checks do not establish every actual API effect.

## Current evidence boundaries

| Scenario | Current evidence |
|---|---|
| A | Multi-product/material quote, presentation, deposit and order conversion through real in-process API and UI. Full delivery and collection through the same UI session remain open. |
| B | Before/after-start cancellation and refund obligations covered by local service tests. |
| C | Exact amounts, payment limits and financial reconciliation covered by local service tests and intercepted quote conversion. |
| D | Revaluation, quality review and cost history covered by local tests; quality review also exercised through UI. |
| E | Attendance, payroll and advance calculations covered locally; preview UI checks use synthetic responses. |
| F | Maintenance contracts, reports and radar covered locally; physical devices and GPS remain unverified. |
| G | Role and financial redaction tests run in memory. Preview role navigation also checked. |
| H | 33 synthetic preview screens and selected flows checked. Five source controls have asserted real-handler UI effects; exhaustive effects remain open. |

| Scenario | Code Impl | Verified Locally | Isolated Browser | Vercel | Physical Device | Notes |
|---|---|---|---|---|---|---|
| A — Complete Workshop Journey | YES | **YES** (300/300 UTF-8 TAP) | **YES** (`verify-preview-workflows` + `verify-v53-browser-e2e` + `verify-core-dialogs-e2e`) | NO | N/A | Multi-product, real catalog, 300/200 shipping, stale calc guard, debounced autosave, change orders, reassignment, variances, cut plan `blob:` |
| B — Cancellation (before & after start + `D102`) | YES | **YES** (`stage10-cancel-and-delivery.test.mjs`) | **YES** (Treasury → Refund obligations link) | NO | N/A | Unpaid refund liability wired into `work-order-service.mjs` |
| C — Financial Integrity (`D001` overpayment blocked) | YES | **YES** (`sales-invoice-service.test.mjs`) | **YES** (manual alloc + Treasury receipt/expense + KPI card) | NO | N/A | Zero overpayment credit; historical audit rows preserved |
| D — Inventory Revaluation (500 frozen / 700 revalued) | YES | **YES** (`v5-persistence-e2e.test.mjs` w/ Mig `004`+`005`) | **YES** (reval + shortages selectors) | NO | N/A | Writes `inventory_revaluation_history` & `audit_log` |
| E — Payroll (`D033/034/037/039/040/043/006/030/036/044`) | YES | **YES** (engine + offline `.xlsx`/CSV + `D006` corrections) | **YES** (CSV/conflict/correction selectors) | NO | N/A | Full Arabic Attendance & Corrections UI verified |
| F — Maintenance (CIB cycle → archive) | YES (local) | **YES** (local contracts & tests) | **YES** (CIB cycle + Supervisor Radar + Catalog) | NO | **BLOCKED** | Physical device/GPS separate |
| G — Role Privacy (`admin` / `operations` / `rep`) | YES | **YES** (`rbac-privacy-audit` + 2-rep `D123` + cost redaction) | **YES** (3-role check + cost redaction across all tabs) | NO | **BLOCKED** | Rep web denied; shortage/variance/change-order/material costs hidden from `operations` |
| H — UI Acceptance (529 live controls, 33 screens) | YES | **YES** (0 inline styles, 0 tech codes, 0 UUID labels) | **YES (38 flows + 33/33 screens)** | NO | N/A | Light/Dark + 4 viewports (`390/768/1366/1920`); 0 errors, 0 overflow, 0 external requests |

## Current local integration review

See [21-LOCAL-INTEGRATION-REVIEW.md](21-LOCAL-INTEGRATION-REVIEW.md) for the current evidence boundaries, changes and unresolved acceptance. Earlier readiness labels in this document are historical. The traceability inventory is not proof of complete acceptance.
# V5.4.2 follow-up acceptance boundary

The latest review is in [22-V542-FOLLOWUP-REVIEW.md](22-V542-FOLLOWUP-REVIEW.md). Full browser visual acceptance, all dynamic control effects and individual requirement sign-off remain open.
