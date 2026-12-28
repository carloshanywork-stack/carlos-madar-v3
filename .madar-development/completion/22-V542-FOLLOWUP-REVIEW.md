# V5.4.2 follow-up — local integration review

This review covers the work after `25ba8d2` on the preview branch. It does not certify production readiness or owner acceptance. No server, socket, external service, persistent database, push or deployment was used.

## Changes and evidence

- The synthetic UI workshop journey exercises quote approval, deposit, assignment, receipt, start, quality evidence and approval, delivery and collection against in-process handlers and disposable PGlite. Material allocation, reconciliation and final cost also use direct dispatch. See `evidence/local-quotation-ui-journey.log` and the API lifecycle test.
- Draft autosave now acknowledges applied operations, uses atomic version checks and retains the original pending request for retries. The UI offers explicit conflict review and rebase. Browser-local recovery is scoped by user and draft. Local storage is not encrypted by this feature.
- File transfer supports retrying lost responses, zero-byte uploads and repeated content under a different requested name. Migration 019 adds the requested name. In-memory tests cover transfer recovery and integrity; native scanning and physical file systems were not verified.
- The rectangular cutting UI accepts multiple sizes and defaults rotation off. The planner and shared-sheet quote expose disjoint rectangular remainder candidates, excluding reserved kerf and margins. At 85% or more, the plan marks the remainder as scrap. Candidates require actual stock settlement and do not create inventory automatically. Irregular outlines and native CDR parsing remain unsupported.
- The static preview build now includes all imports required by the unified pricing engine. An isolated build and direct module import were checked offline.

## Final local verification

- `evidence/offline-v542-verified-regression.log` records 307/307 passing tests across 112 selected offline files, with zero failures, cancellations or skips. This is a selected suite, not the complete repository suite.
- Syntax passed for 297 local modules. Boundary verification and the in-memory schema test passed. The quotation evidence recorder passed and observed 7 of 647 discovered controls.
- The guarded regression excluded tests matching `in-process-api-v5`, `live-demo-e2e`, `local-runtime-bootstrap`, `diagnostic-report`, `v2-merge-m3`, `v2-merge-m2`, `encrypted-local-file-store`, `file-metadata-service`, `file-transfer-service`, `windows-dpapi-file-key-provider`, `local-postgres-control`, `boundaries`, `owned-loopback-server`, `cloud-buffer-drain` and `loopback-sync-transport`. Some excluded tests require sockets, persistent databases, platform services or filesystem access. Replacement in-memory transfer tests were included.
- The register currently has 69 decisions with a matching named passing test. Such matches are leads for review and are not full acceptance evidence.
- It also links 75 decisions to passing test blocks that explicitly mention their IDs, including file and line references. Nearby assertions are included where available. These references still need review against the complete requirement and its UI effects.

## Acceptance boundaries

`evidence/local-acceptance-review-v542.json` enumerates individual decisions, defects, scenarios and phases with source and test leads. It is a review register, not a certificate. The generator checks exact IDs and uniqueness. Passing test titles do not establish every business requirement or every screen effect.

`evidence/control-matrix-live.json` records source discovery and the seven controls observed by the existing quotation/command-center recorder. Other synthetic workflow checks are recorded separately. Dynamic controls and full per-role visual acceptance remain open. No actual browser visual review was performed under the strict no-sockets/no-network constraint. RTL, theme, responsive and print styles were inspected in source and selected tests, with visual acceptance still required.

Physical Android/GPS checks, native CDR interpretation, historical V2 migration, legal/accounting review and live deployment remain outside the authorized scope. All 128 decisions, 36 defects, eight scenarios and 16 phases still require individual acceptance review before closure.

## Reproduce locally

From `system/`, run `node scripts/check-syntax.mjs`, `node scripts/verify-boundaries.mjs`, and `node --require ./scripts/offline-test-guard.cjs scripts/record-offline-quotation-evidence.mjs`. The guarded regression selects only the offline files recorded in the regression log and excludes socket, persistent DB, native platform and filesystem-dependent suites. Do not run the excluded tests in this scope. Regenerate the register with `node scripts/build-local-acceptance-review.mjs` after the regression log is complete.
# R1 follow-up

See [23-R1-MANUAL-ACCEPTANCE-REVIEW.md](23-R1-MANUAL-ACCEPTANCE-REVIEW.md) for the later manually reviewed decisions and limits. The workshop recorder now observes 17 of 647 source controls, including dynamic action variants. This is synthetic DOM evidence only.
