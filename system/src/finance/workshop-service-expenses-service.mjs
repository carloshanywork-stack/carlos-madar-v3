import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requireFinanceAdmin(principal) {
  if (!principal || principal.role !== 'admin' || !UUID_RE.test(principal.userId ?? '')
      || !Array.isArray(principal.permissionCodes) || !principal.permissionCodes.includes('finance.manage')) {
    throw new DomainError('WORKSHOP_SERVICE_EXPENSE_FORBIDDEN', 403, 'مصروفات خدمات الورشة متاحة لأدمن المالية فقط.');
  }
}

function invalid(message, field) {
  throw new DomainError('WORKSHOP_SERVICE_EXPENSE_INVALID', 400, message, field ? { fieldNames: [field] } : undefined);
}

async function runInTx(db, callback) {
  if (typeof db.transaction === 'function') return db.transaction(callback);
  await db.query('BEGIN');
  try {
    const out = await callback(db);
    await db.query('COMMIT');
    return out;
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {});
    throw err;
  }
}

export async function listWorkshopServiceExpenses(db, principal, { workshopOrderId, limit = 60 } = {}) {
  requireFinanceAdmin(principal);
  if (workshopOrderId && !UUID_RE.test(workshopOrderId)) {
    invalid('معرّف أمر الشغل غير صالح.', 'workshopOrderId');
  }
  const bounded = Math.max(1, Math.min(200, Number(limit) || 60));
  const res = await db.query(`
    SELECT wse.id, wse.workshop_order_id, wo.display_number AS work_order_number,
           wse.vendor_name, wse.service_type, wse.amount_piasters::text AS amount_piasters,
           wse.notes, wse.status, wse.occurred_at, wse.created_by
    FROM workshop_service_expenses wse
    LEFT JOIN workshop_orders wo ON wo.id = wse.workshop_order_id
    WHERE ($1::uuid IS NULL OR wse.workshop_order_id = $1::uuid)
    ORDER BY wse.occurred_at DESC
    LIMIT $2
  `, [workshopOrderId || null, bounded]);

  const totalPiasters = res.rows
    .filter((r) => r.status === 'posted')
    .reduce((sum, r) => sum + BigInt(r.amount_piasters), 0n);

  return Object.freeze({
    expenses: res.rows.map((r) => ({
      id: r.id,
      workshopOrderId: r.workshop_order_id,
      workOrderNumber: r.work_order_number,
      vendorName: r.vendor_name,
      serviceType: r.service_type,
      amountPiasters: r.amount_piasters,
      notes: r.notes,
      status: r.status,
      occurredAt: new Date(r.occurred_at).toISOString()
    })),
    totalPostedPiasters: totalPiasters.toString()
  });
}

export async function recordWorkshopServiceExpense(db, principal, input) {
  requireFinanceAdmin(principal);
  const workshopOrderId = UUID_RE.test(input?.workshopOrderId ?? '') ? input.workshopOrderId : null;
  const vendorName = typeof input?.vendorName === 'string' ? input.vendorName.trim() : '';
  const serviceType = typeof input?.serviceType === 'string' ? input.serviceType.trim() : '';
  const notes = typeof input?.notes === 'string' ? input.notes.trim().slice(0, 500) : null;
  const operationId = UUID_RE.test(input?.operationId ?? '') ? input.operationId : randomUUID();

  let amountBig;
  try {
    amountBig = BigInt(input?.amountPiasters ?? 0);
  } catch {
    invalid('قيمة المصروف غير صالحة.', 'amountPiasters');
  }
  if (amountBig <= 0n) invalid('قيمة المصروف يجب أن تكون موجبة (بالقرش).', 'amountPiasters');
  if (!vendorName || vendorName.length > 160) invalid('اسم المورد/مقاول الباطن مطلوب.', 'vendorName');
  if (!serviceType || serviceType.length > 120) invalid('نوع الخدمة مطلوب (مثل: دهان إلكتروستاتيك / تقطيع ليزر).', 'serviceType');

  return runInTx(db, async (tx) => {
    const existing = await tx.query('SELECT id, status, amount_piasters::text AS amount_piasters FROM workshop_service_expenses WHERE operation_id = $1', [operationId]);
    if (existing.rows[0]) {
      return Object.freeze({ id: existing.rows[0].id, status: existing.rows[0].status, amountPiasters: existing.rows[0].amount_piasters, duplicate: true });
    }
    if (workshopOrderId) {
      const wo = await tx.query('SELECT id FROM workshop_orders WHERE id = $1', [workshopOrderId]);
      if (!wo.rows[0]) throw new DomainError('WORK_ORDER_NOT_FOUND', 404, 'أمر الشغل غير موجود.');
    }

    const id = randomUUID();
    await tx.query(`
      INSERT INTO workshop_service_expenses (id, workshop_order_id, vendor_name, service_type, amount_piasters, notes, status, operation_id, occurred_at, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, 'posted', $7, NOW(), $8)
    `, [id, workshopOrderId, vendorName, serviceType, amountBig.toString(), notes, operationId, principal.userId]);

    await tx.query(`
      INSERT INTO audit_log (id, actor_id, device_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
      VALUES ($1, $2, $3, $4, 'finance.workshop_service_expense.recorded', 'workshop_service_expense', $5, NOW(), $6::jsonb)
    `, [
      randomUUID(), principal.userId, principal.deviceId ?? null, operationId, id,
      JSON.stringify({ workshopOrderId, vendorName, serviceType, amountPiasters: amountBig.toString(), status: 'posted' })
    ]);

    return Object.freeze({
      id,
      workshopOrderId,
      vendorName,
      serviceType,
      amountPiasters: amountBig.toString(),
      notes,
      status: 'posted',
      duplicate: false
    });
  });
}

// Move the attribution of a posted service expense without moving cash again.
export async function reassignWorkshopServiceExpense(tx, actor, input) {
  requireFinanceAdmin(actor);
  const expenseId = input?.expenseId;
  const targetOrderId = input?.workshopOrderId;
  const reason = String(input?.reason ?? '').trim();
  if (!UUID_RE.test(expenseId ?? '') || !UUID_RE.test(targetOrderId ?? '') || reason.length < 3) {
    invalid('حدد المصروف والأمر الجديد وسبب التصحيح.', 'expenseId');
  }
  const expense = (await tx.query(
    "SELECT id, workshop_order_id, amount_piasters::text AS amount FROM workshop_service_expenses WHERE id=$1 AND status='posted' FOR UPDATE",
    [expenseId]
  )).rows[0];
  if (!expense) throw new DomainError('EXPENSE_NOT_FOUND', 404, 'مصروف الخدمة غير موجود.');
  if (expense.workshop_order_id === targetOrderId) throw new DomainError('EXPENSE_ORDER_UNCHANGED', 409, 'المصروف مسجل على نفس الأمر.');
  const target = (await tx.query('SELECT id FROM workshop_orders WHERE id=$1 FOR UPDATE', [targetOrderId])).rows[0];
  if (!target) throw new DomainError('WORK_ORDER_NOT_FOUND', 404, 'أمر الورشة غير موجود.');
  await tx.query('UPDATE workshop_service_expenses SET workshop_order_id=$2 WHERE id=$1', [expenseId, targetOrderId]);
  await tx.query(`INSERT INTO audit_log (id, actor_id, device_id, operation_id, action, entity_type, entity_id, occurred_at, before_data, after_data)
    VALUES ($1,$2,$3,$4,'finance.workshop_service_expense.reassigned','workshop_service_expense',$5,NOW(),$6::jsonb,$7::jsonb)`,
  [randomUUID(), actor.userId, actor.deviceId ?? null, actor.operationId, expenseId,
    JSON.stringify({ workshopOrderId: expense.workshop_order_id, amountPiasters: expense.amount }),
    JSON.stringify({ workshopOrderId: targetOrderId, amountPiasters: expense.amount, reason })]);
  return Object.freeze({ status: 'applied', entityVersion: 1, expenseId, fromOrderId: expense.workshop_order_id, workshopOrderId: targetOrderId });
}
