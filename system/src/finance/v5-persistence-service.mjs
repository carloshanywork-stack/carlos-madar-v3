import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { revalueRemainingAndOffcuts, resolveShortageCost } from './inventory-valuation.mjs';
import { evaluateAttendanceDay, reconcileAttendanceImport } from '../payroll/attendance-service.mjs';

function requireAdmin(principal, msg = 'هذا الإجراء متاح للأدمن فقط.') {
  if (!principal || principal.role !== 'admin' || !principal.userId) {
    throw new DomainError('FORBIDDEN', 403, msg);
  }
}

function requireUser(principal) {
  if (!principal || !principal.userId) throw new DomainError('UNAUTHENTICATED', 401, 'سجّل الدخول الأول.');
}

/**
 * D004, D005, D021: Persists offcut revaluation history without rewriting historical issues.
 */
export async function persistInventoryRevaluation(tx, actor, input) {
  requireAdmin(actor, 'إعادة تقييم المخزون والبواقي متاحة للأدمن فقط.');
  const reval = revalueRemainingAndOffcuts(input);
  const opId = actor.operationId || randomUUID();
  for (const off of reval.revaluedOffcuts) {
    await tx.query(
      `INSERT INTO inventory_revaluation_history
        (id, material_id, offcut_id, valuation_basis, original_cost_piasters, previous_value_piasters, revalued_value_piasters, delta_piasters, last_purchase_price_piasters, revalued_at, actor_id, operation_id)
       VALUES ($1,$2,$3,'last_purchase_price',$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        randomUUID(), reval.materialId, off.offcutId ?? null,
        off.originalCostPiasters, off.previousValuePiasters, off.revaluedValuePiasters,
        off.deltaPiasters, reval.newLastPurchasePricePiasters, reval.revaluedAt,
        actor.userId, opId
      ]
    );
  }
  await tx.query(
    `INSERT INTO audit_log (id, actor_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
     VALUES ($1,$2,$3,'inventory.revalued_last_purchase','material',$4,NOW(),$5::jsonb)`,
    [randomUUID(), actor.userId, opId, reval.materialId, JSON.stringify({
      newLastPurchasePricePiasters: reval.newLastPurchasePricePiasters,
      offcutsCount: reval.revaluedOffcuts.length,
      totalRevaluationDeltaPiasters: reval.totalRevaluationDeltaPiasters,
      preservedIssuesCount: reval.preservedIssues.length
    })]
  );
  return reval;
}

/**
 * D046 / D090: Record a shortage linked to a workshop order. Never coerces unknown cost to 0.
 */
export async function recordMaterialShortage(tx, actor, input) {
  requireUser(actor);
  if (!['admin', 'operations'].includes(actor.role)) {
    throw new DomainError('FORBIDDEN', 403, 'تسجيل عجز الخامة متاح للأدمن أو مسؤول الورشة فقط.');
  }
  const valuation = resolveShortageCost({
    latestKnownUnitCostPiasters: input.latestKnownUnitCostPiasters ?? null,
    quantityScaled: input.quantityScaled ?? 1
  });
  const id = randomUUID();
  await tx.query(
    `INSERT INTO material_shortages
      (id, workshop_order_id, material_id, shortage_quantity, cost_status, estimated_cost_piasters, status, recorded_by, recorded_at)
     VALUES ($1,$2,$3,$4,$5,$6,'open',$7,NOW())`,
    [
      id, input.workshopOrderId ?? null, input.materialId, String(input.shortageQuantity),
      valuation.costStatus, valuation.estimatedCostPiasters, actor.userId
    ]
  );
  // Hide cost details from workshop supervisor
  return actor.role === 'admin'
    ? Object.freeze({ id, ...valuation, status: 'open' })
    : Object.freeze({ id, costStatus: valuation.costStatus, status: 'open' });
}

/**
 * D102: Persist an unpaid refund liability when treasury cash is insufficient.
 */
export async function createRefundObligation(tx, actor, { clientId, invoiceId, workshopOrderId, amountPiasters, reason, operationId }) {
  requireAdmin(actor, 'تسجيل التزام رد الأموال متاح للأدمن فقط.');
  const id = randomUUID();
  const opId = operationId || randomUUID();
  await tx.query(
    `INSERT INTO refund_obligations
      (id, client_id, invoice_id, workshop_order_id, amount_piasters, paid_piasters, status, reason, created_by, created_at, operation_id)
     VALUES ($1,$2,$3,$4,$5,0,'pending',$6,$7,NOW(),$8)`,
    [id, clientId ?? null, invoiceId ?? null, workshopOrderId ?? null, String(amountPiasters), reason, actor.userId, opId]
  );
  return Object.freeze({ id, amountPiasters: String(amountPiasters), paidPiasters: '0', status: 'pending' });
}

/**
 * D030, D036, D044: Persist attendance import with dedup & conflict preservation.
 */
export async function importAttendanceBatch(tx, actor, { employeeId, monthlySalaryPiasters, rows, graceMinutes = 10 }) {
  requireAdmin(actor, 'استيراد الحضور متاح للأدمن فقط.');
  const existing = (await tx.query(
    `SELECT employee_id AS "employeeId", work_date::text AS "workDate", check_in AS "checkIn", check_out AS "checkOut"
     FROM attendance_records WHERE employee_id=$1`,
    [employeeId]
  )).rows;
  const reconciled = reconcileAttendanceImport(existing, rows);
  for (const r of reconciled.toInsert) {
    const evalDay = evaluateAttendanceDay({
      monthlySalaryPiasters,
      checkIn: r.checkIn,
      checkOut: r.checkOut,
      graceMinutes
    });
    await tx.query(
      `INSERT INTO attendance_records
        (id, employee_id, work_date, check_in, check_out, day_status, proposed_absence_piasters, proposed_late_piasters, proposed_overtime_minutes, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())`,
      [
        randomUUID(), r.employeeId, r.workDate, r.checkIn, r.checkOut, evalDay.status,
        evalDay.proposedAbsenceDeductionPiasters, evalDay.proposedLateDeductionPiasters,
        evalDay.proposedOvertimeMinutes
      ]
    );
  }
  for (const c of reconciled.conflicts) {
    await tx.query(
      `INSERT INTO attendance_import_conflicts
        (id, employee_id, work_date, existing_check_in, existing_check_out, imported_check_in, imported_check_out, status, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'pending_review',NOW())`,
      [randomUUID(), c.employeeId, c.workDate, c.existing.checkIn, c.existing.checkOut, c.imported.checkIn, c.imported.checkOut]
    );
  }
  return Object.freeze({
    insertedCount: reconciled.toInsert.length,
    duplicatesSkippedCount: reconciled.duplicatesSkipped.length,
    conflictsCount: reconciled.conflicts.length
  });
}

/**
 * D017, D028, D097: Persist post-delivery partial defect review or carrier loss case.
 */
export async function createDefectReviewCase(tx, actor, input) {
  requireUser(actor);
  if (!['admin', 'operations'].includes(actor.role)) throw new DomainError('FORBIDDEN', 403, 'غير مصرح بفتح حالة عيب.');
  const id = randomUUID();
  await tx.query(
    `INSERT INTO workshop_defect_cases
      (id, workshop_order_id, case_kind, product_label, affected_quantity, reason, company_cost_piasters, status, evidence_file_ids, created_by, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'open',$8::jsonb,$9,NOW())`,
    [
      id, input.workshopOrderId, input.caseKind ?? 'post_delivery_complaint',
      input.productLabel, String(input.affectedQuantity), input.reason,
      actor.role === 'admin' ? String(input.companyCostPiasters ?? 0) : '0',
      JSON.stringify(Array.isArray(input.evidenceFileIds) ? input.evidenceFileIds : []),
      actor.userId
    ]
  );
  return Object.freeze({ id, status: 'open' });
}

/**
 * D122: Per-user customizable table column preferences.
 */
export async function saveUserTablePreference(db, principal, tableKey, columns) {
  requireUser(principal);
  if (!tableKey || !Array.isArray(columns)) throw new DomainError('PREFERENCE_INVALID', 400, 'تفضيلات الأعمدة غير صالحة.');
  await db.query(
    `INSERT INTO user_table_preferences (user_id, table_key, columns_json, updated_at)
     VALUES ($1,$2,$3::jsonb,NOW())
     ON CONFLICT (user_id, table_key) DO UPDATE SET columns_json=$3::jsonb, updated_at=NOW()`,
    [principal.userId, tableKey, JSON.stringify(columns)]
  );
  return Object.freeze({ tableKey, columns });
}

/**
 * D061: Per-user isolated quotation draft autosave.
 */
export async function saveQuotationAutosave(db, principal, draftKey, payload) {
  requireAdmin(principal, 'مسودات عروض الأسعار متاحة للأدمن فقط.');
  await db.query(
    `INSERT INTO quotation_draft_autosaves (user_id, draft_key, payload_json, updated_at)
     VALUES ($1,$2,$3::jsonb,NOW())
     ON CONFLICT (user_id, draft_key) DO UPDATE SET payload_json=$3::jsonb, updated_at=NOW()`,
    [principal.userId, draftKey, JSON.stringify(payload ?? {})]
  );
  return Object.freeze({ draftKey, saved: true });
}

export async function getQuotationAutosave(db, principal, draftKey) {
  requireAdmin(principal, 'مسودات عروض الأسعار متاحة للأدمن فقط.');
  const res = await db.query(
    'SELECT payload_json, updated_at FROM quotation_draft_autosaves WHERE user_id=$1 AND draft_key=$2',
    [principal.userId, draftKey]
  );
  return res.rows[0] ? Object.freeze({ payload: res.rows[0].payload_json, updatedAt: res.rows[0].updated_at }) : null;
}

/**
 * D102: Settle a pending refund obligation from treasury cash once funds are available.
 * Refuses payout above available cash balance and prevents double settlement.
 */
export async function settleRefundObligation(tx, actor, { obligationId, amountPiasters }) {
  requireAdmin(actor, 'صرف التزام رد الأموال متاح للأدمن فقط.');
  const row = (await tx.query('SELECT id, amount_piasters::text AS amt, paid_piasters::text AS paid, status FROM refund_obligations WHERE id=$1 FOR UPDATE', [obligationId])).rows[0];
  if (!row || row.status !== 'pending') {
    throw new DomainError('REFUND_OBLIGATION_UNAVAILABLE', 409, 'التزام الرد غير متاح أو تمت تسويته بالفعل.');
  }
  const remaining = BigInt(row.amt) - BigInt(row.paid);
  const pay = BigInt(amountPiasters ?? remaining.toString());
  if (pay <= 0n || pay > remaining) {
    throw new DomainError('REFUND_AMOUNT_INVALID', 400, 'مبلغ الصرف يتجاوز الرصيد المستحق للرد.');
  }
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['madar_v3_operating_treasury']);
  const bal = BigInt((await tx.query(
    "SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS bal FROM treasury_entries WHERE status='posted'"
  )).rows[0].bal);
  if (pay > bal) {
    throw new DomainError('TREASURY_INSUFFICIENT', 409, 'رصيد الخزنة لا يكفي لصرف مبلغ الرد الآن.');
  }
  const opId = actor.operationId || randomUUID();
  await tx.query(
    `INSERT INTO treasury_entries (id, direction, kind, amount_piasters, source_type, source_id, operation_id, occurred_at, posted_by, status)
     VALUES ($1,'out','refund_obligation_payout',$2,'refund_obligation',$3,$4,NOW(),$5,'posted')`,
    [randomUUID(), pay.toString(), obligationId, opId, actor.userId]
  );
  const nextPaid = BigInt(row.paid) + pay;
  const nextStatus = nextPaid >= BigInt(row.amt) ? 'settled' : 'pending';
  await tx.query(
    `UPDATE refund_obligations SET paid_piasters=$2, status=$3, settled_at=CASE WHEN $3='settled' THEN NOW() ELSE settled_at END WHERE id=$1`,
    [obligationId, nextPaid.toString(), nextStatus]
  );
  return Object.freeze({ status: 'applied', obligationId, paidNowPiasters: pay.toString(), remainingPiasters: (BigInt(row.amt) - nextPaid).toString(), obligationStatus: nextStatus });
}

/**
 * D044: Resolve an imported attendance conflict explicitly (keep existing or accept imported).
 */
export async function resolveAttendanceConflict(tx, actor, { conflictId, resolution }) {
  requireAdmin(actor, 'حسم تعارض الحضور متاح للأدمن فقط.');
  if (!['kept_existing', 'accepted_imported'].includes(resolution)) {
    throw new DomainError('ATTENDANCE_CONFLICT_INVALID', 400, 'قرار حسم التعارض غير صالح.');
  }
  const c = (await tx.query('SELECT * FROM attendance_import_conflicts WHERE id=$1 FOR UPDATE', [conflictId])).rows[0];
  if (!c || c.status !== 'pending_review') {
    throw new DomainError('ATTENDANCE_CONFLICT_UNAVAILABLE', 409, 'التعارض غير موجود أو محسوم بالفعل.');
  }
  if (resolution === 'accepted_imported') {
    await tx.query(
      'UPDATE attendance_records SET check_in=$3, check_out=$4 WHERE employee_id=$1 AND work_date=$2',
      [c.employee_id, c.work_date, c.imported_check_in, c.imported_check_out]
    );
  }
  await tx.query(
    'UPDATE attendance_import_conflicts SET status=$2, resolved_by=$3, resolved_at=NOW() WHERE id=$1',
    [conflictId, resolution, actor.userId]
  );
  return Object.freeze({ status: 'applied', conflictId, resolution });
}

/**
 * D017 / D028 / D097: Administrator decision on a defect review or carrier-loss case.
 */
export async function decideDefectReviewCase(tx, actor, { caseId, decision, companyCostPiasters = 0 }) {
  requireAdmin(actor, 'قرار حالة العيب أو فقد الشحن متاح للأدمن فقط.');
  if (!['repair', 'replacement', 'refund', 'carrier_claim'].includes(decision)) {
    throw new DomainError('DEFECT_DECISION_INVALID', 400, 'قرار حالة العيب غير صالح.');
  }
  const cost = BigInt(companyCostPiasters ?? 0);
  if (cost < 0n) throw new DomainError('DEFECT_COST_INVALID', 400, 'تكلفة العيب لا يمكن أن تكون سالبة.');
  const updated = await tx.query(
    `UPDATE workshop_defect_cases SET decision=$2, company_cost_piasters=$3, status='decided', decided_by=$4, decided_at=NOW()
     WHERE id=$1 AND status='open' RETURNING id, workshop_order_id`,
    [caseId, decision, cost.toString(), actor.userId]
  );
  if (!updated.rows[0]) throw new DomainError('DEFECT_CASE_UNAVAILABLE', 409, 'الحالة غير موجودة أو محسومة بالفعل.');
  return Object.freeze({ status: 'applied', caseId, decision, companyCostPiasters: cost.toString(), workshopOrderId: updated.rows[0].workshop_order_id });
}

/**
 * D006: Record a post-payment salary correction in payroll_adjustments (immutable audit entry).
 * Never mutates already-posted salary payments directly.
 */
export async function recordSalaryCorrection(tx, actor, input) {
  requireAdmin(actor, 'تسجيل تصحيح الراتب بعد الصرف متاح للأدمن فقط.');
  const employeeId = typeof input.employeeId === 'string' ? input.employeeId.trim() : '';
  const direction = input.direction === 'debit' ? 'debit' : 'credit';
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  const adjustmentDate = typeof input.adjustmentDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.adjustmentDate)
    ? input.adjustmentDate
    : new Date().toISOString().slice(0, 10);
  if (!employeeId) throw new DomainError('CORRECTION_EMPLOYEE_REQUIRED', 400, 'معرّف الموظف مطلوب.');
  if (reason.length < 3) throw new DomainError('CORRECTION_REASON_REQUIRED', 400, 'سبب التصحيح المالي مطلوب (3 أحرف على الأقل).');
  const amt = BigInt(input.amountPiasters ?? 0);
  if (amt <= 0n) throw new DomainError('CORRECTION_AMOUNT_INVALID', 400, 'مبلغ التصحيح يجب أن يكون موجبًا.');
  const id = randomUUID();
  const opId = actor.operationId || randomUUID();
  const fullReason = `[${direction === 'debit' ? 'خصم تصحيحي' : 'مستحق تصحيحي'}] ${reason}`;
  await tx.query(
    `INSERT INTO payroll_adjustments (id, employee_id, adjustment_date, kind, amount_piasters, reason, operation_id, created_by, created_at)
     VALUES ($1,$2,$3,'correction',$4,$5,$6,$7,NOW())`,
    [id, employeeId, adjustmentDate, amt.toString(), fullReason, opId, actor.userId]
  );
  await tx.query(
    `INSERT INTO audit_log (id, actor_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
     VALUES ($1,$2,$3,'payroll.salary_correction_recorded','payroll_adjustment',$4,NOW(),$5::jsonb)`,
    [randomUUID(), actor.userId, opId, id, JSON.stringify({ employeeId, direction, amountPiasters: amt.toString(), adjustmentDate, reason })]
  );
  return Object.freeze({ status: 'applied', id, employeeId, direction, amountPiasters: amt.toString(), adjustmentDate });
}

/**
 * Role-scoped read overview for V5 persistent workflows.
 * Strictly redacts financial/payroll/revaluation/refund records from non-admin roles.
 */
export async function getV5WorkflowsOverview(db, principal) {
  requireUser(principal);
  const safeQuery = async (sql, params = []) => {
    try { return (await db.query(sql, params)).rows; } catch { return []; }
  };
  const isAdmin = principal.role === 'admin';
  const canOps = isAdmin || principal.role === 'operations';

  const [revaluations, shortages, refunds, attendance, conflicts, corrections, defects, tablePrefs, autosaves] = await Promise.all([
    isAdmin ? safeQuery('SELECT id, material_id, offcut_id, original_cost_piasters::text AS original_cost_piasters, previous_value_piasters::text AS previous_value_piasters, revalued_value_piasters::text AS revalued_value_piasters, delta_piasters::text AS delta_piasters, last_purchase_price_piasters::text AS last_purchase_price_piasters, revalued_at FROM inventory_revaluation_history ORDER BY revalued_at DESC LIMIT 50') : Promise.resolve([]),
    canOps ? safeQuery(isAdmin
      ? 'SELECT id, workshop_order_id, material_id, shortage_quantity::text AS shortage_quantity, cost_status, estimated_cost_piasters::text AS estimated_cost_piasters, status, recorded_at FROM material_shortages ORDER BY recorded_at DESC LIMIT 50'
      : 'SELECT id, workshop_order_id, material_id, shortage_quantity::text AS shortage_quantity, cost_status, status, recorded_at FROM material_shortages ORDER BY recorded_at DESC LIMIT 50') : Promise.resolve([]),
    isAdmin ? safeQuery('SELECT id, invoice_id, workshop_order_id, amount_piasters::text AS amount_piasters, paid_piasters::text AS paid_piasters, status, reason, created_at FROM refund_obligations ORDER BY created_at DESC LIMIT 50') : Promise.resolve([]),
    isAdmin ? safeQuery('SELECT id, employee_id, work_date::text AS work_date, check_in, check_out, day_status, proposed_absence_piasters::text AS proposed_absence_piasters, proposed_late_piasters::text AS proposed_late_piasters, proposed_overtime_minutes FROM attendance_records ORDER BY work_date DESC LIMIT 100') : Promise.resolve([]),
    isAdmin ? safeQuery('SELECT id, employee_id, work_date::text AS work_date, existing_check_in, existing_check_out, imported_check_in, imported_check_out, status, created_at FROM attendance_import_conflicts ORDER BY created_at DESC LIMIT 50') : Promise.resolve([]),
    isAdmin ? safeQuery("SELECT id, employee_id, adjustment_date::text AS adjustment_date, amount_piasters::text AS amount_piasters, reason, created_at FROM payroll_adjustments WHERE kind = 'correction' ORDER BY created_at DESC LIMIT 50") : Promise.resolve([]),
    canOps ? safeQuery(isAdmin
      ? 'SELECT id, workshop_order_id, case_kind, product_label, affected_quantity::text AS affected_quantity, reason, decision, company_cost_piasters::text AS company_cost_piasters, status, created_at FROM workshop_defect_cases ORDER BY created_at DESC LIMIT 50'
      : 'SELECT id, workshop_order_id, case_kind, product_label, affected_quantity::text AS affected_quantity, reason, decision, status, created_at FROM workshop_defect_cases ORDER BY created_at DESC LIMIT 50') : Promise.resolve([]),
    safeQuery('SELECT table_key, columns_json, updated_at FROM user_table_preferences WHERE user_id=$1', [principal.userId]),
    isAdmin ? safeQuery('SELECT draft_key, payload_json, updated_at FROM quotation_draft_autosaves WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 20', [principal.userId]) : Promise.resolve([])
  ]);

  return Object.freeze({
    role: principal.role,
    revaluations,
    shortages,
    refundObligations: refunds,
    attendanceRecords: attendance,
    attendanceConflicts: conflicts,
    salaryCorrections: corrections,
    defectCases: defects,
    tablePreferences: tablePrefs,
    quotationAutosaves: autosaves
  });
}
