# R9 — Client and quotation integration

Scope is offline V3 only. Evidence is synthetic PGlite, in-process dispatch and a synthetic DOM. No browser visual acceptance, external services, persistent databases or deployment were used.

## Evidence

- `evidence/local-r9-client-quote.log`: R9 integrated acceptance test passed. It checks phone normalization and history, merge authorization, branch and invoice/payment ownership and remaining debt, version attachment access and download, frozen links, draft repricing and stale-version rejection, explicit previous-version approval through the shipped dialog and dispatcher, cost comparison and one resulting order. It also checks missing-price approval and rejection of implicit zero prices.
- Existing `v54-quotation-lifecycle-integration.test.mjs` tests cover provisional drafts, rejection, revisions and old/current cloning. The focused suite passed 20/20 before the final additional attachment download assertion, which passed in the rerun above.
- `node scripts/record-offline-quotation-evidence.mjs` passed, with 17 of 741 controls observed in the existing synthetic DOM inventory. No new visual or click coverage is inferred from source presence.
- `node scripts/check-syntax.mjs` passed for 318 modules.
- Migration 036 adds version-specific client/branch and presentation time. Historical superseded versions without a recorded presentation time remain ineligible for previous-version approval until reviewed.

## Decision review

| Decision | Evidence and remaining scope |
| --- | --- |
| D063 | Phone change persists old and new normalized numbers and audit reason; duplicate checks include legacy primary and additional numbers. Service verified. Profile form interaction remains to be individually exercised. |
| D064 | Admin confirmation required. Merge transfers branches, quotation versions, invoices, payments and preserves allocations; balances checked after reread. Same-month maintenance cycles or same-name areas are rejected with a review conflict. A guided conflict resolution flow remains open. |
| D065 | Draft client and branch editing and version-checked repricing are supported. A sent version rejects draft edits. The new edit form has not been individually exercised in the DOM harness. |
| D066 | Existing service test verifies independent old/current price clones. Attachments are linked to the new draft. Clone dialog interaction remains unverified. |
| D067 | Revision preserves prior items, cost snapshot and links; the new draft can be repriced. Editing a priced draft requires recalculating its pricing in the form. Full visual verification remains open. |
| D068 | Existing service test verifies rejection reason and preserved items; revision retains history. Rejection UI remains unverified individually. |
| D069 | Existing test verifies clientless draft and rejection of presentation/conversion without a client. |
| D070 | Branch ownership is validated; merge preserves branch ID and version linkage. Main office uses a null branch. |
| D071 | Version links are restricted to finance admins, checked for accepted content before presentation, frozen after sending and copied on revision. Synthetic download and role denial verified. Full upload-dialog interaction and scanner acceptance remain separately unverified for quote versions. |
| D072 | Shipped approval dialog submits an explicitly confirmed previous version through the in-process dispatcher. The accepted version, price/cost comparison and single order are verified. |
| D073 | Missing approved prices require a reasoned admin estimate; zero is rejected even with an override flag. |

Next review should exercise the new client and draft-edit controls individually and resolve merge collisions without losing source history. Browser layout and physical file scanning remain outside this offline evidence.
