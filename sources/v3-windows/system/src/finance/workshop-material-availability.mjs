import { purchaseAvailableAfterQuality } from './material-quality-service.mjs';
import { DomainError } from '../core/api-errors.mjs';

const scale=10000n;
const quantity=v=>{
  const [whole,fraction='']=String(v).split('.');
  return BigInt(whole)*scale+BigInt(fraction.padEnd(4,'0') || '0');
};

// All workshop issue and cost-allocation writers take this lock before reading balances.
export async function lockWorkshopMaterial(tx,materialId) {
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`madar_workshop_issue:${materialId}`]);
}

export async function availableWorkshopMaterial(tx,materialId,exceptOrderId=null) {
  const purchases=(await tx.query(`SELECT id,quantity::text AS quantity,total_piasters::text AS total_piasters
    FROM workshop_material_purchases WHERE material_id=$1 AND status='posted'`,[materialId])).rows;
  let available=0n;
  for (const p of purchases) {
    const a=(await tx.query(`SELECT COALESCE(SUM(quantity),0)::text AS quantity,COALESCE(SUM(amount_piasters),0)::text AS total
      FROM workshop_material_cost_allocations WHERE purchase_id=$1 AND status='posted'`,[p.id])).rows[0];
    available+=(await purchaseAvailableAfterQuality(tx,p,a)).quantity;
  }
  const reserved=(await tx.query(`SELECT COALESCE(SUM(GREATEST(i.issued_quantity - COALESCE((
      SELECT SUM(s.source_quantity) FROM workshop_issued_offcut_sources s WHERE s.issue_id=i.id
    ),0) - COALESCE((
      SELECT SUM(a.quantity) FROM workshop_material_cost_allocations a LEFT JOIN offcuts o ON o.id=a.offcut_id
      WHERE a.material_id=i.material_id AND a.status='posted' AND (a.workshop_order_id=i.workshop_order_id
        OR (o.origin_type='workshop_order' AND o.origin_id=i.workshop_order_id))
      AND NOT EXISTS(SELECT 1 FROM workshop_issued_offcut_sources s JOIN offcut_allocations oa ON oa.id=s.allocation_id
        JOIN workshop_material_cost_allocations original ON original.offcut_id=oa.offcut_id AND original.allocation_kind='offcut'
        WHERE s.issue_id=i.id AND a.reversal_of=original.id)
    ),0),0)),0)::text AS quantity FROM workshop_material_issues i
    WHERE i.material_id=$1 AND i.status='open' AND ($2::uuid IS NULL OR i.workshop_order_id<>$2)`,[materialId,exceptOrderId])).rows[0];
  const queued=(await tx.query(`SELECT COALESCE(SUM(s.source_quantity),0)::text AS quantity FROM workshop_cut_plan_sources s
    JOIN workshop_cut_plan_revisions p ON p.id=s.plan_id WHERE s.material_id=$1 AND s.source_kind='purchase' AND s.status='reserved'
    AND ($2::uuid IS NULL OR p.workshop_order_id<>$2) AND NOT EXISTS(SELECT 1 FROM workshop_material_issues i
      WHERE i.workshop_order_id=p.workshop_order_id AND i.material_id=s.material_id AND i.status='open')`,[materialId,exceptOrderId])).rows[0].quantity;
  const held=quantity(reserved.quantity)+quantity(queued);
  return available>held ? available-held : 0n;
}

export async function assertWorkshopMaterialAvailable(tx,materialId,requested,orderId=null) {
  await lockWorkshopMaterial(tx,materialId);
  if (requested>await availableWorkshopMaterial(tx,materialId,orderId)) {
    throw new DomainError('WORKSHOP_MATERIAL_RESERVED',409,'الكمية متاحة لأوامر ورشة أخرى؛ سوّي الصرف المحجوز أولًا.');
  }
}
