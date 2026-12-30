# R16 — Financial interaction evidence

The [guarded offline run](evidence/local-r16-financial-interactions.log) covers
13 tests across inventory and custody, financial settlements, payroll, shipment
finance, account mapping and the R15 workshop journey. Reproduce from `system/`
with `node scripts/record-r16-financial-interactions.mjs`.

## Verified scope

| Decisions | Evidence and limits |
|---|---|
| D004/005/021 | Latest purchase revalues remaining stock and offcuts while prior issue costs stay fixed. The stock posting button now runs through the shipped handler, with missing mapping, reviewed retry and unchanged cash/history checked. Some purchase and issue setup still calls services directly. |
| D022 | Cash advance, return, settlement draft and posting submit handlers preserve independent custody balances. Insufficient treasury, unauthorized activity and excess return are rejected. Replay does not move cash again. Material settlement drafts also have service-level checks. |
| D006, D029–045, D109–116 | Payroll payout dialog rejects partial payment and insufficient cash, then posts the full amount once. Recovery dialogs cover cash return and future deduction. Attendance approval and zero-net tests check stored outcomes. Other payroll policy tests use direct dispatch. |
| D098–102, D106 | Settlement form covers reallocation, reversal and return. Count form retries a lost response. Refund button rejects insufficient cash and succeeds once after funding. A forced journal failure verifies rollback through the service test. |
| D046/047, D095–097, D008/057 | Existing focused tests cover material loss, carrier settlement and reviewed account mappings. UI forms are recorded only for interactions exercised by the corresponding harness. |

The source-bound control inventory records 41/759 observed controls. R15's
15 journey observations describe business steps, including reads and generated
buttons. They are not 15 additional static controls. Dynamically created stock
buttons and inventory dialog submissions have evidence in the test log but do
not receive invented static control IDs. The inventory still misses dynamic
controls and cannot establish browser layout, keyboard behavior or print layout.

The test adapter now serializes synthetic DOM payloads at the API boundary.
The offline tests use a single in-memory database per fixture. Real multi-client
concurrency and real account approvals remain unverified. No production data,
server, network, persistent database or deployment was accessed.
