# R19 offline isolation, draft recovery and interface review

## Scope and results

The test guard now denies child-process execution through CommonJS and ESM,
including direct ChildProcess spawning, cluster and worker creation. It also
blocks the guarded network entry points. The syntax checker parses modules in
the current process. The default test command runs the explicitly curated
guarded offline suite. Older unrestricted test commands and startup paths
remain unsuitable for this isolation scope.

The dependency review is recorded in [the static audit](evidence/r19-dependency-audit.json).
It follows project literal imports and lists external packages and startup-only
paths. It does not inspect all package internals or establish an OS sandbox.
Native code can bypass JavaScript hooks, so this is not a guarantee against
arbitrary native execution. Production scanning and file protections remain in
place. The synthetic tests do not invoke the native scanner.

The draft test exercises the application autosave and conflict-review handlers
against the in-process API and disposable in-memory PGlite. It covers a lost
reply, a later edit, conflict review and rebase, queue reopening, retry and
deduplication. Queue operations now require the matching user and device
session for online synchronization. Cross-account and revoked-session cases
were exercised with synthetic identities. D120 remains partial pending real
browser and device acceptance.

Synthetic interface checks cover photo approval and reshoot handlers, role
dependent templates, draft review and the theme toggle. CSS checks cover RTL,
dark styling, declared breakpoints and A4 print rules. The
[control inventory](evidence/control-matrix-live.json) records 51/763 scoped
observed effects. These checks do not establish actual rendering, visual
layout, physical printing, or physical-device behavior. Scenario H remains
partial.

## Reproduction and limits

From `system/`, run `node scripts/run-r19-offline.mjs` for the guarded focused
suite. [The recorded result](evidence/local-r19-offline.log) is 27/27 passed.
The guarded R18 recorder check passed 10/10 in one process. The in-process
syntax check passed for 345 modules. The dependency audit is available through
`node scripts/audit-r19-offline-dependencies.mjs`.

No server, socket, external network, persistent database or deployment was
used. The existing real-browser, network interruption and physical-device
acceptance requirements remain open. No full unrestricted regression was run.
