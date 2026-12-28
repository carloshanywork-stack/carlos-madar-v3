import { DomainError } from '../core/api-errors.mjs';

function assertNonNegativeInteger(value, field, { positive = false, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (!Number.isSafeInteger(value) || value < (positive ? 1 : 0) || value > max) {
    throw new DomainError('PAYROLL_INPUT_INVALID', 400, 'فيه قيمة في حساب الأجر محتاجة مراجعة.', { fieldNames: [field] });
  }
}

function roundRatio(numerator, denominator) {
  const result = (BigInt(numerator) + BigInt(Math.floor(denominator / 2))) / BigInt(denominator);
  const asNumber = Number(result);
  if (!Number.isSafeInteger(asNumber)) throw new DomainError('PAYROLL_AMOUNT_OVERFLOW', 422, 'قيمة الأجر أكبر من النطاق الآمن للمراجعة.');
  return asNumber;
}

function review(reviewCode, details = {}) {
  return Object.freeze({ status: 'needs_review', reviewCode, ...details });
}

export function calculateEntitlementHalfDays({ startDay, endDay = 30, manualEntitlementHalfDays } = {}) {
  if (!Number.isSafeInteger(startDay) || startDay < 1 || startDay > 31
      || !Number.isSafeInteger(endDay) || endDay < 1 || endDay > 31) {
    throw new DomainError('PAYROLL_INPUT_INVALID', 400, 'أيام بداية أو نهاية العمل محتاجة مراجعة.', { fieldNames: ['startDay', 'endDay'] });
  }
  if (startDay === 31) {
    if (!Number.isSafeInteger(manualEntitlementHalfDays) || manualEntitlementHalfDays < 0 || manualEntitlementHalfDays > 60) {
      return review('DAY_31_REQUIRES_MANUAL_ENTITLEMENT');
    }
    return Object.freeze({ status: 'ready', entitlementHalfDays: manualEntitlementHalfDays, source: 'manual_day_31' });
  }
  if (endDay < startDay) {
    throw new DomainError('PAYROLL_DATE_RANGE_INVALID', 400, 'يوم الانتهاء قبل بداية العمل في نفس الدورة.', { fieldNames: ['startDay', 'endDay'] });
  }
  const finalPayrollDay = Math.min(endDay, 30);
  const days = Math.max(0, finalPayrollDay - startDay + 1);
  return Object.freeze({ status: 'ready', entitlementHalfDays: days * 2, source: '30_day_proration' });
}

export function calculatePayroll(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new DomainError('PAYROLL_INPUT_INVALID', 400, 'بيانات حساب الأجر مش كاملة.');
  }
  assertNonNegativeInteger(input.monthlySalaryPiasters, 'monthlySalaryPiasters', { positive: true });
  assertNonNegativeInteger(input.salaryVersion, 'salaryVersion', { positive: true });
  assertNonNegativeInteger(input.startDay, 'startDay', { positive: true, max: 31 });
  assertNonNegativeInteger(input.overtimeHours, 'overtimeHours', { max: 1000 });
  assertNonNegativeInteger(input.bonusPiasters, 'bonusPiasters');
  assertNonNegativeInteger(input.cashDeductionsPiasters, 'cashDeductionsPiasters');
  assertNonNegativeInteger(input.advanceBalancePiasters, 'advanceBalancePiasters');

  let entitlementHalfDays = input.entitlementHalfDays;
  if (input.startDay === 31) {
    if (!Number.isSafeInteger(input.manualEntitlementHalfDays) || input.manualEntitlementHalfDays < 0 || input.manualEntitlementHalfDays > 60) {
      return review('DAY_31_REQUIRES_MANUAL_ENTITLEMENT', { salaryVersion: input.salaryVersion });
    }
    entitlementHalfDays = input.manualEntitlementHalfDays;
  }
  assertNonNegativeInteger(entitlementHalfDays, 'entitlementHalfDays', { max: 60 });
  assertNonNegativeInteger(input.absenceHalfDays, 'absenceHalfDays', { max: 60 });

  if (input.entitlementPiastersOverride!==undefined) assertNonNegativeInteger(input.entitlementPiastersOverride,'entitlementPiastersOverride');
  const entitlementPiasters = input.entitlementPiastersOverride ?? roundRatio(BigInt(input.monthlySalaryPiasters) * BigInt(entitlementHalfDays), 60);
  const absenceDeductionPiasters = roundRatio(BigInt(input.monthlySalaryPiasters) * BigInt(input.absenceHalfDays), 60);
  if (input.absenceHalfDays > entitlementHalfDays || absenceDeductionPiasters > entitlementPiasters) {
    return review('ABSENCE_EXCEEDS_ENTITLEMENT', { salaryVersion: input.salaryVersion, entitlementPiasters, absenceDeductionPiasters });
  }
  if (input.cashDeductionsPiasters > entitlementPiasters - absenceDeductionPiasters) {
    return review('DEDUCTIONS_EXCEED_EARNED_BASE', { salaryVersion: input.salaryVersion, entitlementPiasters, absenceDeductionPiasters });
  }

  if (input.approvedOvertimePiasters!==undefined) assertNonNegativeInteger(input.approvedOvertimePiasters,'approvedOvertimePiasters');
  const overtimePiasters = input.approvedOvertimePiasters ?? roundRatio(BigInt(input.monthlySalaryPiasters) * BigInt(input.overtimeHours), 270);
  const netBeforeAdvancePiasters = entitlementPiasters - absenceDeductionPiasters
    + overtimePiasters + input.bonusPiasters - input.cashDeductionsPiasters;
  if (netBeforeAdvancePiasters < 0) {
    return review('NON_POSITIVE_NET_REQUIRES_REVIEW', { salaryVersion: input.salaryVersion, netBeforeAdvancePiasters });
  }
  if (input.advanceBalancePiasters > netBeforeAdvancePiasters) {
    return review('DEDUCTIONS_EXCEED_EARNED_BASE', { salaryVersion: input.salaryVersion, netBeforeAdvancePiasters });
  }

  const advanceAppliedPiasters = Math.min(input.advanceBalancePiasters, netBeforeAdvancePiasters);
  const carryForwardAdvancePiasters = input.advanceBalancePiasters - advanceAppliedPiasters;
  return Object.freeze({
    status: 'ready',
    salaryVersion: input.salaryVersion,
    entitlementHalfDays,
    absenceHalfDays: input.absenceHalfDays,
    entitlementPiasters,
    absenceDeductionPiasters,
    overtimeHours: input.overtimeHours,
    overtimePiasters,
    bonusPiasters: input.bonusPiasters,
    cashDeductionsPiasters: input.cashDeductionsPiasters,
    netBeforeAdvancePiasters,
    advanceBalancePiasters: input.advanceBalancePiasters,
    advanceAppliedPiasters,
    carryForwardAdvancePiasters,
    cashDuePiasters: netBeforeAdvancePiasters - advanceAppliedPiasters
  });
}

export function applyPayrollPayment(payroll, payments, payment) {
  if (!payroll || payroll.status !== 'ready' || !Array.isArray(payments)
      || !payment || typeof payment !== 'object' || Array.isArray(payment)
      || typeof payment.operationId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payment.operationId)) {
    throw new DomainError('PAYROLL_PAYMENT_INVALID', 400, 'بيانات دفعة الأجر مش صالحة.');
  }
  assertNonNegativeInteger(payment.amountPiasters, 'amountPiasters', { positive: true });
  assertNonNegativeInteger(payment.treasuryAvailablePiasters, 'treasuryAvailablePiasters');
  const paymentIds = new Set();
  let paidBig = 0n;
  for (const entry of payments) {
    if (!entry || typeof entry.operationId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(entry.operationId)
        || !Number.isSafeInteger(entry.amountPiasters) || entry.amountPiasters <= 0 || paymentIds.has(entry.operationId)) {
      throw new DomainError('PAYROLL_PAYMENT_LEDGER_INVALID', 409, 'سجل دفعات الأجر محتاج مراجعة.');
    }
    paymentIds.add(entry.operationId);
    paidBig += BigInt(entry.amountPiasters);
  }
  if (paidBig > BigInt(payroll.cashDuePiasters)) throw new DomainError('PAYROLL_PAYMENT_TOTAL_INVALID', 409, 'إجمالي دفعات الأجر عدى صافي المستحق.');
  const paidBefore = Number(paidBig);
  const prior = payments.find((entry) => entry.operationId === payment.operationId);
  if (prior) {
    if (prior.amountPiasters !== payment.amountPiasters) {
      throw new DomainError('PAYROLL_PAYMENT_ID_REUSED', 409, 'معرّف دفعة الأجر مستخدم بقيمة مختلفة.');
    }
    return Object.freeze({ status: payroll.cashDuePiasters === paidBefore ? 'paid' : 'partial', duplicate: true, payments });
  }
  const remaining = payroll.cashDuePiasters - paidBefore;
  if (remaining < 0) throw new DomainError('PAYROLL_PAYMENT_TOTAL_INVALID', 409, 'إجمالي دفعات الأجر عدى صافي المستحق.');
  if (payment.amountPiasters > remaining) throw new DomainError('PAYROLL_PAYMENT_EXCEEDS_BALANCE', 409, 'الدفعة أكبر من الرصيد المتبقي للأجر.');
  // D037: Every disbursement must cover the entire outstanding net salary.
  if (payment.amountPiasters !== remaining) {
    throw new DomainError('PAYROLL_PARTIAL_PAYMENT_FORBIDDEN', 409, 'صرف صافي الراتب لازم يكون كاملًا بدون دفعات جزئية.');
  }
  if (payment.amountPiasters > payment.treasuryAvailablePiasters) throw new DomainError('TREASURY_INSUFFICIENT', 409, 'رصيد الخزنة لا يغطي الدفعة كاملة.');
  const nextPayments = Object.freeze([...payments, Object.freeze({ operationId: payment.operationId, amountPiasters: payment.amountPiasters })]);
  const paidAfter = paidBefore + payment.amountPiasters;
  return Object.freeze({ status: paidAfter === payroll.cashDuePiasters ? 'paid' : 'partial', duplicate: false, payments: nextPayments });
}

/**
 * D033 & D040: Actual time-value late deduction.
 * Day = monthlySalary / 30; Hour = day / dailyWorkingHours; Minute = hour / 60.
 * Deducts ONLY minutes exceeding the applicable grace period.
 */
export function calculateLateDeductionPiasters({
  monthlySalaryPiasters,
  dailyWorkingHours = 8,
  lateMinutes = 0,
  graceMinutes = 0
} = {}) {
  assertNonNegativeInteger(monthlySalaryPiasters, 'monthlySalaryPiasters', { positive: true });
  assertNonNegativeInteger(dailyWorkingHours, 'dailyWorkingHours', { positive: true, max: 24 });
  assertNonNegativeInteger(lateMinutes, 'lateMinutes', { max: 1440 });
  assertNonNegativeInteger(graceMinutes, 'graceMinutes', { max: 480 });
  const chargeableMinutes = Math.max(0, lateMinutes - graceMinutes);
  if (chargeableMinutes === 0) {
    return Object.freeze({ chargeableMinutes: 0, deductionPiasters: 0 });
  }
  const denom = 30 * dailyWorkingHours * 60;
  const deductionPiasters = roundRatio(BigInt(monthlySalaryPiasters) * BigInt(chargeableMinutes), denom);
  return Object.freeze({ chargeableMinutes, deductionPiasters });
}

/**
 * D039 & D043: Payroll approval gate.
 * - Blocks approval if deductions + advance installments exceed earned salary.
 * - Allows approved zero-net settlement without generating a cash voucher.
 */
export function evaluatePayrollApprovalGate({
  earnedPiasters,
  totalDeductionsPiasters = 0,
  scheduledAdvanceInstallmentsPiasters = 0
} = {}) {
  assertNonNegativeInteger(earnedPiasters, 'earnedPiasters');
  assertNonNegativeInteger(totalDeductionsPiasters, 'totalDeductionsPiasters');
  assertNonNegativeInteger(scheduledAdvanceInstallmentsPiasters, 'scheduledAdvanceInstallmentsPiasters');
  const totalObligations = BigInt(totalDeductionsPiasters) + BigInt(scheduledAdvanceInstallmentsPiasters);
  const net = BigInt(earnedPiasters) - totalObligations;
  if (net < 0n) {
    return Object.freeze({
      allowed: false,
      status: 'blocked_excess_deductions',
      cashVoucherRequired: false,
      netDuePiasters: net.toString()
    });
  }
  if (net === 0n) {
    return Object.freeze({
      allowed: true,
      status: 'settled_no_cash',
      cashVoucherRequired: false,
      netDuePiasters: '0'
    });
  }
  return Object.freeze({
    allowed: true,
    status: 'approved_payable',
    cashVoucherRequired: true,
    netDuePiasters: net.toString()
  });
}
