import { DomainError } from './api-errors.mjs';

function toBig(v, field) {
  if (typeof v === 'bigint') return v;
  if (Number.isSafeInteger(v)) return BigInt(v);
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return BigInt(v.trim());
  throw new DomainError('POLICY_VALUE_INVALID', 400, `قيمة غير صالحة للحقل ${field}.`);
}

/** D014 / D092: Full-quantity delivery gate (blocks partial delivery unless approved change order adjusted quantity). */
export function assertFullQuantityDelivery({ orderedQuantity, deliveredQuantity, approvedAdjustedQuantity = null }) {
  const required = Number(approvedAdjustedQuantity ?? orderedQuantity);
  const delivered = Number(deliveredQuantity);
  if (!Number.isFinite(required) || required <= 0 || !Number.isFinite(delivered) || delivered < 0) {
    throw new DomainError('WORKSHOP_DELIVERY_INVALID', 400, 'الكميات المطلوبة والمسلّمة غير صالحة.');
  }
  if (delivered < required) {
    throw new DomainError('PARTIAL_DELIVERY_FORBIDDEN', 409, 'لا يُسمح بالتسليم الجزئي قبل اكتمال الكمية أو اعتماد أمر تغيير.');
  }
  return Object.freeze({ allowed: true, requiredQuantity: required, deliveredQuantity: delivered, excessQuantity: Math.max(0, delivered - required) });
}

/** D015 / D016 / D025 / D089: Rank urgent orders first, then earliest delivery deadline; configurable pre-due alert (default 1 day). */
export function rankWorkshopOrders(orders = []) {
  return [...orders].sort((a, b) => {
    const urgDiff = (b.isUrgent ? 1 : 0) - (a.isUrgent ? 1 : 0);
    if (urgDiff !== 0) return urgDiff;
    const da = a.deliveryDeadline || '9999-12-31';
    const db = b.deliveryDeadline || '9999-12-31';
    return da.localeCompare(db);
  });
}

export function evaluateDeliveryDeadlineAlert({ deliveryDeadline, todayDate, status, leadDays = 1 }) {
  if (!deliveryDeadline || status === 'delivered' || status === 'cancelled') {
    return Object.freeze({ alert: 'none', daysRemaining: null });
  }
  const dMs = Date.parse(`${deliveryDeadline}T00:00:00Z`);
  const tMs = Date.parse(`${todayDate}T00:00:00Z`);
  const daysRemaining = Math.round((dMs - tMs) / 86400000);
  if (daysRemaining < 0) return Object.freeze({ alert: 'overdue', daysRemaining });
  if (daysRemaining <= Math.max(0, Number(leadDays) || 1)) return Object.freeze({ alert: 'due_soon', daysRemaining });
  return Object.freeze({ alert: 'on_track', daysRemaining });
}

/** D059: Only admin or operations can mark an order urgent, with actor/timestamp audit. */
export function assertUrgentChangeAuthorized(actor, isUrgent) {
  if (!actor || !['admin', 'operations'].includes(actor.role)) {
    throw new DomainError('FORBIDDEN', 403, 'تعديل أولوية الطلب متاح للمالك أو مسؤول الورشة فقط.');
  }
  return Object.freeze({ isUrgent: Boolean(isUrgent), changedBy: actor.userId, changedAt: new Date().toISOString() });
}

/** D087 / D088: Customer-caused hold proposes a new deadline requiring explicit admin approval. */
export function proposeCustomerHoldReschedule({ originalDeadline, holdDays, reason }) {
  if (!reason || String(reason).trim().length < 3) {
    throw new DomainError('HOLD_REASON_REQUIRED', 400, 'سبب توقف الطلب مطلوب.');
  }
  const days = Math.max(0, Math.trunc(Number(holdDays) || 0));
  const d = new Date(`${originalDeadline}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return Object.freeze({
    originalDeadline,
    proposedDeadline: d.toISOString().slice(0, 10),
    holdDays: days,
    reason: String(reason).trim(),
    autoApplied: false,
    requiresAdminApproval: true
  });
}

/** D053: Monthly profit reconciliation without double-counting allocated workshop overhead. */
export function reconcileMonthlyProfitWithoutDoubleCount({
  workshopRevenuePiasters,
  directOrderCostPiasters,
  allocatedOverheadOnOrdersPiasters,
  actualMonthlyFixedExpensesPiasters,
  shippingContributionPiasters = 0
}) {
  const rev = toBig(workshopRevenuePiasters, 'workshopRevenuePiasters');
  const direct = toBig(directOrderCostPiasters, 'directOrderCostPiasters');
  const allocOv = toBig(allocatedOverheadOnOrdersPiasters, 'allocatedOverheadOnOrdersPiasters');
  const fixedActual = toBig(actualMonthlyFixedExpensesPiasters, 'actualMonthlyFixedExpensesPiasters');
  const shipContrib = toBig(shippingContributionPiasters, 'shippingContributionPiasters');
  // Order evaluation profit subtracts allocated overhead for pricing checks.
  const orderEvaluationProfit = rev - direct - allocOv + shipContrib;
  // Company monthly profit subtracts ACTUAL fixed expenses ONCE (never allocOv + fixedActual!).
  const companyMonthlyProfit = rev - direct - fixedActual + shipContrib;
  return Object.freeze({
    orderEvaluationProfitPiasters: orderEvaluationProfit.toString(),
    companyMonthlyProfitPiasters: companyMonthlyProfit.toString(),
    overheadDoubleCountPreventedPiasters: allocOv.toString()
  });
}

/** D098 / D099: Reversal receipt & allocation reassignment guard. */
export function planPaymentReallocation(actor, { paymentId, fromInvoiceId, toInvoiceId, amountPiasters, targetRemainingPiasters, reason }) {
  if (!actor || actor.role !== 'admin') throw new DomainError('FORBIDDEN', 403, 'إعادة تخصيص التحصيل متاحة للمالك فقط.');
  if (!reason || String(reason).trim().length < 3) throw new DomainError('REASON_REQUIRED', 400, 'سبب إعادة التخصيص مطلوب.');
  const amt = toBig(amountPiasters, 'amountPiasters');
  const rem = toBig(targetRemainingPiasters, 'targetRemainingPiasters');
  if (amt <= 0n || amt > rem) throw new DomainError('SALES_OVERPAYMENT_FORBIDDEN', 409, 'المبلغ يتجاوز الرصيد المتبقي على الفاتورة المستهدفة.');
  return Object.freeze({ paymentId, reversedFromInvoiceId: fromInvoiceId, reallocatedToInvoiceId: toInvoiceId, amountPiasters: amt.toString(), reason: String(reason).trim(), preservesHistory: true });
}

/** D101: Settle customer return against unpaid balance first; refund only excess paid cash. */
export function settleReturnAgainstDebt({ returnAmountPiasters, invoiceTotalPiasters, paidSoFarPiasters }) {
  const ret = toBig(returnAmountPiasters, 'returnAmountPiasters');
  const tot = toBig(invoiceTotalPiasters, 'invoiceTotalPiasters');
  const paid = toBig(paidSoFarPiasters, 'paidSoFarPiasters');
  const unpaid = tot > paid ? tot - paid : 0n;
  const debtOffset = ret <= unpaid ? ret : unpaid;
  const cashRefundDue = ret > debtOffset ? ret - debtOffset : 0n;
  return Object.freeze({
    returnAmountPiasters: ret.toString(),
    debtOffsetPiasters: debtOffset.toString(),
    cashRefundDuePiasters: cashRefundDue.toString(),
    remainingDebtAfterReturnPiasters: (unpaid - debtOffset).toString()
  });
}

/** D105: Budget overrun warning allowing explicit admin override without silent blocking. */
export function checkBudgetOverrun({ budgetPiasters, spentPiasters, proposedPiasters, adminApproved = false }) {
  const budget = toBig(budgetPiasters, 'budgetPiasters');
  const projected = toBig(spentPiasters, 'spentPiasters') + toBig(proposedPiasters, 'proposedPiasters');
  const overrun = projected > budget ? projected - budget : 0n;
  if (overrun > 0n && !adminApproved) {
    return Object.freeze({ allowed: false, warning: true, overrunPiasters: overrun.toString(), requiresAdminApproval: true });
  }
  return Object.freeze({ allowed: true, warning: overrun > 0n, overrunPiasters: overrun.toString(), requiresAdminApproval: false });
}

/** D106: Treasury cash-count variance requires documented reconciliation entry. */
export function computeTreasuryCountVariance({ bookBalancePiasters, countedCashPiasters }) {
  const book = toBig(bookBalancePiasters, 'bookBalancePiasters');
  const counted = toBig(countedCashPiasters, 'countedCashPiasters');
  const delta = counted - book;
  return Object.freeze({
    bookBalancePiasters: book.toString(),
    countedCashPiasters: counted.toString(),
    variancePiasters: delta.toString(),
    requiresAdjustmentReview: delta !== 0n
  });
}

/** D109: Mid-month start pro-rata salary using approved 30-day divisor cap. */
export function computeMidMonthProrataSalary({ monthlySalaryPiasters, workedDays, divisorDays = 30 }) {
  const sal = toBig(monthlySalaryPiasters, 'monthlySalaryPiasters');
  const div = toBig(divisorDays, 'divisorDays');
  const days = BigInt(Math.max(0, Math.min(Number(div), Math.trunc(Number(workedDays) || 0))));
  const prorated = (sal * days + div / 2n) / div;
  return Object.freeze({ monthlySalaryPiasters: sal.toString(), workedDays: Number(days), proratedSalaryPiasters: prorated.toString() });
}

/** D110 / D111: Departure settlement blocked while advance unpaid; new advance shows total obligations. */
export function evaluateDepartureSettlement({ earnedSalaryPiasters, unpaidAdvancePiasters, recoveryMethod = null }) {
  const earned = toBig(earnedSalaryPiasters, 'earnedSalaryPiasters');
  const adv = toBig(unpaidAdvancePiasters, 'unpaidAdvancePiasters');
  if (adv > 0n && !recoveryMethod) {
    throw new DomainError('PAYROLL_DEPARTURE_BLOCKED_BY_ADVANCE', 409, 'توجد سلفة غير مسددة؛ حدد طريقة الاسترداد قبل إنهاء التسوية.');
  }
  const net = earned - adv;
  return Object.freeze({ netSettlementPiasters: net.toString(), recoveryMethod, requiresCashReturn: net < 0n });
}

/** D124 / D125: Alert snooze keeps underlying issue open; duplicate alerts collapse into one decision. */
export function snoozeAlertKeepingIssueOpen(alert, { snoozeUntil, reason }) {
  if (!reason || String(reason).trim().length < 2) {
    throw new DomainError('SNOOZE_REASON_REQUIRED', 400, 'سبب تأجيل التذكير مطلوب.');
  }
  return Object.freeze({ ...alert, reminderSnoozedUntil: snoozeUntil, snoozeReason: String(reason).trim(), issueResolved: false, state: 'open' });
}

export function deduplicateDecisionAlerts(alerts = []) {
  const map = new Map();
  for (const a of alerts) {
    const key = a.issueKey || a.id;
    if (!map.has(key)) {
      map.set(key, { ...a, mergedCount: 1 });
    } else {
      const existing = map.get(key);
      map.set(key, { ...existing, mergedCount: existing.mergedCount + 1, value: a.value ?? existing.value });
    }
  }
  return Object.freeze([...map.values()]);
}

/** D065 / D066 / D067: Quotation client edit, duplication, and revision policy guards. */
export function assertQuotationClientChangeAllowed(quoteStatus) {
  if (quoteStatus !== 'draft') {
    throw new DomainError('QUOTE_REVISION_REQUIRED', 409, 'لا يمكن تعديل عميل عرض مرسل أو معتمد؛ أصدر نسخة جديدة.');
  }
  return true;
}

export function cloneQuotationDraft(sourceQuote, { priceMode = 'current' } = {}) {
  if (!['old', 'current'].includes(priceMode)) {
    throw new DomainError('QUOTE_PRICE_MODE_INVALID', 400, 'اختر الأسعار القديمة أو الحالية عند نسخ العرض.');
  }
  return Object.freeze({
    sourceQuotationId: sourceQuote.id,
    status: 'draft',
    priceMode,
    usesHistoricalPrices: priceMode === 'old',
    items: (sourceQuote.items || []).map((it) => ({ ...it }))
  });
}

/** D010 / D026 / D054: Estimated vs actual profit with variance & final-cost reopen gate. */
export function evaluateOrderProfitLifecycle({ estimatedProfitPiasters, actualRevenuePiasters, actualCostPiasters, costFinalized = false, reopenReason = null }) {
  const est = toBig(estimatedProfitPiasters, 'estimatedProfitPiasters');
  const actProfit = toBig(actualRevenuePiasters, 'actualRevenuePiasters') - toBig(actualCostPiasters, 'actualCostPiasters');
  if (costFinalized && reopenReason !== null && String(reopenReason).trim().length < 3) {
    throw new DomainError('COST_REOPEN_REASON_REQUIRED', 400, 'إعادة فتح تسوية التكلفة النهائية تتطلب سببًا موثقًا.');
  }
  return Object.freeze({
    estimatedProfitPiasters: est.toString(),
    actualProfitPiasters: actProfit.toString(),
    variancePiasters: (actProfit - est).toString(),
    profitState: costFinalized && !reopenReason ? 'final' : 'provisional',
    reopened: Boolean(costFinalized && reopenReason)
  });
}

/** D038 / D111: Advance installment plan & overlapping advance total obligations check. */
export function buildAdvanceRecoverySchedule({ amountPiasters, months = 1, existingUnpaidPiasters = 0 }) {
  const amt = toBig(amountPiasters, 'amountPiasters');
  const existing = toBig(existingUnpaidPiasters, 'existingUnpaidPiasters');
  const n = Math.max(1, Math.trunc(Number(months) || 1));
  if (amt <= 0n) throw new DomainError('ADVANCE_INVALID', 400, 'قيمة السلفة يجب أن تكون موجبة.');
  const base = amt / BigInt(n);
  const rem = amt % BigInt(n);
  const installments = Array.from({ length: n }, (_, i) => (base + (BigInt(i) < rem ? 1n : 0n)).toString());
  return Object.freeze({
    installments,
    totalNewAdvancePiasters: amt.toString(),
    totalObligationsPiasters: (amt + existing).toString(),
    hasOverlappingAdvance: existing > 0n
  });
}

/** D047 / D048 / D078 / D083: Offcut defect quarantine, stock count variance & compatible unit conversion. */
export function quarantineDefectiveMaterial({ materialId, quantity, reason, actor }) {
  if (!actor || !['admin', 'operations'].includes(actor.role)) throw new DomainError('FORBIDDEN', 403, 'غير مصرح بعزل خامة معيبة.');
  if (!reason || String(reason).trim().length < 3) throw new DomainError('DEFECT_REASON_REQUIRED', 400, 'سبب عزل الخامة المعيبة مطلوب.');
  return Object.freeze({ materialId, quantity, state: 'quarantined_pending_review', autoChargedToCustomer: false, reason: String(reason).trim() });
}

export function convertCompatibleUnits({ quantity, fromUnit, toUnit }) {
  const TABLE = { 'mm->m': 0.001, 'm->mm': 1000, 'cm->m': 0.01, 'm->cm': 100, 'g->kg': 0.001, 'kg->g': 1000 };
  if (fromUnit === toUnit) return Object.freeze({ quantity: Number(quantity), unit: toUnit, factor: 1 });
  const key = `${fromUnit}->${toUnit}`;
  if (!(key in TABLE)) throw new DomainError('UNIT_CONVERSION_UNDEFINED', 400, `لا يوجد معامل تحويل معرّف بين ${fromUnit} و${toUnit}.`);
  return Object.freeze({ quantity: Number(quantity) * TABLE[key], unit: toUnit, factor: TABLE[key] });
}

/** D068 / D069: Quote rejection preserves record; client required before presenting/converting. */
export function rejectQuotationKeepingHistory(quote, reason) {
  if (!reason || String(reason).trim().length < 3) throw new DomainError('QUOTE_REJECT_REASON_REQUIRED', 400, 'سبب رفض العرض مطلوب.');
  return Object.freeze({ ...quote, status: 'rejected', rejectionReason: String(reason).trim(), deleted: false });
}

export function assertQuotationClientBeforePresent(quote) {
  if (!quote?.clientId) throw new DomainError('QUOTE_CLIENT_REQUIRED', 409, 'لا يمكن تقديم أو تحويل عرض سعر بدون تحديد العميل أولًا.');
  return true;
}

/** D103 / D104: Expense reassignment delta & recurring future-only schedule update. */
export function reassignExpenseBetweenOrders({ fromOrderId, toOrderId, amountPiasters, reason }) {
  const amt = toBig(amountPiasters, 'amountPiasters');
  if (!reason || String(reason).trim().length < 3) throw new DomainError('REASON_REQUIRED', 400, 'سبب نقل المصروف مطلوب.');
  return Object.freeze({ fromOrderId, toOrderId, fromOrderProfitDeltaPiasters: amt.toString(), toOrderProfitDeltaPiasters: (-amt).toString(), reason: String(reason).trim() });
}

export function updateRecurringExpenseFutureOnly(schedule, { newAmountPiasters, effectiveDate }) {
  const amt = toBig(newAmountPiasters, 'newAmountPiasters');
  return Object.freeze({
    historicalInvoicesModified: false,
    effectiveDate,
    futureAmountPiasters: amt.toString(),
    previousAmountPiasters: String(schedule.amountPiasters)
  });
}

/** D112 / D115 / D116: Hourly permission, independent bonus, and duplicate payroll payout guard. */
export function recordHourlyPermission({ minutes, paid, approvedBy }) {
  if (!approvedBy) throw new DomainError('APPROVAL_REQUIRED', 403, 'الإذن يتطلب اعتماد المالك.');
  return Object.freeze({ minutes: Math.max(0, Math.trunc(Number(minutes) || 0)), paid: Boolean(paid), deductsPay: !paid });
}

export function assertNoDuplicatePayrollPayout(existingPaidRunKeys, { payrollRunId, employeeId }) {
  const key = `${payrollRunId}:${employeeId}`;
  if (existingPaidRunKeys.has(key)) throw new DomainError('PAYROLL_DUPLICATE_PAYMENT', 409, 'تم صرف راتب هذا الموظف لهذه المسيرة بالفعل.');
  return key;
}
