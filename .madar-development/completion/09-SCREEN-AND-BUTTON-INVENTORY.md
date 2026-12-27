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

## Browser Verification Status (Honest Separation)
- **Verified in isolated Playwright (`verify-preview-workflows.mjs`):** Deposit conversion & exemption guard, invoice source (`workshop_quote`), unique order numbering, manual payment allocation, CIB maintenance cycle setup, multi-material sheet quote calculation & view modal (`D011/D012` UI/server parity). Zero external requests, zero browser errors.
- **Not yet individually interaction-verified:** Remaining interactive buttons/forms/filters/dropdowns/file-uploads across the 478 discovered source control constructors (do NOT claim a coverage percentage until every control is executed and recorded).
- **Viewports required:** `390`, `768`, `1366`, `1920` px in Light (`#F8F9FF`) and Dark (`#031427`) modes.
