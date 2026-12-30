# MADAR V3 — Exhaustive Requirements Traceability Matrix (`D001–D128`, `FIX-001–036`, `SCENARIO A–H`)

> Current scoped evidence for D056, D121 and D128 is in
> [44-R22-LOCAL-ACCEPTANCE.md](44-R22-LOCAL-ACCEPTANCE.md). Historical rows below
> retain their original status. Full acceptance remains subject to the recorded limits.

> [R20 individual acceptance review](42-R20-INDIVIDUAL-ACCEPTANCE-REVIEW.md)
> and its [scoped register](evidence/r20-individual-acceptance.json) supersede
> historical readiness claims. No full acceptance is inferred from an ID match.

> [R19 offline draft and interface review](41-R19-OFFLINE-DRAFT-UI-REVIEW.md)
> records scoped draft recovery, test isolation and synthetic interface evidence.
> Browser, physical device and full visual acceptance remain open.

> [R18 offline transfer recovery](40-R18-OFFLINE-TRANSFER-RECOVERY-REVIEW.md)
> adds scoped evidence for phase 13 and SCENARIO F attachment recovery.
> The synthetic handler test does not certify rendered controls, physical
> devices, real network interruption, or full D120 draft recovery.

> [R17 field maintenance](39-R17-FIELD-MAINTENANCE-REVIEW.md) records the
> scoped FIX-026 and SCENARIO F evidence. Physical and visual acceptance remain open.

> [R16 financial interactions](38-R16-FINANCIAL-INTERACTION-REVIEW.md) adds scoped UI-handler evidence for custody, valuation, settlements, payroll and carrier finance. Global acceptance remains partial.

> [R15 multi-product journey](37-R15-MULTIPRODUCT-JOURNEY-REVIEW.md) adds scoped UI-handler and persistence evidence for pricing, delivery, collection, cost review and the workshop KPI.

> Current takeover evidence and limitations are in [20-LOCAL-TAKEOVER-STATUS.md](20-LOCAL-TAKEOVER-STATUS.md). Historical readiness columns are not proof of full integration. In particular, check the limited scope of D075, D077 and the control evidence before treating a row as accepted.
> The later [R2 financial review](24-R2-MANUAL-FINANCIAL-REVIEW.md) records individual evidence and remaining gaps for inventory, treasury, custody and payroll. Its scoped results supersede historical readiness labels for those decisions.
> [R3 valuation and payroll review](25-R3-VALUATION-PAYROLL-REVIEW.md) records the newer scoped evidence and outstanding acceptance limits.
> [R10 client, quotation and delivery review](32-R10-CLIENT-QUOTE-DELIVERY-REVIEW.md) supersedes the historical D063–D073 and D014/D092 readiness labels only to the extent of the individual evidence described there.
> [R11 merge and quotation actions](33-R11-CLIENT-MERGE-QUOTE-ACTIONS-REVIEW.md) records the newer scoped evidence for D063/064, D066–069 and D072/073.
> [R12 workshop change and delivery](34-R12-WORKSHOP-CHANGE-DELIVERY-REVIEW.md) records the current scoped evidence and remaining limits for D013/016/017/028/094–097.
> [R13 shipment finance](35-R13-SHIPMENT-FINANCE-REVIEW.md) adds scoped local evidence for D095–097 and negative price changes.
> [R14 account mapping](36-R14-ACCOUNT-MAPPING-REVIEW.md) adds scoped local evidence for D008 and D057. Browser and owner acceptance remain pending.

> Generated directly from `.madar-development/MADAR-V3-STANDALONE-PROMPT-V5.md` and actual workspace verification on 2026-12-27.
> Readiness states are strictly separated: `CODE IMPLEMENTED`, `VERIFIED LOCALLY`, `VERIFIED IN ISOLATED BROWSER`, `VERIFIED ON VERCEL` (PENDING — no local CLI/auth), `VERIFIED ON PHYSICAL DEVICE` (BLOCKED — no device), `OWNER ACCEPTED` (PENDING).

## 1. All 128 Owner Decisions (`D001–D128`)

| ID | Phase | Primary File(s) | DB | API | UI | Code Impl | Verified Local | Browser | Vercel | Device | Status / Remaining |
|---|---|---|---|---|---|---|---|---|---|---|---|
| D001 | 09 | `system/src/finance/sales-invoice-service.mjs` | YES | PARTIAL | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D002 | 06 | `system/src/workshop/unified-pricing-engine.mjs; sheet-quote-pricing.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D003 | 06 | `system/src/workshop/unified-pricing-engine.mjs; sheet-quote-pricing.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D004 | 04 | `system/src/finance/inventory-valuation.mjs; v5-persistence-service.mjs` | YES | PARTIAL | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D005 | 04 | `system/src/finance/inventory-valuation.mjs; v5-persistence-service.mjs` | YES | PARTIAL | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D006 | 12A | `system/src/payroll/attendance-service.mjs; v5-persistence-service.mjs; v5-workflows.mjs` | YES (`payroll_adjustments`) | YES (sync op) | YES | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (DB + API + UI wired) |
| D007 | 09 | `system/src/finance/open-period.mjs` | YES | PARTIAL | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D008 | 09 | `system/src/finance/account-catalog-service.mjs; account-mapping-policy.mjs; v5-workflows.mjs` | YES | YES | YES | YES | PARTIAL | NO | NO | N/A | R14 starter catalog and reviewed mapping verified in synthetic DOM; owner and browser pending |
| D009 | 02 | `system/src/auth/sessions.mjs` | YES | PARTIAL | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D010 | 06 | `system/src/workshop/unified-pricing-engine.mjs; sheet-quote-pricing.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D011 | 06 | `system/src/workshop/unified-pricing-engine.mjs; sheet-quote-pricing.mjs` | PARTIAL | PENDING | YES | YES | YES | YES | NO | N/A | VERIFIED IN ISOLATED BROWSER |
| D012 | 06 | `system/src/workshop/unified-pricing-engine.mjs; sheet-quote-pricing.mjs` | PARTIAL | PENDING | YES | YES | YES | YES | NO | N/A | VERIFIED IN ISOLATED BROWSER |
| D013 | 08 | v5-persistence-service.mjs; v5-workflows.mjs | YES | YES | YES | YES | YES (scoped) | NO | NO | N/A | LOCAL: dual approval, scope and positive price invoice; negative adjustment acceptance pending |
| D014 | 08 | `system/src/core/v54-policy-enforcement.mjs` | YES (guard) | N/A | N/A | YES | YES (unit policy) | NO | NO | N/A | VERIFIED LOCALLY (unit guard) |
| D015 | 08 | `system/src/core/v54-policy-enforcement.mjs` | YES (rule) | N/A | N/A | YES | YES (unit policy) | NO | NO | N/A | VERIFIED LOCALLY (unit rule) |
| D016 | 08 | overview-query-service.mjs; command-center-service.mjs | YES | YES | YES | YES | YES (scheduling integration) | NO | NO | N/A | LOCAL: configurable lead time and overdue alerts |
| D017 | 08 | v5-persistence-service.mjs; cost-comparison-service.mjs | YES | YES | YES | YES | PARTIAL | NO | NO | N/A | PARTIAL: repair cost and refund tested; replacement stock issue separate |
| D018 | 09 | `system/src/finance/sales-invoice-service.mjs; command-center-service.mjs` | YES (`deliveries` + `decision_rules`) | YES | YES | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (configurable thresholds) |
| D019 | 06 | `system/src/workshop/unified-pricing-engine.mjs; sheet-quote-pricing.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D020 | 06 | `system/src/workshop/unified-pricing-engine.mjs; sheet-quote-pricing.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D021 | 04 | `system/src/finance/inventory-valuation.mjs; v5-persistence-service.mjs` | YES | PARTIAL | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D022 | 09 | `system/src/finance/treasury-service.mjs; sales-invoice-service.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D023 | 09 | `system/apps/api/server.mjs` (negative boundary) | N/A | YES (absent) | YES (absent) | YES | YES (verified absent) | NO | NO | N/A | VERIFIED LOCALLY (prohibited flow absent) |
| D024 | 07 | `system/src/workshop/quotation-approval-service.mjs` | PARTIAL | PENDING | YES | YES | PARTIAL | YES | NO | N/A | VERIFIED IN ISOLATED BROWSER |
| D025 | 08 | `system/src/core/v54-policy-enforcement.mjs` | YES (rule) | N/A | N/A | YES | YES (unit policy) | NO | NO | N/A | VERIFIED LOCALLY (unit rule) |
| D026 | 08 | `system/src/workshop/work-order-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D027 | 06 | `system/src/workshop/unified-pricing-engine.mjs; sheet-quote-pricing.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D028 | 08 | v5-persistence-service.mjs; v5-workflows.mjs | YES | YES | YES | YES | PARTIAL | NO | NO | N/A | PARTIAL: linked photo metadata and affected item tested; physical scan pending |
| D029 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D030 | 12A | `system/src/payroll/xlsx-attendance-parser.mjs; attendance-service.mjs; v5-workflows.mjs` | YES (`attendance_records`) | YES (`parse-xlsx` + sync op) | YES | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (offline XLSX + CSV) |
| D031 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D032 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D033 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D034 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D035 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D036 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | YES | PARTIAL | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D037 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D038 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D039 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D040 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D041 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D042 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D043 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D044 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | YES | PARTIAL | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D045 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D046 | 04 | `system/src/finance/inventory-valuation.mjs; v5-persistence-service.mjs` | YES | PARTIAL | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D047 | 04 | `system/src/finance/workshop-material-service.mjs; offcut-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D048 | 04 | `system/src/finance/workshop-material-service.mjs; offcut-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D049 | 06 | `system/src/workshop/pricing-policy-service.mjs; system/src/workshop/quotation-approval-service.mjs; v5-workflows.mjs` | YES | YES | YES | YES | YES | PARTIAL | NO | N/A | VERIFIED LOCALLY: versioned policy, draft repricing and frozen presented quotes; policy activation exercised in UI |
| D050 | 06 | `system/src/workshop/unified-pricing-engine.mjs; sheet-quote-pricing.mjs` | YES | PARTIAL | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D051 | 06 | `system/src/workshop/unified-pricing-engine.mjs; sheet-quote-pricing.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D052 | 11 | `system/src/dashboard/workshop-target-kpi.mjs; command-center-service.mjs; app.mjs` | YES | YES (`?month=`) | YES | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (Cairo month KPI card) |
| D053 | 09 | `system/src/core/v54-policy-enforcement.mjs` | YES (rule) | N/A | N/A | YES | YES (no double count) | NO | NO | N/A | VERIFIED LOCALLY (unit rule) |
| D054 | 08 | `system/src/workshop/work-order-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D055 | 09 | `system/src/finance/open-period.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D056 | 02 | `system/src/` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D057 | 09 | `system/src/finance/account-mapping-policy.mjs; account-catalog-service.mjs; operation-engine.mjs; app.mjs` | YES | YES | YES | YES | PARTIAL | NO | NO | N/A | R14 carrier, valuation and payroll retries verified locally; other posting paths and real mappings remain subject to review |
| D058 | 06 | `system/src/workshop/unified-pricing-engine.mjs; sheet-quote-pricing.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D059 | 08 | `system/src/core/v54-policy-enforcement.mjs` | YES (guard) | N/A | N/A | YES | YES (RBAC unit) | NO | NO | N/A | VERIFIED LOCALLY (unit guard) |
| D060 | 11 | `system/src/dashboard/command-center-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D061 | 07 | `system/src/finance/v5-persistence-service.mjs; v5-workflows.mjs` | YES (`quotation_draft_autosaves`) | YES (sync op + overview) | YES (save + restore) | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (DB + API + UI wired) |
| D062 | 00 | `.madar-development/completion/` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D063 | 03 | `system/src/maintenance/client-master-service.mjs; v5-workflows.mjs` | YES (`client_phones` + `audit_log`) | YES (`merge` + `phone-history`) | YES | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (atomic merge + history) |
| D064 | 03 | `system/src/maintenance/client-master-service.mjs; v5-workflows.mjs` | YES (`client_phones` + `audit_log`) | YES (`merge` + `phone-history`) | YES | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (soft-delete + history) |
| D065 | 07 | `system/src/core/v54-policy-enforcement.mjs` | YES (guard) | N/A | N/A | YES | YES (unit guard) | NO | NO | N/A | VERIFIED LOCALLY (unit guard) |
| D066 | 07 | `system/src/core/v54-policy-enforcement.mjs` | YES (rule) | N/A | N/A | YES | YES (unit rule) | NO | NO | N/A | VERIFIED LOCALLY (unit rule) |
| D067 | 07 | `system/src/core/v54-policy-enforcement.mjs` | YES (guard) | N/A | N/A | YES | YES (unit guard) | NO | NO | N/A | VERIFIED LOCALLY (unit guard) |
| D068 | 07 | `system/src/workshop/quotation-approval-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D069 | 07 | `system/src/workshop/quotation-approval-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D070 | 07 | `system/src/workshop/quotation-approval-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D071 | 07 | `system/src/workshop/quotation-approval-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D072 | 07 | `system/src/workshop/quotation-approval-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D073 | 06 | `system/src/workshop/unified-pricing-engine.mjs; sheet-quote-pricing.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D074 | 05 | `system/src/workshop/owner-policy-v2.mjs; rectangular-cut-planner.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D075 | 05 | `system/src/workshop/unified-pricing-engine.mjs; rectangular-cut-planner.mjs` | PARTIAL | PARTIAL | YES | PARTIAL | PARTIAL | NO | NO | N/A | PARTIAL: shared fixed-orientation identical geometry only; general mixed geometry remains open |
| D076 | 04 | `system/src/workshop/offcut-cut-service.mjs; system/db/migrations/013-multiple-cut-remainders.sql` | YES | YES | YES | PARTIAL | YES | NO | NO | N/A | PARTIAL: independent right/bottom pieces supported; arbitrary multiple pieces and full UI flow remain open |
| D077 | 04 | `system/src/finance/offcut-service.mjs; app.mjs` | YES | YES | YES | PARTIAL | YES | NO | NO | N/A | PARTIAL: validated manual outline and review; irregular automatic reservation excluded |
| D078 | 04 | `system/src/finance/material-quality-service.mjs; v5-workflows.mjs` | YES | YES | YES | YES | YES | YES | NO | N/A | VERIFIED LOCALLY: quality hold and release; admin UI observed with disposable DB |
| D079 | 04 | `system/src/finance/workshop-material-service.mjs; offcut-service.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D080 | 06 | `system/src/workshop/unified-pricing-engine.mjs; sheet-quote-pricing.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D081 | 06 | `system/src/workshop/unified-pricing-engine.mjs; sheet-quote-pricing.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D082 | 06 | `system/src/workshop/unified-pricing-engine.mjs; sheet-quote-pricing.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D083 | 04 | `system/src/finance/unit-conversion.mjs; workshop-material-service.mjs; app.mjs` | YES | YES | YES | YES | YES | NO | NO | N/A | VERIFIED LOCALLY: compatible units and precision guard; UI interaction pending |
| D084 | 06 | `system/src/workshop/unified-pricing-engine.mjs; sheet-quote-pricing.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D085 | 08 | `system/src/workshop/work-order-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D086 | 08 | `system/src/finance/v5-persistence-service.mjs; v5-workflows.mjs` | YES (`workshop_worker_reassignments`) | YES (sync op) | YES | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (DB + API + UI wired) |
| D087 | 08 | `system/src/core/v54-policy-enforcement.mjs` | YES (rule) | N/A | N/A | YES | YES (unit rule) | NO | NO | N/A | VERIFIED LOCALLY (unit rule) |
| D088 | 08 | `system/src/core/v54-policy-enforcement.mjs` | YES (rule) | N/A | N/A | YES | YES (unit rule) | NO | NO | N/A | VERIFIED LOCALLY (unit rule) |
| D089 | 08 | `system/src/core/v54-policy-enforcement.mjs` | YES (rule) | N/A | N/A | YES | YES (unit rule) | NO | NO | N/A | VERIFIED LOCALLY (unit rule) |
| D090 | 08 | `system/src/workshop/work-order-service.mjs` | YES | PARTIAL | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D091 | 08 | `system/src/finance/v5-persistence-service.mjs; v5-workflows.mjs` | YES (`workshop_production_variances`) | YES (sync op) | YES | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (DB + API + UI wired) |
| D092 | 08 | `system/src/core/v54-policy-enforcement.mjs` | YES (guard) | N/A | N/A | YES | YES (unit guard) | NO | NO | N/A | VERIFIED LOCALLY (unit guard) |
| D093 | 08 | `system/src/finance/v5-persistence-service.mjs; v5-workflows.mjs` | YES (`workshop_production_variances`) | YES (sync op) | YES | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (DB + API + UI wired) |
| D094 | 08 | v5-persistence-service.mjs; v5-workflows.mjs | YES | YES | YES | YES | YES (scoped) | NO | NO | N/A | LOCAL: owner price before customer and owner approval; negative adjustment acceptance pending |
| D095 | 08 | work-order-service.mjs; saved-cut-plan-service.mjs | YES | YES | YES | YES | YES | NO | NO | N/A | VERIFIED LOCALLY: reserved offcut release, rollback, role denial and replay tested; R13 |
| D096 | 08 | workshop-shipment-finance-service.mjs; v5-workflows.mjs | YES | YES | YES | YES | YES | NO | NO | N/A | VERIFIED LOCALLY: linked cash receipt, separate approved expense/payable and partial payout, reversal and mapping guards; R13 |
| D097 | 08 | workshop-shipment-finance-service.mjs; v5-workflows.mjs | YES | YES | YES | YES | YES | NO | NO | N/A | VERIFIED LOCALLY: approved carrier claim, partial/full recovery and reversal affect original profit once; R13 |
| D098 | 09 | `system/src/core/v54-policy-enforcement.mjs` | YES (rule) | N/A | N/A | YES | YES (unit rule) | NO | NO | N/A | VERIFIED LOCALLY (unit rule) |
| D099 | 09 | `system/src/core/v54-policy-enforcement.mjs` | YES (guard) | N/A | N/A | YES | YES (unit guard) | NO | NO | N/A | VERIFIED LOCALLY (unit guard) |
| D100 | 09 | `system/src/finance/sales-invoice-service.mjs` | PARTIAL | PENDING | YES | YES | YES | YES | NO | N/A | VERIFIED IN ISOLATED BROWSER |
| D101 | 09 | `system/src/core/v54-policy-enforcement.mjs` | YES (rule) | N/A | N/A | YES | YES (unit rule) | NO | NO | N/A | VERIFIED LOCALLY (unit rule) |
| D102 | 09 | `system/src/finance/refund-obligation.mjs; work-order-service.mjs` | YES | PARTIAL | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D103 | 09 | `system/src/finance/treasury-service.mjs; sales-invoice-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D104 | 09 | `system/src/finance/treasury-service.mjs; sales-invoice-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D105 | 09 | `system/src/core/v54-policy-enforcement.mjs` | YES (guard) | N/A | N/A | YES | YES (unit guard) | NO | NO | N/A | VERIFIED LOCALLY (unit guard) |
| D106 | 09 | `system/src/core/v54-policy-enforcement.mjs` | YES (rule) | N/A | N/A | YES | YES (unit rule) | NO | NO | N/A | VERIFIED LOCALLY (unit rule) |
| D107 | 09 | `system/src/finance/sales-invoice-service.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D108 | 09 | `system/src/finance/finance-report-service.mjs; app.mjs; system/db/migrations/012-financial-report-snapshots.sql` | YES | YES | YES | YES | YES | NO | NO | N/A | VERIFIED LOCALLY: immutable saved report and live comparison; UI interaction pending |
| D109 | 12A | `system/src/core/v54-policy-enforcement.mjs` | YES (rule) | N/A | N/A | YES | YES (unit rule) | NO | NO | N/A | VERIFIED LOCALLY (unit rule) |
| D110 | 12A | `system/src/core/v54-policy-enforcement.mjs` | YES (guard) | N/A | N/A | YES | YES (unit guard) | NO | NO | N/A | VERIFIED LOCALLY (unit guard) |
| D111 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D112 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D113 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D114 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D115 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D116 | 12A | `system/src/payroll/calculator.mjs; attendance-service.mjs` | PARTIAL | PENDING | PENDING | YES | PARTIAL | NO | NO | N/A | PARTIAL / NEEDS END-TO-END |
| D117 | 02 | `system/src/auth/sessions.mjs` | YES | PARTIAL | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D118 | 02 | `system/src/auth/sessions.mjs` | YES | PARTIAL | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D119 | 02 | `system/src/` | YES | PARTIAL | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D120 | 13 | `system/apps/web/assets/quote-draft-recovery.mjs`; `system/src/sync/local-queue.mjs` | YES (in-memory) | YES | PARTIAL (synthetic) | YES | YES | PARTIAL | NO | N/A | PARTIAL — R19 autosave, conflict review and owner-bound queue retry; real browser and device pending |
| D121 | 11 | `system/src/dashboard/command-center-service.mjs` | YES (`readSafeSource`) | YES | YES | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (unavailable fallback) |
| D122 | 12B | `system/src/finance/v5-persistence-service.mjs; v5-workflows.mjs; app.mjs` | YES (`user_table_preferences`) | YES (sync op + overview) | YES (bound to `invoices`/`workshop_orders`/`quotations`) | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (DB + API + 3 tables bound) |
| D123 | 12B | `system/src/dashboard/global-search-service.mjs; v5-workflows.mjs; app.mjs` | YES (assignment join) | YES (`GET /api/v3/search`) | YES (dropdown) | YES | YES (2-rep isolation) | NO | NO | N/A | VERIFIED LOCALLY (strict RBAC isolation) |
| D124 | 11 | `system/src/core/v54-policy-enforcement.mjs` | YES (rule) | N/A | N/A | YES | YES (unit rule) | NO | NO | N/A | VERIFIED LOCALLY (unit rule) |
| D125 | 11 | `system/src/core/v54-policy-enforcement.mjs` | YES (rule) | N/A | N/A | YES | YES (unit rule) | NO | NO | N/A | VERIFIED LOCALLY (unit rule) |
| D126 | 01 | `system/scripts/build-vercel-preview.mjs; app.mjs` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY (UI/full E2E pending) |
| D127 | 01 | `system/scripts/build-vercel-preview.mjs; app.mjs` | PARTIAL | PENDING | YES | YES | YES | YES | NO | N/A | VERIFIED IN ISOLATED BROWSER |
| D128 | 00 | `.madar-development/completion/` | PARTIAL | PENDING | PENDING | YES | YES | NO | NO | N/A | VERIFIED LOCALLY |

Total Decisions Tracked: **128**

## 2. All 36 Known Defects (`FIX-001–FIX-036`)

| Defect | Phase | Status | Evidence / Remaining |
|---|---|---|---|
| FIX-001 | See V5 | VERIFIED LOCALLY — `overview-query.test.mjs` & `live-demo-e2e.test.mjs` use in-memory PGlite | Shared persistent demo database usage in automated tests. |
| FIX-002 | See V5 | VERIFIED LOCALLY — Zero connection to `madar_v3_demo` | overview-query.test.mjs and live-demo-e2e.test.mjs relying on madar_v3_demo. |
| FIX-003 | See V5 | VERIFIED LOCALLY — Preview returns 501 instead of simulated success | Preview operations returning simulated success for unsupported commands. |
| FIX-004 | See V5 | VERIFIED LOCALLY — `submitV3SyncOperation` throws on any non-`applied` status | Missing frontend checks for rejected operation outcomes. |
| FIX-005 | See V5 | VERIFIED LOCALLY — `D001` enforced in `collectSalesPayment` (`SALES_OVERPAYMENT_FORBIDDEN`) | Payment collection exceeding outstanding invoice balances. |
| FIX-006 | See V5 | VERIFIED LOCALLY — Treasury insufficient guard enforced in server & preview | Treasury disbursement above available cash. |
| FIX-007 | See V5 | PARTIAL — BigInt quote-level parity fixed; PDF/print full parity audit remaining | Inconsistent quotation, PDF, invoice and tax totals. |
| FIX-008 | See V5 | VERIFIED LOCALLY — Quote-level commercial rounding (`D011/012`) replaced unit ceiling | Incorrect commercial rounding at unit level. |
| FIX-009 | See V5 | PARTIAL — `unified-pricing-engine.mjs` added; legacy deprecation remaining | Legacy and new pricing policy conflicts. |
| FIX-010 | See V5 | PARTIAL — Both `sheetPricing` and `unifiedPricing` persisted in `cost_snapshots` | Incompatibility between sheetPricing and pricingInput snapshots. |
| FIX-011 | See V5 | VERIFIED LOCALLY — `unifiedPricing` backend + `v5-workflows.mjs` multi-product/multi-material UI builder wired | Multi-material calculations restricted to one quotation product. |
| FIX-012 | See V5 | VERIFIED LOCALLY — Hardcoded 100-material & 50-item caps removed | Hardcoded or unexplained material limits. |
| FIX-013 | See V5 | VERIFIED IN ISOLATED BROWSER — Deposit exemption reason enforced when deposit=0 | Missing authoritative deposit exemption enforcement. |
| FIX-014 | See V5 | VERIFIED LOCALLY — `assertLowMarginApproval` enforced inside `quotation-approval-service.mjs` | Missing recorded low-margin approval. |
| FIX-015 | See V5 | VERIFIED IN ISOLATED BROWSER — `source: workshop_quote` & `work_order_id` linking fixed | Incorrect invoice and workshop-order linkage in the preview. |
| FIX-016 | See V5 | VERIFIED LOCALLY — Unique sequences & `operation_id` replay guard | Duplicate document numbers and concurrent submission risks. |
| FIX-017 | See V5 | VERIFIED LOCALLY — `deliveries.delivered_at` + `computeDeliveryDebtAging` integrated with configurable `decision_rules` (`debt_aging_days`) | Incorrect debt aging based only on due_date. |
| FIX-018 | See V5 | PARTIAL — Needs full end-to-end DB/API/UI verification | Workshop assignment requiring Administrator access. |
| FIX-019 | See V5 | PARTIAL — Needs full end-to-end DB/API/UI verification | Supervisor responsibility mixed with worker assignment. |
| FIX-020 | See V5 | PARTIAL — Needs full end-to-end DB/API/UI verification | Manufacturing receipt incorrectly triggering execution state. |
| FIX-021 | See V5 | PARTIAL — Needs full end-to-end DB/API/UI verification | Incomplete automatic material withdrawal. |
| FIX-022 | See V5 | PARTIAL — Needs full end-to-end DB/API/UI verification | Incomplete material reconciliation and shortage settlement. |
| FIX-023 | See V5 | PARTIAL — Needs full end-to-end DB/API/UI verification | Optional quality evidence bypass. |
| FIX-024 | See V5 | PARTIAL — Needs full end-to-end DB/API/UI verification | Missing independent quality-review and rework lifecycle. |
| FIX-025 | See V5 | PARTIAL — Needs full end-to-end DB/API/UI verification | Incomplete linked post-delivery return workflow. |
| FIX-026 | See V5 | PARTIAL — R17 verifies CIB cycle creation, area, machine selection, assignment and publication through synthetic UI and in-memory API/DB. Device and visual acceptance remain open. | Incomplete maintenance creation interface. |
| FIX-027 | See V5 | PARTIAL — Needs full end-to-end DB/API/UI verification | Missing separation between workshop target performance and unrelated sales. |
| FIX-028 | See V5 | VERIFIED LOCALLY — Migration `003` created; runtime DDL removed from maintenance services | Runtime schema modification inside business services. |
| FIX-029 | See V5 | VERIFIED LOCALLY — 159 `CREATE TABLE` in `db/design/*.sql` + migrations `001–004` | Inconsistent schema definition sources and table inventories. |
| FIX-030 | See V5 | VERIFIED LOCALLY — `D009` direct login + rep device superseding + revocation verified | Inconsistent role, application and session permission enforcement. |
| FIX-031 | See V5 | PARTIAL — Needs full end-to-end DB/API/UI verification | Incomplete paid-payroll correction workflows. |
| FIX-032 | See V5 | PARTIAL — Needs full end-to-end DB/API/UI verification | Incomplete recurring obligations and partial expense settlements. |
| FIX-033 | See V5 | PARTIAL — Needs full end-to-end DB/API/UI verification | Incomplete isolated offline and recovery verification. |
| FIX-034 | See V5 | BLOCKED — Native `.cdr` binary parsing unverified; manual fallback retained | Incomplete native CDR interpretation. |
| FIX-035 | See V5 | IN PROGRESS — 478 live controls discovered; full interaction sweep remaining | Remaining untested screens, actions and business effects. |
| FIX-036 | See V5 | PARTIAL — `D001`, `D004/005/021`, `D007`, `D009`, `D018`, `D037/039/043`, `D052`, `D102` reconciled | Historical assumptions conflicting with the owner's latest decisions. |

Total Defects Tracked: **36**

## 3. Mandatory Acceptance Scenarios (`SCENARIO A–H`)

| Scenario | Status | Notes |
|---|---|---|
| A — Complete Workshop Journey | PARTIAL | Core engines & quote/cancel verified; full single-script browser E2E pending |
| B — Cancellation (before & after start) | VERIFIED LOCALLY | `stage10-cancel-and-delivery.test.mjs` + `D102` unpaid refund obligation wired |
| C — Fundamental Financial Integrity | VERIFIED LOCALLY | `D001` overpayment blocked, invoice!=cash, treasury balance guard verified |
| D — Inventory Revaluation | VERIFIED LOCALLY | `persistInventoryRevaluation` writes `inventory_revaluation_history` (500 frozen / 700 revalued / +200) |
| E — Payroll | VERIFIED LOCALLY (DB + API + UI) | `calculator.mjs` + `attendance-service.mjs` + offline `.xlsx` (`jszip`) + `D006` salary corrections wired |
| F — Maintenance | PARTIAL / PHYSICAL DEVICE BLOCKED | R17 covers CIB creation, assignment, synthetic visit sync, review, report snapshot and radar. Physical GPS/camera, device transfer and visual acceptance pending. |
| G — Role Privacy | VERIFIED LOCALLY | `rbac-privacy-audit.test.mjs` + `recordMaterialShortage` + `createDefectReviewCase` redaction |
| H — UI Acceptance | IN PROGRESS | R19 records 51/763 scoped synthetic effects; RTL, breakpoints, themes and print CSS checked statically; visual browser sweep pending |

## Current local integration review

See [21-LOCAL-INTEGRATION-REVIEW.md](21-LOCAL-INTEGRATION-REVIEW.md) for the current evidence boundaries, changes and unresolved acceptance. Earlier readiness labels in this document are historical. The traceability inventory is not proof of complete acceptance.
# R4 payroll follow-up

See [26-R4-PAYROLL-ATTENDANCE-REVIEW.md](26-R4-PAYROLL-ATTENDANCE-REVIEW.md) for individual D029–D045 and D109–D116 evidence boundaries. Historical matrix statuses do not imply complete visual acceptance.

## R5 financial settlement evidence

See [27-R5-FINANCIAL-SETTLEMENTS-REVIEW.md](27-R5-FINANCIAL-SETTLEMENTS-REVIEW.md) for scoped evidence and remaining limits for D046, D047, D098–D102 and D106. Earlier statuses above are historical.
# R6 scoped evidence

See [28-R6-WORKSHOP-MATERIAL-PRODUCTION-REVIEW.md](28-R6-WORKSHOP-MATERIAL-PRODUCTION-REVIEW.md) for D074–D079, D085 and D090–D093 evidence and remaining limits. Rectangular settlement and synthetic interaction tests do not establish visual acceptance or irregular geometry completion.
# R7 saved cutting evidence

See [29-R7-SAVED-CUT-PLAN-REVIEW.md](29-R7-SAVED-CUT-PLAN-REVIEW.md) for the original D075/D077 implementation.

## R8 scoped evidence

See [30-R8-OFFCUT-SOURCE-REVIEW.md](30-R8-OFFCUT-SOURCE-REVIEW.md) for D075–D077. Reviewed irregular residual reuse and rectangular offcut sources are now covered by focused offline tests. General nonrectangular part nesting, physical verification and browser visual acceptance remain unverified. Historical row statuses above are not full acceptance.

## R9 scoped evidence

See [31-R9-CLIENT-QUOTE-REVIEW.md](31-R9-CLIENT-QUOTE-REVIEW.md) for D063–D073 evidence and remaining limits. The quote-version approval interaction was exercised in a synthetic DOM with in-process dispatch. Other new controls and visual acceptance remain partially unverified.
