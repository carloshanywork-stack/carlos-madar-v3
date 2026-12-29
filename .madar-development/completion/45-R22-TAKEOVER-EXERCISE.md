# R22 tracked-document takeover exercise

Starting from [00-START-HERE](00-START-HERE.md) and [15-HANDOFF](15-HANDOFF.md),
the tracked [decision register](02-OWNER-DECISIONS.md) and
[requirements matrix](03-REQUIREMENTS-MATRIX.md) identify the owner rules and
their evidence boundaries. The [architecture](04-SYSTEM-ARCHITECTURE.md),
[database map](05-DATABASE-MAP.md), [API contracts](06-API-CONTRACTS.md),
[business rules](07-BUSINESS-RULES.md) and [permissions](08-ROLE-PERMISSIONS.md)
locate the implementation and verification work.

For a client archive change, the route is the V5 workflow UI in
`system/apps/web/assets/v5-workflows.mjs`, the sync endpoint in
`system/apps/api/server.mjs`, the registry and operation engine in
`system/src/sync/`, and `system/src/maintenance/master-archive-service.mjs`.
The database design and additive migrations live in `system/db/design/` and
`system/db/migrations/`. The focused acceptance tests live in
`system/test/acceptance/`. The administrator needs the corresponding permission.
The operation retains historical references and audits the reason. Existing
documents remain readable. New use is rejected where an active record is required.

From `system/`, use the R19 guard with `scripts/run-r22-offline.mjs` for the
focused local exercise. Review `44-R22-LOCAL-ACCEPTANCE.md` and its evidence
before treating any result as accepted. The tracked-path check in
`scripts/check-r22-handoff.mjs` accepts the local Git index listing on stdin.
It checks the current handoff links and reads only indexed documents.

This was a fresh-document exercise by the same agent. A separate agent or human
has not independently taken over the project, so full D128 acceptance remains open.
