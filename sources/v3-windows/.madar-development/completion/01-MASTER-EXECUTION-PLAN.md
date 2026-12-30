# MADAR V3 — Master Execution Plan (16 Phases mapped to P0–P4)

| Priority | Phase | Scope | Depends On | Key Exit Evidence |
|---|---|---|---|---|
| P0 | 00 | Baseline, audit, traceability & permanent memory | Authorized local tree | All 20 `completion/` docs created and accurate |
| P0 | 01 | Critical defects, DB isolation, preview integrity, financial consistency | 00 | `overview-query` & `live-demo-e2e` isolated to in-memory PGlite; zero simulated success in preview; consistent totals |
| P0 | 02 | DB integrity, versioned migrations, concurrency, D009 auth & RBAC | 01 | No runtime DDL in services; double migration pass; direct new-device login (`D009`); 403/revocation tests |
| P1 | 03 | Unified customer management | 02 | Phone normalization, duplicate race protection, documented merge, branches & statement |
| P1 | 04 | Purchasing, materials, inventory, offcuts, shortages & revaluation | 02 | Last-purchase valuation, offcut revaluation history (500 kept / 700 revalued), shortage records |
| P1 | 05 | Cutting, design files, sheet planning & CDR boundary | 04 | Examples 1/5/8/9/10/15/25/30 + exact 85% (17/20), no rotation, shared sheets; CDR marked partial |
| P1 | 06 | Unified pricing, operating allocation, profitability & rounding | 04–05 | Single BigInt/piaster engine, ×3/5%/25%/85%, discounts, single quote-level rounding, tax basis explicit |
| P1 | 07 | Quotations, approval, invoices, receipts & collections | 03, 06, finance | Atomic conversion, idempotency, positive deposit receipt vs exemption debt-only |
| P1 | 08 | Workshop lifecycle, quality, delivery, cancellation & returns | 04, 07 | Separate receipt/assign/start/issue, mandatory order photo, full delivery only, both cancels, defect cases |
| P1 | 09 | Treasury, custody, expenses, open periods & accounting | 02, 07–08 | Open months with audit (`D007`), no negative cash, manual allocation, delivery-based aging (`D018`), overhead once |
| P2 | 10 | Maintenance, representative workflows, radar & parity | 02–03 | Local contract parity, CIB cycle, rep isolation; physical device marked separately |
| P2 | 11 | Command center, saved layouts, decisions & analytics | 07–10 | Reconciled KPIs, workshop target isolation (`D052`), snooze/dedup, unavailable source states |
| P2 | 12A | Employees, attendance, Excel import & payroll | 02, 09 | Fixed/30-day salary, excess-minute late deduction, no partial pay (`D037`), excess deduction block (`D039`), zero-net (`D043`), post-pay adjustment (`D006`) |
| P2 | 12B | UI consistency, RTL, responsive, search & column prefs | 03–12A | Right sidebar, IBM Plex Sans Arabic, Light/Dark, 390/768/1366/1920, global search, column prefs |
| P3 | 13 | Sync, isolated recovery, data integrity & protection | 02 + contracts | Replay/conflict/disconnection simulation, restore into second isolated store with hash/balance check |
| P3 | 14 | Comprehensive acceptance (`A–H`) & control inventory | 00–13 | All permitted scenarios executed, action inventory rebuilt, `D001–D128` matrix updated |
| P4 | 15 | Local release prep, Git review, local handoff | 14 | Secret scan clean, local commits verified; GitHub/Vercel gated by `APPROVE GITHUB AND VERCEL PREVIEW` |
