# R7 saved cut plan and irregular offcut review

## D075

An order now saves immutable, numbered rectangular plan revisions from approved quote components and explicit purchase/sheet references. The planner groups materials, preserves orientation, and rejects insufficient sources. Saving or rejecting a plan does not move stock or cost. A newer revision supersedes the prior one. The responsible workshop operator can inspect the sheet preview and confirm actual sheet dimensions and each piece's dimensions and position. A changed measurement requires a new revision. Finance settlement preloads the confirmed placements and optional remainder candidates. It rejects stale, rejected, unconfirmed, repeated or overlapping placements and checks kerf/margins for returned rectangles. Settlement retains the revision and sheet index and posts costs once. Replays through the sync dispatcher use the recorded receipt.

The saved-plan editor currently supports purchased sheets. Existing offcut reservations remain a separate flow. The planner does not read CDR files or certify machine toolpaths. A revision cannot be replaced after any sheet has been settled. Multi-connection contention and physical measurement remain unverified.

## D077

Irregular offcuts remain in review until an administrator records and approves a valid outline. Approved outlines are limited-quality and excluded from automatic rectangle matching. An administrator can manually reserve a non-rotated rectangle strictly inside the current outline after confirming its position. Containment checks the polygon edges and concavities, with touching boundaries conservatively rejected. The assigned operator must confirm the exact reserved dimensions. The residual irregular material is recorded as scrap for this manual cut, with no invented rectangular remainder; the source value is charged once. Reusable irregular residuals require a separate reviewed outline workflow and remain open.

## Evidence

`evidence/local-r7-final.log` records 11 passing offline tests. The synthetic in-memory acceptance test exercises the actual sync dispatcher for save, assigned-operator confirmation, settlement, production and replay. It also checks stale and rejected revisions, invalid measurements, outline containment and financial conservation. The web test exercises the review handler with a synthetic DOM. No visual browser acceptance, physical cutting, external connections or persistent databases were used.
