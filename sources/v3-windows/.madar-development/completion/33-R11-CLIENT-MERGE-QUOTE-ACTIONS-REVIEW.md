# R11 — Client merge and quotation actions

Verification uses synthetic DOM handlers, in-process API dispatch and in-memory
PGlite only. No visual browser acceptance, network, server or deployment was used.

## Evidence

- `evidence/local-r11-client-quote.log`: 2/2 passed. Merge conflicts cover
  duplicate branches, areas, maintenance cycles, active machine codes, report
  versions, monthly revenues and phone ownership. The UI identifies conflicts.
  Both clients remain intact on conflict and on an injected mid-transfer failure.
  After explicit resolution, the merge transfers documents and balances; a
  repeated merge is rejected.
- The quotation interaction test creates a clientless draft, rejects
  presentation until a client is assigned, records rejection and reason,
  revises and reprices, clones at old/current prices, replays the clone,
  rejects a missing current price, and explicitly accepts a prior version.
  It checks persisted snapshots, one order and role denial.
- Fixed clone dispatch to use the requested entity ID and return its version.
  Current-price cloning rejects unidentified non-customer materials rather than
  silently retaining their historical estimate.
- Existing quotation lifecycle acceptance suite passed 3/3. The offline
  interaction recorder passed with 30/741 discovered controls observed and
  711 still discovery-only. Dynamic controls and visual layout remain incomplete.

## Decision scope

| Decision | Evidence and remaining scope |
| --- | --- |
| D063 | Phone ownership conflicts block merge; prior phone history remains preserved. |
| D064 | Atomic transfer and rollback verified. Ambiguous branches, areas, cycles, machines, reports and revenues require manual review. No automatic record coalescing. |
| D066 | Old/current clone dialogs persist independent snapshots; replay creates no duplicate. |
| D067 | Revision preserves the sent version and permits a repriced draft. |
| D068 | Rejection dialog persists the reason without deleting the quote. |
| D069 | Clientless draft saves; presenting before assignment is rejected. |
| D072 | Earlier-version acceptance requires confirmation and creates one order. |
| D073 | Missing-price estimate without approval is rejected; approved estimate is
  accepted. Current-price clone rejects missing prices. |

Physical visual review and other unobserved controls remain open.
