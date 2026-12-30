# R5 — Financial settlements and material losses

Evidence: [focused offline regression](evidence/local-r5-settlements.log), 10/10 passing. Synthetic in-memory PGlite, in-process handlers and a synthetic DOM running shipped UI handlers. No server, network, persistent database or deployment was used.

| Decision | Verified local scope |
|---|---|
| D098 | Reversal retains the original receipt, links the reversing treasury entry and journal, requires a reason and rejects duplicate or unauthorized reversal. |
| D099 | Admin-approved reallocation records signed allocation history without a cash or journal movement; target balance is checked. |
| D100 | Manual multi-invoice allocation rejects excess and preserves the original receipt. |
| D101 | Return linked to the original invoice offsets outstanding debt first; excess becomes a linked refund obligation. Original invoice history is retained. |
| D102 | Refund payout requires an approved source, sufficient treasury balance and approved accounting mappings. Unpaid obligations do not change cash. |
| D106 | Count records book and actual balances; approval posts a documented gain/loss only against approved accounts and rejects a stale count. |
| D046 | Shortage records retain order, unit and last approved known price source when available. Unknown cost remains unknown. |
| D047 | Workshop quality reporting and admin settlement record damaged offcuts and manufacturing loss once; sent quotation prices remain unchanged. |

Tests cover role rejection, interrupted posting rollback, replay, effective allocations and balance rereads, insufficient cash, and quality loss. The UI test exercises settlement handlers and retry behavior. Migrations 029–030 were applied only in synthetic databases.

Remaining limits: real browser visual acceptance and multi-connection database concurrency are unverified. Unknown accounting mappings require owner-approved configuration before posting. Legacy unlinked refund obligations remain blocked for review. Historical records and real treasury balances were not inspected.
