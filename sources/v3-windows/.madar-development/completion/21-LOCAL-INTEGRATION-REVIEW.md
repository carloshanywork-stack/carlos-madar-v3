# V5.4.1 local integration review

## Scope and evidence

This review supersedes earlier blanket completion claims. Work remained inside
the V3 workspace. No server, socket, localhost connection, persistent database,
external service, push or deployment was used.

The offline tests use disposable in-memory PGlite and a fail-closed network
preload. The UI event harness runs the shipped JavaScript handlers with a
synthetic DOM. It does not establish browser layout, accessibility or every
rendered control's behavior.

## Implemented and exercised

- Separate order receipt, manufacturing start and material issue; order-linked
  quality images, explicit quality approval/rework and full delivery.
- Material reservations, posted-cost reconciliation, independent offcut
  allocations, and explicit settlement of cancelled unpurchased shortages.
- Fixed-orientation mixed rectangular sheet allocation, with per-sheet
  charging and independent positioned rectangular remainders. Native CDR
  interpretation remains unavailable.
- Multi-product/multi-material quote calculation and saving through production
  UI handlers, real in-process API and operation dispatcher. The dispatcher
  adapts transaction-oriented services inside the existing atomic transaction.
- An offline journey covers deposit, order start, material allocation and
  reconciliation, quality image byte integrity and download authorization,
  delivery, collection, cash balance and final profitability. The image scanner
  outcome is synthetic.
- The journey uses acrylic and MDF, line and quote discounts, optional tax,
  a separately capitalized reusable offcut and recorded scrap. It checks
  pre-quality delivery rejection, delivery-based debt aging, receipt replay,
  invoice and customer statement totals, and the exclusion of tax from profit.
  After quote submission, workflow actions use the in-process dispatcher.
- Final cost approval stores separately reviewed overhead and shipping costs.
  Before approval these components are estimates. A reopened order is excluded
  from the historical overhead sample. New estimates use approved order
  history when available and the monthly budget otherwise.
- A quote calculation made stale by changed costs is rejected on save when
  the UI supplies its expected totals.

- Quote lines support independent external supplier cost and customer charge,
  plus a reasoned administrator price override with its proposed-price variance.
- Automatic packaging uses entered roll settings and product dimensions to stack
  identical units within specified parcel limits. It preserves the roll breakdown.
  Fixed-orientation stacking is conservative; missing manual costs are flagged.

- Monthly reporting separates approved order overhead from posted company
  expenses. Administrators can classify accounts and expense categories as
  fixed or variable. Category classification takes precedence. Classification
  applies to all periods and changes are audited. Unclassified lines are shown
  explicitly. Order allocation uses invoiced orders in the selected period.

- The workshop journey now creates a customer, adds a phone and branch, and
  checks the unified profile after collection. The directory creation path also
  enforces normalized unique phones.
- Reference-price changes recalculate eligible drafts using new snapshots.
  Presented quotes keep their price and generate owner notifications. Pricing
  policy changes also notify owners of presented quotes. Invalid draft
  recalculations generate a review notification.
- Recovery now restores an actual in-memory PGlite snapshot and compares full
  rows, journal data and treasury balances. Replay protection is checked after
  restoration. This does not verify interrupted file transfers or device sync.
- Workshop KPI excludes direct sales and records invoice cancellation in its
  own business month. The offline journey checks the command-center API.

## Verification records

`evidence/offline-final-regression-rerun.log` records 303/303 passing across
110 selected offline test files, with 0 failures and 0 skips. The first run
passed 301/303. The two fixture failures were corrected by supplying required
customer phones and migration 002, and by fixing the GPS fixture's Cairo date
independently of the current clock. The focused rerun passed 3/3 before the
full selected suite passed. Socket, persistent database, filesystem and
platform-dependent tests remain excluded as documented below.
The expanded scenario A fixture was subsequently verified in
`evidence/offline-workshop-scenario-a.log` (1/1). The 303-test run preceded
these additional fixture assertions.

`evidence/offline-recovery-final.log` records 15/15 focused recovery, KPI and
dashboard checks. `evidence/offline-journey-recovery-final.log` records 6/6
checks including the journey's command-center API and actual snapshot restore.
`evidence/local-command-center-controls.log` records 3 synthetic DOM tests.
`evidence/offline-final-current.log` records 120/120 passing
across 42 acceptance, workshop, web, finance, API and customer files.
The earlier `evidence/offline-final-integration.log` records 115/115 passing
across 40 acceptance, workshop, web and finance files before the final customer
and quotation repricing changes. `evidence/offline-quotation-repricing.log`
records 14/14 focused tests after those changes.
See `evidence/offline-final-snapshot.log` for the guarded 110-file suite
(296/296 passed before the final packaging and price-override UI additions),
and `evidence/offline-workshop-final.log` for the subsequent 40-file
acceptance, workshop, web and finance suite (114/114 passed before the final reporting changes).
`evidence/offline-finance-final.log` records the subsequent focused reporting and
account-catalog checks (2/2 passed). See also
`evidence/local-quotation-ui-journey.log` for the end-to-end offline journey,
and `evidence/control-matrix-live.json` for evidence-scoped control discovery.
Seven of 641 discovered controls have current synthetic DOM effect observations.
The three local row/toggle observations are in `evidence/local-quote-controls.log`.
Run `node --require ./scripts/offline-test-guard.cjs scripts/record-offline-quotation-evidence.mjs`
from `system/` to reproduce the recorded quotation and command-center observations.

`evidence/local-traceability-inventory.json` enumerates all 128 decisions,
36 defects, eight scenarios and 16 phases, with 12A/12B under phase 12.
Explicit test references and passing test titles are discovery leads, including
earlier snapshots. Each item remains marked
`REQUIRES_REVIEW` until its complete acceptance evidence is established.
Regenerate with `node scripts/audit-local-traceability.mjs` from `system/`.

## Remaining limitations

- Exhaustive interaction and visual acceptance of every dynamic control and
  device/theme combination remain unverified. Static discovery and synthetic
  handlers do not establish full browser acceptance.
- A complete individual acceptance review of every decision and defect remains
  open. The inventory is a traceability aid, not a completion certificate.
- Fixed-expense classification must be reviewed by the administrator.
  Unclassified ledger lines prevent a complete fixed-expense reconciliation.
  Classification changes apply to historical reports as well.
- Native CDR parsing, physical Android/GPS checks, historical V2 migration,
  accounting/legal review and live deployment remain outside this scope.
- Some inventory tests require sockets, persistent databases, native scanners,
  platform credentials or access outside the workspace. They were excluded.
  Do not run them under the current isolation instruction.
# Subsequent review

See [22-V542-FOLLOWUP-REVIEW.md](22-V542-FOLLOWUP-REVIEW.md) for the latest work and evidence boundaries.
