# MADAR V3 — Final Acceptance Checklist (`SCENARIO A–H`)

| Scenario | Code Impl | Verified Locally | Isolated Browser | Vercel | Physical Device | Notes |
|---|---|---|---|---|---|---|
| A — Complete Workshop Journey | YES | PARTIAL (core slices verified) | PARTIAL (quote/convert/alloc) | NO | N/A | Full single-script UI E2E remaining |
| B — Cancellation (before & after start + `D102`) | YES | **YES** (`stage10-cancel-and-delivery.test.mjs`) | NO | NO | N/A | Unpaid refund liability wired into `work-order-service.mjs` |
| C — Financial Integrity (`D001` overpayment blocked) | YES | **YES** (`sales-invoice-service.test.mjs`) | PARTIAL (manual alloc) | NO | N/A | Zero overpayment credit; historical audit rows preserved |
| D — Inventory Revaluation (500 frozen / 700 revalued) | YES | **YES** (`v5-persistence-e2e.test.mjs`) | NO | NO | N/A | Writes `inventory_revaluation_history` & `audit_log` |
| E — Payroll (`D033/034/037/039/040/043/006/030/036/044`) | YES | **YES** (engine + offline `.xlsx`/CSV + `D006` corrections) | YES (local static) | NO | N/A | Full `v5-workflows` Attendance & Corrections UI wired |
| F — Maintenance (CIB cycle → archive) | PARTIAL | **YES** (local contracts & tests) | PARTIAL (CIB setup) | NO | **BLOCKED** | Physical device/GPS separate |
| G — Role Privacy (`admin` / `operations` / `rep`) | YES | **YES** (`rbac-privacy-audit` + 2-rep `D123` + cost redaction) | YES (local static) | NO | **BLOCKED** | Rep web denied; shortage & defect cost hidden from `operations`; reps see only assigned machines |
| H — UI Acceptance (490 live controls) | PARTIAL | **YES** (static 0-inline/0-localhost audit) | PARTIAL (`verify-preview-workflows.mjs`) | NO | N/A | Full individual control interaction sweep pending |
