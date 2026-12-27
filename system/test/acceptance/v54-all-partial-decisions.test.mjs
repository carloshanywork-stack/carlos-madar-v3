import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertFullQuantityDelivery,
  assertQuotationClientChangeAllowed,
  assertUrgentChangeAuthorized,
  checkBudgetOverrun,
  cloneQuotationDraft,
  computeMidMonthProrataSalary,
  computeTreasuryCountVariance,
  deduplicateDecisionAlerts,
  evaluateDeliveryDeadlineAlert,
  evaluateDepartureSettlement,
  planPaymentReallocation,
  proposeCustomerHoldReschedule,
  rankWorkshopOrders,
  reconcileMonthlyProfitWithoutDoubleCount,
  settleReturnAgainstDebt,
  snoozeAlertKeepingIssueOpen
} from '../../src/core/v54-policy-enforcement.mjs';

const systemRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

test('V5.4 D014/D015/D016/D025/D059/D087/D088/D089/D092 workshop scheduling, delivery & hold rules', () => {
  // D014/D092: partial delivery forbidden unless approved adjusted quantity
  assert.throws(() => assertFullQuantityDelivery({ orderedQuantity: 10, deliveredQuantity: 7 }), (e) => e.code === 'PARTIAL_DELIVERY_FORBIDDEN');
  assert.equal(assertFullQuantityDelivery({ orderedQuantity: 10, deliveredQuantity: 7, approvedAdjustedQuantity: 7 }).allowed, true);
  assert.equal(assertFullQuantityDelivery({ orderedQuantity: 10, deliveredQuantity: 12 }).excessQuantity, 2);

  // D025: urgent orders first, then earliest deadline
  const ranked = rankWorkshopOrders([
    { id: 'normal-late', isUrgent: false, deliveryDeadline: '2026-12-20' },
    { id: 'normal-early', isUrgent: false, deliveryDeadline: '2026-12-10' },
    { id: 'urgent-late', isUrgent: true, deliveryDeadline: '2026-12-18' }
  ]);
  assert.deepEqual(ranked.map((o) => o.id), ['urgent-late', 'normal-early', 'normal-late']);

  // D016/D089: configurable pre-delivery reminder (default 1 day) & overdue until delivered
  assert.equal(evaluateDeliveryDeadlineAlert({ deliveryDeadline: '2026-12-10', todayDate: '2026-12-09', status: 'in_progress' }).alert, 'due_soon');
  assert.equal(evaluateDeliveryDeadlineAlert({ deliveryDeadline: '2026-12-10', todayDate: '2026-12-12', status: 'in_progress' }).alert, 'overdue');
  assert.equal(evaluateDeliveryDeadlineAlert({ deliveryDeadline: '2026-12-10', todayDate: '2026-12-12', status: 'delivered' }).alert, 'none');

  // D059: urgent flag only admin or operations
  assert.equal(assertUrgentChangeAuthorized({ userId: 'u1', role: 'operations' }, true).isUrgent, true);
  assert.throws(() => assertUrgentChangeAuthorized({ userId: 'u2', role: 'rep' }, true), (e) => e.status === 403);

  // D087/D088: hold proposes new deadline without auto-applying
  const hold = proposeCustomerHoldReschedule({ originalDeadline: '2026-12-10', holdDays: 5, reason: 'تأخر رد العميل' });
  assert.equal(hold.proposedDeadline, '2026-12-15');
  assert.equal(hold.autoApplied, false);
  assert.equal(hold.requiresAdminApproval, true);
});

test('V5.4 D023/D053/D098/D099/D101/D105/D106 financial rules & negative owner-funding check', async () => {
  // D023: verify NO owner personal funding route exists in server.mjs
  const srv = await readFile(resolve(systemRoot, 'apps/api/server.mjs'), 'utf8');
  assert.equal(/owner-funding|personal-funding|owner\.deposit/i.test(srv), false, 'D023 prohibits owner personal funding flow');

  // D053: monthly profit does NOT double-count allocated overhead + actual fixed expenses
  const profit = reconcileMonthlyProfitWithoutDoubleCount({
    workshopRevenuePiasters: 1_500_000,
    directOrderCostPiasters: 600_000,
    allocatedOverheadOnOrdersPiasters: 300_000,
    actualMonthlyFixedExpensesPiasters: 500_000,
    shippingContributionPiasters: 10_000
  });
  assert.equal(profit.orderEvaluationProfitPiasters, '610000');
  assert.equal(profit.companyMonthlyProfitPiasters, '410000');

  // D098/D099: reallocation requires admin & reason & no overpayment
  assert.throws(() => planPaymentReallocation({ role: 'operations' }, { amountPiasters: 100, targetRemainingPiasters: 200, reason: 'خطأ' }), (e) => e.status === 403);
  assert.throws(() => planPaymentReallocation({ role: 'admin' }, { amountPiasters: 300, targetRemainingPiasters: 200, reason: 'خطأ' }), (e) => e.code === 'SALES_OVERPAYMENT_FORBIDDEN');
  assert.equal(planPaymentReallocation({ role: 'admin' }, { paymentId: 'p1', fromInvoiceId: 'i1', toInvoiceId: 'i2', amountPiasters: 150, targetRemainingPiasters: 200, reason: 'تخصيص صحيح' }).preservesHistory, true);

  // D101: return settles unpaid balance before refunding excess paid cash
  const ret1 = settleReturnAgainstDebt({ returnAmountPiasters: 400_000, invoiceTotalPiasters: 1_000_000, paidSoFarPiasters: 700_000 });
  assert.equal(ret1.debtOffsetPiasters, '300000');
  assert.equal(ret1.cashRefundDuePiasters, '100000');
  assert.equal(ret1.remainingDebtAfterReturnPiasters, '0');

  // D105: budget overrun warns and allows admin override
  assert.equal(checkBudgetOverrun({ budgetPiasters: 1000, spentPiasters: 900, proposedPiasters: 200 }).requiresAdminApproval, true);
  assert.equal(checkBudgetOverrun({ budgetPiasters: 1000, spentPiasters: 900, proposedPiasters: 200, adminApproved: true }).allowed, true);

  // D106: treasury cash-count variance
  assert.equal(computeTreasuryCountVariance({ bookBalancePiasters: 50000, countedCashPiasters: 48000 }).variancePiasters, '-2000');
  assert.equal(computeTreasuryCountVariance({ bookBalancePiasters: 50000, countedCashPiasters: 48000 }).requiresAdjustmentReview, true);
});

test('V5.4 D065/D066/D067/D109/D110/D124/D125 payroll, quotation & alert deduplication rules', () => {
  // D109: mid-month pro-rata
  assert.equal(computeMidMonthProrataSalary({ monthlySalaryPiasters: 900_000, workedDays: 15 }).proratedSalaryPiasters, '450000');

  // D110: departure blocked while advance unpaid
  assert.throws(() => evaluateDepartureSettlement({ earnedSalaryPiasters: 500_000, unpaidAdvancePiasters: 200_000 }), (e) => e.code === 'PAYROLL_DEPARTURE_BLOCKED_BY_ADVANCE');
  assert.equal(evaluateDepartureSettlement({ earnedSalaryPiasters: 500_000, unpaidAdvancePiasters: 200_000, recoveryMethod: 'deduct_from_final' }).netSettlementPiasters, '300000');

  // D124/D125: snooze keeps issue open & duplicate alerts merge into one decision
  const snoozed = snoozeAlertKeepingIssueOpen({ id: 'a1', title: 'تأخر' }, { snoozeUntil: '2026-12-30', reason: 'انتظار العميل' });
  assert.equal(snoozed.issueResolved, false);
  const merged = deduplicateDecisionAlerts([{ id: '1', issueKey: 'inv-1', value: 100 }, { id: '2', issueKey: 'inv-1', value: 150 }, { id: '3', issueKey: 'inv-2', value: 50 }]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].mergedCount, 2);
  assert.equal(merged[0].value, 150);

  // D065/D066/D067: quotation revision & cloning
  assert.equal(assertQuotationClientChangeAllowed('draft'), true);
  assert.throws(() => assertQuotationClientChangeAllowed('presented'), (e) => e.code === 'QUOTE_REVISION_REQUIRED');
  assert.equal(cloneQuotationDraft({ id: 'q1', items: [{ description: 'x' }] }, { priceMode: 'old' }).usesHistoricalPrices, true);
  assert.equal(cloneQuotationDraft({ id: 'q1', items: [{ description: 'x' }] }, { priceMode: 'current' }).usesHistoricalPrices, false);
});
