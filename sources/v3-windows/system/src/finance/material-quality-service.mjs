import { accountMappingRequired } from './account-mapping-policy.mjs';
import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { ensureOpenAccountingPeriod } from './open-period.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SCALE = 10000n;
// The dispatcher already owns a transaction. Direct callers may supply an adapter.
function inTransaction(db, callback) {
  return typeof db.transaction === 'function' ? db.transaction(callback) : callback(db);
}
function scaled(value) {
  const m = /^(0|[1-9]\d{0,13})(?:\.(\d{1,4}))?$/.exec(String(value));
  if (!m) throw new DomainError('QUALITY_QUANTITY_INVALID', 400, 'الكمية لازم تكون رقمًا موجبًا لحد أربع خانات عشرية.');
  return BigInt(m[1]) * SCALE + BigInt((m[2] ?? '').padEnd(4, '0') || '0');
}
function format(n) { return `${n / SCALE}.${(n % SCALE).toString().padStart(4, '0')}`; }
function identifier(value) {
  if (!UUID.test(value ?? '')) throw new DomainError('QUALITY_ID_INVALID', 400, 'معرّف المراجعة أو الخامة غير صالح.');
  return value;
}
function reason(value) {
  const result = String(value ?? '').trim();
  if (result.length < 3 || result.length > 500) throw new DomainError('QUALITY_REASON_REQUIRED', 400, 'اكتب سببًا واضحًا للمراجعة.');
  return result;
}
function authorize(actor, adminOnly = false) {
  if (!UUID.test(actor?.userId ?? '') || !UUID.test(actor?.operationId ?? '') || !UUID.test(actor?.entityId ?? '')
      || !['admin','operations'].includes(actor.role) || (adminOnly && actor.role !== 'admin')) {
    throw new DomainError('QUALITY_FORBIDDEN', 403, 'صلاحية مراجعة الخامة غير متاحة.');
  }
}
async function audit(tx, actor, action, id, data) {
  await tx.query(`INSERT INTO audit_log (id,actor_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES ($1,$2,$3,$4,'material_quality_review',$5,NOW(),$6::jsonb)`,
  [randomUUID(),actor.userId,actor.operationId,action,id,JSON.stringify(data)]);
}

// Call with the purchase row locked. Pending and scrapped quantities cannot be allocated.
export async function purchaseAvailableAfterQuality(tx, purchase, allocated) {
  const held = (await tx.query(`SELECT COALESCE(SUM(quantity),0)::text AS quantity,
    COALESCE(SUM(value_piasters),0)::text AS value FROM material_quality_reviews
    WHERE purchase_id=$1 AND status IN ('pending','scrapped')`, [purchase.id])).rows[0];
  const quantity = scaled(purchase.quantity) - scaled(allocated.quantity) - scaled(held.quantity);
  const value = BigInt(purchase.total_piasters) - BigInt(allocated.total) - BigInt(held.value);
  if (quantity < 0n || value < 0n) throw new DomainError('QUALITY_BALANCE_INVALID', 409, 'رصيد الخامة محتاج مراجعة.');
  return { quantity, value };
}
export function proportionalQualityValue(value, quantity, availableQuantity) {
  return quantity === availableQuantity ? value : (value * quantity + availableQuantity / 2n) / availableQuantity;
}

export async function reportMaterialQuality(db, actor, input) {
  authorize(actor);
  const purchaseId = input?.purchaseId ? identifier(input.purchaseId) : null;
  const offcutId = input?.offcutId ? identifier(input.offcutId) : null;
  if (Boolean(purchaseId) === Boolean(offcutId)) throw new DomainError('QUALITY_TARGET_REQUIRED', 400, 'اختار شراء خامة أو باقي واحد.');
  const why = reason(input.reason);
  const qty = purchaseId ? scaled(input.quantity) : null;
  if (qty !== null && qty <= 0n) throw new DomainError('QUALITY_QUANTITY_INVALID', 400, 'الكمية لازم تكون أكبر من صفر.');
  const observations = { condition: String(input.condition ?? '').trim().slice(0,200),
    widthMm: String(input.widthMm ?? '').trim().slice(0,40), lengthMm: String(input.lengthMm ?? '').trim().slice(0,40) };
  if (offcutId && (!observations.condition || !/^\d+(?:\.\d{1,6})?$/.test(observations.widthMm)
      || !/^\d+(?:\.\d{1,6})?$/.test(observations.lengthMm)
      || Number(observations.widthMm) <= 0 || Number(observations.lengthMm) <= 0)) {
    throw new DomainError('QUALITY_OBSERVATIONS_REQUIRED', 400, 'سجل مقاسات الباقي وحالته.');
  }
  return inTransaction(db, async (tx) => {
    const prior = (await tx.query('SELECT * FROM material_quality_reviews WHERE report_operation_id=$1', [actor.operationId])).rows[0];
    if (prior) {
      if (prior.id !== actor.entityId || prior.purchase_id !== purchaseId || prior.offcut_id !== offcutId
          || prior.reason !== why || (qty !== null && scaled(prior.quantity) !== qty)
          || Object.keys(observations).some((key) => prior.observations?.[key] !== observations[key])) {
        throw new DomainError('QUALITY_OPERATION_REUSED', 409, 'معرّف العملية مستخدم بتفاصيل مختلفة.');
      }
      return { status: 'applied', entityVersion: 1, duplicate: true, reviewId: prior.id };
    }
    let value;
    if (purchaseId) {
      const p = (await tx.query('SELECT id,quantity::text AS quantity,total_piasters::text AS total_piasters,status FROM workshop_material_purchases WHERE id=$1 FOR UPDATE', [purchaseId])).rows[0];
      if (!p || p.status !== 'posted') throw new DomainError('QUALITY_PURCHASE_UNAVAILABLE', 409, 'الشراء غير متاح للمراجعة.');
      const allocated = (await tx.query("SELECT COALESCE(SUM(quantity),0)::text AS quantity,COALESCE(SUM(amount_piasters),0)::text AS total FROM workshop_material_cost_allocations WHERE purchase_id=$1 AND status='posted'", [purchaseId])).rows[0];
      const available = await purchaseAvailableAfterQuality(tx, p, allocated);
      if (qty > available.quantity) throw new DomainError('QUALITY_QUANTITY_UNAVAILABLE', 409, 'الكمية المتاحة للمراجعة أقل من المطلوبة.');
      value = proportionalQualityValue(available.value, qty, available.quantity);
    } else {
      const o = (await tx.query('SELECT status,book_value_piasters::text AS value FROM offcuts WHERE id=$1 FOR UPDATE', [offcutId])).rows[0];
      if (!o || o.status !== 'available') throw new DomainError('QUALITY_OFFCUT_UNAVAILABLE', 409, 'الباقي غير متاح للعزل.');
      value = BigInt(o.value);
      await tx.query("UPDATE offcuts SET status='review',version=version+1 WHERE id=$1", [offcutId]);
    }
    await tx.query(`INSERT INTO material_quality_reviews
      (id,purchase_id,offcut_id,quantity,value_piasters,observations,reason,status,reported_by,report_operation_id)
      VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,'pending',$8,$9)`,
    [actor.entityId,purchaseId,offcutId,qty === null ? null : format(qty),value.toString(),JSON.stringify(observations),why,actor.userId,actor.operationId]);
    await audit(tx, actor, 'inventory.quality.report', actor.entityId, { purchaseId,offcutId,quantity:qty === null ? null : format(qty),observations,reason:why });
    return { status:'applied',entityVersion:1,duplicate:false,reviewId:actor.entityId };
  });
}

export async function decideMaterialQuality(db, actor, input) {
  authorize(actor, true);
  const id = identifier(input?.reviewId);
  const why = reason(input?.reason);
  const decision = input?.decision;
  if (!['released','scrapped'].includes(decision)) throw new DomainError('QUALITY_DECISION_INVALID', 400, 'اختار الإفراج أو اعتماد الهالك.');
  return inTransaction(db, async (tx) => {
    const r = (await tx.query('SELECT * FROM material_quality_reviews WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!r) throw new DomainError('QUALITY_NOT_FOUND', 404, 'المراجعة غير موجودة.');
    if (r.decision_operation_id === actor.operationId && r.status === decision && r.decision_reason === why)
      return { status:'applied',entityVersion:1,duplicate:true,reviewId:id };
    if (r.status !== 'pending') throw new DomainError('QUALITY_ALREADY_DECIDED', 409, 'المراجعة اتحسمت بالفعل.');
    const target = r.purchase_id
      ? (await tx.query('SELECT id FROM workshop_material_purchases WHERE id=$1 FOR UPDATE', [r.purchase_id])).rows[0]
      : (await tx.query("SELECT id,origin_type,origin_id FROM offcuts WHERE id=$1 AND status='review' FOR UPDATE", [r.offcut_id])).rows[0];
    if (!target) throw new DomainError('QUALITY_TARGET_CHANGED', 409, 'حالة الخامة اتغيرت.');
    const workshopLoss=decision==='scrapped' && target.origin_type==='workshop_order';
    if (workshopLoss && !['manufacturing_error','other'].includes(input.cause))
      throw new DomainError('QUALITY_CAUSE_REQUIRED',400,'حدد سبب تلف باقي أمر الورشة.');
    const value = BigInt(r.value_piasters);
    if (decision === 'scrapped' && value > 0n) {
      const getAccount = async (key, type) => {
        const a = (await tx.query(`SELECT a.id FROM account_mappings m JOIN accounts a ON a.id=m.account_id
          WHERE m.mapping_key=$1 AND m.approved=TRUE AND a.active=TRUE AND a.account_type=$2 FOR SHARE OF m,a`, [key,type])).rows[0];
        if (!a) throw accountMappingRequired(key);
        return a.id;
      };
      const debit = await getAccount('inventory_disposal_loss','expense');
      const credit = await getAccount(r.purchase_id ? 'workshop_materials_unallocated' : 'inventory_materials','asset');
      const day = (await tx.query("SELECT to_char((NOW() AT TIME ZONE 'Africa/Cairo')::date,'YYYY-MM-DD') AS day")).rows[0].day;
      const period = await ensureOpenAccountingPeriod(tx,day,actor.userId);
      const journal = randomUUID();
      await tx.query(`INSERT INTO journal_entries (id,period_id,source_type,source_id,event_id,status,occurred_at,posted_at,posted_by,description)
        VALUES ($1,$2,'material_quality_scrap',$3,$4,'posted',NOW(),NOW(),$5,$6)`, [journal,period,id,actor.operationId,actor.userId,why]);
      for (const [account,d,c] of [[debit,value,0n],[credit,0n,value]]) {
        await tx.query(`INSERT INTO journal_lines (id,journal_entry_id,account_id,debit_piasters,credit_piasters,description)
          VALUES ($1,$2,$3,$4,$5,$6)`,[randomUUID(),journal,account,d.toString(),c.toString(),why]);
      }
    }
    if (r.offcut_id) await tx.query('UPDATE offcuts SET status=$2,version=version+1 WHERE id=$1',
      [r.offcut_id,decision === 'released' ? 'available' : 'scrapped']);
    if (workshopLoss && input.cause==='manufacturing_error') {
      await tx.query(`INSERT INTO workshop_production_variances
        (id,workshop_order_id,variance_kind,quantity,description,company_cost_piasters,recorded_by,recorded_at,quality_review_id)
        VALUES ($1,$2,'manufacturing_loss',1,$3,$4,$5,NOW(),$6)`,
      [randomUUID(),target.origin_id,why,value.toString(),actor.userId,id]);
    }
    await tx.query(`UPDATE material_quality_reviews SET status=$2,decided_by=$3,decided_at=NOW(),decision_reason=$4,
      decision_operation_id=$5 WHERE id=$1`,[id,decision,actor.userId,why,actor.operationId]);
    await audit(tx,actor,'inventory.quality.decide',id,{decision,reason:why,cause:input.cause??null});
    return {status:'applied',entityVersion:2,duplicate:false,reviewId:id};
  });
}
