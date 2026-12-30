# R23 — Isolated preview compatibility

This review covers the browser-local preview adapter, not a deployed site.
The generated preview still uses the web shell and shared pricing engines.
The former embedded shim is now a readable source file and is copied by
`system/scripts/build-vercel-preview.mjs`. No deployment or infrastructure
configuration was changed.

## Path comparison

| Path | Implemented and observed locally | Remaining boundary |
| --- | --- | --- |
| Quote creation and revision | Real sync envelope, role checks, version snapshots, draft client selection, rejection and explicit previous-version approval. Shared unified and sheet engines supply authoritative totals. Old copies retain prices and current copies use the synthetic catalog balance price when available. | Current repricing requires a unified snapshot and usable synthetic prices. Historical records without a version snapshot cannot be revised. File attachments are unavailable. |
| Invoice and collection | Approval creates one synthetic order and invoice, with a separately recorded deposit. Manual allocation rejects duplicate invoices, excess amounts and mismatched totals. Replaying an operation returns the saved result. | No native PDF renderer or external receipt delivery. No accounting certification. |
| Delivery and carrier | Ready orders require a matching synthetic quality approval and photo evidence record. Full quantities are checked. Delivery records carrier details without recording cash. | Real upload and file verification are unavailable. The pre-seeded quality record is synthetic. Workshop production and quality commands outside the implemented set are explicitly unavailable. |
| Carrier finance | Receipt linking is bounded by the payment allocation and billed shipping. Cost approval and carrier settlement require reviewed mappings. Partial payment, dependency checks and reversal retain separate synthetic journal and cash entries. | Compensation requires a decided synthetic carrier-loss case. Finalized-cost reopening and real accounting journals remain outside this adapter. |
| Account mapping | Initialization supplies clearly synthetic accounts. Mapping rejects inactive or incompatible accounts, requires review and reason for approval, and records an audit event. | Account/category editing and real account mapping are unavailable. No real accounts are selected. |
| Archive and merge | Client archive retains historical links and blocks new use. Material archive blocks live stock and offcuts. Employee archive requires a recorded closed exit. Merge requires confirmation and reason, checks collisions, transfers synthetic links, and preserves the source record and history. | Employee exit settlement is unavailable in preview. Merge covers the synthetic collections present in the adapter. |
| Command center | Monthly workshop KPI uses the shared engine and excludes shipping and tax. Missing cost snapshots are counted separately. Role-scoped reads redact financial values for workshop users and limit representative directory records to assigned machines. | Browser visual acceptance, real devices and unavailable source recovery remain unverified here. |
| Transport and failures | Fetch is intercepted for same-origin V3 paths only. Unsupported writes return an explicit error before mutation. Local storage failure leaves the previous state intact. | No real network, persistent database, browser rendering, PDF, upload or deployment was exercised. Other unreviewed operations remain unavailable. |

## Evidence

The R19-guarded in-process run in
[r23-preview-results.json](evidence/r23-preview-results.json) records eleven passing
checks, zero failures and zero skips. The test evaluates the actual preview
router in a synthetic browser context and invokes the shared engines. It does
not click a real browser. The separate
[effect inventory](evidence/r23-preview-effect-inventory.json) identifies the
observed state and the limits for each path. The historical
[live control matrix](evidence/control-matrix-live.json) is unchanged because
these are preview-handler observations, not new visual control acceptance.

Run from `system/` after reviewing the guard and static selection

```powershell
node --require ./scripts/offline-test-guard.cjs scripts/run-r23-offline.mjs
```

The focused runner statically selects the test before running it in the same
process. No server, socket, network, child test process, persistent database,
push or deployment was used. The runner writes only its local evidence file.
