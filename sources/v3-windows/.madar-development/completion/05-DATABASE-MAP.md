# MADAR V3 — Database Map

- **Authoritative Design SQL (`system/db/design/`):**
  - `POSTGRES-SCHEMA-DRAFT.sql`
  - `POSTGRES-FINANCE-DRAFT.sql`
  - `POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql`
  - `POSTGRES-SYNC-OPERATIONS-DRAFT.sql`
  - Baseline count from static scan of `CREATE TABLE` in `system/db/design/*.sql`: **159 tables**.
- **Versioned Migrations (`system/db/migrations/`):**
  - `001-command-center.sql` (Command Center layouts & decision rules)
  - `002-clients-master.sql` (Client master normalization & indexes)
- **Runtime DDL Being Eliminated (`FIX-028`):**
  - `system/src/maintenance/maintenance-catalog-service.mjs` lines 55–78 (`ALTER TABLE reasons`, `visit_reasons`, `card_reasons`, `file_links`)
  - `system/src/maintenance/trip-folder-service.mjs` lines 271–274 (`ALTER TABLE maintenance_cards`, `report_versions`, `CREATE TABLE maintenance_unmatched_folders`)
- **Persistent DBs Never Touched by Tests:** `madar_v3_demo`, `madar_v3_local`, `madar_v3_app`.
- **Test Engine:** Ephemeral in-memory `@electric-sql/pglite` per test file/case.
