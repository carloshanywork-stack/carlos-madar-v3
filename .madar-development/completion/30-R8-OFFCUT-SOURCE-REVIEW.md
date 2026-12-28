# R8 — Saved offcut sources and residual review

## D075 / D076 / D077

The saved-plan editor can select eligible, cost-linked rectangular offcuts or manually position a piece within an approved irregular outline. The source, version, component and copy index are retained in the revision. The orientation stays fixed. A source is reserved once, and releasing or replacing an unstarted revision releases its reservations transactionally. Purchase-sheet and offcut reservations have separate uniqueness constraints. Starting production uses the selected sources.

The assigned operator confirms measured placements. Finance then documents residual polygons and holes, previews them and confirms actual loss. Containment, source holes, overlap, invalid polygons and the sum of areas are checked before posting. Residuals are quarantined until the administrator reviews their stored outlines. Linked generated outlines cannot be silently reshaped during approval. The original offcut allocation is reversed and split into consumption and independently valued residuals in one transaction. Historical consumption and the customer quote remain unchanged.

## Evidence and remaining limits

The offline test log [local-r8-final.log](evidence/local-r8-final.log) records 10 passing focused tests. Synthetic in-memory tests cover an irregular source with a hole, rejected and duplicate sources, release and retry, an unauthorized settlement, missing-account rollback, dispatcher replay, cost conservation, administrator review and reuse in a second order. They also cover a mixed rectangular offcut/purchase plan and unchanged quote pricing. The web tests exercise the source editor and settlement handlers with a synthetic DOM.

Refreshing the existing control evidence exposed a stale workshop journey fixture that skipped required production recording. The fixture now records each product through the production dialog before quality approval. The refreshed offline journey passed, with 17 controls having recorded effects out of 720 statically discovered controls. New controls do not inherit those effects. Syntax checks passed for 318 modules.

Geometry currently uses integer millimetres and rectangular pieces. Irregular source placement is manual and conservative about boundary contact. Unknown or non-cost-linked sources remain unavailable for this workflow. Changing the geometry of a posted residual needs a separate correction workflow. No CDR parsing, physical cutting, visual browser acceptance or multi-connection contention was verified. No server, persistent database or external service was used.

Migration 035 backfills existing selected and consumed purchase plans. Conflicting historical active reservations stop the migration for review. The focused acceptance test also exercises backfill and replay in memory, as recorded in [local-r8-backfill.log](evidence/local-r8-backfill.log).
