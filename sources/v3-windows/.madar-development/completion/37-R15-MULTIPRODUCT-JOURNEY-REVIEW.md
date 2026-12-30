# R15 — Multi-product workshop journey

The [offline evidence](evidence/local-r15-workshop-journey.log) records 2/2
passing journeys using in-memory PGlite, the shipped UI handlers in a synthetic
DOM and in-process API dispatch. Run `node scripts/record-r15-workshop-journey.mjs`
from `system/` to reproduce.

The R15 example uses two products and materials, with 10,000 EGP product sales,
300 EGP shipping collected, 200 EGP shipping cost and 1,400 EGP tax on products
only. The invoice totals 11,700 EGP. The 3,000 EGP deposit leaves 8,700 EGP to
collect. The final collection is retried after a simulated lost response and
is recorded once. The workshop sales KPI is 10,000 EGP.

The test exercises calculation and save, presentation and approval, assignment,
receipt and start, material allocation and reconciliation, stages, quality photo
and approval, full delivery, collection and final cost review. It rereads the
invoice, allocations, cash, inventory issues, cost comparison and command center.
It checks PDF responses for the quotation, invoice and customer statement.
Overpayment, premature or partial delivery, repeated operations and unauthorized
actions are rejected or deduplicated as applicable.

Synthetic setup creates opening cash, materials, purchases and approved test
accounts directly. The PDF checks verify generated responses, and visual print
layout and browser interaction remain unverified. No physical device, server,
external service or persistent database was used. The tax treatment applies to
this test case only.
