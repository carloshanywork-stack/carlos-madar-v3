# R22 local acceptance

## Current evidence

The R19-guarded in-process R22 run passed 22 tests, with zero failures or
skips. Syntax checking passed for 363 modules. The run used synthetic PGlite
data and no server, sockets, network, persistent database or child test
processes. The previous R21 run remains separate in `43-R21-LOCAL-ACCEPTANCE-REPORT.md`.

## Decision review

- **D056** has scoped passing evidence in `test/acceptance/r22-master-archive.test.mjs`.
  Client, material and employee records retain their historical links. The
  archive command checks role, permission, version and reason, records an audit
  event and deduplicates replay. Open stock blocks material archival. Employee
  archival requires closed exit settlement and no active custody. New client
  use and cloning a quote with an archived material are rejected. The test
  exercises the real dispatcher for client permission and replay. Concurrent
  archival against every possible writer remains unverified.
- **D121** has scoped passing evidence in `test/acceptance/r22-command-source-recovery.test.mjs`.
  A synthetic finance query failure leaves the workshop source available. The
  shipped render function shows an unavailable state and the last successful
  Cairo time for that user, without displaying missing values as zero. Switching
  users clears the timestamp and a successful refresh restores the metrics.
  Timestamps are held in the current browser session memory. Real browser
  visual acceptance remains open.
- **D128** has a tracked-document exercise in `45-R22-TAKEOVER-EXERCISE.md` and
  `evidence/r22-handoff-review.json`. Eleven indexed documents were read and
  current links checked. The current handoff points to tracked documents.
  The same agent performed this exercise. Independent takeover remains open.

## Previously skipped tests

The R15 multi-product UI journey, payroll lifecycle and additional invoice test
each passed as separate test cases in the final run. Their native PDF calls
were explicitly omitted under `MADAR_R22_OFFLINE=1`; native PDF output remains
unverified. R15 checks the synthetic 10,000 products + 300 shipping + 1,400 tax
total of 11,700, 3,000 deposit, 8,700 balance and 10,000 product KPI. The payroll
test checks lifecycle and reports. The additional invoice test checks its
linked invoice and profit effects. The 22 cases are counted once in the final
run. `evidence/r22-initial-failure.json` retains the earlier failed attempt.
Subsequent corrections fixed the UI test extraction boundary and migration
setup in the additional invoice fixture. A test actor was corrected before the
final run.

## Reproduction

From `system/`, run `node --require ./scripts/offline-test-guard.cjs scripts/run-r22-offline.mjs`.
The runner statically selects reviewed files and records individual outcomes in
`evidence/r22-focused-results.json`. From the repository root, pipe the local
`git ls-files` output to `node --require ./system/scripts/offline-test-guard.cjs system/scripts/check-r22-handoff.mjs`.
The latter reads only indexed handoff documents. Stage the new handoff report
before this check so it appears in the index.
