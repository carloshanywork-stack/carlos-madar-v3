# R21 local acceptance review

## Result

This is a scoped local review of `main`, starting at `e8e5250`. It does not certify full acceptance or deployment. All runs used synthetic data and the R19 offline guard. No server, network, persistent database, deployment or push was used.

The guarded regression recorded **306 passed, 0 failed, 3 skipped** out of 309 tests. Syntax checks passed for 357 modules. The focused pricing and stock checks passed 7/7. Selection covered 108 full test files and 3 scoped files. 29 files were excluded. The selection manifest records reasons and the run records individual test outcomes. Native PDF rendering and browser visual acceptance were not verified.

## Changes and evidence

- Legacy sheet quotation totals now retain the authoritative rounded product total, separate shipping and stored tax through invoice conversion and HTML printing. Inconsistent stored totals are rejected. The new parity test exercises persistence and invoice conversion.
- Stock counts reject duplicate lines, missing reasons and stale balances. Material rows are locked in a stable order. Offcut variances require separate review. The focused test checks rejection, posting and audit. Concurrency with every other stock writer remains to be verified.
- Role-scoped operational records now follow the current assignment. Tests cover reassignment and redaction. Updated synthetic fixtures and assertions reflect current permissions, prices, dates and financial reconciliation.
- `evidence/r21-individual-review.json` records the 65 previously partial decisions individually, with source hashes, named passing assertions where available, observed scope and remaining work. A scoped pass does not close the entire decision. Of the 65, 62 have scoped passing evidence and 3 require local review. Seven also carry external checks. The other 63 decisions retain their historical or documented classification. No new full-decision acceptance is claimed.
- The 36 defects retain 35 partial reviews and 1 external block. All 8 scenarios and all 18 phase entries retain partial review, covering 16 primary phases and the 12A/12B entries. These are inherited statuses, not new full acceptance.

## Remaining work

1. D056 needs lifecycle tests for referenced clients, materials and employees, including preservation of history and role checks.
2. D121 needs a dedicated unavailable-source and recovery interaction test. Source fallback exists in the command-center service and presentation, but this failure path was not verified end to end in this run.
3. D128 needs an independent takeover exercise and full acceptance evidence. The handoff files alone do not prove it.
4. Review the remaining per-decision notes in the JSON before marking any decision complete. External checks include real-device and visual acceptance, native PDF output, and owner approval of real accounting mappings. The seven decision flags are not a count of every external dependency. The excluded-file manifest lists additional test limitations.

## Reproduction

From `system/`, review `scripts/audit-r21-offline.mjs` and `scripts/r21-offline-manifest.mjs` before running `node --require ./scripts/offline-test-guard.cjs scripts/audit-r21-offline.mjs`, then `node --require ./scripts/offline-test-guard.cjs scripts/run-r21-offline.mjs`. Run `node --require ./scripts/offline-test-guard.cjs scripts/build-r21-acceptance.mjs` to regenerate the review. The runner does not establish physical-device, native-renderer or visual-browser behavior. Static import review cannot prove all computed or native imports safe.
