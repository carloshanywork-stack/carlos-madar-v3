# MADAR V3 — Handoff (V5.3 Local-Only Verified Checkpoint)

## Current handoff — R22

> [R23 preview compatibility](46-R23-PREVIEW-COMPATIBILITY.md) adds a
> separate synthetic preview effect inventory and its limits. The main
> application acceptance statuses remain as recorded in R22.

Start with [00-START-HERE.md](00-START-HERE.md) and
[44-R22-LOCAL-ACCEPTANCE.md](44-R22-LOCAL-ACCEPTANCE.md). The authoritative
local requirements are [02-OWNER-DECISIONS.md](02-OWNER-DECISIONS.md) and
[03-REQUIREMENTS-MATRIX.md](03-REQUIREMENTS-MATRIX.md). Inspect `git status`
and the current source before making changes. Work on `main` only. Preserve
untracked handoffs. Use the R19 guard for synthetic in-process verification.
Historical reports below do not authorize external access or publication.

> Latest scoped review: [R20 individual acceptance](42-R20-INDIVIDUAL-ACCEPTANCE-REVIEW.md).
> Continue on main with the scoped register and guarded R20 runner. Preserve
> untracked handoff documents. Browser and physical acceptance remain open.

> Latest scoped review: [R19 offline draft and interface review](41-R19-OFFLINE-DRAFT-UI-REVIEW.md).
> Continue on main. Preserve untracked handoff documents. Use the guarded
> offline suite. D120 and scenario H still require real browser acceptance.

> Latest scoped review: [R18 offline transfer recovery](40-R18-OFFLINE-TRANSFER-RECOVERY-REVIEW.md).
> Continue on main. Preserve untracked handoff documents. Phase 13 physical
> recovery and visual acceptance remain open.

> Latest scoped review: [R17 field maintenance](39-R17-FIELD-MAINTENANCE-REVIEW.md).
> Continue from the current main tree. Preserve untracked handoff files and
> maintain local-only isolation. Physical device and visual acceptance remain open.

> Latest scoped review: [R16 financial interactions](38-R16-FINANCIAL-INTERACTION-REVIEW.md).
> Dynamic controls and visual acceptance remain partially unverified.

> Latest scoped review: [R15 multi-product journey](37-R15-MULTIPRODUCT-JOURNEY-REVIEW.md).
> Visual browser and print layout acceptance remain pending.

> Latest scoped review: [R14 account mapping](36-R14-ACCOUNT-MAPPING-REVIEW.md).
> Real account approval and visual browser acceptance remain outstanding.

> Latest scoped review: [R13 shipment finance](35-R13-SHIPMENT-FINANCE-REVIEW.md).
> Continue from the actual main checkout. Preserve untracked handoff files.
> No server, network, persistent DB, push or deployment is authorized here.

> Latest scoped review: [R12 workshop change and delivery](34-R12-WORKSHOP-CHANGE-DELIVERY-REVIEW.md).
> Continue with the remaining limitations in that review, especially carrier
> receipt reconciliation and reserved-offcut cancellation acceptance.

> Latest scoped review: [R11 merge and quotation actions](33-R11-CLIENT-MERGE-QUOTE-ACTIONS-REVIEW.md).

> Current scoped work: [R10 client, quotation and delivery review](32-R10-CLIENT-QUOTE-DELIVERY-REVIEW.md).
> Read its remaining limitations before continuing. No server, network,
> persistent database, push or deployment is authorized.

> Start with [20-LOCAL-TAKEOVER-STATUS.md](20-LOCAL-TAKEOVER-STATUS.md) and the standalone V5.4 handoff. The checkpoint below is historical. Continue only inside the authorized workspace with no server, network, persistent DB, push or deployment.

- **Branch:** `preview/madar-v3-integrated-ui`
- **Isolation:** **STRICT SERVER-FREE LOCAL ONLY** — zero sockets, zero localhost, zero external network, zero push/deploy/Ubuntu/V2.
- **Verified Clean UTF-8 TAP Suite (`107/112` eligible isolated files):**
  - `v53-rerun-batch-1.tap`: `92/93` (`v5-persistence-e2e.test.mjs` fixed with Migration `005` twice for idempotency)
  - `v53-rerun-v5-persistence-e2e.tap`: **`1/1 PASS`**
  - `v53-rerun-batch-2.tap`: **`86/86 PASS`**
  - `v53-rerun-batch-3.tap`: **`121/121 PASS`**
  - **Total: `300/300` effective PASS (`0` unresolved failures, `0` skipped)**
- **Excluded Socket/Postgres Tests (5):** `live-demo-e2e.test.mjs`, `owned-loopback-server.test.mjs`, `cloud-buffer-drain.test.mjs`, `loopback-sync-transport.test.mjs`, `local-runtime-bootstrap.test.mjs`.
- **Verified Socket-Free Headless Edge Suites (all over `https://preview.invalid`):**
  - `verify-preview-workflows.mjs`: **PASS** (6 core flows)
  - `verify-v53-browser-e2e.mjs`: **17/17 PASS**
  - `verify-core-dialogs-e2e.mjs`: **15/15 PASS**
  - `verify-all-screens-sweep.mjs`: **33/33 screens PASS** (0 errors, 0 overflow on `390/768/1366/1920`, 0 external requests)
- **Live Source Hygiene:**
  - `check:syntax`: **255 local modules PASS** · `verify:boundaries`: **PASS**
  - Live UI scan: **7 `.mjs` files / 11,181 lines / 529 control constructors / 0 inline styles / 0 technical codes / 0 UUID labels / 0 localhost URLs**
  - Requirements matrix: **128/128** decisions, **36/36** defects, **8/8** scenarios (`unique=true`, `exactEqual=true`)
- **Next Steps Upon Owner Authorization:**
  - Owner reviews the local branch `preview/madar-v3-integrated-ui` and authorizes GitHub push / Vercel Preview deployment when ready.
  - External follow-up workstreams: physical Android device QA, native `.cdr` binary parsing (`FIX-034`), legal tax/labor review, historical V2 snapshot migration, and the 5 socket/Postgres tests in an authorized database runtime.

## Current local integration review

See [21-LOCAL-INTEGRATION-REVIEW.md](21-LOCAL-INTEGRATION-REVIEW.md) for the current evidence boundaries, changes and unresolved acceptance. Earlier readiness labels in this document are historical. The traceability inventory is not proof of complete acceptance.
# Current follow-up handoff

Read [26-R4-PAYROLL-ATTENDANCE-REVIEW.md](26-R4-PAYROLL-ATTENDANCE-REVIEW.md) for the latest payroll evidence and remaining acceptance limits.

Read [25-R3-VALUATION-PAYROLL-REVIEW.md](25-R3-VALUATION-PAYROLL-REVIEW.md) for the latest scoped verification and remaining payroll checks.

Read [24-R2-MANUAL-FINANCIAL-REVIEW.md](24-R2-MANUAL-FINANCIAL-REVIEW.md) for the latest financial effects, verification limits and next work.

Read [22-V542-FOLLOWUP-REVIEW.md](22-V542-FOLLOWUP-REVIEW.md) and the generated `evidence/local-acceptance-review-v542.json` before continuing. Preserve the strict server-free isolation and existing work. Do not treat historical readiness statements as owner acceptance.

## R5 handoff

Read [27-R5-FINANCIAL-SETTLEMENTS-REVIEW.md](27-R5-FINANCIAL-SETTLEMENTS-REVIEW.md) and its focused offline evidence before continuing. Accounting mappings and real browser/concurrency acceptance remain unverified.
# R6 handoff

Read [28-R6-WORKSHOP-MATERIAL-PRODUCTION-REVIEW.md](28-R6-WORKSHOP-MATERIAL-PRODUCTION-REVIEW.md) and its focused offline log. Remaining work includes irregular geometry, planner-to-settlement transfer, cross-product change mapping, and visual/concurrency acceptance. Preserve isolation.
# R7 handoff

Read [29-R7-SAVED-CUT-PLAN-REVIEW.md](29-R7-SAVED-CUT-PLAN-REVIEW.md) and the focused offline log. Preserve the isolation rules. Irregular residual reuse and physical/visual acceptance remain open.

# R8 handoff

Read [30-R8-OFFCUT-SOURCE-REVIEW.md](30-R8-OFFCUT-SOURCE-REVIEW.md) for reviewed residual reuse, evidence and remaining limits. Continue with the strict offline isolation rules. General nonrectangular part nesting, posted-geometry correction and visual/physical acceptance remain open.

## R9 scoped evidence

See [31-R9-CLIENT-QUOTE-REVIEW.md](31-R9-CLIENT-QUOTE-REVIEW.md) for D063–D073 evidence and remaining limits. The quote-version approval interaction was exercised in a synthetic DOM with in-process dispatch. Other new controls and visual acceptance remain partially unverified.
