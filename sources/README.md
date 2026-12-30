# Preserved source archives

These directories are source snapshots for review and future integration. They are not connected to the current application, database, build or deployment.

- v3-windows/ is the Windows repository source at commit 666cb8198bb04e4e10d7eb724bbae2d892c519f9, including the current V3 implementation and its repository configuration.
- v2-update-phase/ is the source from /home/carlos/Desktop/MADAR Update Phase/work/madar-v2 on Ubuntu, captured on 2026-12-30. It is distinct from the live V2 checkout.
- reference-server-update-phase/ preserves reports, release notes and the distinct files from the earlier Windows transfer. The V3 reference files are historical copies and do not override the current V3 source. The three V2 cache files were absent from the current server source.

The earlier Windows V2 copy matched 903 source files, lacked 33 and contained 3 extra files. The earlier V3 integration snapshot matched 450 files, differed in 3 and contained 5 files absent from the current V3 system tree. Those differing and absent files are retained under reference-server-update-phase/.

The V2 archive removes a hardcoded JWT signing value from server/update-runtime/context.mjs. It is deliberately empty in the archive. No replacement secret is supplied. The manifest records the archived bytes.

Excluded are operational databases and journals, customer storage, backups, real environment files, local credentials, signing keys, installed dependencies, caches, generated builds and web bundles, logs and distributable packages. Gradle wrapper JARs, dependency lockfiles, safe environment examples and source assets are retained. The source comparison was repeated after transfer with no source changes observed.

The archive also excludes V3 test evidence directories and the V2 desktop signing certificates. The isolated Android verification test CA is retained as a test resource. Historical handoff reports are kept under reference-server-update-phase/reports/ and release-notes/.

The V3 archive omits system/scripts/seed-realistic-app-data.mjs because it contains realistic client contact records. The existing repository file is unchanged. A hardcoded JWT signing value was removed from the V2 archive as described above.

Verification on 2026-12-30 found 371 V3 modules syntactically valid and the V3 boundary check passed. R24 guarded tests passed 3/3. The existing offline runner passed 38/42 with four failures in draft recovery, account mapping, material reconciliation and theme handling. V2 JavaScript syntax checks passed for 392 files. Tests used an isolated copy without connecting to the live system.
