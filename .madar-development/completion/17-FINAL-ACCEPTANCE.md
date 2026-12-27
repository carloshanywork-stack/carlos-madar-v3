# MADAR V3 — Final Acceptance Checklist (`SCENARIO A–H`)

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
