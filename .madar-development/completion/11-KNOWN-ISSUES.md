# MADAR V3 — Known Issues (`FIX-001–036` Updated V5.1)

> Current limitations and evidence are recorded in [20-LOCAL-TAKEOVER-STATUS.md](20-LOCAL-TAKEOVER-STATUS.md). Earlier closure claims below require their stated scope and evidence.

- **CLOSED / VERIFIED LOCALLY:**
  - `FIX-001`, `FIX-002` (demo DB test isolation — 105/105 isolated files verified)
  - `FIX-003`, `FIX-004` (preview fake-success removed, `submitV3SyncOperation` rejection check)
  - `FIX-005` (`D001` overpayment strictly blocked with `SALES_OVERPAYMENT_FORBIDDEN`)
  - `FIX-006` (treasury insufficient guard)
  - `FIX-008` (quote-level commercial rounding replaced unit ceiling)
  - `FIX-012` (hardcoded 100-material & 50-item caps removed)
  - `FIX-013` (deposit exemption reason enforced)
  - `FIX-014` (`assertLowMarginApproval` enforced inside `quotation-approval-service.mjs`)
  - `FIX-015` (`workshop_quote` source & `work_order_id` linking)
  - `FIX-017` (`deliveries.delivered_at` + `computeDeliveryDebtAging` integrated in overdue list & command center)
  - `FIX-028`, `FIX-029` (migration `003` + `004`, runtime DDL removed, exact schema inventory)
  - `FIX-030` (`D009` direct new-device login + legacy `pending` auto-approval + rep device superseding)
- **PARTIAL / REMAINING INTERNAL WORK:**
  - `FIX-007`, `FIX-009`, `FIX-010`, `FIX-011` (web UI multi-product builder & PDF parity audit)
  - `FIX-016`, `FIX-018`–`FIX-027`, `FIX-031`–`FIX-033` (API/UI screens wiring for newly created DB persistence tables & full E2E)
  - `FIX-035` (478 live control constructors discovered; full interaction sweep remaining)
  - `FIX-036` (reconciled core policies; UI alignment ongoing)
- **EXTERNAL BLOCKERS:**
  - `FIX-034` (native `.cdr` parsing unverified)
  - `system/test/db/local-runtime-bootstrap.test.mjs` (local Postgres 55432 not running)
  - Physical Android devices, Vercel CLI/auth, legal tax/labor review, historical V2 migration

## Current local integration review

See [21-LOCAL-INTEGRATION-REVIEW.md](21-LOCAL-INTEGRATION-REVIEW.md) for the current evidence boundaries, changes and unresolved acceptance. Earlier readiness labels in this document are historical. The traceability inventory is not proof of complete acceptance.
