import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { createManualOffcut } from '../finance/offcut-service.mjs';
import { allocateWorkshopMaterialCost } from '../finance/workshop-material-service.mjs';
import { purchaseAvailableAfterQuality, proportionalQualityValue } from '../finance/material-quality-service.mjs';
import { lockWorkshopMaterial } from '../finance/workshop-material-availability.mjs';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,msg,status=409)=>{throw new DomainError(code,status,msg);};
const id=v=>{if(!UUID.test(v??'')) fail('SHEET_INPUT','معرّف غير صالح.',400);return v;};
const mm=(v,zero=false)=>{if(!Number.isSafeInteger(v)||v<(zero?0:1)||v>1000000) fail('SHEET_DIMENSION','المقاسات لازم تكون بالمليمتر الصحيح.',400);return v;};
const fmt=n=>`${n/10000n}.${(n%10000n).toString().padStart(4,'0')}`;
const fixed=v=>{const [a,b='']=String(v).split('.');return BigInt(a)*10000n+BigInt(b.padEnd(4,'0'));};
function rectangle(r) {return {x:mm(r?.x,true),y:mm(r?.y,true),width:mm(r?.width),length:mm(r?.length)};}
function overlap(a,b) {return a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.length&&b.y<a.y+a.length;}
export function validateSheetGeometry(input) {
  const width=mm(input?.width),length=mm(input?.length);
  if(!Array.isArray(input.parts)||!input.parts.length||input.parts.length>2000||!Array.isArray(input.remainders)||input.remainders.length>2000)
    fail('SHEET_GEOMETRY','سجل القطع والبواقي الفعلية.',400);
  const parts=input.parts.map(p=>({...rectangle(p),componentId:id(p.componentId)}));
  const remainders=input.remainders.map(rectangle), all=[...parts,...remainders];
  for(let i=0;i<all.length;i++) {
    const r=all[i];if(r.x+r.width>width||r.y+r.length>length||all.slice(0,i).some(p=>overlap(p,r)))
      fail('SHEET_OVERLAP','القطع والبواقي لازم تكون داخل اللوح ومن غير تداخل.');
  }
  const area=r=>BigInt(r.width)*BigInt(r.length), total=BigInt(width)*BigInt(length);
  const used=parts.reduce((n,r)=>n+area(r),0n), remaining=remainders.reduce((n,r)=>n+area(r),0n);
  if(used*100n>=total*85n && remaining) fail('SHEET_FULL_CHARGE_REMAINDER','عند استخدام 85٪ أو أكثر يُسجل المتبقي هالكًا حسب السياسة.');
  return {width,length,parts,remainders,total,used,remaining,waste:total-used-remaining};
}

// One physical sheet, potentially several products and independently reusable rectangles.
export async function settleWorkshopSheet(tx,a,input) {
  if(a?.role!=='admin'||a.entityType!=='workshop_order'||a.requiredPermission!=='finance.manage'||!UUID.test(a.userId??'')||!UUID.test(a.deviceId??'')||
      !['web','windows','admin-android'].includes(a.appCode)||!UUID.test(a.operationId??'')||!UUID.test(a.entityId??''))
    fail('SHEET_FORBIDDEN','تسوية اللوح متاحة للأدمن فقط.',403);
  const purchase=id(input?.purchaseId), warehouse=id(input?.warehouseId), index=input?.sheetIndex;
  const why=String(input?.reason??'').trim();
  if(!Number.isSafeInteger(index)||index<0||why.length<3||why.length>500) fail('SHEET_INPUT','راجع رقم اللوح والسبب.',400);
  const g=validateSheetGeometry(input), planRef=input?.planId?{planId:id(input.planId),revision:input.revision,planSheetIndex:input.planSheetIndex}:null;
  const geometry={width:g.width,length:g.length,parts:g.parts,remainders:g.remainders,
    usedArea:String(g.used),wasteArea:String(g.waste),reason:why,warehouseId:warehouse,...(planRef?{planRef}:{})};
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`sheet-settlement:${purchase}:${index}`]);
  const prior=(await tx.query('SELECT * FROM workshop_sheet_settlements WHERE operation_id=$1',[a.operationId])).rows[0];
  if(prior) {
    // jsonb may reorder keys. Compare the submitted geometry, excluding generated output.
    const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
    const {offcutIds,sourceQuantity,...submitted}=prior.geometry;
    if(prior.workshop_order_id!==a.entityId||prior.purchase_id!==purchase||prior.sheet_index!==index||prior.recorded_by!==a.userId||
      JSON.stringify(canonical(submitted))!==JSON.stringify(canonical(geometry))) fail('SHEET_REPLAY','معرّف التسوية مستخدم بتفاصيل مختلفة.');
    const version=(await tx.query('SELECT version FROM workshop_orders WHERE id=$1',[a.entityId])).rows[0].version;
    return {status:'applied',entityVersion:version,duplicate:true,id:prior.id};
  }
  if((await tx.query('SELECT 1 FROM workshop_sheet_settlements WHERE purchase_id=$1 AND sheet_index=$2',[purchase,index])).rows[0])
    fail('SHEET_ALREADY_SETTLED','اللوح ده اتسوّى بالفعل.');
  const sourceKey=(await tx.query('SELECT material_id FROM workshop_material_purchases WHERE id=$1',[purchase])).rows[0];
  if(sourceKey) await lockWorkshopMaterial(tx,sourceKey.material_id);
  const source=(await tx.query('SELECT id,material_id,unit,quantity::text AS quantity,total_piasters::text AS total_piasters,status FROM workshop_material_purchases WHERE id=$1 FOR UPDATE',[purchase])).rows[0];
  if(!source||source.status!=='posted'||source.unit!=='sheet'||fixed(source.quantity)<BigInt(index+1)*10000n)
    fail('SHEET_SOURCE','اختار شراء ألواح صالح ورقم لوح داخل الكمية.');
  const order=(await tx.query(`SELECT approved_quote_version_id,status FROM workshop_orders WHERE id=$1 FOR UPDATE`,[a.entityId])).rows[0];
  if(!order||!['in_progress','quality_review'].includes(order.status)) fail('SHEET_ORDER','ابدأ تصنيع الأمر قبل تسوية القص.');
  const latest=(await tx.query('SELECT * FROM workshop_cut_plan_revisions WHERE workshop_order_id=$1 ORDER BY revision DESC LIMIT 1 FOR UPDATE',[a.entityId])).rows[0];
  if(!latest||!planRef) fail('CUT_REV_CONFIRM_REQUIRED','احفظ مخطط القص وأكد المقاسات قبل أي حركة مخزون.');
  if(latest||planRef) {
    if(!planRef||!latest||latest.id!==planRef.planId||latest.status!=='selected'||latest.revision!==planRef.revision||
      latest.quote_version_id!==order.approved_quote_version_id) fail('CUT_REV_STALE','اختار أحدث مخطط معتمد.');
    const sheet=latest.plan.sheets.find(s=>s.sheetIndex===planRef.planSheetIndex);
    if(!sheet||sheet.source.purchaseId!==purchase||sheet.source.sheetIndex!==index||sheet.widthMm!==g.width||sheet.lengthMm!==g.length)
      fail('CUT_REV_SOURCE','مصدر اللوح أو مقاسه مختلف عن المخطط.');
    const links=(await tx.query('SELECT * FROM workshop_cut_plan_sources WHERE plan_id=$1',[latest.id])).rows;
    const link=links.find(s=>s.sheet_index===planRef.planSheetIndex);
    if(links.length&&(!link||link.source_kind!=='purchase'||link.status!=='reserved'||link.purchase_id!==purchase||link.purchase_sheet_index!==index))
      fail('CUT_REV_SOURCE','المصدر مش محجوز لهذا اللوح.');
    if(!links.length&&(await tx.query("SELECT 1 FROM workshop_cut_plan_sources WHERE purchase_id=$1 AND purchase_sheet_index=$2 AND status IN ('reserved','settled')",[purchase,index])).rows[0])
      fail('CUT_REV_SOURCE','اللوح محجوز في مخطط آخر.');
    const confirmed=(await tx.query('SELECT measurements FROM workshop_cut_plan_confirmations WHERE plan_id=$1 AND sheet_index=$2',[latest.id,planRef.planSheetIndex])).rows[0];
    if(!confirmed) fail('CUT_REV_CONFIRM_REQUIRED','يلزم تأكيد مسؤول الورشة للمقاسات قبل الصرف.');
    const expected=sheet.placements.map(p=>`${p.componentId}:${p.xMm}:${p.yMm}:${p.widthMm}:${p.lengthMm}`).sort();
    const actual=g.parts.map(p=>`${p.componentId}:${p.x}:${p.y}:${p.width}:${p.length}`).sort();
    if(JSON.stringify(expected)!==JSON.stringify(actual)||sheet.placements.some(p=>p.rotationDegrees!==0))
      fail('CUT_REV_GEOMETRY','القطع لا تطابق المخطط المؤكد. اعمل إصدارًا جديدًا.');
    for(const r of g.remainders) {
      const m=latest.plan.marginMm;
      if(r.x<m||r.y<m||r.x+r.width>g.width-m||r.y+r.length>g.length-m||sheet.placements.some(p=>
        r.x<p.xMm+p.occupiedWidthMm&&r.x+r.width>p.xMm&&r.y<p.yMm+p.occupiedLengthMm&&r.y+r.length>p.yMm))
        fail('CUT_REV_REMAINDER','الباقي يتداخل مع القطع أو مسافة القص.');
    }
  }
  const issue=(await tx.query(`SELECT planned_quantity::text AS planned FROM workshop_material_issues WHERE workshop_order_id=$1 AND material_id=$2 AND status='open' FOR UPDATE`,[a.entityId,source.material_id])).rows[0];
  if(!issue) fail('SHEET_ISSUE','لا يوجد صرف مفتوح للخامة على الأمر.');
  const components=(await tx.query(`SELECT ic.id,ic.dimensions FROM item_components ic JOIN quote_items qi ON qi.id=ic.quote_item_id
    WHERE qi.quote_version_id=$1 AND ic.material_id=$2 AND COALESCE(ic.dimensions->>'customerOwned','false')<>'true'`,[order.approved_quote_version_id,source.material_id])).rows;
  for(const p of g.parts) {
    const c=components.find(c=>c.id===p.componentId), d=c?.dimensions;
    if(!c || (d?.sheetWidthMm!=null&&Number(d.sheetWidthMm)!==g.width) || (d?.sheetLengthMm!=null&&Number(d.sheetLengthMm)!==g.length)
      || (d?.partWidthMm!=null&&Number(d.partWidthMm)!==p.width) || (d?.partLengthMm!=null&&Number(d.partLengthMm)!==p.length))
      fail('SHEET_COMPONENT','القطعة أو مقاس اللوح لا يطابق مكونات العرض المعتمد.');
  }
  const allocated=(await tx.query(`SELECT COALESCE(SUM(quantity),0)::text AS quantity,COALESCE(SUM(amount_piasters),0)::text AS total
    FROM workshop_material_cost_allocations WHERE purchase_id=$1 AND status='posted'`,[purchase])).rows[0];
  let available=await purchaseAvailableAfterQuality(tx,source,allocated);
  if(available.quantity<10000n) fail('SHEET_SOURCE','كمية الشراء المتبقية لا تكفي لوحًا كاملًا.');
  const orderAllocated=(await tx.query(`SELECT COALESCE(SUM(a.quantity),0)::text AS n FROM workshop_material_cost_allocations a
    LEFT JOIN offcuts o ON o.id=a.offcut_id WHERE a.material_id=$2 AND a.status='posted'
    AND (a.workshop_order_id=$1 OR (o.origin_type='workshop_order' AND o.origin_id=$1))`,[a.entityId,source.material_id])).rows[0].n;
  if(fixed(orderAllocated)+10000n>fixed(issue.planned)) fail('SHEET_ISSUE_EXCEEDED','التسوية تتجاوز كمية الصرف المخططة للأمر.');
  const adapter={transaction:fn=>fn(tx)}, offcutIds=[];
  let remainderValue=0n, remQty=0n;
  for(const r of g.remainders) {
    const area=BigInt(r.width)*BigInt(r.length);
    const q=(10000n*area+g.total/2n)/g.total;
    if(q<=0n||remQty+q>=10000n) fail('SHEET_PRECISION','دقة كمية الباقي غير كافية للتسجيل.');
    const value=proportionalQualityValue(available.value,q,available.quantity);
    if(value<=0n) fail('SHEET_PRECISION','قيمة الباقي أقل من دقة العملة.');
    const child={...a,entityId:randomUUID(),operationId:randomUUID()};
    await createManualOffcut(adapter,child,{materialId:source.material_id,warehouseId:warehouse,widthMm:String(r.width),lengthMm:String(r.length),
      bookValuePiasters:value.toString(),sourcePurchaseId:purchase,sourceQuantity:fmt(q),workshopOrderId:a.entityId,reason:why});
    offcutIds.push(child.entityId);remQty+=q;remainderValue+=value;
    available={quantity:available.quantity-q,value:available.value-value};
  }
  const child={...a,entityId:randomUUID(),operationId:randomUUID()};
  const day=(await tx.query("SELECT to_char((NOW() AT TIME ZONE 'Africa/Cairo')::date,'YYYY-MM-DD') AS day")).rows[0].day;
  const consumption=await allocateWorkshopMaterialCost(adapter,child,{purchaseId:purchase,workshopOrderId:a.entityId,
    quantity:fmt(10000n-remQty),allocationDate:day,reason:why});
  geometry.offcutIds=offcutIds;geometry.sourceQuantity=fmt(10000n-remQty);
  await tx.query(`INSERT INTO workshop_sheet_settlements(id,workshop_order_id,purchase_id,sheet_index,geometry,consumption_allocation_id,
    consumed_piasters,remainder_piasters,operation_id,recorded_by,cut_plan_revision_id,cut_plan_sheet_index) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11,$12)`,
  [a.operationId,a.entityId,purchase,index,JSON.stringify(geometry),child.entityId,consumption.amountPiasters,remainderValue.toString(),a.operationId,a.userId,planRef?.planId??null,planRef?.planSheetIndex??null]);
  if(planRef) {
    await tx.query("UPDATE workshop_cut_plan_sources SET status='settled' WHERE plan_id=$1 AND sheet_index=$2 AND status='reserved'",[planRef.planId,planRef.planSheetIndex]);
    await tx.query(`UPDATE workshop_cut_plan_revisions SET status='consumed' WHERE id=$1 AND
      ((EXISTS(SELECT 1 FROM workshop_cut_plan_sources WHERE plan_id=$1) AND NOT EXISTS(SELECT 1 FROM workshop_cut_plan_sources WHERE plan_id=$1 AND status='reserved'))
      OR (NOT EXISTS(SELECT 1 FROM workshop_cut_plan_sources WHERE plan_id=$1) AND
      (SELECT COUNT(*) FROM workshop_sheet_settlements WHERE cut_plan_revision_id=$1)=jsonb_array_length(plan->'sheets')))`,[planRef.planId]);
  }
  const version=(await tx.query('UPDATE workshop_orders SET version=version+1 WHERE id=$1 RETURNING version',[a.entityId])).rows[0].version;
  const details={id:a.operationId,offcutIds,consumedPiasters:consumption.amountPiasters,remainderPiasters:remainderValue.toString()};
  return {status:'applied',entityVersion:version,...details,details};
}
