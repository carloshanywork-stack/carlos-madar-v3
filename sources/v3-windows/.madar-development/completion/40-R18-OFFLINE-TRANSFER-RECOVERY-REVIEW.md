# R18 offline attachment transfer and recovery

## Verified scope

The application upload and download functions ran in a synthetic browser
context against the real in-process API, session resolution, file services and
disposable PGlite. The test uses a generated PNG larger than one chunk. The
browser and staging adapters were reopened after a lost chunk response. A lost
link response was retried, with one visit link persisted. A lost download
response was replayed and the resulting bytes matched the original hash.

The test rejects conflicting link operation IDs, conflicting staged bytes,
corrupt completed uploads, corrupted stored downloads, and a download reused
for a different entity even when both entities have a link to the same file.
Migration 040 binds new downloads to their source entity. Legacy downloads
without a binding must restart. Link retries recheck current entity access.
Representatives lose access to old visits after reassignment; disabling app
access invalidates the session on the next request.

The fixture posts a synthetic inventory purchase and cash collection through
the real sync API before taking an in-memory snapshot. After restoration it
checks file hashes and replays both operations, then compares stock, offcuts,
treasury, payment allocations and invoice rows against the saved state.
No duplicate financial or inventory effects were observed.

## Evidence and limits

Run `node --require ./scripts/offline-test-guard.cjs scripts/record-r18-offline-transfer.mjs`
from `system/`. The [guarded log](evidence/local-r18-offline-transfer.log)
contains the focused results. The test is
`system/test/acceptance/r18-file-transfer-ui.test.mjs`.

The upload/download functions were invoked directly in a synthetic browser
context. No rendered button, physical browser, Android device, camera, network
failure, native scanner, or encrypted filesystem recovery is certified by this
test. Scan acceptance is synthetic fixture state. The control inventory is
unchanged because no new rendered control was clicked. SCENARIO F and phase 13
remain partially accepted. D120 draft recovery and the full offline action
queue require their separate evidence.

During an initial legacy regression run, the existing Windows-only test
invoked the local Windows Defender scanner on synthetic content and used
temporary project files. Its scanner fixture was subsequently changed to an
in-memory synthetic adapter and the affected test passed. The offline guard
cannot establish whether an OS scanner performed any network activity. The
R18 recorder itself uses only in-memory stores and does not start a server.
