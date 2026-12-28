# R1 manual acceptance review

Scope is the `Offline workshop journey` test in `system/test/api/slice-03-zero-price-and-lifecycle.test.mjs`, using the shipped handlers via `system/test/helpers/exercise-workshop-ui.mjs`. The successful run and effect observations are in `evidence/local-quotation-ui-journey.log`. Source hashes and per-control variants are in `evidence/control-matrix-live.json`. These are synthetic DOM interactions with in-process API and disposable in-memory PGlite, with no visual browser acceptance.

| Decision | Reviewed evidence | Remaining scope |
|---|---|---|
| D001 | Collection above the remaining balance is rejected; paid allocations remain unchanged. Final collection retries after a lost response with the same envelope. | Partial. This journey does not cover every allocation or reversal case. |
| D014 | Delivery before quality and partial delivery after quality are rejected. Full delivery persists once; replay is deduplicated and the worker is denied. | Partial. Shipping loss and physical handover are outside this test. |
| D085 | Receipt records `received_at` with zero material issues; starting records manufacturing and creates both issues. | Verified for this synthetic path. Other receipt paths remain to be reviewed. |
| D107 | Invoice is partially paid after deposit and delivery; final collection separately changes payment allocations and customer balance. Treasury total reconciles. | Partial. Other invoice types and cash reversals are not covered here. |
| D119 | A second draft create with a null expected version is rejected after the first save; the original operation replays. | Partial. Direct API, not a concurrent browser editing test. |
| D120 | Draft replay and receipt retry use the same operation identity; receipt retry also works after closing and reopening the dialog. | Partial. Draft test uses the API directly; offline browser restart and multi-device recovery remain open. |
| D026 | Profit remains provisional until final cost approval; a missing allocation is rejected and reopening returns estimates to the monthly basis. | Partial. Cost approval and reopening use direct dispatch, not UI controls. |

The operations role approved quality under `workshop.production`; delivery and collection were denied to that role. Quality replay, delivery replay and collection replay were checked. The scanner result is synthetic. The matrix counts source controls with observed effects, not all rendered instances or role variants. The remaining decisions and controls retain their previous review status.
