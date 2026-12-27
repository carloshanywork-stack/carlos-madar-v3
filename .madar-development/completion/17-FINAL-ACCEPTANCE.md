# MADAR V3 — Final Acceptance Checklist (`SCENARIO A–H`)

| Scenario | Code Impl | Verified Locally | Isolated Browser | Vercel | Physical Device | Notes |
|---|---|---|---|---|---|---|
| A — Complete Workshop Journey | YES | **YES** (core + `v5-workflows`) | **YES** (`verify-preview-workflows` + `verify-v53-browser-e2e`) | NO | N/A | Quote/deposit/invoice/manual alloc/multi-product calc/autosave restore verified in isolated Edge |
| B — Cancellation (before & after start + `D102`) | YES | **YES** (`stage10-cancel-and-delivery.test.mjs`) | PARTIAL (`v5-workflows` refunds tab) | NO | N/A | Unpaid refund liability wired into `work-order-service.mjs` |
| C — Financial Integrity (`D001` overpayment blocked) | YES | **YES** (`sales-invoice-service.test.mjs`) | **YES** (manual alloc + `D052`/`D018` KPI card) | NO | N/A | Zero overpayment credit; historical audit rows preserved |
| D — Inventory Revaluation (500 frozen / 700 revalued) | YES | **YES** (`v5-persistence-e2e.test.mjs`) | **YES** (`verify-v53-browser-e2e` reval + shortages) | NO | N/A | Writes `inventory_revaluation_history` & `audit_log` |
| E — Payroll (`D033/034/037/039/040/043/006/030/036/044`) | YES | **YES** (engine + offline `.xlsx`/CSV + `D006` corrections) | **YES** (`verify-v53-browser-e2e` CSV/conflict/correction) | NO | N/A | Full `v5-workflows` Attendance & Corrections UI verified |
| F — Maintenance (CIB cycle → archive) | PARTIAL | **YES** (local contracts & tests) | **YES** (`verify-preview-workflows` CIB cycle) | NO | **BLOCKED** | Physical device/GPS separate |
| G — Role Privacy (`admin` / `operations` / `rep`) | YES | **YES** (`rbac-privacy-audit` + 2-rep `D123` + cost redaction) | **YES** (`verify-v53-browser-e2e` 3-role check) | NO | **BLOCKED** | Rep web denied; shortage & defect cost hidden from `operations`; reps see only assigned machines |
| H — UI Acceptance (490 live controls) | YES (V5.3 flows) | **YES** (static 0-inline/0-localhost audit) | **PARTIAL** (16/16 V5.3 + 6 preview flows, 4 widths, 2 themes) | NO | N/A | Remaining untested legacy controls pending automated sweep |
