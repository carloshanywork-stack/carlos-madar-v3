# R17 field maintenance and radar

## Verified locally

The cycle screen creates a CIB cycle through the in-process API. Area selection
populates eligible machines for the cycle month. Publishing accepts an explicit
machine selection, checks ownership and eligibility in the transaction, and
reuses the order identifier after a lost response. Older callers without a
selection retain the existing all-eligible-machines behavior.

The synthetic screen and real API handlers use in-memory PGlite. Tests reread
cards, assignments, visits, audit records and command-center totals. A second
representative sees no assigned work and cannot start or reassign it. Visit
start and finish replay through the real sync dispatcher. The reopen dialog
uses the same dispatcher and refuses an already-open card. Execution progress
counts distinct cards in active cycles, so revisits cannot inflate it.

Photo review now records a decision for the file link independently of visit
approval. A reshoot blocks report selection until the photo is approved.
Report snapshots and image rotation/export are exercised with synthetic
images. Radar tests cover stale and low-accuracy GPS, gap handling, repeated
events and reused event identifiers. Distance estimates do not bridge gaps.

## Evidence and limits

Run `node scripts/record-r17-field-maintenance.mjs` from `system/`.
See [guarded results](evidence/local-r17-field-maintenance.log) and the
source-bound [control inventory](evidence/control-matrix-live.json).
The inventory records only the exercised synthetic handlers. Other controls
remain unverified. The photo and cycle handlers were exercised with a synthetic
DOM. Visit review, report rendering and radar queries also have service-level
coverage, with no claim of complete browser interaction.

SCENARIO F and FIX-026 remain partially verified. Real Android assignment
receipt, location acquisition, geofenced arrival, camera capture, offline
transfer on a device, visual layout and print inspection require separate
acceptance. No device, server, network or persistent database was accessed.
The CIB-only cycle contract remains in force.
