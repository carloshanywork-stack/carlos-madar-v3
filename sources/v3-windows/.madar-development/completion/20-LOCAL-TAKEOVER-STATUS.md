# V5.4 local takeover status

## R22 current scoped review

See [44-R22-LOCAL-ACCEPTANCE.md](44-R22-LOCAL-ACCEPTANCE.md) and
[45-R22-TAKEOVER-EXERCISE.md](45-R22-TAKEOVER-EXERCISE.md). The final guarded
focused run passed 22 cases. D056 and D121 have scoped evidence. D128 still
requires an independent takeover. Native PDF and visual acceptance remain open.

## Latest scoped review — R20

See [R20 individual review](42-R20-INDIVIDUAL-ACCEPTANCE-REVIEW.md).
The register contains 128 decisions, 36 defects, eight scenarios and 16 phases
with 12A/12B entries. Historical scope remains limited. Local gaps and external
acceptance are recorded separately. The guarded focused suite passed 42/42.

## Latest scoped review — R19

See [R19 offline draft and interface review](41-R19-OFFLINE-DRAFT-UI-REVIEW.md).
The focused guarded suite passed 27/27. Synthetic effects cover 51/763 controls.
Real visual, device and network acceptance remain open.

## Latest scoped review — R18

See [R18 offline transfer recovery](40-R18-OFFLINE-TRANSFER-RECOVERY-REVIEW.md).
The focused in-memory run passed 10/10. No new rendered controls were verified.
Physical device, visual and network acceptance remain open.

## Latest scoped review — R17

See [39-R17-FIELD-MAINTENANCE-REVIEW.md](39-R17-FIELD-MAINTENANCE-REVIEW.md).
The guarded run passed 14 tests. The source-bound inventory records
48/763 controls with observed effects. SCENARIO F and FIX-026 remain partial.

## Latest scoped review — R16

See [38-R16-FINANCIAL-INTERACTION-REVIEW.md](38-R16-FINANCIAL-INTERACTION-REVIEW.md).
The guarded run covers 13 tests. The source-bound synthetic inventory records
41/759 observed controls. Browser and real multi-client acceptance remain open.

## Latest scoped review — R15

See [37-R15-MULTIPRODUCT-JOURNEY-REVIEW.md](37-R15-MULTIPRODUCT-JOURNEY-REVIEW.md).
Two guarded offline journeys passed, including the exact multi-product example.
Browser visual and print layout acceptance remain pending.

## Latest scoped review — R14

See [36-R14-ACCOUNT-MAPPING-REVIEW.md](36-R14-ACCOUNT-MAPPING-REVIEW.md).
The focused offline run passed 5/5, inventory/receipt regression 5/5 and
sales/settlement/payroll regression 16/16. The synthetic control inventory
records 34/759 observed effects.
Real account approval and visual browser acceptance remain outstanding.

## Latest scoped review — R13

See [35-R13-SHIPMENT-FINANCE-REVIEW.md](35-R13-SHIPMENT-FINANCE-REVIEW.md).
The focused offline run passed 3/3. The source-bound synthetic control
inventory records 33/757 observed effects. Browser visual acceptance remains
unverified. New carrier account mappings require owner approval before posting.

## Latest scoped review — R12

See [34-R12-WORKSHOP-CHANGE-DELIVERY-REVIEW.md](34-R12-WORKSHOP-CHANGE-DELIVERY-REVIEW.md).
The offline control inventory records 32/747 observed effects. Shipping
receipt reconciliation, carrier recovery, and reserved-offcut cancellation
acceptance remain open. No visual browser acceptance was performed.

## Latest scoped review — R11

See [33-R11-CLIENT-MERGE-QUOTE-ACTIONS-REVIEW.md](33-R11-CLIENT-MERGE-QUOTE-ACTIONS-REVIEW.md).
Two integrated tests and three existing quotation lifecycle tests passed.
The synthetic control inventory now records 30/741 observed effects.

## Latest scoped review — R10

See [32-R10-CLIENT-QUOTE-DELIVERY-REVIEW.md](32-R10-CLIENT-QUOTE-DELIVERY-REVIEW.md)
for the client/quotation interaction evidence, per-item delivery fix and
remaining limitations. Focused regression passed 4/4; schema 1/1; syntax 319
modules. The synthetic interaction inventory reports 26/741 observed controls.
Browser visual acceptance remains open.

This is the current entry point for this local work. Earlier claims in the
checkpoint documents describe historical runs and must not be treated as fresh
acceptance evidence. The standalone V5.4 handoff remains the requirements source.

## Scope and implementation

- Work stays in the V3 checkout on `preview/madar-v3-integrated-ui`. No push,
  deployment, server startup, network access, persistent database, V2 or Ubuntu
  access is authorized. Local commits are permitted.
- Migrations `007`–`013` add quotation and scheduling state, cost approvals,
  recurring obligations, material quality review, versioned pricing policies,
  report snapshots and independent cut remainders. Services, API dispatch and
  web forms were extended for these workflows.
- Pricing policies preserve presented offers and recalculate drafts with a
  recorded difference. Final cost approval, expense reassignment, inventory
  quality and recurring payments retain their financial history.
- Irregular offcuts can retain a validated outline and require review. They do
  not enter automatic rectangular reservation. Compatible sheet sharing is
  configurable and currently limited to identical fixed-orientation part geometry.
  General mixed-geometry sharing is not implemented. A rectangular cut can register
  two independent rectangular remainders; arbitrary multi-cut layouts remain open.
- Inventory unit conversion rejects incompatible or imprecise conversions.
  Report snapshots retain earlier results for comparison with current figures.

## Evidence and limitations

- `evidence/v54-verified-domain-final.tap` records 105/105 passing tests across
  38 finance, workshop, payroll and acceptance files.
- The separate guarded run in `evidence/v54-verified-other-final.tap` exposed
  outdated fixtures. `evidence/v54-rbac-lifecycle-rerun.tap` records 3/3 passing
  after adding the missing migrations and client to those fixtures. The guarded run
  initially passed 201/204; the three failures passed on the focused rerun.
- `evidence/v54-deposit-guard-rerun.tap` records 24/24 affected tests after enforcing an explicit administrator reason for zero-deposit conversion. This overlaps the preceding suites.
- Mocked PostgreSQL control tests passed 8/8 and selected boundary/key tests passed 6/6. Socket-dependent and persistent-PostgreSQL tests, native DPAPI and subprocess startup checks were excluded to preserve isolation. There was no single full-suite pass.
- Final checks passed for syntax (276 modules), boundaries and the in-memory DB schema (1/1).
- `evidence/v54-offline-ui-observations.json` records five asserted UI effects
  against the in-process API and disposable PGlite. The control matrix is
  generated from source and evidence hashes. Its 615 discoveries include static
  constructors, and are not a complete inventory of rendered controls.
- The browser preview uses intercepted local assets and synthetic responses.
  Its screen and flow checks do not prove all real API effects or every button.
  The final synthetic sweep rendered 33 screens without errors; the recorded rendered
  controls are occurrences, not unique verified effects. Preview workflow suites
  passed 6, 15 and 17 named flows. The real-handler UI check also verified multi-product
  quote persistence, presentation and deposit conversion at four viewport widths.
  Full delivery and collection in the same real-handler UI journey remain open.
- Native CDR parsing, physical Android/GPS behavior, legal/accounting review,
  historical V2 migration and live deployment remain outside this isolation.
  No owner acceptance or production readiness is asserted.

## Continue locally

Use the standalone handoff and the requirements matrix to inspect remaining
partial decisions. Prioritize verified API/database/UI effects, mixed-geometry
sheet sharing where appropriate, and additional control interactions. Run
socket-free tests with `scripts/offline-test-guard.cjs`, disposable PGlite and
intercepted browser assets. Do not run the excluded socket/Postgres tests.
Regenerate `scripts/generate-control-matrix.mjs` after source changes and rerun
the affected checks. Keep the evidence and decision statuses current.

## Current local integration review

See [21-LOCAL-INTEGRATION-REVIEW.md](21-LOCAL-INTEGRATION-REVIEW.md) for the current evidence boundaries, changes and unresolved acceptance. Earlier readiness labels in this document are historical. The traceability inventory is not proof of complete acceptance.

## R8 scoped update

See [30-R8-OFFCUT-SOURCE-REVIEW.md](30-R8-OFFCUT-SOURCE-REVIEW.md) for offline evidence on D075–D077, including reviewed residual reuse. General nesting and visual acceptance remain unverified.
# V5.4.2 follow-up

The latest local integration changes and limitations are recorded in [22-V542-FOLLOWUP-REVIEW.md](22-V542-FOLLOWUP-REVIEW.md). The per-ID review register is `evidence/local-acceptance-review-v542.json`. It is not an acceptance certificate.

## R9 scoped evidence

See [31-R9-CLIENT-QUOTE-REVIEW.md](31-R9-CLIENT-QUOTE-REVIEW.md) for D063–D073 evidence and remaining limits. The quote-version approval interaction was exercised in a synthetic DOM with in-process dispatch. Other new controls and visual acceptance remain partially unverified.
