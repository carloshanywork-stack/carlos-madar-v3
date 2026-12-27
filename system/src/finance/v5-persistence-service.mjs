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
