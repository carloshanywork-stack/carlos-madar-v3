# R13 — Carrier finances and cancellation reservations

## Local evidence

[Focused offline run](evidence/local-r13-shipment-finance.log) passed 3/3
tests covering the R12 regression and two R13 journeys. The tests use
disposable PGlite, in-process dispatch and synthetic DOM handlers.

- D095: cancel a queued order with a reserved, valued offcut. A forced
  transaction failure restores the reservation and invoice. The authorized
  UI cancellation releases it once, preserves its value and cancels the
  invoice. Replays and unauthorized attempts do not release it again.
- D096: a shipping declaration is separate from a posted cash receipt.
  The admin links only a real receipt allocation for the original invoice,
  within its billed shipping amount. Linked receipts cannot be reversed,
  reallocated, returned or cancelled until the link is reversed. Approved
  carrier expense/payable and partial payments have separate balanced
  journals and cash movements. Missing account mappings and insufficient
  cash fail without leaving partial effects.
- D097: a decided carrier-loss case can receive an owner-approved
  compensation receivable and income. Partial and full receipts reduce
  that receivable; reversing requires reversing dependents first.
  Compensation affects order profit once on approval, not again on receipt.
  No employee is charged automatically.
- A negative price change after customer and owner approval creates one
  credit note on the original invoice. Final cost must agree with posted
  shipping cost, and the final cost must be reopened before reversing it.

The source-bound control inventory records 33/757 observed effects.
Synthetic DOM tests do not establish visual browser acceptance. Deployment,
real account mappings, real financial transactions and physical devices were
not accessed. All four new carrier account mappings require owner approval
before posting; no default accounts are assigned.
