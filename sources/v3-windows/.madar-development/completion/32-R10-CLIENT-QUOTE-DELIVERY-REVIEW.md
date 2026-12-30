# R10 — Client, quotation and delivery interaction review

Scope is the isolated V3 checkout. Verification uses synthetic DOM event handlers,
in-process API dispatch and ephemeral PGlite. No browser layout, physical
scanner, server, network or deployment was exercised.

## Evidence and changes

- `local-r10-client-quote-ui.log`: profile history, primary-phone change,
  confirmed merge, draft client/branch selection, draft recalculation and save,
  stale-version rejection, attachment upload, version switching, download and
  draft-only detach. Persisted branches, phones, version links and role denials
  are checked after rereading. Scanner acceptance is seeded synthetically.
- `local-quotation-ui-journey.log`: conversion rejects an excessive deposit
  without an order, invoice or cash change. The accepted conversion, payment,
  production, quality, delivery and collection are checked through the shipped
  handlers and dispatcher. Replays and unauthorized actions are rejected or
  deduplicated as appropriate.
- Migration 037 records delivery quantities per approved quote item. The
  delivery form now displays each required quantity. A surplus of one product
  cannot compensate for a shortage of another. Duplicate items, mismatched
  totals and repeated delivery are rejected transactionally.
- Focused regression: 4/4 passed across the client UI, workshop journey,
  adjusted-quantity delivery and mixed-sheet/rework tests. Syntax passed for
  319 modules; in-memory schema test passed. The interaction recorder reports
  26/741 discovered controls with observed effects, with 715 still discovered
  only. Static discovery is incomplete for dynamic controls.

## Individual decision scope

| Decision | Evidence and remaining scope |
| --- | --- |
| D063 | Profile history and primary-phone form exercise persisted history and role denial. |
| D064 | Merge form preserves source branch and phone. R9 covers financial ownership; guided collision resolution remains open. |
| D065 | Draft client/branch action and multi-product pricing submit persist the selected client, branch and snapshot. Stale save rejected. |
| D066 | R9 covers old/current clone service behavior; clone dialog interaction remains open. |
| D067 | Revision preserves attachment links, then draft repricing and attachment changes leave the presented version intact. Full form initialization and visual acceptance remain open. |
| D068 | R9 covers rejection history; individual rejection dialog interaction remains open. |
| D069 | R9 covers clientless draft and presentation guard; individual form coverage remains open. |
| D070 | Branch selection is submitted and stored; cross-client branch validation is covered by R9. |
| D071 | Upload, download and draft detach operate on the selected version; finance-role denial verified. Physical scanning remains unverified. |
| D072 | R9 covers explicit previous-version approval; R10 verifies excessive deposit rollback and successful conversion with one receipt. |
| D073 | R9 covers explicit estimate approval and zero-price rejection; no new pricing-policy claim. |
| D014 / D092 | Per-item delivery and adjusted required quantities are checked; a wrong distribution, duplicate item, replay and repeat delivery do not create a second delivery. |

Next: review the remaining unobserved controls and client merge collisions.
Visual and physical-device acceptance remain separate work.
