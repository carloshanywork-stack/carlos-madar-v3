// Manually reviewed assertion scopes. A passing case proves only the effect
// described here. It does not certify the entire decision or a real browser.
export const files = {
  tax: 'acceptance/v5-policy-acceptance', sheet: 'acceptance/r21-pricing-document-parity',
  rounding: 'acceptance/v5-policy-acceptance', inventory: 'finance/inventory-custody-service',
  period: 'acceptance/phase13-sync-and-recovery', accounts: 'acceptance/r20-pricing-guards',
  session: 'auth/sessions', work: 'acceptance/v54-workshop-integration',
  schedule: 'acceptance/v54-scheduling-hold-integration', aging: 'acceptance/v53-full-integration',
  margin: 'acceptance/r20-pricing-guards', flow: 'api/slice-03-zero-price-and-lifecycle', count: 'acceptance/r21-stock-count',
  rules: 'acceptance/v54-all-partial-decisions', settlement: 'finance/financial-settlements',
  policy: 'acceptance/v54-remaining-33-decisions', pack: 'workshop/packaging-calculator',
  quote: 'workshop/quote-pricing-service', draft: 'acceptance/r19-draft-queue-recovery',
  units: 'finance/unit-conversion', report: 'finance/finance-report-service',
  access: 'auth/admin-access', columns: 'acceptance/v53-batch2-features',
  search: 'acceptance/v53-review-fixes', visual: 'web/r19-visual-contract',
  ui: 'web/quotation-pricing-interaction', center: 'dashboard/command-center'
};

// Decision | test alias | unique title fragment | observed assertion scope
export const scopes = `
D002|sheet|legacy sheet quote retains|Frozen legacy tax and shipping match the invoice and HTML totals.
D003|rounding|commercial rounding boundaries|Commercial rounding boundaries and unchanged exact multiples.
D004|inventory|latest purchase revalues|Remaining stock is revalued and prior issues and reference price are preserved.
D005|inventory|latest purchase revalues|Offcut value changes while prior issued costs remain frozen.
D007|period|D007 continuous open|Missing periods open and closed periods reopen with audit.
D008|accounts|account mapping requires|Inactive or incompatible mappings require review before posting.
D009|session|auto-registers a new device|New device login registers directly and records audit.
D010|work|Final cost approval requires|Final cost approval preserves history and detects subsequent changes.
D011|rounding|exact multi-product discount|Rounding adjustment is applied to the quote total before tax.
D012|rounding|commercial rounding boundaries|Tier boundary and exact-multiple rounding assertions.
D013|work|change-order chain rejects|Linked changes require both approvals and reject invalid quantity or duplicate decisions.
D015|schedule|manual deadlines|Manual promised dates are read by admin and worker views.
D016|schedule|manual deadlines|Lead time and overdue status appear in command-center data.
D017|flow|R12 workshop changes|Partial defect review links repair cost to the original order.
D018|aging|D018 reminders|Undelivered orders are excluded and repeated reminders are idempotent.
D019|rounding|exact multi-product discount|Line discount precedes quote discount, rounding and tax.
D020|rounding|exact multi-product discount|Fixed quote discount and percentage line discount are exercised.
D021|inventory|latest purchase revalues|Previous issue retains its cost after a new purchase.
D022|inventory|cash custody accounts remain independent|Rejected and repeated advances leave cash unchanged.
D023|rules|negative owner-funding check|Server source check finds no owner-funding route.
D024|flow|Offline workshop journey|Approval creates the order and deposit with retry protection.
D025|schedule|manual deadlines|Urgency precedes nearest delivery date in the tested lists.
D027|rounding|exact multi-product discount|Shipping remains outside product discounts and KPI.
D028|flow|R12 workshop changes|Partial complaint links affected quantity, photo and repair or refund.
D048|count|stock count requires reason|Stale counts and missing reasons reject; approved variance posts once with audit.
D049|work|Policy activation reprices|Draft prices change with history while presented quotes stay frozen.
D050|margin|exact margin threshold|A margin just below 25 percent requires approval even at display boundaries.
D051|rounding|exact multi-product discount|Piaster allocation of discount and rounding reconciles to product totals.
D052|rounding|exact multi-product discount|Workshop KPI excludes tax and shipping after allocation.
D053|rules|financial rules & negative|Monthly profit subtracts fixed expenses once after reversing allocated overhead.
D054|work|Final cost approval requires|A later cost change is detected while the approved snapshot remains.
D055|period|D007 continuous open|Reopening a closed month produces an audit entry.
D056|none||Archive behavior needs separate client, employee and material lifecycle evidence.
D057|accounts|account mapping requires|Missing or incompatible mappings block posting and an approved retry posts once.
D058|pack|packaging estimator separates|Configured roll usage and manual packaging overrides are calculated.
D059|schedule|manual deadlines|Urgency changes are checked for authorized roles and audited.
D060|policy|material quarantine & unit conversion|Source scan finds no automatic customer messaging sender.
D061|draft|D120 real draft save|Owner-scoped draft save and replay retain one effect after a lost reply.
D080|ui|quote calculation sends|Service-only product is included in quote calculation requests.
D081|ui|supplier charges and a reasoned|Supplier charge is sent independently of cost and manual override.
D082|quote|R20 legacy quote overrides|Manual price override requires a reason and low-margin approval.
D083|units|Inventory conversion is exact|Compatible conversions preserve precision and incompatible units reject.
D084|pack|packaging estimator rejects|Missing dimensions and override reasons are rejected.
D086|work|D086: reassignment|Reassignment pauses the running session and validates current worker.
D087|schedule|customer-caused hold|Hold records its reason and duration.
D088|schedule|customer-caused hold|Proposed deadline remains unchanged until admin approval.
D089|schedule|manual deadlines|Overdue orders remain visible until delivery.
D094|flow|R12 workshop changes|Approved change retains the original scope and linked financial effect.
D095|flow|R12 workshop changes|Pre-production cancellation retains purchased stock and refunds once.
D096|flow|R13 shipment receipt|Carrier expense, receipt and payable are reconciled independently.
D097|flow|R13 shipment receipt|Approved compensation affects original profit once with reversal protection.
D103|work|Reassigning a service expense|Moving an expense changes order costs without another cash movement.
D104|work|Recurring obligations preserve|Future rate changes leave existing obligations unchanged.
D105|rules|financial rules & negative|Budget overrun requires approval and is allowed after review.
D108|work|Financial report snapshots remain|Historical report snapshot survives later cash movements.
D117|access|revokes disabled sessions|Disabling an account revokes its sessions.
D118|session|session authentication binds|Session resolution checks server-side role and permissions.
D121|none||Unavailable dashboard source presentation requires a dedicated failure-path interaction test.
D122|columns|D122 applyTableColumnPreferences|Column visibility is applied by CSS class in a synthetic DOM.
D123|search|rep global search strictly|Two representatives see only their assigned machines in search.
D124|rules|payroll, quotation & alert|Snoozing leaves the issue unresolved.
D125|rules|payroll, quotation & alert|Duplicate issue keys merge into one decision with the latest value.
D126|visual|theme toggle handler|CSS contract covers RTL, breakpoints and A4 print without visual rendering.
D127|visual|role-dependent workflow|Synthetic template hides inapplicable actions for tested roles.
D128|none||Handoff files exist; independent takeover and full acceptance remain open.
`.trim().split('\n').map(line => {
  const [id, alias, fragment, effect] = line.split('|');
  return { id, file: files[alias] ? `test/${files[alias]}.test.mjs` : null, fragment, effect };
});
