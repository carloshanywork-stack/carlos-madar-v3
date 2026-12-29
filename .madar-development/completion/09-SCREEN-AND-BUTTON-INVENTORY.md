# MADAR V3 — Exhaustive Screen & Control Inventory (Dynamic Live Scan)

> R23 preview-only observations are recorded separately in
> [r23-preview-effect-inventory.json](evidence/r23-preview-effect-inventory.json).
> They do not increase the real-browser control acceptance count.

> Historical source counts below are superseded for this work by [control-matrix-live.json](evidence/control-matrix-live.json). Its 615 source discoveries include only five observed effects, each limited to the recorded role, theme and viewport. Dynamic controls need further discovery and interaction tests.

*Scanned directly from live `system/apps/web/assets/*.mjs` on 2026-12-27 (NOT historical counts).*

## Source File Breakdown

| File | Lines | Buttons | Forms | Dropdowns (`<select>`) | Inputs | File Uploads | Total Controls | Inline Styles |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `app.mjs` | 7,790 | 180 | 10 | 21 | 87 | 3 | **298** | **0** |
| `v2-screens.mjs` | 1,355 | 49 | 6 | 10 | 29 | 0 | **94** | **0** |
| `v5-workflows.mjs` | 1,129 | 40 | 12 | 23 | 43 | 1 | **118** | **0** |
| `erp-panels.mjs` | 377 | 11 | 0 | 0 | 0 | 0 | **11** | **0** |
| `supervisor-map.mjs` | 325 | 6 | 0 | 1 | 1 | 0 | **8** | **0** |
| `navigation.mjs` | 149 | 0 | 0 | 0 | 0 | 0 | **0** | **0** |
| `gps-track-presentation.mjs` | 56 | 0 | 0 | 0 | 0 | 0 | **0** | **0** |
| **TOTAL LIVE** | **11,181** | **286** | **28** | **55** | **160** | **4** | **529** | **0** |

*Note:* `File Uploads` (`4`) is a subset of `Inputs` (`160`).
*UX Cleanup Verification:* **0** user-facing internal codes (`D0xx`/`D1xx`/`FIX-xxx`), **0** user-facing `UUID` labels, **0** `BigInt` labels, **0** hardcoded demo materials inside normal business workflows, **0** hardcoded `localhost` URLs across all 7 modules.

## Navigation Entry Points (`navigation.mjs`)
- `admin` → `overview` (الرئيسية / مركز القيادة — 9 right-side RTL groups)
- `operations` → `workshop` (أوامر الشغل — financial tabs hidden & API returns `403`)
- `rep` → denied web shell (mobile Android app only)

## Isolated Browser Verification Status (Zero Sockets / Zero External Requests)
- **`verify-preview-workflows.mjs`:** **PASS** (6 core quote/deposit/invoice/manual-alloc/CIB-cycle/multi-material flows)
- **`verify-v53-browser-e2e.mjs`:** **PASS (17/17 flows)** — true debounced autosave + SPA reload recovery, shipping 300/200=100, stale calc invalidation, real catalog dropdowns, change orders/reassignment/variances, revaluation, shortages, attendance CSV/conflict + salary correction, defects, dups/phone history, `invoices` column prefs hiding, 4 viewports, 3 roles
- **`verify-core-dialogs-e2e.mjs`:** **PASS (15/15 flows)** — Light/Dark theme toggle, Command Center toggle + layout customizer, Treasury receipt (500.00) + expense (150.00), contextual shortcuts, Cut Plan `blob:` preview, filters, search, Admin/Maintenance consoles
- **`verify-all-screens-sweep.mjs`:** **PASS (33/33 screens)** — 9 `admin` hubs (29 screens) + `operations` (4 screens); **0 errors, 0 error cards, 0 horizontal overflow on overview (`390/768/1366/1920`), 0 external requests**
- **Honest untested note:** While all **33 screens** render cleanly with zero errors and **38** named end-to-end flows execute & assert state changes across 4 automated suites, not every individual legacy sub-button among the **529** source control constructors has been individually clicked & state-asserted (no fabricated coverage percentage is claimed).

## Current local integration review

See [21-LOCAL-INTEGRATION-REVIEW.md](21-LOCAL-INTEGRATION-REVIEW.md) for the current evidence boundaries, changes and unresolved acceptance. Earlier readiness labels in this document are historical. The traceability inventory is not proof of complete acceptance.
