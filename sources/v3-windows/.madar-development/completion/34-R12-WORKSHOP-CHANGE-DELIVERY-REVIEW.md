# R12 — Workshop changes, cancellation and delivery

Scope is the local V3 checkout. Synthetic DOM event handlers, in-process
dispatch and disposable PGlite were used. No browser layout, external scanner,
server, network, persistent database or deployment was exercised.

## Evidence

- [R12 journey](evidence/local-r12-workshop-effects.log) passed. A worker
  proposes a change, the owner fixes its price, the customer decision is
  recorded and the owner approves. The approved scope and additional invoice
  are persisted once. An unpriced approval, worker financial approval and
  post-approval price edits are rejected.
- The delivery dialog records carrier details. A partial complaint requires
  a linked accepted image and an actual quote item. A repair affects the
  original order's cost comparison. A partial refund creates a return and
  reduces the original invoice without an implicit cash movement. Carrier
  loss and repeated/unauthorized operations are checked.
- The cancellation dialog refunds the collected amount once before
  manufacturing. The purchased stock remains posted. Replays and a second
  cancellation do not duplicate cash movements.
- [Focused regression](evidence/local-r12-focused-regression.log) passed
  three scheduling/change/delivery tests and syntax for 320 modules.
  Scheduling coverage includes configurable lead time and overdue alerts.
- The interaction recorder passed and rebuilt the source-bound inventory.
  It observes 32 of 747 controls, with 715 discovery-only. These are synthetic
  interaction observations and do not establish visual acceptance.

## Decision limits

| Decision | Evidence and remaining work |
|---|---|
| D013 / D094 | Price is fixed before customer approval, then owner approval applies the linked scope and price adjustment. Positive additional invoicing is tested. Negative adjustments use the existing return service and require separate focused acceptance. |
| D016 | Configurable lead time and overdue visibility verified in the scheduling integration test. |
| D017 / D028 | Partial complaint, linked photo metadata, repair cost and refund are tested. Replacement material issue and any actual refund payout remain separate workflows. Physical image scanning and visual review remain unverified. |
| D095 | Purchase before start, retained stock, refund and cancellation replay are tested. Reservation release for saved plans is implemented; a dedicated cancellation-with-reserved-offcut test remains open. |
| D096 | Carrier name, cost, declared collection and tracking are saved and shown to authorized administrators. Declared collection is not a receipt or treasury posting. Linking it to a specific receipt and recording carrier payout remain open. |
| D097 | Carrier loss is linked to the delivered order and owner decision. Claim recovery and its financial reconciliation remain open. |
