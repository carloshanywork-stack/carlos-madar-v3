# MADAR V3 — Exhaustive Screen & Control Inventory (Dynamic Live Scan)

*Scanned directly from live `system/apps/web/assets/*.mjs` on 2026-12-27 (NOT historical counts).*

## Source File Breakdown

| File | Lines | Buttons | Forms | Dropdowns (`<select>`) | Inputs | File Uploads | Total Controls |
|---|---:|---:|---:|---:|---:|---:|---:|
| `app.mjs` | 7,744 | 176 | 10 | 21 | 87 | 3 | **294** |
| `v2-screens.mjs` | 1,355 | 49 | 6 | 10 | 29 | 0 | **94** |
| `v5-workflows.mjs` | 652 | 31 | 9 | 4 | 39 | 1 | **83** |
| `erp-panels.mjs` | 377 | 11 | 0 | 0 | 0 | 0 | **11** |
| `supervisor-map.mjs` | 325 | 6 | 0 | 1 | 1 | 0 | **8** |
| `navigation.mjs` | 149 | 0 | 0 | 0 | 0 | 0 | **0** |
| `gps-track-presentation.mjs` | 56 | 0 | 0 | 0 | 0 | 0 | **0** |
| **TOTAL LIVE** | **10,658** | **273** | **25** | **36** | **156** | **4** | **490** |

## Navigation Entry Points (`navigation.mjs`)
- `admin` → `overview` (الرئيسية / مركز القيادة — 9 right-side RTL groups)
- `operations` → `workshop` (أوامر الشغل — financial tabs hidden & API returns `403`)
- `rep` → denied web shell (`REP_WEB_DENIED_MESSAGE`, mobile Android app only)

## Legacy Route Aliases Preserved
- `archive-employees` → `archive`
- `maintenance-reports` → `reports`
- `gps-routes` → `gps`
- `health-center` → `health`
- `admin-users` → `admin`
- `home` / `dashboard` → `overview`
- Deep links: `/workshop`, `/clients`, `/areas`, `/sites`, `/machines`, `/maintenance-detail?orderId=...`

## Browser Verification Status (Honest Separation — Zero Sockets / Zero External Requests)
- **Verified in isolated Playwright (`verify-preview-workflows.mjs`):** Deposit conversion & exemption guard, invoice source (`workshop_quote`), unique order numbering, manual payment allocation, CIB maintenance cycle setup, multi-material sheet quote calculation & view modal (`D011/D012` UI/server parity). Zero external requests, zero browser errors.
- **Verified in isolated Playwright (`verify-v53-browser-e2e.mjs` — 16/16 flows):** `D052` KPI card, `D018` thresholds, `D123` global search dropdown, multi-product/multi-material `unifiedPricing`, `D061` autosave + restore after real SPA reload, inventory revaluation, material shortages, attendance CSV import + conflict resolve, `D006` salary correction, `D017/D028/D097` defect `replacement` + cost, `D063/D064` duplicate scan + phone history, `D122` real `invoices` table column hiding, Light/Dark theme toggle, 4 viewports (`390/768/1366/1920`), `operations` redaction, `rep` web denial.
- **Verified in isolated Playwright (`verify-all-screens-sweep.mjs` — 33/33 screens):** Swept all 9 `admin` hubs (29 screens) + `operations` (4 screens); **0 JS/console errors, 0 error cards, 0 horizontal overflow on overview (`390/768/1366/1920`), 0 external requests**.
- **Honest untested note:** While all **33 screens** render cleanly with zero errors and the **22** core+V5.3 interactive flows above execute end-to-end, not every individual legacy button among the **490** source control constructors has been individually clicked & state-asserted (do NOT report an unsupported coverage percentage).
- **Viewports verified on overview:** `390`, `768`, `1366`, `1920` px in Light (`#F8F9FF`) and Dark (`#031427`) modes.
