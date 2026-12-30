import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { cutRegion, validateResiduals } from './cut-geometry.mjs';
import { postOffcutCutCost } from './offcut-cost-review-service.mjs';
import { lockWorkshopMaterial } from '../finance/workshop-material-availability.mjs';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,msg,status=409)=>{throw new DomainError(code,status,msg);};
const areaText=n=>`${Math.floor(n/2)}${n%2?'.5':''}`;
const ratio=(v,n,d)=>(v*BigInt(n)+BigInt(d)/2n)/BigInt(d);
export async function settlePlannedOffcut(tx,a,input) {
  if(a?.role!=='admin'||a.requiredPermission!=='finance.manage'||a.entityType!=='workshop_order'||
    !['web','windows','admin-android'].includes(a.appCode)||![a.userId,a.deviceId,a.entityId,a.operationId,input?.planId].every(v=>uuid.test(v??'')))
    fail('CUT_OFFCUT_FORBIDDEN','تسوية الباقي للأدمن فقط.',403);
  const why=String(input.reason??'').trim();
  if(why.length<3||why.length>500||input.lossConfirmed!==true||!Number.isSafeInteger(input.planSheetIndex)||input.planSheetIndex<0)
    fail('CUT_OFFCUT_INPUT','أكد الرسم والفقد وسبب التسوية.',400);
  const prior=(await tx.query("SELECT id,workshop_order_id,(geometry_review->'request')=$2::jsonb AS same,confirmed_by FROM offcut_cut_confirmations WHERE operation_id=$1",
    [a.operationId,JSON.stringify(input)])).rows[0];
  if(prior) {
    if(prior.workshop_order_id!==a.entityId||prior.confirmed_by!==a.userId||!prior.same) fail('CUT_OFFCUT_REPLAY','معرّف التسوية مستخدم بتفاصيل مختلفة.');
    return {status:'applied',entityVersion:(await tx.query('SELECT version FROM workshop_orders WHERE id=$1',[a.entityId])).rows[0].version,details:{confirmationId:prior.id}};
  }
  const order=(await tx.query('SELECT approved_quote_version_id,status FROM workshop_orders WHERE id=$1 FOR UPDATE',[a.entityId])).rows[0];
  const plan=(await tx.query("SELECT * FROM workshop_cut_plan_revisions WHERE id=$1 AND workshop_order_id=$2 AND status='selected' FOR UPDATE",[input.planId,a.entityId])).rows[0];
  if(!order||!['in_progress','quality_review'].includes(order.status)||!plan||plan.revision!==input.revision||plan.quote_version_id!==order.approved_quote_version_id)
    fail('CUT_REV_STALE','المخطط أو الأمر اتغير.');
  const sheet=plan.plan.sheets.find(s=>s.sheetIndex===input.planSheetIndex);
  const link=(await tx.query("SELECT * FROM workshop_cut_plan_sources WHERE plan_id=$1 AND sheet_index=$2 AND source_kind='offcut' AND status='reserved' FOR UPDATE",[plan.id,input.planSheetIndex])).rows[0];
  const confirmation=(await tx.query('SELECT 1 FROM workshop_cut_plan_confirmations WHERE plan_id=$1 AND sheet_index=$2',[plan.id,input.planSheetIndex])).rows[0];
  if(!sheet||!link||!confirmation||sheet.source.offcutId!==link.offcut_id) fail('CUT_REV_CONFIRM_REQUIRED','أكد المصدر والقطع من مسؤول الورشة أولًا.');
  await lockWorkshopMaterial(tx,link.material_id);
  const source=(await tx.query(`SELECT o.*,o.width::text AS w,o.length::text AS l,o.remaining_area::text AS area,
    oa.status AS allocation_status FROM offcuts o JOIN offcut_allocations oa ON oa.offcut_id=o.id
    WHERE o.id=$1 AND oa.id=$2 AND oa.workshop_order_id=$3 FOR UPDATE OF o,oa`,[link.offcut_id,link.allocation_id,a.entityId])).rows[0];
  const allocation=(await tx.query("SELECT amount_piasters::text AS value,quantity::text AS quantity FROM workshop_material_cost_allocations WHERE offcut_id=$1 AND allocation_kind='offcut' AND status='posted' FOR UPDATE",[link.offcut_id])).rows[0];
  if(!source||source.status!=='reserved'||source.allocation_status!=='reserved'||!allocation||allocation.value!==String(source.book_value_piasters)||
    allocation.value!==String(link.source_value_piasters)||Number(allocation.quantity)!==Number(link.source_quantity))
    fail('CUT_OFFCUT_COST_REVIEW','قيمة أو حجز الباقي اتغير؛ راجع المصدر قبل التسوية.');
  const w=Number(source.w),l=Number(source.l),shape=source.shape;
  const region=shape.geometry==='rectangle'?cutRegion([[0,0],[w,0],[w,l],[0,l]],[],w,l):
    shape.geometry==='irregular'&&shape.reviewRequired===false?cutRegion(shape.outlineMm,shape.holesMm??[],w,l):null;
  if(!region) fail('CUT_OFFCUT_OUTLINE','الرسم غير معتمد.');
  const parts=sheet.placements.map(p=>({x:p.xMm,y:p.yMm,width:p.occupiedWidthMm,length:p.occupiedLengthMm}));
  const checked=validateResiduals(region,parts,input.remainders??[],w,l);
  const value=BigInt(allocation.value), remValue=ratio(value,checked.remainingArea2,region.area2), consumedValue=value-remValue;
  const adapter={transaction:fn=>fn(tx)},ids=[];let distributed=0n, areaSoFar=0;
  for(const r of checked.regions) {
    areaSoFar+=r.area2;const cumulative=ratio(value,areaSoFar,region.area2),pieceValue=cumulative-distributed;distributed=cumulative;
    if(pieceValue<=0n) fail('CUT_OFFCUT_PRECISION','قيمة الباقي أقل من دقة التسجيل.');
    const id=randomUUID();ids.push(id);
    const xs=r.outlineMm.map(p=>p[0]),ys=r.outlineMm.map(p=>p[1]),x=Math.min(...xs),y=Math.min(...ys),rw=Math.max(...xs)-x,rl=Math.max(...ys)-y;
    const rectangle=!r.holesMm.length&&r.outlineMm.length===4&&r.outlineMm.every(([a,b])=>(a===x||a===x+rw)&&(b===y||b===y+rl));
    const nextShape={dimensionUnit:'mm',geometry:rectangle?'rectangle':'irregular',outlineMm:rectangle?r.outlineMm.map(([a,b])=>[a-x,b-y]):r.outlineMm,
      holesMm:r.holesMm,reviewRequired:true,originXMm:x,originYMm:y,
      sourceOffcutId:source.id,cutPlanId:plan.id,cutPlanSheetIndex:input.planSheetIndex};
    await tx.query(`INSERT INTO offcuts(id,material_id,origin_type,origin_id,width,length,thickness_mm,shape,remaining_area,
      book_value_piasters,quality,warehouse_id,status,created_at,version,operation_id,created_by,source_purchase_id)
      VALUES ($1,$2,'workshop_order',$3,$4,$5,$6,$7::jsonb,$8,$9,'review',$10,'review',NOW(),1,$11,$12,$13)`,
      [id,source.material_id,a.entityId,rectangle?rw:w,rectangle?rl:l,source.thickness_mm,JSON.stringify(nextShape),areaText(r.area2),pieceValue.toString(),source.warehouse_id,randomUUID(),a.userId,source.source_purchase_id]);
  }
  const cc=randomUUID(),p=sheet.placements[0], consumedArea2=region.area2-checked.remainingArea2;
  const review={request:input,sourceArea2:region.area2,partArea2:sheet.placements.reduce((n,p)=>n+2*p.widthMm*p.lengthMm,0),
    lossArea2:region.area2-checked.remainingArea2-sheet.placements.reduce((n,p)=>n+2*p.widthMm*p.lengthMm,0),placements:sheet.placements};
  await tx.query(`INSERT INTO offcut_cut_confirmations(id,allocation_id,source_offcut_id,workshop_order_id,operation_id,confirmed_by,
    planned_width,planned_length,actual_width,actual_length,actual_rotation,remainder_disposition,remainder_side,remainder_offcut_id,
    consumed_area,remainder_area,consumed_value_piasters,remainder_value_piasters,reason,cost_status,confirmed_at,
    cut_plan_revision_id,cut_plan_sheet_index,geometry_review) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$7,$8,FALSE,$9,$10,$11,$12,$13,$14,$15,$16,'pending',NOW(),$17,$18,$19::jsonb)`,
    [cc,link.allocation_id,source.id,a.entityId,a.operationId,a.userId,p.widthMm,p.lengthMm,ids.length?'usable':'scrap',ids.length?'custom':null,
      ids[0]??null,areaText(consumedArea2),areaText(checked.remainingArea2),consumedValue.toString(),remValue.toString(),why,plan.id,input.planSheetIndex,JSON.stringify(review)]);
  for(const [i,id] of ids.entries()) await tx.query('INSERT INTO offcut_cut_remainders(confirmation_id,offcut_id,position) VALUES ($1,$2,$3)',[cc,id,i+1]);
  await tx.query("UPDATE offcut_allocations SET status='consumed' WHERE id=$1 AND status='reserved'",[link.allocation_id]);
  await tx.query("UPDATE offcuts SET status='consumed',version=version+1 WHERE id=$1 AND status='reserved'",[source.id]);
  await postOffcutCutCost(adapter,{...a,entityId:cc,operationId:randomUUID()},{confirmationId:cc});
  await tx.query("UPDATE workshop_cut_plan_sources SET status='settled' WHERE plan_id=$1 AND sheet_index=$2",[plan.id,input.planSheetIndex]);
  await tx.query(`UPDATE workshop_cut_plan_revisions SET status='consumed' WHERE id=$1 AND NOT EXISTS(
    SELECT 1 FROM workshop_cut_plan_sources WHERE plan_id=$1 AND status='reserved')`,[plan.id]);
  const version=(await tx.query('UPDATE workshop_orders SET version=version+1 WHERE id=$1 RETURNING version',[a.entityId])).rows[0].version;
  await tx.query(`INSERT INTO audit_log(id,actor_id,device_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES ($1,$2,$3,$1,'workshop.cut-plan.offcut-settled','workshop_order',$4,NOW(),$5::jsonb)`,
    [a.operationId,a.userId,a.deviceId,a.entityId,JSON.stringify({confirmationId:cc,sourceOffcutId:source.id,remainders:ids,
      consumedPiasters:consumedValue.toString(),remainderPiasters:remValue.toString(),lossArea2:review.lossArea2})]);
  return {status:'applied',entityVersion:version,details:{confirmationId:cc,offcutIds:ids,consumedPiasters:consumedValue.toString(),remainderPiasters:remValue.toString()}};
}
