import { DomainError } from '../core/api-errors.mjs';

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function toMinutes(hhmm) {
  const m = TIME_RE.exec(String(hhmm ?? '').trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * D030 & D044: Reconcile imported Excel attendance rows against existing stored records.
 * - Identical rows are skipped (duplicate prevention, zero error).
 * - Conflicting rows preserve the existing record and surface a review conflict.
 * - Brand-new rows are queued for insertion.
 */
export function reconcileAttendanceImport(existingRows = [], importedRows = []) {
  const byKey = new Map();
  for (const row of existingRows) {
    if (!row?.employeeId || !DATE_RE.test(row.workDate ?? '')) {
      throw new DomainError('ATTENDANCE_ROW_INVALID', 400, 'سجل حضور حالي غير صالح.');
    }
    byKey.set(`${row.employeeId}|${row.workDate}`, row);
  }

  const seenImportKeys = new Set();
  const toInsert = [];
  const duplicatesSkipped = [];
  const conflicts = [];

  for (const row of importedRows) {
    if (!row?.employeeId || !DATE_RE.test(row.workDate ?? '')) {
      throw new DomainError('ATTENDANCE_ROW_INVALID', 400, 'سجل الحضور المستورد لازم يحتوي على الموظف وتاريخ صحيح YYYY-MM-DD.');
    }
    const key = `${row.employeeId}|${row.workDate}`;
    if (seenImportKeys.has(key)) {
      duplicatesSkipped.push(Object.freeze({ employeeId: row.employeeId, workDate: row.workDate, reason: 'duplicate_in_file' }));
      continue;
    }
    seenImportKeys.add(key);

    const normalized = Object.freeze({
      employeeId: row.employeeId,
      workDate: row.workDate,
      checkIn: row.checkIn ?? null,
      checkOut: row.checkOut ?? null
    });
    const existing = byKey.get(key);
    if (!existing) {
      toInsert.push(normalized);
      continue;
    }
    const same = (existing.checkIn ?? null) === normalized.checkIn && (existing.checkOut ?? null) === normalized.checkOut;
    if (same) {
      duplicatesSkipped.push(Object.freeze({ employeeId: row.employeeId, workDate: row.workDate, reason: 'identical_existing' }));
    } else {
      conflicts.push(Object.freeze({
        employeeId: row.employeeId,
        workDate: row.workDate,
        existing: Object.freeze({ checkIn: existing.checkIn ?? null, checkOut: existing.checkOut ?? null }),
        imported: Object.freeze({ checkIn: normalized.checkIn, checkOut: normalized.checkOut }),
        status: 'pending_review_keep_existing'
      }));
    }
  }

  return Object.freeze({
    toInsert: Object.freeze(toInsert),
    duplicatesSkipped: Object.freeze(duplicatesSkipped),
    conflicts: Object.freeze(conflicts)
  });
}

/**
 * D029, D031–D036, D040–D042, D113–D114:
 * Evaluates a single attendance day into a reviewable payroll proposal.
 * - Rest day / official holiday / approved paid leave -> no absence deduction.
 * - Missing check-in or check-out -> 'needs_review' with ZERO automatic deduction.
 * - Late minutes beyond grace period -> proposed deduction at actual time value (requires admin approval).
 * - Minutes after shift end -> proposed overtime for review (no auto-pay).
 */
export function evaluateAttendanceDay({
  monthlySalaryPiasters,
  shiftStart = '09:00',
  shiftEnd = '17:00',
  graceMinutes = 10,
  checkIn = null,
  checkOut = null,
  isWeeklyRest = false,
  isOfficialHoliday = false,
  approvedLeaveType = null // 'paid' | 'unpaid' | null
} = {}) {
  const workedSomething = Boolean(checkIn || checkOut);
  if (isWeeklyRest || isOfficialHoliday) {
    return Object.freeze({
      status: workedSomething ? 'holiday_work_needs_review' : 'rest_or_holiday',
      proposedAbsenceDeductionPiasters: 0,
      proposedLateDeductionPiasters: 0,
      proposedOvertimeMinutes: 0,
      requiresAdminApproval: workedSomething
    });
  }
  if (approvedLeaveType === 'paid') {
    return Object.freeze({
      status: 'paid_leave',
      proposedAbsenceDeductionPiasters: 0,
      proposedLateDeductionPiasters: 0,
      proposedOvertimeMinutes: 0,
      requiresAdminApproval: false
    });
  }
  if (approvedLeaveType === 'unpaid') {
    const dayValue = Number((BigInt(monthlySalaryPiasters) + 15n) / 30n);
    return Object.freeze({
      status: 'unpaid_leave',
      proposedAbsenceDeductionPiasters: dayValue,
      proposedLateDeductionPiasters: 0,
      proposedOvertimeMinutes: 0,
      requiresAdminApproval: true
    });
  }
  if (!checkIn && !checkOut) {
    const dayValue = Number((BigInt(monthlySalaryPiasters) + 15n) / 30n);
    return Object.freeze({
      status: 'absent_proposed',
      proposedAbsenceDeductionPiasters: dayValue,
      proposedLateDeductionPiasters: 0,
      proposedOvertimeMinutes: 0,
      requiresAdminApproval: true
    });
  }
  if (!checkIn || !checkOut) {
    // D036: Incomplete attendance record MUST be marked needs_review with ZERO automatic deduction
    return Object.freeze({
      status: 'needs_review',
      proposedAbsenceDeductionPiasters: 0,
      proposedLateDeductionPiasters: 0,
      proposedOvertimeMinutes: 0,
      requiresAdminApproval: true
    });
  }
  const sStart = toMinutes(shiftStart);
  const sEnd = toMinutes(shiftEnd);
  const cIn = toMinutes(checkIn);
  const cOut = toMinutes(checkOut);
  if (sStart === null || sEnd === null || cIn === null || cOut === null || sEnd <= sStart) {
    throw new DomainError('ATTENDANCE_TIME_INVALID', 400, 'أوقات الوردية أو الحضور غير صالحة.');
  }
  if (!Number.isSafeInteger(monthlySalaryPiasters) || monthlySalaryPiasters<=0 || !Number.isSafeInteger(graceMinutes) || graceMinutes<0 || graceMinutes>480)
    throw new DomainError('ATTENDANCE_POLICY_INVALID',400,'راجع الراتب وفترة السماح.');
  const lateMinutes = Math.max(0, cIn - sStart);
  const chargeableMinutes=Math.max(0,lateMinutes-graceMinutes);
  const denominator=BigInt(30*(sEnd-sStart));
  const numerator=BigInt(monthlySalaryPiasters)*BigInt(chargeableMinutes);
  const late={chargeableMinutes,deductionPiasters:Number((numerator+denominator/2n)/denominator)};
  const overtimeMinutes = Math.max(0, cOut - sEnd);
  return Object.freeze({
    status: late.chargeableMinutes > 0 || overtimeMinutes > 0 ? 'present_with_review' : 'present',
    chargeableLateMinutes: late.chargeableMinutes,
    proposedAbsenceDeductionPiasters: 0,
    proposedLateDeductionPiasters: late.deductionPiasters,
    proposedOvertimeMinutes: overtimeMinutes,
    requiresAdminApproval: late.chargeableMinutes > 0 || overtimeMinutes > 0
  });
}

/**
 * D006 & D045: Documented post-disbursement salary overpayment settlement proposal.
 * Preserves the original payroll record completely.
 */
export function buildPaidSalaryAdjustment({
  originalPayrollRunId,
  employeeId,
  overpaidPiasters,
  settlementMethod, // 'future_salary_deduction' | 'cash_return_to_treasury'
  reason
} = {}) {
  if (!originalPayrollRunId || !employeeId) {
    throw new DomainError('PAYROLL_ADJUSTMENT_INVALID', 400, 'بيانات المسير والموظف مطلوبة.');
  }
  if (!Number.isSafeInteger(overpaidPiasters) || overpaidPiasters <= 0) {
    throw new DomainError('PAYROLL_ADJUSTMENT_INVALID', 400, 'فرق الراتب لازم يكون مبلغًا موجبًا بالقروش.');
  }
  if (!['future_salary_deduction', 'cash_return_to_treasury'].includes(settlementMethod)) {
    throw new DomainError('PAYROLL_ADJUSTMENT_INVALID', 400, 'اختر الخصم من راتب لاحق أو الرد النقدي للخزنة.');
  }
  if (typeof reason !== 'string' || reason.trim().length < 3) {
    throw new DomainError('PAYROLL_ADJUSTMENT_REASON_REQUIRED', 400, 'سبب تسوية فرق الراتب مطلوب.');
  }
  return Object.freeze({
    originalPayrollRunId,
    employeeId,
    overpaidPiasters,
    settlementMethod,
    reason: reason.trim(),
    preservesOriginalPayroll: true,
    treasuryDirection: settlementMethod === 'cash_return_to_treasury' ? 'in' : null
  });
}
