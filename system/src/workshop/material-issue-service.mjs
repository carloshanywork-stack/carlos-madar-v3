import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { lockWorkshopMaterial, availableWorkshopMaterial } from '../finance/workshop-material-availability.mjs';

const SCALE=10000n;
const parse=v=>{
  const normalized=String(v).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
  const m=/^(0|[1-9]\d{0,13})(?:\.(\d{1,4}))?$/.exec(normalized);
  if (!m) throw new DomainError('WORKSHOP_ISSUE_QUANTITY_INVALID',400,'كمية الخامة غير صالحة.');
  return BigInt(m[1])*SCALE+BigInt((m[2]??'').padEnd(4,'0'));
};
const format=n=>`${n/SCALE}.${(n%SCALE).toString().padStart(4,'0')}`;

// Called in the same transaction as the transition to manufacturing.
export async function issueWorkshopMaterials(tx,actor,quoteVersionId) {
  const plan=(await tx.query("SELECT id FROM workshop_cut_plan_revisions WHERE workshop_order_id=$1 AND status='selected' ORDER BY revision DESC LIMIT 1",[actor.entityId])).rows[0];
  const plannedSources=plan?(await tx.query("SELECT material_id,source_kind,allocation_id,source_quantity::text AS quantity FROM workshop_cut_plan_sources WHERE plan_id=$1 AND status='reserved'",[plan.id])).rows:[];
  await tx.query(`INSERT INTO workshop_customer_material_receipts(component_id,workshop_order_id,quantity)
    SELECT ic.id,$2,ic.quantity FROM quote_items qi JOIN item_components ic ON ic.quote_item_id=qi.id
    WHERE qi.quote_version_id=$1 AND ic.dimensions->>'customerOwned'='true'
    ON CONFLICT (component_id) DO NOTHING`,[quoteVersionId,actor.entityId]);
  const lines=(await tx.query(`SELECT m.id,m.unit,SUM(ic.quantity)::text AS quantity
    FROM quote_items qi JOIN item_components ic ON ic.quote_item_id=qi.id JOIN materials m ON m.id=ic.material_id
    WHERE qi.quote_version_id=$1 AND COALESCE(ic.dimensions->>'customerOwned','false')<>'true'
    GROUP BY m.id,m.unit ORDER BY m.id`,[quoteVersionId])).rows;
  const result=[];
  for (const line of lines) {
    await lockWorkshopMaterial(tx,line.id);
    const sources=(await tx.query(`SELECT oa.id,a.quantity::text AS quantity,a.amount_piasters::text AS value
      FROM offcut_allocations oa JOIN offcuts o ON o.id=oa.offcut_id
      LEFT JOIN workshop_material_cost_allocations a ON a.offcut_id=o.id AND a.allocation_kind='offcut' AND a.status='posted'
      WHERE oa.workshop_order_id=$1 AND o.material_id=$2 AND oa.status='reserved' FOR UPDATE OF oa,o`,[actor.entityId,line.id])).rows;
    if (sources.some(s=>s.quantity==null)) throw new DomainError('WORKSHOP_OFFCUT_COST_REQUIRED',409,'راجع تكلفة الباقي المحجوز قبل بدء التصنيع.');
    const reserved=sources.reduce((n,s)=>n+parse(s.quantity),0n), requested=parse(line.quantity);
    const planLines=plannedSources.filter(s=>s.material_id===line.id);
    if(planLines.length&&sources.some(s=>!planLines.some(p=>p.allocation_id===s.id)))
      throw new DomainError('WORKSHOP_PLAN_SOURCE_CONFLICT',409,'فيه حجز خارج مخطط القص المعتمد.');
    const newRequired=requested>reserved ? requested-reserved : 0n;
    const newPlanned=planLines.length ? planLines.filter(s=>s.source_kind==='purchase').reduce((n,s)=>n+parse(s.quantity),0n)
      : line.unit==='sheet' ? ((newRequired+SCALE-1n)/SCALE)*SCALE : newRequired;
    const planned=reserved+newPlanned;
    if (!planned) continue;
    const available=await availableWorkshopMaterial(tx,line.id,actor.entityId);
    const newIssued=available<newPlanned ? available : newPlanned, issued=reserved+newIssued, missing=planned-issued;
    let shortageId=null;
    if (missing>0n) {
      const price=(await tx.query(`SELECT id,price_piasters::text AS price FROM material_prices WHERE material_id=$1
        AND price_kind='actual' AND unit=$2 AND approved_by IS NOT NULL AND effective_from<=NOW()
        ORDER BY effective_from DESC,id DESC LIMIT 1`,[line.id,line.unit])).rows[0];
      shortageId=randomUUID();
      const estimated=price?.price && BigInt(price.price)>0n ? (BigInt(price.price)*missing+SCALE/2n)/SCALE : null;
      await tx.query(`INSERT INTO material_shortages (id,workshop_order_id,material_id,shortage_quantity,cost_status,
        estimated_cost_piasters,status,recorded_by,recorded_at,source_price_id,unit_cost_piasters) VALUES ($1,$2,$3,$4,$5,$6,'open',$7,NOW(),$8,$9)`,
      [shortageId,actor.entityId,line.id,format(missing),estimated && estimated>0n ? 'estimated_last_known' : 'unknown',
        estimated && estimated>0n ? estimated.toString() : null,actor.userId,
        estimated && estimated>0n ? price.id : null,estimated && estimated>0n ? price.price : null]);
    }
    const issueId=randomUUID();
    await tx.query(`INSERT INTO workshop_material_issues (id,workshop_order_id,material_id,planned_quantity,issued_quantity,shortage_id,status)
      VALUES ($1,$2,$3,$4,$5,$6,'open')`,[issueId,actor.entityId,line.id,format(planned),format(issued),shortageId]);
    for(const s of sources) await tx.query(`INSERT INTO workshop_issued_offcut_sources(issue_id,allocation_id,source_quantity,source_value_piasters)
      VALUES ($1,$2,$3,$4)`,[issueId,s.id,s.quantity,s.value]);
    result.push({materialId:line.id,planned:format(planned),issued:format(issued),shortage:format(missing)});
  }
  return result;
}

// Finance allocations and independently recorded offcuts must reconcile to the issued source quantity.
export async function reconcileWorkshopMaterialIssue(tx,actor,input) {
  if (actor?.role!=='admin' || actor.requiredPermission!=='finance.manage' || actor.entityType!=='workshop_material_issue') {
    throw new DomainError('WORKSHOP_ISSUE_FORBIDDEN',403,'تسوية صرف الخامات للأدمن فقط.');
  }
  if (!input || Object.keys(input).some(k=>!['consumed','scrap','returned','offcutIds','reason'].includes(k))
      || typeof input.reason!=='string' || input.reason.trim().length<3 || !Array.isArray(input.offcutIds)
      || new Set(input.offcutIds).size!==input.offcutIds.length) throw new DomainError('WORKSHOP_ISSUE_INVALID',400,'بيانات التسوية غير صالحة.');
  const consumed=parse(input.consumed), scrap=parse(input.scrap), returned=parse(input.returned);
  const issue=(await tx.query(`SELECT i.*,m.unit,w.status AS order_status FROM workshop_material_issues i
    JOIN materials m ON m.id=i.material_id JOIN workshop_orders w ON w.id=i.workshop_order_id
    WHERE i.id=$1 FOR UPDATE OF i`,[actor.entityId])).rows[0];
  if (!issue || issue.status!=='open') throw new DomainError('WORKSHOP_ISSUE_NOT_OPEN',409,'صرف الخامة مش مفتوح للتسوية.');
  await lockWorkshopMaterial(tx,issue.material_id);
  const pending=(await tx.query(`SELECT 1 FROM workshop_issued_offcut_sources s JOIN offcut_allocations a ON a.id=s.allocation_id
    LEFT JOIN offcut_cut_confirmations c ON c.allocation_id=a.id WHERE s.issue_id=$1
    AND NOT ($2 AND a.status IN ('released','cancelled'))
    AND (a.status<>'consumed' OR c.id IS NULL OR c.cost_status<>'posted') LIMIT 1`,[issue.id,issue.order_status==='cancelled'])).rows[0];
  if(pending) throw new DomainError('WORKSHOP_OFFCUT_COST_PENDING',409,'أكد قص البواقي ورحّل تكلفتها قبل تسوية الصرف.');
  if (issue.unit==='sheet' && returned%SCALE!==0n) throw new DomainError('WORKSHOP_RETURN_REQUIRES_OFFCUT',409,'الجزء غير الكامل يتسجل كباقٍ بمقاسه وكمية مصدره.');
  const allocations=(await tx.query(`SELECT COALESCE(SUM(quantity),0)::text AS quantity FROM workshop_material_cost_allocations
    WHERE workshop_order_id=$1 AND material_id=$2 AND allocation_kind='consumption' AND status='posted'`,[issue.workshop_order_id,issue.material_id])).rows[0];
  if (parse(allocations.quantity)!==consumed+scrap) throw new DomainError('WORKSHOP_ISSUE_COST_MISMATCH',409,'سجّل تكلفة المستهلك والهالك على الأمر قبل التسوية.');
  let offcutQuantity=0n;
  for (const id of input.offcutIds) {
    if (typeof id!=='string' || !/^[0-9a-f-]{36}$/i.test(id)) throw new DomainError('WORKSHOP_ISSUE_INVALID',400,'معرّف الباقي غير صالح.');
    const offcut=(await tx.query(`SELECT a.quantity::text AS quantity FROM workshop_material_cost_allocations a
      JOIN offcuts o ON o.id=a.offcut_id WHERE a.offcut_id=$1 AND a.material_id=$2 AND a.allocation_kind='offcut'
      AND a.status='posted' AND ((o.origin_type='workshop_order' AND o.origin_id=$3) OR EXISTS(
        SELECT 1 FROM offcut_cut_remainders r JOIN offcut_cut_confirmations c ON c.id=r.confirmation_id
        WHERE r.offcut_id=o.id AND c.workshop_order_id=$3 AND c.cost_status='posted'))`,[id,issue.material_id,issue.workshop_order_id])).rows[0];
    if (!offcut) throw new DomainError('WORKSHOP_ISSUE_OFFCUT_MISMATCH',409,'الباقي لازم يكون مرتبطًا بالأمر وتكلفته مرحلة.');
    offcutQuantity+=parse(offcut.quantity);
  }
  const accounted=consumed+scrap+returned+offcutQuantity;
  const released=(await tx.query(`SELECT COALESCE(SUM(s.source_quantity),0)::text AS n FROM workshop_issued_offcut_sources s
    JOIN offcut_allocations a ON a.id=s.allocation_id WHERE s.issue_id=$1 AND a.status IN ('released','cancelled')`,[issue.id])).rows[0].n;
  const planned=parse(issue.planned_quantity), issued=parse(issue.issued_quantity)-parse(released);
  const cancelled=issue.order_status==='cancelled';
  // Cancellation can close an unpurchased shortage. Previously issued
  // quantities still require an explicit return, consumption, scrap or offcut.
  if (cancelled ? (accounted<issued || accounted>planned) : accounted!==planned) {
    throw new DomainError('WORKSHOP_ISSUE_BALANCE_MISMATCH',409,'المستهلك والهالك والمرتجع والبواقي لازم يساووا الكمية المطلوبة.');
  }
  if (issue.shortage_id) {
    // A shortage can only close after actual consumption/offcut allocations exist.
    if (!cancelled && consumed+scrap+offcutQuantity<planned) throw new DomainError('WORKSHOP_SHORTAGE_UNRESOLVED',409,'سوّي مصدر العجز قبل إغلاق الصرف.');
    await tx.query("UPDATE material_shortages SET status='resolved',resolved_at=NOW(),resolution_note=$2 WHERE id=$1",[issue.shortage_id,input.reason.trim()]);
  }
  await tx.query(`UPDATE workshop_material_issues SET status='reconciled',actual_consumed=$2,scrap_quantity=$3,
    returned_quantity=$4,reconciliation=$5::jsonb,reconciled_by=$6,reconciled_at=NOW() WHERE id=$1`,
  [issue.id,format(consumed),format(scrap),format(returned),JSON.stringify({offcutIds:input.offcutIds,reason:input.reason.trim(),
    cancelledUnissued:cancelled ? format(planned-accounted) : '0.0000'}),actor.userId]);
  await tx.query(`INSERT INTO audit_log (id,actor_id,device_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES ($1,$2,$3,$4,'workshop.material_issue.reconciled','workshop_material_issue',$5,NOW(),$6::jsonb)`,
  [randomUUID(),actor.userId,actor.deviceId,actor.operationId,issue.id,JSON.stringify(input)]);
  return {status:'applied',issueId:issue.id,entityVersion:1};
}
