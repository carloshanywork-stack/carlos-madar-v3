# MADAR V3 — API Contracts

- **Auth:** `/api/v3/auth/login`, `/api/v3/auth/logout`, `/api/v3/auth/setup/*`, `/api/v3/auth/me`
- **Dashboard & Command Center:** `/api/v3/dashboard/overview`, `/api/v3/command-center/*`
- **Clients:** `/api/v3/clients/*`, `/api/v3/sales/clients`
- **Sales & Quotes:** `/api/v3/sales/quotations`, `/api/v3/sales/invoices`, `/api/v3/sales/overdue`, `/api/v3/sales/statements/*`
- **Workshop:** `/api/v3/workshop/orders`, `/api/v3/workshop/orders/admin`, `/api/v3/workshop/compare-plans-v2`, `/api/v3/workshop/cut-plans/*`
- **Finance & Treasury:** `/api/v3/treasury/overview`, `/api/v3/finance/profitability`
- **Inventory & Offcuts:** `/api/v3/inventory/*`
- **Maintenance & Rep:** `/api/v3/rep/maintenance-work`, `/api/v3/maintenance/cycles/*`, `/api/v3/maintenance/catalog/*`, `/api/v3/maintenance/reports/*`
- **Payroll:** `/api/v3/payroll/overview`, `/api/v3/payroll/*`
- **Sync & Files:** `/api/v3/sync/push`, `/api/v3/sync/pull`, `/api/v3/files/transfers/*`
- **Admin & Health:** `/api/v3/admin/users`, `/api/v3/admin/devices`, `/api/v3/admin/health-center`, `/api/v3/admin/emergency/*`, `/api/v3/admin/files/*`
- **Command Operations:** Dispatched via `v3-operation-dispatcher.mjs` inside transactions with `operationId` idempotency.
