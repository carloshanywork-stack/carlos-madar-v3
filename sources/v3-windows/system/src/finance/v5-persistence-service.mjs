import { randomUUID } from 'node:crypto';
import { getPricingPolicy } from '../workshop/pricing-policy-service.mjs';
import { DomainError } from '../core/api-errors.mjs';
import { revalueStoredOffcuts } from './inventory-revaluation-service.mjs';
import { ACCOUNT_MAPPING_KEYS } from './account-catalog-service.mjs';
import { ACCOUNT_MAPPING_POLICY } from './account-mapping-policy.mjs';
import { getAttendancePolicy } from '../payroll/attendance-approval-service.mjs';
import { evaluateAttendanceDay, reconcileAttendanceImport } from '../payroll/attendance-service.mjs';
import { assertActiveFileLink } from '../files/file-link-service.mjs';
import { issueAutoNumberedSalesInvoice } from './sales-invoice-service.mjs';
import { returnSalesInvoice } from './financial-settlement-service.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function operationEntity(actor, type, id, creating = false) {
  if (actor.entityType && (actor.entityType !== type || !uuid.test(actor.entityId ?? '') ||
      (!creating && actor.entityId !== id)))
    throw new DomainError('WORKSHOP_ENTITY_MISMATCH', 400, 'معرّف العملية لا يطابق السجل.');
  return creating ? (actor.entityId || randomUUID()) : id;
}
async function accessibleOrder(tx, actor, id) {
  if (!uuid.test(id ?? '')) throw new DomainError('WORKSHOP_ORDER_INVALID', 400, 'معرّف الأمر غير صالح.');
  const order = (await tx.query('SELECT id,status,responsible_employee_id,approved_quote_version_id FROM workshop_orders WHERE id=$1 FOR UPDATE', [id])).rows[0];
  if (!order || (actor.role === 'operations' && (!actor.employeeId || order.responsible_employee_id !== actor.employeeId)))
    throw new DomainError('WORKSHOP_ORDER_FORBIDDEN', 403, 'الأمر غير متاح للحساب الحالي.');
  return order;
}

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
  if (actor?.entityId && actor.entityId !== input?.materialId) {
    throw new DomainError('INVENTORY_MATERIAL_MISMATCH', 409, 'معرّف الخامة لا يطابق العملية.');
  }
  const result = await revalueStoredOffcuts(tx, actor, input);
  return Object.freeze({ status: 'applied', entityVersion: 1, ...result, details: {
    materialId: result.materialId, totalRevaluationDeltaPiasters: result.totalRevaluationDeltaPiasters,
    offcutsCount: result.revaluedOffcuts.length
  } });
}

/**
 * D046 / D090: Record a shortage linked to a workshop order. Never coerces unknown cost to 0.
 */
export async function recordMaterialShortage(tx, actor, input) {
  requireUser(actor);
  if (!['admin', 'operations'].includes(actor.role)) {
    throw new DomainError('FORBIDDEN', 403, 'تسجيل عجز الخامة متاح للأدمن أو مسؤول الورشة فقط.');
  }
  if (!/^(0|[1-9]\d{0,13})(?:\.\d{1,4})?$/.test(String(input?.shortageQuantity??'')) ||
      !(Number(input.shortageQuantity)>0) || !input.workshopOrderId || !input.materialId)
    throw new DomainError('SHORTAGE_INPUT_INVALID',400,'حدد أمر الورشة والخامة وكمية العجز.');
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',['madar_workshop_issue:'+input.materialId]);
  if ((await tx.query("SELECT 1 FROM material_shortages WHERE workshop_order_id=$1 AND material_id=$2 AND status='open' LIMIT 1",
    [input.workshopOrderId,input.materialId])).rows[0])
    throw new DomainError('SHORTAGE_ALREADY_OPEN',409,'فيه عجز مفتوح لنفس الخامة والأمر. سوّيه أولًا.');
  const target=(await tx.query(`SELECT m.unit FROM materials m JOIN workshop_orders w ON w.id=$2
    JOIN quote_items qi ON qi.quote_version_id=w.approved_quote_version_id
    JOIN item_components c ON c.quote_item_id=qi.id AND c.material_id=m.id
    WHERE m.id=$1 AND w.status IN ('approved','queued','in_progress','quality_review') LIMIT 1`,
  [input.materialId,input.workshopOrderId])).rows[0];
  if (!target) throw new DomainError('SHORTAGE_ORDER_MISMATCH',409,'الخامة مش ضمن أمر الورشة النشط.');
  const price=(await tx.query(`SELECT id,price_piasters::text AS unit_price,
    round(price_piasters::numeric * $3::numeric)::text AS estimate FROM material_prices
    WHERE material_id=$1 AND unit=$2 AND price_kind='actual' AND approved_by IS NOT NULL AND effective_from<=NOW()
    ORDER BY effective_from DESC,id DESC LIMIT 1`,[input.materialId,target.unit,String(input.shortageQuantity)])).rows[0];
  const known=price && BigInt(price.estimate)>0n;
  const valuation={costStatus:known?'estimated_last_known':'unknown',estimatedCostPiasters:known?price.estimate:null,
    unitCostBasisPiasters:known?price.unit_price:null};
  const id = randomUUID();
  await tx.query(
    `INSERT INTO material_shortages
      (id, workshop_order_id, material_id, shortage_quantity, cost_status, estimated_cost_piasters, status, recorded_by, recorded_at,source_price_id,unit_cost_piasters,operation_id)
     VALUES ($1,$2,$3,$4,$5,$6,'open',$7,NOW(),$8,$9,$10)`,
    [
      id, input.workshopOrderId ?? null, input.materialId, String(input.shortageQuantity),
      valuation.costStatus, valuation.estimatedCostPiasters, actor.userId,known?price.id:null,valuation.unitCostBasisPiasters,actor.operationId??null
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
  const employee=(await tx.query("SELECT id FROM employees WHERE id=$1 AND status='active' AND deleted_at IS NULL FOR UPDATE",[employeeId])).rows[0];
  if (!employee) throw new DomainError('EMPLOYEE_INACTIVE',409,'اختار موظفًا نشطًا لاستيراد الحضور.');
  const existing = (await tx.query(
    `SELECT employee_id AS "employeeId", work_date::text AS "workDate", check_in AS "checkIn", check_out AS "checkOut"
     FROM attendance_records WHERE employee_id=$1`,
    [employeeId]
  )).rows;
  const reconciled = reconcileAttendanceImport(existing, rows);
  for (const r of reconciled.toInsert) {
    if (r.employeeId!==employeeId) throw new DomainError('ATTENDANCE_EMPLOYEE_MISMATCH',400,'الموظف في الصف لا يطابق الموظف المختار.');
    const policy=await getAttendancePolicy(tx,employeeId,r.workDate);
    const salary=(await tx.query(`SELECT basic_piasters FROM salary_history WHERE employee_id=$1
      AND COALESCE(effective_date,(effective_month||'-01')::date)<=$2::date AND approved_by IS NOT NULL
      ORDER BY COALESCE(effective_date,(effective_month||'-01')::date) DESC LIMIT 1`,[employeeId,r.workDate])).rows[0];
    if (!salary && (!Number.isSafeInteger(monthlySalaryPiasters) || monthlySalaryPiasters<=0))
      throw new DomainError('SALARY_HISTORY_REQUIRED',409,'سجل الأجر المعتمد مطلوب لحساب الحضور.');
    const evalDay = evaluateAttendanceDay({
      monthlySalaryPiasters:salary ? Number(salary.basic_piasters) : monthlySalaryPiasters,
      checkIn: r.checkIn,
      checkOut: r.checkOut,
      ...policy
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
  let newConflicts=0;
  for (const c of reconciled.conflicts) {
    const duplicate=(await tx.query(`SELECT id FROM attendance_import_conflicts WHERE employee_id=$1 AND work_date=$2
      AND existing_check_in IS NOT DISTINCT FROM $3 AND existing_check_out IS NOT DISTINCT FROM $4
      AND imported_check_in IS NOT DISTINCT FROM $5 AND imported_check_out IS NOT DISTINCT FROM $6 LIMIT 1`,
    [c.employeeId,c.workDate,c.existing.checkIn,c.existing.checkOut,c.imported.checkIn,c.imported.checkOut])).rows[0];
    if (duplicate) continue;
    await tx.query(
      `INSERT INTO attendance_import_conflicts
        (id, employee_id, work_date, existing_check_in, existing_check_out, imported_check_in, imported_check_out, status, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'pending_review',NOW())`,
      [randomUUID(), c.employeeId, c.workDate, c.existing.checkIn, c.existing.checkOut, c.imported.checkIn, c.imported.checkOut]
    );
    newConflicts++;
  }
  return Object.freeze({
    insertedCount: reconciled.toInsert.length,
    duplicatesSkippedCount: reconciled.duplicatesSkipped.length,
    conflictsCount: newConflicts
  });
}

/**
 * D017, D028, D097: Persist post-delivery partial defect review or carrier loss case.
 */
export async function createDefectReviewCase(tx, actor, input) {
  requireUser(actor);
  if (!['admin', 'operations'].includes(actor.role)) throw new DomainError('FORBIDDEN', 403, 'غير مصرح بفتح حالة عيب.');
  const id = operationEntity(actor, 'workshop_defect_case', null, true);
  const order = await accessibleOrder(tx, actor, input?.workshopOrderId);
  const kind = input.caseKind ?? 'post_delivery_complaint';
  const reason = String(input.reason ?? '').trim();
  const quantity = String(input.affectedQuantity ?? '');
  if (!['manufacturing_defect','post_delivery_complaint','carrier_loss'].includes(kind) ||
      !/^\d{1,14}(?:\.\d{1,4})?$/.test(quantity) || Number(quantity) <= 0 || reason.length < 3)
    throw new DomainError('DEFECT_INPUT_INVALID', 400, 'حدد نوع الحالة والكمية والسبب.');
  if (kind !== 'manufacturing_defect' && order.status !== 'delivered')
    throw new DomainError('DEFECT_NOT_DELIVERED', 409, 'الحالة متاحة بعد التسليم فقط.');
  if (['cancelled'].includes(order.status)) throw new DomainError('DEFECT_ORDER_CLOSED', 409, 'الأمر ملغي.');
  const items = (await tx.query('SELECT id,description,quantity::text AS quantity FROM quote_items WHERE quote_version_id=$1', [order.approved_quote_version_id])).rows;
  const item = input.quoteItemId ? items.find(i => i.id === input.quoteItemId)
    : items.find(i => i.description === String(input.productLabel ?? '').trim());
  if (!item || Number(quantity) > Number(item.quantity))
    throw new DomainError('DEFECT_PRODUCT_INVALID', 400, 'اختر منتجًا من الأمر وكمية لا تتجاوز كميته.');
  const prior = (await tx.query(`SELECT COALESCE(SUM(affected_quantity),0)::text AS quantity,
    COALESCE(BOOL_OR(reason=$4 AND affected_quantity=$5::numeric),FALSE) AS duplicate
    FROM workshop_defect_cases WHERE workshop_order_id=$1 AND quote_item_id=$2 AND case_kind=$3`,
    [order.id,item.id,kind,reason,quantity])).rows[0];
  if (prior.duplicate || Number(prior.quantity) + Number(quantity) > Number(item.quantity))
    throw new DomainError('DEFECT_QUANTITY_CONFLICT', 409, 'الحالة مكررة أو مجموع القطع المتأثرة يتجاوز كمية المنتج.');
  const evidence = input.evidenceFileIds ?? [];
  if (!Array.isArray(evidence) || new Set(evidence).size !== evidence.length || evidence.some(f => !uuid.test(f)))
    throw new DomainError('DEFECT_EVIDENCE_INVALID', 400, 'مراجع الصور غير صالحة.');
  if (kind === 'post_delivery_complaint' && !evidence.length)
    throw new DomainError('DEFECT_PHOTO_REQUIRED', 400, 'أرفق صورة للقطع المتأثرة.');
  for (const file of evidence) {
    await assertActiveFileLink(tx, { ...actor, permissionCodes: ['workshop.production'] }, file, 'workshop_order', order.id);
    const photo = (await tx.query(`SELECT f.mime_type FROM files f JOIN file_links l ON l.file_id=f.id
      WHERE f.id=$1 AND l.entity_type='workshop_order' AND l.entity_id=$2 AND l.role='defect_photo' AND l.deleted_at IS NULL`, [file,order.id])).rows[0];
    if (!photo || !String(photo.mime_type).startsWith('image/'))
      throw new DomainError('DEFECT_EVIDENCE_INVALID', 400, 'المرفق لازم يكون صورة مراجعة مرتبطة بالأمر.');
  }
  const delivery = (await tx.query('SELECT id FROM deliveries WHERE workshop_order_id=$1 ORDER BY delivered_at DESC LIMIT 1', [order.id])).rows[0];
  if (kind === 'carrier_loss' && !(await tx.query(`SELECT 1 FROM workshop_shipment_details s JOIN deliveries d ON d.id=s.delivery_id WHERE d.workshop_order_id=$1`, [order.id])).rows[0])
    throw new DomainError('DEFECT_SHIPMENT_REQUIRED', 409, 'سجل بيانات الناقل على التسليم أولًا.');
  await tx.query(
    `INSERT INTO workshop_defect_cases
      (id, workshop_order_id, case_kind, product_label, affected_quantity, reason, company_cost_piasters, status, evidence_file_ids, created_by, created_at,quote_item_id,delivery_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'open',$8::jsonb,$9,NOW(),$10,$11)`,
    [
      id, input.workshopOrderId, input.caseKind ?? 'post_delivery_complaint',
      item.description, quantity, reason,
      actor.role === 'admin' ? String(input.companyCostPiasters ?? 0) : '0',
      JSON.stringify(evidence), actor.userId, item.id, delivery?.id ?? null
    ]
  );
  await tx.query(`INSERT INTO audit_log(id,actor_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES($1,$2,$3,'workshop.defect.opened','workshop_defect_case',$4,NOW(),$5::jsonb)`,
    [randomUUID(),actor.userId,actor.operationId||randomUUID(),id,JSON.stringify({orderId:order.id,quoteItemId:item.id,kind,quantity,reason,evidence})]);
  return Object.freeze({ id, status: 'applied', state: 'open', entityVersion: 1 });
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
 * Per-user and per-quotation automatic draft saving with idempotent retry & optimistic conflict protection.
 */
export async function saveQuotationAutosave(db, principal, draftKey, payload, { expectedVersion = null, operationId = null } = {}) {
  requireAdmin(principal, 'مسودات عروض الأسعار متاحة للمالك فقط.');
  const safeKey = String(draftKey ?? 'new-quote').trim().slice(0, 120) || 'new-quote';
  const opId = typeof operationId === 'string' && operationId.trim() ? operationId.trim() : null;
  const result = (version, updatedAt, duplicate = false) => {
    const details = { draftKey: safeKey, saved: true, duplicate, version, updatedAt: new Date(updatedAt).toISOString() };
    return Object.freeze({ ...details, status: 'applied', entityVersion: version, details });
  };
  const existing = (await db.query(
    'SELECT version, last_operation_id, updated_at FROM quotation_draft_autosaves WHERE user_id=$1 AND draft_key=$2',
    [principal.userId, safeKey]
  )).rows[0];

  if (existing && opId && existing.last_operation_id === opId) {
    return result(Number(existing.version ?? 1), existing.updated_at, true);
  }
  if ((existing && (expectedVersion === null || expectedVersion === undefined || Number(expectedVersion) !== Number(existing.version ?? 1)))
      || (!existing && expectedVersion !== null && expectedVersion !== undefined)) {
    throw new DomainError('AUTOSAVE_CONFLICT', 409, 'تم تحديث المسودة من جلسة أخرى؛ حدّث الصفحة أو استعد أحدث نسخة قبل المتابعة.');
  }

  const nextVersion = existing ? Number(existing.version ?? 1) + 1 : 1;
  const values = [principal.userId, safeKey, JSON.stringify(payload ?? {}), nextVersion, opId];
  const res = existing
    ? await db.query(`UPDATE quotation_draft_autosaves SET payload_json=$3::jsonb, version=$4,
        last_operation_id=$5, updated_at=NOW() WHERE user_id=$1 AND draft_key=$2 AND version=$4-1
        RETURNING version, updated_at`, values)
    : await db.query(`INSERT INTO quotation_draft_autosaves (user_id, draft_key, payload_json, version, last_operation_id, updated_at)
        VALUES ($1,$2,$3::jsonb,$4,$5,NOW()) ON CONFLICT (user_id,draft_key) DO NOTHING
        RETURNING version, updated_at`, values);
  if (!res.rows.length) {
    const latest = (await db.query('SELECT version,last_operation_id,updated_at FROM quotation_draft_autosaves WHERE user_id=$1 AND draft_key=$2',
      [principal.userId, safeKey])).rows[0];
    if (opId && latest?.last_operation_id === opId) {
      return result(Number(latest.version), latest.updated_at, true);
    }
    throw new DomainError('AUTOSAVE_CONFLICT', 409, 'تم تحديث المسودة من جلسة أخرى؛ حدّث الصفحة أو استعد أحدث نسخة قبل المتابعة.');
  }
  return result(Number(res.rows[0]?.version ?? nextVersion), res.rows[0]?.updated_at ?? new Date().toISOString());
}

export async function getQuotationAutosave(db, principal, draftKey) {
  requireAdmin(principal, 'مسودات عروض الأسعار متاحة للمالك فقط.');
  const res = await db.query(
    'SELECT payload_json, version, updated_at FROM quotation_draft_autosaves WHERE user_id=$1 AND draft_key=$2',
    [principal.userId, draftKey]
  );
  return res.rows[0]
    ? Object.freeze({ payload: res.rows[0].payload_json, version: Number(res.rows[0].version ?? 1), updatedAt: res.rows[0].updated_at })
    : null;
}

function normalizeQuantityDelta(value) {
  if (value === undefined || value === null || value === '') return '0.0000';
  const num = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(num)) {
    throw new DomainError('CHANGE_ORDER_QUANTITY_INVALID', 400, 'فرق كمية أمر التغيير غير صالح.');
  }
  const scaled = Math.round(num * 10_000);
  if (!Number.isSafeInteger(scaled) || Math.abs(scaled) > 9_999_999_999_999_999) {
    throw new DomainError('CHANGE_ORDER_QUANTITY_INVALID', 400, 'فرق كمية أمر التغيير خارج الحدود.');
  }
  return (scaled / 10_000).toFixed(4);
}

async function orderedQuantityForOrder(tx, workshopOrderId) {
  const row = (await tx.query(`
    SELECT COALESCE(SUM(qi.quantity), 0)::text AS ordered
    FROM workshop_orders wo
    JOIN quote_items qi ON qi.quote_version_id = wo.approved_quote_version_id
    WHERE wo.id = $1
  `, [workshopOrderId])).rows[0];
  return Number(row?.ordered ?? 0);
}

/**
 * D013 / D094: Workshop change order (scope/price/cost/quantity adjustment linked to
 * the original work order). Customer approval and admin approval are both required
 * before the change is applied; the original agreement remains intact.
 */
export async function createWorkshopChangeOrder(tx, actor, input) {
  requireUser(actor);
  if (!['admin', 'operations'].includes(actor.role)) {
    throw new DomainError('FORBIDDEN', 403, 'تسجيل أمر تغيير غير متاح لهذا الحساب.');
  }
  const title = String(input?.title ?? '').trim();
  const description = String(input?.description ?? '').trim();
  if (!input?.workshopOrderId || !title || description.length < 3) {
    throw new DomainError('CHANGE_ORDER_INVALID', 400, 'أمر الورشة وعنوان ووصف التغيير مطلوبة.');
  }
  const order = await accessibleOrder(tx, actor, input.workshopOrderId);
  if (['cancelled','delivered'].includes(order.status)) {
    throw new DomainError('CHANGE_ORDER_ORDER_CLOSED', 409, 'لا يمكن تسجيل أمر تغيير على أمر ورشة ملغي.');
  }
  if (actor.role === 'admin' && [input.priceDeltaPiasters, input.costDeltaPiasters].some(v => v != null && !Number.isSafeInteger(v)))
    throw new DomainError('CHANGE_ORDER_AMOUNT_INVALID', 400, 'فرق السعر والتكلفة لازم يكونا مبالغ صحيحة بالقروش.');
  const priceDelta = actor.role === 'admin' ? BigInt(input.priceDeltaPiasters ?? 0) : 0n;
  const costDelta = actor.role === 'admin' ? BigInt(input.costDeltaPiasters ?? 0) : 0n;
  const quantityDelta = normalizeQuantityDelta(input.quantityDelta);
  const quoteItemId = input.quoteItemId || null;
  if (quoteItemId && (!uuid.test(quoteItemId) || !(await tx.query(
    'SELECT 1 FROM quote_items WHERE id=$1 AND quote_version_id=$2', [quoteItemId,order.approved_quote_version_id])).rows[0]))
    throw new DomainError('CHANGE_ORDER_PRODUCT_INVALID', 400, 'المنتج مش تابع للعرض المعتمد.');
  const id = operationEntity(actor, 'workshop_change_order', null, true);
  await tx.query(
    `INSERT INTO workshop_change_orders
       (id, workshop_order_id, title, description, price_delta_piasters, cost_delta_piasters,
        quantity_delta, customer_approval_status, status, requested_by, requested_at,proposed_quote_item_id,pricing_confirmed)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'pending','pending',$8,NOW(),$9,$10)`,
    [id, input.workshopOrderId, title, description, priceDelta.toString(), costDelta.toString(), quantityDelta, actor.userId,quoteItemId,actor.role==='admin']
  );
  return Object.freeze({
    status: 'applied', entityVersion: 1, id, workshopOrderId: input.workshopOrderId, state: 'pending',
    quantityDelta, customerApprovalStatus: 'pending'
  });
}

export async function priceWorkshopChangeOrder(tx, actor, input) {
  requireAdmin(actor, 'تحديد فرق السعر متاح للمالك فقط.');
  operationEntity(actor,'workshop_change_order',input?.changeOrderId);
  if (![input?.priceDeltaPiasters,input?.costDeltaPiasters].every(Number.isSafeInteger))
    throw new DomainError('CHANGE_ORDER_AMOUNT_INVALID',400,'فرق السعر والتكلفة لازم يكونا مبالغ صحيحة بالقروش.');
  const current=(await tx.query(`SELECT workshop_order_id FROM workshop_change_orders
    WHERE id=$1 AND status='pending' AND customer_approval_status='pending' FOR UPDATE`,[input.changeOrderId])).rows[0];
  if (!current) throw new DomainError('CHANGE_ORDER_UNAVAILABLE',409,'لا يمكن تغيير السعر بعد موافقة العميل أو حسم التعديل.');
  await accessibleOrder(tx,actor,current.workshop_order_id);
  await tx.query(`UPDATE workshop_change_orders SET price_delta_piasters=$2,cost_delta_piasters=$3,pricing_confirmed=TRUE WHERE id=$1`,
    [input.changeOrderId,input.priceDeltaPiasters,input.costDeltaPiasters]);
  await tx.query(`INSERT INTO audit_log(id,actor_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES($1,$2,$3,'workshop.change_order_priced','workshop_change_order',$4,NOW(),$5::jsonb)`,
    [randomUUID(),actor.userId,actor.operationId||randomUUID(),input.changeOrderId,JSON.stringify(input)]);
  return {status:'applied',entityVersion:1,changeOrderId:input.changeOrderId};
}

/**
 * D013 / D094: Record explicit customer approval (or rejection) of a change order.
 * A change order cannot be approved by admin before the customer decision exists.
 */
export async function recordWorkshopChangeOrderCustomerDecision(tx, actor, input) {
  requireUser(actor);
  if (!['admin', 'operations'].includes(actor.role)) {
    throw new DomainError('FORBIDDEN', 403, 'تسجيل موافقة العميل غير متاح لهذا الحساب.');
  }
  const decision = String(input?.decision ?? '');
  if (!['approved', 'rejected'].includes(decision)) {
    throw new DomainError('CHANGE_ORDER_CUSTOMER_DECISION_INVALID', 400, 'قرار العميل غير صالح.');
  }
  const note = String(input?.note ?? '').trim();
  if (!input?.changeOrderId) {
    throw new DomainError('CHANGE_ORDER_INVALID', 400, 'أمر التغيير مطلوب.');
  }
  operationEntity(actor, 'workshop_change_order', input.changeOrderId);
  const current = (await tx.query(
    `SELECT id, workshop_order_id, status, customer_approval_status,pricing_confirmed FROM workshop_change_orders WHERE id=$1 FOR UPDATE`,
    [input.changeOrderId]
  )).rows[0];
  if (!current || current.status !== 'pending') {
    throw new DomainError('CHANGE_ORDER_UNAVAILABLE', 409, 'أمر التغيير غير موجود أو تم حسمه بالفعل.');
  }
  const order = await accessibleOrder(tx, actor, current.workshop_order_id);
  if (['cancelled','delivered'].includes(order.status)) throw new DomainError('CHANGE_ORDER_ORDER_CLOSED', 409, 'الأمر مغلق.');
  if (current.customer_approval_status !== 'pending') {
    throw new DomainError('CHANGE_ORDER_CUSTOMER_ALREADY_DECIDED', 409, 'تم تسجيل قرار العميل بالفعل.');
  }
  if (decision==='approved' && !current.pricing_confirmed)
    throw new DomainError('CHANGE_ORDER_PRICE_REQUIRED',409,'اعتمد فرق السعر قبل تسجيل موافقة العميل.');
  if (decision === 'rejected') {
    await tx.query(
      `UPDATE workshop_change_orders
       SET customer_approval_status='rejected', customer_approval_note=$2, customer_approved_by=$3,
           customer_approved_at=NOW(), status='rejected', decided_by=$3, decided_at=NOW(), decision_note=$2
       WHERE id=$1`,
      [input.changeOrderId, note || null, actor.userId]
    );
  } else {
    await tx.query(
      `UPDATE workshop_change_orders
       SET customer_approval_status='approved', customer_approval_note=$2,
           customer_approved_by=$3, customer_approved_at=NOW()
       WHERE id=$1`,
      [input.changeOrderId, note || null, actor.userId]
    );
  }
  await tx.query(
    `INSERT INTO audit_log (id, actor_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
     VALUES ($1,$2,$3,'workshop.change_order_customer_decided','workshop_change_order',$4,NOW(),$5::jsonb)`,
    [randomUUID(), actor.userId, actor.operationId || randomUUID(), input.changeOrderId,
      JSON.stringify({ decision, note, recordedBy: actor.userId })]
  );
  return Object.freeze({
    status: 'applied', entityVersion: 1, id: input.changeOrderId, customerDecision: decision,
    state: decision === 'rejected' ? 'rejected' : 'pending'
  });
}

export async function decideWorkshopChangeOrder(tx, actor, input) {
  requireAdmin(actor, 'اعتماد أو رفض أمر التغيير متاح للمالك فقط.');
  operationEntity(actor, 'workshop_change_order', input?.changeOrderId);
  const decision = String(input?.decision ?? '');
  if (!['approved', 'rejected'].includes(decision)) {
    throw new DomainError('CHANGE_ORDER_DECISION_INVALID', 400, 'قرار أمر التغيير غير صالح.');
  }
  const note = String(input?.note ?? '').trim();
  if (!input?.changeOrderId) {
    throw new DomainError('CHANGE_ORDER_INVALID', 400, 'أمر التغيير مطلوب.');
  }
  const current = (await tx.query(
    `SELECT id, workshop_order_id, status, customer_approval_status, proposed_quote_item_id,
            price_delta_piasters::text AS price_delta,
            quantity_delta::text AS quantity_delta
     FROM workshop_change_orders WHERE id=$1 FOR UPDATE`,
    [input.changeOrderId]
  )).rows[0];
  if (!current || current.status !== 'pending') {
    throw new DomainError('CHANGE_ORDER_UNAVAILABLE', 409, 'أمر التغيير غير موجود أو تم حسمه بالفعل.');
  }
  const order = await accessibleOrder(tx, actor, current.workshop_order_id);
  if (['cancelled','delivered'].includes(order.status)) throw new DomainError('CHANGE_ORDER_ORDER_CLOSED', 409, 'الأمر مغلق.');
  if (decision === 'approved' && current.customer_approval_status !== 'approved') {
    throw new DomainError('CHANGE_ORDER_CUSTOMER_APPROVAL_REQUIRED', 409,
      'لا يمكن اعتماد أمر التغيير وتنفيذه قبل تسجيل موافقة العميل.');
  }
  let resultingQuantity = null;
  if (decision === 'approved') {
    if (Number(current.quantity_delta) !== 0) {
      const items = (await tx.query('SELECT id FROM quote_items WHERE quote_version_id=$1', [order.approved_quote_version_id])).rows;
      const itemId = current.proposed_quote_item_id || (items.length === 1 ? items[0].id : null);
      if (!itemId || !items.some(i => i.id === itemId))
        throw new DomainError('CHANGE_ORDER_PRODUCT_REQUIRED', 409, 'اربط فرق الكمية بمنتج محدد قبل الاعتماد.');
      const prior = (await tx.query(`SELECT COALESCE(SUM(c.quantity_delta),0)::text AS delta FROM workshop_change_orders c
        JOIN workshop_production_scope s ON s.change_order_id=c.id WHERE s.quote_item_id=$1 AND c.status='approved'`, [itemId])).rows[0];
      const base = (await tx.query('SELECT quantity::text AS quantity FROM quote_items WHERE id=$1', [itemId])).rows[0];
      if (Number(base.quantity) + Number(prior.delta) + Number(current.quantity_delta) <= 0)
        throw new DomainError('CHANGE_ORDER_QUANTITY_INVALID', 409, 'كمية المنتج بعد التعديل لازم تكون موجبة.');
      await tx.query(`INSERT INTO workshop_production_scope(change_order_id,quote_item_id,approved_by,operation_id,reason)
        VALUES ($1,$2,$3,$4,$5)`, [current.id,itemId,actor.userId,actor.operationId || randomUUID(),note || 'اعتماد أمر التغيير']);
    }
    const baseQuantity = await orderedQuantityForOrder(tx, current.workshop_order_id);
    const priorApproved = (await tx.query(
      `SELECT COALESCE(SUM(quantity_delta), 0)::text AS delta
       FROM workshop_change_orders
       WHERE workshop_order_id=$1 AND status='approved' AND id<>$2`,
      [current.workshop_order_id, input.changeOrderId]
    )).rows[0];
    resultingQuantity = baseQuantity + Number(priorApproved?.delta ?? 0) + Number(current.quantity_delta);
    if (!Number.isFinite(resultingQuantity) || resultingQuantity <= 0) {
      throw new DomainError('CHANGE_ORDER_QUANTITY_INVALID', 409,
        'أمر التغيير يجعل كمية الطلب غير موجبة؛ راجع الكمية قبل الاعتماد.');
    }
    const price = BigInt(current.price_delta);
    if (price !== 0n) {
      const original = (await tx.query(`SELECT i.id,i.client_id,i.tax_piasters::text AS tax_piasters,v.snapshot,qv.id AS quote_version_id,q.id AS quotation_id
        FROM quote_versions qv JOIN quotations q ON q.id=qv.quotation_id
        JOIN invoice_versions v ON COALESCE(v.snapshot->'linkage'->>'quoteVersionId',v.snapshot->>'quoteVersionId')=qv.id::text
        JOIN invoices i ON i.id=v.invoice_id WHERE qv.id=$1 AND i.kind='sales' AND i.deleted_at IS NULL
        AND COALESCE(v.snapshot->'linkage'->>'extraCostId',v.snapshot->>'extraCostId','')=''
        ORDER BY v.version DESC LIMIT 1 FOR UPDATE OF i`, [order.approved_quote_version_id])).rows[0];
      if (!original) throw new DomainError('CHANGE_ORDER_INVOICE_REQUIRED', 409, 'فاتورة الطلب الأصلية مطلوبة لتسوية فرق السعر.');
      const date = (await tx.query("SELECT to_char(NOW() AT TIME ZONE 'Africa/Cairo','YYYY-MM-DD') AS day")).rows[0].day;
      if (BigInt(original.tax_piasters) > 0n && !Number.isSafeInteger(original.snapshot?.taxRateBps))
        throw new DomainError('CHANGE_ORDER_TAX_REVIEW_REQUIRED',409,'راجع نسبة ضريبة الفاتورة الأصلية قبل تسوية فرق السعر.');
      const taxBps = Number(original.snapshot?.taxRateBps ?? 0);
      if (price > 0n) {
        await issueAutoNumberedSalesInvoice(tx, { ...actor, requiredPermission: 'finance.manage' }, {
          invoiceDate: date, clientId: original.client_id, taxRateBps: taxBps,
          items: [{ description: 'فرق سعر أمر تغيير — '+input.changeOrderId, quantity: '1', unitPricePiasters: Number(price) }]
        }, { source:'extra_cost', quotationId:original.quotation_id, quoteVersionId:original.quote_version_id,
          workOrderId:order.id, extraCostId:current.id });
      } else {
        const net = -price;
        await returnSalesInvoice(tx, { ...actor, requiredPermission:'finance.manage', entityType:'financial_settlement', entityId:randomUUID() }, {
          invoiceId:original.id, netPiasters:Number(net), taxPiasters:Number((net*BigInt(taxBps)+5000n)/10000n),
          reason:note || 'تخفيض سعر معتمد بأمر تغيير '+current.id
        });
      }
    }
  }
  const updated = await tx.query(
    `UPDATE workshop_change_orders
     SET status=$2, decision_note=$3, decided_by=$4, decided_at=NOW()
     WHERE id=$1 AND status='pending'
     RETURNING id, workshop_order_id, price_delta_piasters::text AS price_delta,
               cost_delta_piasters::text AS cost_delta, quantity_delta::text AS quantity_delta`,
    [input.changeOrderId, decision, note || null, actor.userId]
  );
  if (!updated.rows[0]) throw new DomainError('CHANGE_ORDER_UNAVAILABLE', 409, 'أمر التغيير غير موجود أو تم حسمه بالفعل.');
  const applied = updated.rows[0];
  await tx.query(
    `INSERT INTO audit_log (id, actor_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
     VALUES ($1,$2,$3,'workshop.change_order_decided','workshop_change_order',$4,NOW(),$5::jsonb)`,
    [randomUUID(), actor.userId, actor.operationId || randomUUID(), input.changeOrderId, JSON.stringify({
      decision, note,
      priceDeltaPiasters: applied.price_delta,
      costDeltaPiasters: applied.cost_delta,
      quantityDelta: applied.quantity_delta,
      resultingRequiredQuantity: resultingQuantity,
      customerApprovalStatus: current.customer_approval_status
    })]
  );
  return Object.freeze({
    status: 'applied', entityVersion: 1, id: input.changeOrderId, decision,
    quantityDelta: applied.quantity_delta,
    resultingRequiredQuantity: resultingQuantity
  });
}

/**
 * D086: Reassign the responsible worker on an order after work has started.
 * Validates the target employee and current assignment, logs immutable history
 * with previous/new worker and reason, pauses any running session for the old
 * worker, and updates the live responsible_employee_id on the order.
 */
export async function recordWorkerReassignment(tx, actor, input) {
  requireUser(actor);
  if (!['admin', 'operations'].includes(actor.role)) {
    throw new DomainError('FORBIDDEN', 403, 'إعادة إسناد الفني متاحة للمالك أو مسؤول الورشة فقط.');
  }
  const reason = String(input?.reason ?? '').trim();
  if (!input?.workshopOrderId || !input?.toEmployeeId || reason.length < 3) {
    throw new DomainError('REASSIGN_INVALID', 400, 'اختر أمر الورشة والفني الجديد واذكر السبب.');
  }
  const order = (await tx.query(
    `SELECT id, status, responsible_employee_id, version
     FROM workshop_orders WHERE id=$1 FOR UPDATE`,
    [input.workshopOrderId]
  )).rows[0];
  if (!order) throw new DomainError('REASSIGN_ORDER_NOT_FOUND', 404, 'أمر الورشة غير موجود.');
  if (['delivered', 'cancelled'].includes(order.status)) {
    throw new DomainError('REASSIGN_ORDER_CLOSED', 409, 'لا يمكن تغيير العامل بعد تسليم الأمر أو إلغائه.');
  }
  if (input.fromEmployeeId && order.responsible_employee_id
      && input.fromEmployeeId !== order.responsible_employee_id) {
    throw new DomainError('REASSIGN_STALE_WORKER', 409, 'العامل الحالي على الأمر تغيّر؛ حدّث الصفحة قبل إعادة الإسناد.');
  }
  const target = (await tx.query(
    "SELECT id FROM employees WHERE id=$1 AND status='active' AND deleted_at IS NULL FOR SHARE",
    [input.toEmployeeId]
  )).rows[0];
  if (!target) throw new DomainError('REASSIGN_WORKER_INACTIVE', 409, 'الفني الجديد غير موجود أو غير نشط.');
  const fromEmployeeId = order.responsible_employee_id ?? input.fromEmployeeId ?? null;
  if (fromEmployeeId === input.toEmployeeId) {
    throw new DomainError('REASSIGN_SAME_WORKER', 409, 'الفني الجديد هو نفس العامل المسؤول بالفعل.');
  }
  const id = randomUUID();
  await tx.query(
    `INSERT INTO workshop_worker_reassignments
       (id, workshop_order_id, from_employee_id, to_employee_id, reason, reassigned_by, reassigned_at)
     VALUES ($1,$2,$3,$4,$5,$6,NOW())`,
    [id, input.workshopOrderId, fromEmployeeId, input.toEmployeeId, reason, actor.userId]
  );
  await tx.query(
    `UPDATE work_sessions SET status='paused', ended_at=NOW()
     WHERE workshop_order_id=$1 AND status='running'`,
    [input.workshopOrderId]
  );
  const nextStatus = order.status === 'approved' ? 'queued' : order.status;
  const updated = await tx.query(
    `UPDATE workshop_orders
     SET responsible_employee_id=$2, status=$3, version=version+1
     WHERE id=$1
     RETURNING version`,
    [input.workshopOrderId, input.toEmployeeId, nextStatus]
  );
  await tx.query(
    `INSERT INTO audit_log (id, actor_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
     VALUES ($1,$2,$3,'workshop.worker.reassigned','workshop_order',$4,NOW(),$5::jsonb)`,
    [randomUUID(), actor.userId, actor.operationId || randomUUID(), input.workshopOrderId,
      JSON.stringify({
        reassignmentId: id, fromEmployeeId, toEmployeeId: input.toEmployeeId,
        reason, entityVersion: Number(updated.rows[0]?.version ?? 1)
      })]
  );
  return Object.freeze({
    status: 'applied', id, workshopOrderId: input.workshopOrderId,
    fromEmployeeId, toEmployeeId: input.toEmployeeId,
    entityVersion: Number(updated.rows[0]?.version ?? 1)
  });
}

/**
 * Production variances: excess quantity, shortage, rework, or manufacturing loss.
 * Cost fields remain strictly redacted from non-admin roles.
 */
export async function recordProductionVariance(tx, actor, input) {
  requireUser(actor);
  if (!['admin', 'operations'].includes(actor.role)) {
    throw new DomainError('FORBIDDEN', 403, 'تسجيل فروق الإنتاج متاح للمالك أو مسؤول الورشة فقط.');
  }
  const kind = String(input?.varianceKind ?? '');
  if (!['excess_quantity', 'shortage_quantity', 'rework', 'manufacturing_loss'].includes(kind)) {
    throw new DomainError('VARIANCE_KIND_INVALID', 400, 'نوع فرق الإنتاج غير صالح.');
  }
  const qty = Number(input?.quantity);
  const desc = String(input?.description ?? '').trim();
  if (!input?.workshopOrderId || !Number.isFinite(qty) || qty <= 0 || desc.length < 2) {
    throw new DomainError('VARIANCE_INVALID', 400, 'حدد أمر الورشة والكمية ووصف الفرق.');
  }
  const order=(await tx.query('SELECT manufacturing_started_at FROM workshop_orders WHERE id=$1 FOR UPDATE',[input.workshopOrderId])).rows[0];
  if(!order) throw new DomainError('WORKSHOP_ORDER_NOT_FOUND',404,'أمر الورشة غير موجود.');
  if(order.manufacturing_started_at) throw new DomainError('PRODUCTION_TRACKING_REQUIRED',409,'سجل الإنتاج وإعادة التصنيع من أمر الورشة لتجنب تكرار التكلفة.');
  const cost = actor.role === 'admin' ? BigInt(input.companyCostPiasters ?? 0) : 0n;
  if (cost < 0n) throw new DomainError('VARIANCE_COST_INVALID', 400, 'التكلفة لا يمكن أن تكون سالبة.');
  const id = randomUUID();
  await tx.query(
    `INSERT INTO workshop_production_variances (id, workshop_order_id, variance_kind, quantity, description, company_cost_piasters, recorded_by, recorded_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())`,
    [id, input.workshopOrderId, kind, String(qty), desc, cost.toString(), actor.userId]
  );
  return actor.role === 'admin'
    ? Object.freeze({ status: 'applied', id, varianceKind: kind, companyCostPiasters: cost.toString() })
    : Object.freeze({ status: 'applied', id, varianceKind: kind });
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
  const c = (await tx.query('SELECT *,work_date::text AS work_date_text FROM attendance_import_conflicts WHERE id=$1 FOR UPDATE', [conflictId])).rows[0];
  if (!c || c.status !== 'pending_review') {
    throw new DomainError('ATTENDANCE_CONFLICT_UNAVAILABLE', 409, 'التعارض غير موجود أو محسوم بالفعل.');
  }
  if (resolution === 'accepted_imported') {
    const approved=(await tx.query(`SELECT p.id FROM attendance_payroll_approvals p JOIN attendance_records a ON a.id=p.attendance_id
      WHERE a.employee_id=$1 AND a.work_date=$2`,[c.employee_id,c.work_date])).rows[0];
    if (approved) throw new DomainError('ATTENDANCE_ALREADY_APPROVED',409,'اليوم معتمد ماليًا؛ راجع التصحيح منفصلًا.');
    const date=c.work_date_text;
    const policy=await getAttendancePolicy(tx,c.employee_id,date);
    const salary=(await tx.query(`SELECT basic_piasters FROM salary_history WHERE employee_id=$1
      AND COALESCE(effective_date,(effective_month||'-01')::date)<=$2::date AND approved_by IS NOT NULL
      ORDER BY COALESCE(effective_date,(effective_month||'-01')::date) DESC LIMIT 1`,[c.employee_id,date])).rows[0];
    const evaluation=salary ? evaluateAttendanceDay({monthlySalaryPiasters:Number(salary.basic_piasters),...policy,
      checkIn:c.imported_check_in,checkOut:c.imported_check_out}) : null;
    await tx.query(
      `UPDATE attendance_records SET check_in=$3,check_out=$4,day_status=$5,proposed_absence_piasters=$6,
       proposed_late_piasters=$7,proposed_overtime_minutes=$8 WHERE employee_id=$1 AND work_date=$2`,
      [c.employee_id,c.work_date,c.imported_check_in,c.imported_check_out,evaluation?.status??'needs_review',
       evaluation?.proposedAbsenceDeductionPiasters??0,evaluation?.proposedLateDeductionPiasters??0,evaluation?.proposedOvertimeMinutes??0]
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
export async function decideDefectReviewCase(tx, actor, { caseId, decision, companyCostPiasters = 0, refundNetPiasters = 0 }) {
  requireAdmin(actor, 'قرار حالة العيب أو فقد الشحن متاح للأدمن فقط.');
  operationEntity(actor, 'workshop_defect_case', caseId);
  if (!['repair', 'replacement', 'refund', 'carrier_claim'].includes(decision)) {
    throw new DomainError('DEFECT_DECISION_INVALID', 400, 'قرار حالة العيب غير صالح.');
  }
  if (!Number.isSafeInteger(Number(companyCostPiasters))) throw new DomainError('DEFECT_COST_INVALID', 400, 'تكلفة العيب غير صالحة.');
  const cost = BigInt(companyCostPiasters ?? 0);
  if (cost < 0n) throw new DomainError('DEFECT_COST_INVALID', 400, 'تكلفة العيب لا يمكن أن تكون سالبة.');
  const current = (await tx.query(`SELECT c.case_kind,c.reason,c.workshop_order_id,c.affected_quantity::text AS quantity,
    q.selling_price_piasters::text AS line_price,q.quantity::text AS line_quantity,w.approved_quote_version_id
    FROM workshop_defect_cases c JOIN workshop_orders w ON w.id=c.workshop_order_id
    LEFT JOIN quote_items q ON q.id=c.quote_item_id WHERE c.id=$1 AND c.status='open' FOR UPDATE OF c,w`, [caseId])).rows[0];
  if (!current) throw new DomainError('DEFECT_CASE_UNAVAILABLE', 409, 'الحالة غير موجودة أو محسومة بالفعل.');
  if ((decision === 'carrier_claim' && current.case_kind !== 'carrier_loss') ||
      (current.case_kind === 'carrier_loss' && decision === 'repair'))
    throw new DomainError('DEFECT_DECISION_INVALID', 400, 'القرار لا يناسب نوع الحالة.');
  let refundId = null;
  if (decision === 'refund') {
    if (cost !== 0n || !Number.isSafeInteger(refundNetPiasters) || refundNetPiasters <= 0 || !current.line_quantity ||
        refundNetPiasters > Math.floor(Number(current.line_price) * Number(current.quantity) / Number(current.line_quantity)))
      throw new DomainError('DEFECT_REFUND_INVALID', 400, 'حدد قيمة رد قبل الضريبة لا تتجاوز قيمة القطع المتأثرة، واترك تكلفة الشركة صفرًا.');
    const invoice = (await tx.query(`SELECT i.id,i.tax_piasters::text AS tax_piasters,v.snapshot FROM invoices i JOIN invoice_versions v ON v.invoice_id=i.id
      WHERE COALESCE(v.snapshot->'linkage'->>'quoteVersionId',v.snapshot->>'quoteVersionId')=$1::text
      AND COALESCE(v.snapshot->'linkage'->>'extraCostId',v.snapshot->>'extraCostId','')=''
      AND i.kind='sales' AND i.deleted_at IS NULL ORDER BY v.version DESC LIMIT 1`, [current.approved_quote_version_id])).rows[0];
    if (!invoice) throw new DomainError('DEFECT_REFUND_INVOICE_REQUIRED', 409, 'فاتورة الطلب الأصلية غير متاحة.');
    if (BigInt(invoice.tax_piasters)>0n && !Number.isSafeInteger(invoice.snapshot?.taxRateBps))
      throw new DomainError('DEFECT_REFUND_TAX_REVIEW_REQUIRED',409,'راجع ضريبة الفاتورة الأصلية قبل الرد.');
    const rate = BigInt(invoice.snapshot?.taxRateBps ?? 0);
    refundId = randomUUID();
    await returnSalesInvoice(tx, { ...actor, requiredPermission:'finance.manage', entityType:'financial_settlement', entityId:refundId }, {
      invoiceId:invoice.id, netPiasters:refundNetPiasters,
      taxPiasters:Number((BigInt(refundNetPiasters)*rate+5000n)/10000n), reason:current.reason
    });
  } else if (refundNetPiasters) throw new DomainError('DEFECT_REFUND_INVALID', 400, 'قيمة الرد متاحة لقرار الرد فقط.');
  const updated = await tx.query(
    `UPDATE workshop_defect_cases SET decision=$2, company_cost_piasters=$3, status='decided', decided_by=$4, decided_at=NOW(),
       refund_net_piasters=$5,refund_settlement_id=$6
     WHERE id=$1 AND status='open' RETURNING id, workshop_order_id`,
    [caseId, decision, cost.toString(), actor.userId,decision==='refund'?refundNetPiasters:0,refundId]
  );
  if (!updated.rows[0]) throw new DomainError('DEFECT_CASE_UNAVAILABLE', 409, 'الحالة غير موجودة أو محسومة بالفعل.');
  await tx.query(`INSERT INTO audit_log(id,actor_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES($1,$2,$3,'workshop.defect.decided','workshop_defect_case',$4,NOW(),$5::jsonb)`,
    [randomUUID(),actor.userId,actor.operationId||randomUUID(),caseId,JSON.stringify({decision,companyCostPiasters:cost.toString(),refundId,refundNetPiasters})]);
  return Object.freeze({ status: 'applied', entityVersion: 1, caseId, decision, refundId, companyCostPiasters: cost.toString(), workshopOrderId: updated.rows[0].workshop_order_id });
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
  const permissions = new Set(principal.permissionCodes ?? []);
  const archiveCatalog = isAdmin ? Object.fromEntries(await Promise.all([
    ['client','directory.manage',"SELECT id,name AS label,version,status FROM clients WHERE deleted_at IS NULL AND status<>'archived' ORDER BY name LIMIT 200"],
    ['material','finance.manage',"SELECT id,name AS label,version,status FROM materials WHERE status<>'archived' ORDER BY name LIMIT 200"],
    ['employee','payroll.manage',"SELECT id,full_name AS label,version,status FROM employees WHERE deleted_at IS NULL AND status<>'archived' ORDER BY full_name LIMIT 200"]
  ].map(async ([kind,permission,sql]) => [kind, permissions.has(permission) ? await safeQuery(sql) : []]))) : {};

  const [revaluations, shortages, refunds, attendance, conflicts, corrections, defects, changeOrders, reassignments, variances, tablePrefs, autosaves, catMaterials, catClients, catEmployees, catOrders] = await Promise.all([
    isAdmin ? safeQuery('SELECT id, material_id, offcut_id, original_cost_piasters::text AS original_cost_piasters, previous_value_piasters::text AS previous_value_piasters, revalued_value_piasters::text AS revalued_value_piasters, delta_piasters::text AS delta_piasters, last_purchase_price_piasters::text AS last_purchase_price_piasters, revalued_at FROM inventory_revaluation_history ORDER BY revalued_at DESC LIMIT 50') : Promise.resolve([]),
    canOps ? safeQuery(isAdmin
      ? 'SELECT id, workshop_order_id, material_id, shortage_quantity::text AS shortage_quantity, cost_status, estimated_cost_piasters::text AS estimated_cost_piasters, status, recorded_at FROM material_shortages ORDER BY recorded_at DESC LIMIT 50'
      : 'SELECT id, workshop_order_id, material_id, shortage_quantity::text AS shortage_quantity, cost_status, status, recorded_at FROM material_shortages ORDER BY recorded_at DESC LIMIT 50') : Promise.resolve([]),
    isAdmin ? safeQuery('SELECT id, invoice_id, workshop_order_id, amount_piasters::text AS amount_piasters, paid_piasters::text AS paid_piasters, status, reason, created_at FROM refund_obligations ORDER BY created_at DESC LIMIT 50') : Promise.resolve([]),
    isAdmin ? safeQuery(`SELECT a.id,a.employee_id,a.work_date::text AS work_date,a.check_in,a.check_out,a.day_status,
      a.proposed_absence_piasters::text AS proposed_absence_piasters,a.proposed_late_piasters::text AS proposed_late_piasters,
      a.proposed_overtime_minutes,p.id AS approval_id FROM attendance_records a LEFT JOIN attendance_payroll_approvals p ON p.attendance_id=a.id
      ORDER BY a.work_date DESC LIMIT 100`) : Promise.resolve([]),
    isAdmin ? safeQuery('SELECT id, employee_id, work_date::text AS work_date, existing_check_in, existing_check_out, imported_check_in, imported_check_out, status, created_at FROM attendance_import_conflicts ORDER BY created_at DESC LIMIT 50') : Promise.resolve([]),
    isAdmin ? safeQuery("SELECT id, employee_id, adjustment_date::text AS adjustment_date, amount_piasters::text AS amount_piasters, reason, created_at FROM payroll_adjustments WHERE kind = 'correction' ORDER BY created_at DESC LIMIT 50") : Promise.resolve([]),
    canOps ? safeQuery(isAdmin
      ? 'SELECT id, workshop_order_id, case_kind, product_label, affected_quantity::text AS affected_quantity, reason, decision, company_cost_piasters::text AS company_cost_piasters, status, created_at FROM workshop_defect_cases ORDER BY created_at DESC LIMIT 50'
      : 'SELECT id, workshop_order_id, case_kind, product_label, affected_quantity::text AS affected_quantity, reason, decision, status, created_at FROM workshop_defect_cases WHERE workshop_order_id IN (SELECT id FROM workshop_orders WHERE responsible_employee_id=$1) ORDER BY created_at DESC LIMIT 50', isAdmin ? [] : [principal.employeeId ?? null]) : Promise.resolve([]),
    canOps ? safeQuery(isAdmin
      ? 'SELECT id, workshop_order_id, title, description, quantity_delta::text AS quantity_delta, price_delta_piasters::text AS price_delta_piasters, cost_delta_piasters::text AS cost_delta_piasters, pricing_confirmed, status, customer_approval_status, customer_approval_note, requested_at, decision_note FROM workshop_change_orders ORDER BY requested_at DESC LIMIT 50'
      : 'SELECT id, workshop_order_id, title, description, quantity_delta::text AS quantity_delta, pricing_confirmed, status, customer_approval_status, customer_approval_note, requested_at, decision_note FROM workshop_change_orders WHERE workshop_order_id IN (SELECT id FROM workshop_orders WHERE responsible_employee_id=$1) ORDER BY requested_at DESC LIMIT 50', isAdmin ? [] : [principal.employeeId ?? null]) : Promise.resolve([]),
    canOps ? safeQuery('SELECT id, workshop_order_id, from_employee_id, to_employee_id, reason, reassigned_at FROM workshop_worker_reassignments WHERE ($1::boolean OR workshop_order_id IN (SELECT id FROM workshop_orders WHERE responsible_employee_id=$2)) ORDER BY reassigned_at DESC LIMIT 50', [isAdmin, principal.employeeId ?? null]) : Promise.resolve([]),
    canOps ? safeQuery(isAdmin
      ? 'SELECT id, workshop_order_id, variance_kind, quantity::text AS quantity, description, company_cost_piasters::text AS company_cost_piasters, recorded_at FROM workshop_production_variances ORDER BY recorded_at DESC LIMIT 50'
      : 'SELECT id, workshop_order_id, variance_kind, quantity::text AS quantity, description, recorded_at FROM workshop_production_variances WHERE workshop_order_id IN (SELECT id FROM workshop_orders WHERE responsible_employee_id=$1) ORDER BY recorded_at DESC LIMIT 50', isAdmin ? [] : [principal.employeeId ?? null]) : Promise.resolve([]),
    safeQuery('SELECT table_key, columns_json, updated_at FROM user_table_preferences WHERE user_id=$1', [principal.userId]),
    isAdmin ? safeQuery('SELECT draft_key, payload_json, version, updated_at FROM quotation_draft_autosaves WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 20', [principal.userId]) : Promise.resolve([]),
    canOps ? safeQuery(isAdmin
      ? `SELECT m.id, m.code, m.name, m.unit, m.width::text AS width, m.length::text AS length, m.thickness::text AS thickness,
                COALESCE((SELECT p.price_piasters::text FROM material_prices p WHERE p.material_id = m.id AND p.price_kind = 'reference' AND p.effective_to IS NULL ORDER BY p.effective_from DESC LIMIT 1), '0') AS reference_unit_price_piasters,
                COALESCE((SELECT p.price_piasters::text FROM material_prices p WHERE p.material_id = m.id AND p.price_kind = 'actual' AND p.effective_to IS NULL ORDER BY p.effective_from DESC LIMIT 1), '0') AS actual_unit_cost_piasters
         FROM materials m WHERE m.status = 'active' ORDER BY m.name ASC LIMIT 200`
      : `SELECT m.id, m.code, m.name, m.unit, m.width::text AS width, m.length::text AS length, m.thickness::text AS thickness
         FROM materials m WHERE m.status = 'active' ORDER BY m.name ASC LIMIT 200`) : Promise.resolve([]),
    isAdmin ? safeQuery("SELECT id, client_code, name, phone FROM clients WHERE deleted_at IS NULL AND status = 'active' ORDER BY name ASC LIMIT 200") : Promise.resolve([]),
    canOps ? safeQuery("SELECT id, employee_code, full_name, status FROM employees WHERE status = 'active' ORDER BY full_name ASC LIMIT 200") : Promise.resolve([]),
    canOps ? safeQuery(`SELECT w.id,w.display_number,w.status,COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id',q.id,'description',q.description,'quantity',q.quantity::text) ORDER BY q.display_position)
      FROM quote_items q WHERE q.quote_version_id=w.approved_quote_version_id),'[]'::jsonb) AS items
      FROM workshop_orders w WHERE ($1::boolean OR w.responsible_employee_id=$2)
      ORDER BY w.approved_at DESC LIMIT 200`, [isAdmin,principal.employeeId ?? null]) : Promise.resolve([])
  ]);

  return Object.freeze({
    role: principal.role,
    shipmentFinance: isAdmin ? await safeQuery(`SELECT s.delivery_id,d.workshop_order_id,w.display_number,s.carrier_name,
      s.cost_piasters::text AS cost,s.collected_piasters::text AS declared,
      COALESCE(cs.input_snapshot->'calculation'->>'shippingCollectedPiasters','0') AS billed,
      (SELECT i.id FROM invoices i JOIN invoice_versions v ON v.invoice_id=i.id WHERE i.kind='sales' AND i.deleted_at IS NULL
       AND i.status IN ('issued','partially_paid','paid') AND COALESCE(v.snapshot->'linkage'->>'quoteVersionId',v.snapshot->>'quoteVersionId')=q.id::text
       AND COALESCE(v.snapshot->'linkage'->>'extraCostId',v.snapshot->>'extraCostId','')='' LIMIT 1) AS invoice_id,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'amount',e.amount_piasters::text,
       'parentId',e.parent_id,'caseId',e.case_id,'active',EXISTS(SELECT 1 FROM active_workshop_shipment_events a WHERE a.id=e.id))
       ORDER BY e.created_at,e.id) FROM workshop_shipment_financial_events e WHERE e.delivery_id=s.delivery_id),'[]'::jsonb) AS events
      FROM workshop_shipment_details s JOIN deliveries d ON d.id=s.delivery_id JOIN workshop_orders w ON w.id=d.workshop_order_id
      JOIN quote_versions q ON q.id=w.approved_quote_version_id LEFT JOIN cost_snapshots cs ON cs.id=q.selected_cost_snapshot_id
      ORDER BY s.recorded_at DESC LIMIT 200`) : [],
    settlementPayments: isAdmin ? await safeQuery(`SELECT p.id,p.client_id,p.amount_piasters::text AS amount,
      r.document_number,COALESCE(jsonb_agg(jsonb_build_object('invoiceId',a.invoice_id,'amount',a.amount_piasters::text))
      FILTER (WHERE a.id IS NOT NULL),'[]'::jsonb) AS allocations FROM payments p
      JOIN receipts r ON r.id=p.receipt_id LEFT JOIN effective_payment_allocations a ON a.payment_id=p.id
      WHERE p.status='posted' AND p.method='cash' GROUP BY p.id,r.document_number ORDER BY p.received_at DESC LIMIT 200`) : [],
    settlementInvoices: isAdmin ? await safeQuery(`SELECT id,client_id,document_number,status,total_piasters::text AS total
      FROM invoices WHERE kind='sales' AND deleted_at IS NULL AND status IN ('issued','partially_paid','paid')
      ORDER BY issued_at DESC LIMIT 300`) : [],
    treasuryCounts: isAdmin ? await safeQuery(`SELECT id,book_piasters::text AS book,counted_piasters::text AS counted,
      variance_piasters::text AS variance,reason,status FROM treasury_counts ORDER BY counted_at DESC LIMIT 100`) : [],
    pricingPolicy: isAdmin ? await getPricingPolicy(db).catch(() => null) : null,
    accountCatalog: isAdmin ? await safeQuery('SELECT id,code,name,account_type,parent_id,active,is_fixed_expense FROM accounts ORDER BY code') : [],
    expenseCatalog: isAdmin ? await safeQuery('SELECT id,code,name,account_id,active,is_fixed FROM expense_categories ORDER BY code') : [],
    accountMappings: isAdmin ? await safeQuery('SELECT mapping_key,account_id,approved FROM account_mappings ORDER BY mapping_key').then(rows =>
      [...rows, ...ACCOUNT_MAPPING_KEYS.filter(key => !rows.some(row => row.mapping_key === key)).map(key => ({mapping_key:key,account_id:null,approved:false}))]
        .filter(row=>Object.hasOwn(ACCOUNT_MAPPING_POLICY,row.mapping_key))
        .map(row=>({...row,label:ACCOUNT_MAPPING_POLICY[row.mapping_key].label,requiredType:ACCOUNT_MAPPING_POLICY[row.mapping_key].type}))) : [],
    attendancePolicies: isAdmin ? await safeQuery('SELECT scope_key,employee_id,work_date::text AS work_date,shift_start,shift_end,grace_minutes,rest_day FROM attendance_policies ORDER BY scope_key') : [],
    attendanceCalendar: isAdmin ? await safeQuery('SELECT scope_key,employee_id,rule_kind,work_date::text AS work_date,weekday,active,reason FROM attendance_calendar_rules ORDER BY scope_key') : [],
    materialQualityReviews: canOps ? await safeQuery(`SELECT id,purchase_id,offcut_id,quantity::text AS quantity,
      observations,reason,status,reported_at,decision_reason FROM material_quality_reviews ORDER BY reported_at DESC LIMIT 100`) : [],
    qualityPurchaseOptions: canOps ? await safeQuery(`SELECT p.id,m.name,p.quantity::text AS quantity FROM workshop_material_purchases p
      JOIN materials m ON m.id=p.material_id WHERE p.status='posted' ORDER BY p.created_at DESC LIMIT 200`) : [],
    qualityOffcutOptions: canOps ? await safeQuery(`SELECT o.id,m.name,o.width::text AS width,o.length::text AS length
      FROM offcuts o JOIN materials m ON m.id=o.material_id WHERE o.status='available' ORDER BY o.created_at DESC LIMIT 200`) : [],
    recurringExpenseCategories: isAdmin ? await safeQuery("SELECT id, name FROM expense_categories WHERE active=TRUE ORDER BY name") : [],
    recurringExpenseRules: isAdmin ? await safeQuery(`SELECT r.id,r.description,r.start_month,r.category_id,
      (SELECT MAX(effective_month) FROM recurring_expense_rates WHERE rule_id=r.id) AS last_rate_month,
      (SELECT amount_piasters::text FROM recurring_expense_rates WHERE rule_id=r.id ORDER BY effective_month DESC LIMIT 1) AS last_amount,
      (SELECT MAX(due_month) FROM recurring_expense_obligations WHERE rule_id=r.id) AS last_due_month
      FROM recurring_expense_rules r ORDER BY r.description`) : [],
    recurringExpenseObligations: isAdmin ? await safeQuery(`SELECT o.id,o.rule_id,o.due_month,
      o.amount_piasters::text AS amount_piasters,o.paid_piasters::text AS paid_piasters,r.description
      FROM recurring_expense_obligations o JOIN recurring_expense_rules r ON r.id=o.rule_id
      ORDER BY o.due_month DESC LIMIT 200`) : [],
    revaluations,
    shortages,
    refundObligations: refunds,
    attendanceRecords: attendance,
    attendanceConflicts: conflicts,
    salaryCorrections: corrections,
    defectCases: defects,
    changeOrders,
    reassignments,
    variances,
    tablePreferences: tablePrefs,
    quotationAutosaves: autosaves,
    archiveCatalog,
    catalogs: Object.freeze({
      materials: catMaterials,
      clients: catClients,
      employees: catEmployees,
      workshopOrders: catOrders
    })
  });
}
