import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { getWorkshopCostComparison } from './cost-comparison-service.mjs';

export async function decideWorkshopFinalCost(tx, actor, input) {
  if (actor?.role !== 'admin' || !actor.userId) {
    throw new DomainError('FORBIDDEN', 403, 'اعتماد التكلفة متاح للأدمن فقط.');
  }
  const orderId = input?.workshopOrderId;
  const action = input?.action;
  const reason = String(input?.reason ?? '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId ?? '') || !['finalized', 'reopened'].includes(action) || reason.length < 3) {
    throw new DomainError('COST_APPROVAL_INVALID', 400, 'حدد الأمر والإجراء وسبب التسوية.');
  }
  const order = (await tx.query('SELECT id, status FROM workshop_orders WHERE id=$1 FOR UPDATE', [orderId])).rows[0];
  if (!order) throw new DomainError('WORKSHOP_ORDER_NOT_FOUND', 404, 'أمر الورشة غير موجود.');
  const last = (await tx.query(`SELECT action FROM workshop_cost_approvals
    WHERE workshop_order_id=$1 ORDER BY sequence_number DESC LIMIT 1`, [orderId])).rows[0];
  if (action === 'reopened' && last?.action !== 'finalized') {
    throw new DomainError('COST_NOT_FINALIZED', 409, 'لا توجد تسوية نهائية لإعادة فتحها.');
  }
  if (action === 'finalized') {
    if (order.status !== 'delivered' || last?.action === 'finalized') {
      throw new DomainError('COST_NOT_READY', 409, 'سلّم الطلب وأعد فتح التسوية السابقة عند الحاجة.');
    }
    const pending = (await tx.query(`SELECT
      EXISTS(SELECT 1 FROM material_shortages WHERE workshop_order_id=$1 AND status='open') OR
      EXISTS(SELECT 1 FROM workshop_material_issues WHERE workshop_order_id=$1 AND status='open') OR
      EXISTS(SELECT 1 FROM workshop_defect_cases WHERE workshop_order_id=$1 AND status='open') OR
      EXISTS(SELECT 1 FROM workshop_production_events e WHERE e.workshop_order_id=$1 AND e.kind='rework_open'
        AND NOT EXISTS(SELECT 1 FROM workshop_rework_cost_reviews r WHERE r.cycle_id=e.cycle_id)) OR
      EXISTS(SELECT 1 FROM workshop_excess_reviews r JOIN workshop_production_events e ON e.id=r.production_event_id
        WHERE e.workshop_order_id=$1 AND r.reviewed_by IS NULL) OR
      EXISTS(SELECT 1 FROM order_extra_costs WHERE workshop_order_id=$1 AND approved_by IS NULL AND rejected_by IS NULL) AS pending`, [orderId])).rows[0].pending;
    if (pending) throw new DomainError('COST_PENDING_ITEMS', 409, 'سوّ عجز الخامات وحالات العيوب والتكاليف المعلقة أولًا.');
  }
  const comparison = await getWorkshopCostComparison(tx, { ...actor, permissionCodes: ['finance.manage'] }, { workshopOrderId: orderId });
  const row = comparison.orders[0];
  if (!row) throw new DomainError('COST_NOT_AVAILABLE', 409, 'لا توجد بيانات تكلفة قابلة للتسوية.');
  function approvedAmount(value, estimate, field) {
    if (value == null || value === '') {
      if (action==='finalized' && BigInt(estimate)>0n) {
        throw new DomainError('COST_COMPONENT_REVIEW_REQUIRED',409,'راجع قيمة '+field+' واعتمدها صراحة قبل إغلاق التكلفة.');
      }
      return 0n;
    }
    const text=String(value);
    if (!/^(0|[1-9]\d{0,17})$/.test(text)) throw new DomainError('COST_APPROVAL_INVALID',400,'قيمة التسوية غير صالحة.');
    return BigInt(text);
  }
  const overhead=action==='finalized' ? approvedAmount(input.allocatedOverheadPiasters,row.estimatedOverheadPiasters,'مخصص التشغيل') : BigInt(row.allocatedOverheadPiasters);
  const shipping=action==='finalized' ? approvedAmount(input.shippingCostPiasters,row.estimatedShippingCostPiasters,'تكلفة الشحن') : BigInt(row.shippingCostPiasters);
  if(action==='finalized') {
    const posted=(await tx.query(`SELECT COALESCE(SUM(e.amount_piasters),0)::text AS n
      FROM active_workshop_shipment_events e JOIN deliveries d ON d.id=e.delivery_id
      WHERE d.workshop_order_id=$1 AND e.kind='cost_approve'`,[orderId])).rows[0].n;
    if(BigInt(posted)>0n && shipping!==BigInt(posted))
      throw new DomainError('COST_SHIPPING_POSTED_MISMATCH',409,'تكلفة الشحن مرحلة محاسبيًا. راجع تسويتها قبل اعتماد تكلفة الأمر.');
  }
  const total=BigInt(row.postedDirectCostPiasters)+overhead+shipping;
  const id = randomUUID();
  await tx.query(`INSERT INTO workshop_cost_approvals
    (id, workshop_order_id, action, revenue_piasters, cost_piasters, reason, actor_id, operation_id,allocated_overhead_piasters,shipping_cost_piasters,other_income_piasters)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
  [id, orderId, action, row.quotedRevenuePiasters, total.toString(), reason, actor.userId, actor.operationId,overhead.toString(),shipping.toString(),row.approvedCompensationPiasters]);
  await tx.query(`INSERT INTO audit_log (id, actor_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
    VALUES ($1,$2,$3,'workshop.cost.decision','workshop_order',$4,NOW(),$5::jsonb)`,
  [randomUUID(), actor.userId, actor.operationId, orderId, JSON.stringify({ action, reason, costPiasters: total.toString(),
    allocatedOverheadPiasters:overhead.toString(),shippingCostPiasters:shipping.toString(),revenuePiasters: row.quotedRevenuePiasters })]);
  return Object.freeze({ status: 'applied', entityVersion: 1, workshopOrderId: orderId, action, approvalId: id });
}
