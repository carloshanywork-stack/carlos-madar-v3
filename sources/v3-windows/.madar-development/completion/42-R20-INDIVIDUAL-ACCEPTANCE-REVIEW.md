# R20 individual acceptance review

## Evidence register

The [individual review register](evidence/r20-individual-acceptance.json)
contains 128 decisions, 36 defects, eight scenarios and 16 primary phases.
Phase 12 also has separate 12A and 12B entries, giving 18 phase entries.
Each entry links its requirement or defect to source and test leads, scoped
historical observations and remaining checks. Source hashes bind the reviewed
files to their current contents. Historical test logs retain their own results
and hashes. A passing historical title does not establish current acceptance.

The decision count is 62 with a specifically documented historical scope,
65 requiring further individual review and one documented technical-choice
policy. All 62 retain limited acceptance. The defect count is 35 partial and
one external blocker, native CDR interpretation. All eight scenarios and all
phase entries remain partial. Historical readiness labels in the main matrix
do not override these limits.

## Changes verified in this round

- Queue selection, claims, retries, receipt recording and recovery require a
  valid user/device session, including offline recovery. Other devices cannot
  apply or alter the owner's operations. Offline financial drafts retain the
  owner and device identifiers.
- The exact margin comparison protects the 25% boundary. Competing quote
  pricing inputs are rejected. The legacy quote calculator now uses the
  approved exact sheet policy, including the inclusive 85% threshold, and the
  default multiplier is 3. Existing stored snapshots remain unchanged.
  Manual price overrides require a reason and low margins require explicit
  administrator approval. The old 100-material and invoice-line limits were
  removed from the affected paths. Reference-price previews separate policy
  variance from the new material-price impact and preserve stored snapshots.
- Stock and offcut valuation posting require finance permission. Synthetic
  account mapping tests reject incompatible accounts and missing review. A
  synthetic valuation posts once after approval, preserving cash on replay.

The [guarded focused run](evidence/local-r20-offline.log) passed 42/42 tests.
The in-process syntax check passed for 350 modules. The
[dependency audit](evidence/r20-dependency-audit.json) found no forbidden or
unresolved project imports in the selected suite. Package internals and native
execution remain outside the static audit's guarantee.

## Reproduction and remaining work

From `system/`, run the following in order using the existing local Node
installation. These commands use the R19 guard and in-memory fixtures.

```text
node --require ./scripts/offline-test-guard.cjs scripts/audit-r20-offline-dependencies.mjs
node --require ./scripts/offline-test-guard.cjs scripts/run-r20-offline.mjs
node --experimental-vm-modules --no-warnings --require ./scripts/offline-test-guard.cjs scripts/check-syntax.mjs
node --require ./scripts/offline-test-guard.cjs scripts/build-r20-acceptance-review.mjs
```

R21 should prioritize the partial local decision and defect entries with
missing current end-to-end evidence, including remaining legacy pricing parity,
permission variants and report reconciliation. Review each linked historical
test's actual assertions before promoting its scope. Full visual and print
acceptance, real device persistence and GPS, native CDR parsing, actual account
approval and real network interruption remain outside this isolated run.
No server, sockets, network, persistent database, push or deployment was used.
