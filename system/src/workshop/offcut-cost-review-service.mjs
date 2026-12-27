import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { ensureOpenAccountingPeriod } from '../finance/open-period.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const QTY_SCALE = 10_000n;
const AREA_SCALE = 100_000_000n;
const DIMENSION_SCALE = 1_000_000n;

function requireAdmin(actor) {
  if (!actor || actor.role !== 'admin' || actor.requiredPermission !== 'finance.manage'
      || !UUID_RE.test(actor.userId ?? '') || !UUID_RE.test(actor.entityId ?? '') || !UUID_RE.test(actor.operationId ?? '')) {
    throw new DomainError('OFFCUT_COST_REVIEW_FORBIDDEN', 403, 'مراجعة تكلفة القص متاحة للأدمن المالي فقط.');
  }
}

function requireAdapter(db) {
  if (!db || typeof db.transaction !== 'function') throw new TypeError('offcut cost review requires transaction(callback)');
}

function parseFixed(value, scale, digits) {
  const match = new RegExp(`^(0|[1-9]\\d*)(?:\\.(\\d{1,${digits}}))?$`).exec(String(value));
  if (!match) throw new TypeError('database returned an invalid fixed precision number');
  return BigInt(match[1]) * scale + BigInt((match[2] ?? '').padEnd(digits, '0') || '0');
}

function formatQuantity(value) {
  return `${value / QTY_SCALE}.${(value % QTY_SCALE).toString().padStart(4, '0')}`;
}

function roundRatio(value, numerator, denominator) {
  return (value * numerator + denominator / 2n) / denominator;
}

function areaScaled(width, length) {
  return (width * length + 5_000n) / 10_000n;
}

async function openPeriod(tx) {
  const month = (await tx.query("SELECT to_char((NOW() AT TIME ZONE 'Africa/Cairo')::date,'YYYY-MM') AS month")).rows[0].month;
  return ensureOpenAccountingPeriod(tx, month);
}

async function mappedAccount(tx, key, type) {
  const result = await tx.query(`SELECT a.id FROM account_mappings m JOIN accounts a ON a.id=m.account_id
    WHERE m.mapping_key=$1 AND m.approved=TRUE AND a.active=TRUE AND a.account_type=$2 FOR SHARE OF m,a`, [key, type]);
  if (!result.rows[0]) throw new DomainError('FINANCE_ACCOUNT_MAPPING_REQUIRED', 409, 'تعيين الحساب المحاسبي غير متاح أو مش معتمد.');
  return result.rows[0].id;
}

async function insertConsumptionJournal(tx, { actor, periodId, workshopOrderId, amountPiasters, expenseAccount, inventoryAccount }) {
  if (amountPiasters <= 0n) return;
  const journalId = randomUUID();
  await tx.query(`INSERT INTO journal_entries (id, period_id, source_type, source_id, event_id, status, occurred_at, posted_at, posted_by, description)
    VALUES ($1,$2,'workshop_material_consumption',$3,$4,'posted',NOW(),NOW(),$5,'Confirmed offcut material consumption')`,
  [journalId, periodId, workshopOrderId, actor.operationId, actor.userId]);
  await tx.query(`INSERT INTO journal_lines (id, journal_entry_id, account_id, debit_piasters, credit_piasters, description)
    VALUES ($1,$2,$3,$4,0,'Workshop material consumed')`, [randomUUID(), journalId, expenseAccount, amountPiasters.toString()]);
  await tx.query(`INSERT INTO journal_lines (id, journal_entry_id, account_id, debit_piasters, credit_piasters, description)
    VALUES ($1,$2,$3,0,$4,'Offcut inventory consumed')`, [randomUUID(), journalId, inventoryAccount, amountPiasters.toString()]);
}

export async function postOffcutCutCost(db, actor, request) {
  requireAdmin(actor); requireAdapter(db);
  if (!request || Object.keys(request).some((key) => key !== 'confirmationId') || request.confirmationId !== actor.entityId) {
    throw new DomainError('OFFCUT_COST_REVIEW_INPUT_INVALID', 400, 'معرّف تأكيد القص لازم يطابق العملية.');
  }
  const confirmationId = actor.entityId;
  return db.transaction(async (tx) => {
    const prior = (await tx.query(`SELECT id, cost_status, cost_operation_id, consumed_value_piasters::text AS consumed_value_piasters
      FROM offcut_cut_confirmations WHERE cost_operation_id=$1`, [actor.operationId])).rows[0];
    if (prior) {
      if (prior.id !== confirmationId || prior.cost_status !== 'posted') throw new DomainError('OFFCUT_COST_OPERATION_ID_REUSED', 409, 'معرّف ترحيل تكلفة القص مستخدم بتفاصيل مختلفة.');
      return Object.freeze({ status: 'applied', duplicate: true, confirmationId, costStatus: 'posted',
        consumedValuePiasters: prior.consumed_value_piasters });
    }
    const confirmation = (await tx.query(`SELECT cc.id, cc.source_offcut_id, cc.workshop_order_id, cc.remainder_offcut_id,
        cc.consumed_area::text AS consumed_area, cc.remainder_area::text AS remainder_area,
        cc.consumed_value_piasters::text AS consumed_value, cc.remainder_value_piasters::text AS remainder_value,
        cc.cost_status, o.source_purchase_id, o.book_value_piasters::text AS source_value, o.material_id,
        o.width::text AS source_width, o.length::text AS source_length
      FROM offcut_cut_confirmations cc JOIN offcuts o ON o.id=cc.source_offcut_id WHERE cc.id=$1 FOR UPDATE OF cc,o`,
    [confirmationId])).rows[0];
    if (!confirmation || confirmation.cost_status !== 'pending' || !confirmation.source_purchase_id) {
      throw new DomainError('OFFCUT_COST_REVIEW_NOT_PENDING', 409, 'تأكيد القص ملوش تكلفة مشتراة معلقة للمراجعة.');
    }
    const consumedValue = BigInt(confirmation.consumed_value);
    const remainderValue = BigInt(confirmation.remainder_value);
    const sourceValue = BigInt(confirmation.source_value);
    if (consumedValue + remainderValue !== sourceValue) throw new DomainError('OFFCUT_COST_RECONCILIATION_REQUIRED', 409, 'قيمة القص والباقي مش متطابقة مع التكلفة الدفترية للمصدر.');
    const sourceAllocation = (await tx.query(`SELECT id, purchase_id, quantity::text AS quantity, amount_piasters::text AS amount
      FROM workshop_material_cost_allocations WHERE purchase_id=$1 AND offcut_id=$2 AND allocation_kind='offcut' AND status='posted' FOR UPDATE`,
    [confirmation.source_purchase_id, confirmation.source_offcut_id])).rows[0];
    if (!sourceAllocation || sourceAllocation.amount !== confirmation.source_value) {
      throw new DomainError('OFFCUT_COST_SOURCE_INVALID', 409, 'تخصيص تكلفة الباقي الأصلي محتاج مراجعة.');
    }
    let pieces=(await tx.query(`SELECT o.id,o.material_id,o.source_purchase_id,o.book_value_piasters::text AS value,
      o.width::text AS width,o.length::text AS length FROM offcut_cut_remainders r JOIN offcuts o ON o.id=r.offcut_id
      WHERE r.confirmation_id=$1 ORDER BY r.position FOR UPDATE OF o`,[confirmationId])).rows;
    if (!pieces.length && confirmation.remainder_offcut_id) {
      pieces=(await tx.query(`SELECT id,material_id,source_purchase_id,book_value_piasters::text AS value,
        width::text AS width,length::text AS length FROM offcuts WHERE id=$1 FOR UPDATE`,[confirmation.remainder_offcut_id])).rows;
    }
    if (pieces.some(p=>p.material_id!==confirmation.material_id || p.source_purchase_id!==confirmation.source_purchase_id)
        || pieces.reduce((sum,p)=>sum+BigInt(p.value),0n)!==remainderValue) {
      throw new DomainError('OFFCUT_COST_REMAINDER_INVALID', 409, 'فيه قيمة باقية من غير سجل مخزني مطابق.');
    }
    const sourceWidth = parseFixed(confirmation.source_width, DIMENSION_SCALE, 6);
    const sourceLength = parseFixed(confirmation.source_length, DIMENSION_SCALE, 6);
    const sourceArea = areaScaled(sourceWidth, sourceLength);
    const remainderArea = pieces.filter(p=>BigInt(p.value)>0n).reduce((sum,p)=>sum+
      areaScaled(parseFixed(p.width,DIMENSION_SCALE,6),parseFixed(p.length,DIMENSION_SCALE,6)),0n);
    const sourceQuantity = parseFixed(sourceAllocation.quantity, QTY_SCALE, 4);
    const remainderQuantity = remainderValue === 0n ? 0n : roundRatio(sourceQuantity, remainderArea, sourceArea);
    const consumedQuantity = sourceQuantity - remainderQuantity;
    if (consumedQuantity <= 0n || (remainderValue > 0n && remainderQuantity <= 0n)) {
      throw new DomainError('OFFCUT_COST_SPLIT_PRECISION', 409, 'تقسيم كمية الشراء على الباقي أدق من دقة التسجيل؛ يلزم تصحيح مصدر الكمية أو تسجيل الباقي كهالك.');
    }
    const periodId = await openPeriod(tx);
    const expenseAccount = await mappedAccount(tx, 'workshop_material_consumption', 'expense');
    const inventoryAccount = await mappedAccount(tx, 'inventory_materials', 'asset');
    await tx.query("UPDATE workshop_material_cost_allocations SET status='reversed' WHERE id=$1 AND status='posted'", [sourceAllocation.id]);
    await tx.query(`INSERT INTO workshop_material_cost_allocations (id, purchase_id, material_id, allocation_kind, workshop_order_id,
        quantity, amount_piasters, reason, operation_id, allocated_by, allocated_at, status, reversal_of)
      VALUES ($1,$2,$3,'consumption',$4,$5,$6,$7,$8,$9,NOW(),'posted',$10)`,
    [randomUUID(), confirmation.source_purchase_id, confirmation.material_id, confirmation.workshop_order_id,
      formatQuantity(consumedQuantity), consumedValue.toString(), 'Confirmed offcut consumption', randomUUID(), actor.userId, sourceAllocation.id]);
    let remainingQuantity=remainderQuantity, remainingArea=remainderArea;
    for (const [index,piece] of pieces.entries()) {
      const area=areaScaled(parseFixed(piece.width,DIMENSION_SCALE,6),parseFixed(piece.length,DIMENSION_SCALE,6));
      if (BigInt(piece.value)===0n) {
        await tx.query('UPDATE offcuts SET source_purchase_id=NULL WHERE id=$1',[piece.id]);
        continue;
      }
      const quantity=area===remainingArea ? remainingQuantity : roundRatio(remainingQuantity,area,remainingArea);
      remainingQuantity-=quantity; remainingArea-=area;
      if (quantity<=0n) throw new DomainError('OFFCUT_COST_SPLIT_PRECISION',409,'كمية الباقي أدق من دقة التسجيل.');
      await tx.query(`INSERT INTO workshop_material_cost_allocations (id, purchase_id, material_id, allocation_kind, offcut_id,
          quantity, amount_piasters, reason, operation_id, allocated_by, allocated_at, status, reversal_of)
        VALUES ($1,$2,$3,'offcut',$4,$5,$6,$7,$8,$9,NOW(),'posted',$10)`,
      [randomUUID(), confirmation.source_purchase_id, confirmation.material_id, piece.id,
        formatQuantity(quantity), piece.value, 'Confirmed usable remainder', randomUUID(), actor.userId, sourceAllocation.id]);
    }
    await insertConsumptionJournal(tx, { actor, periodId, workshopOrderId: confirmation.workshop_order_id,
      amountPiasters: consumedValue, expenseAccount, inventoryAccount });
    const updated = await tx.query(`UPDATE offcut_cut_confirmations SET cost_status='posted', cost_reviewed_by=$2,
        cost_reviewed_at=NOW(), cost_operation_id=$3 WHERE id=$1 AND cost_status='pending' RETURNING id`,
    [confirmationId, actor.userId, actor.operationId]);
    if (!updated.rows[0]) throw new DomainError('OFFCUT_COST_REVIEW_RACE', 409, 'حالة مراجعة تكلفة القص اتغيرت قبل الترحيل.');
    await tx.query(`INSERT INTO audit_log (id, actor_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
      VALUES ($1,$2,$3,'workshop.offcut.cost.post','offcut_cut_confirmation',$4,NOW(),$5::jsonb)`,
    [randomUUID(), actor.userId, actor.operationId, confirmationId, JSON.stringify({ sourcePurchaseId: confirmation.source_purchase_id,
      consumedValuePiasters: consumedValue.toString(), remainderValuePiasters: remainderValue.toString(), costStatus: 'posted' })]);
    return Object.freeze({ status: 'applied', duplicate: false, confirmationId, costStatus: 'posted',
      consumedValuePiasters: consumedValue.toString(), remainderValuePiasters: remainderValue.toString() });
  });
}
