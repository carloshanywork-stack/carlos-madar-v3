import { DomainError } from '../core/api-errors.mjs';
import { proposeRectangularCutPlan } from './rectangular-cut-planner.mjs';
import { randomUUID } from 'node:crypto';
import { reserveOffcut, releaseOffcutReservation, validateManualIrregularPlacement } from '../finance/offcut-service.mjs';
import { cutRegion, rectangleRing, regionContainsRing } from './cut-geometry.mjs';
import { lockWorkshopMaterial, availableWorkshopMaterial } from '../finance/workshop-material-availability.mjs';
import { purchaseAvailableAfterQuality } from '../finance/material-quality-service.mjs';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,msg,status=409)=>{throw new DomainError(code,status,msg);};
const validId=v=>{if(!uuid.test(v??'')) fail('CUT_REV_INPUT','معرّف غير صالح.',400);return v;};
const reason=v=>{const s=String(v??'').trim();if(s.length<3||s.length>500) fail('CUT_REV_INPUT','سجل سببًا واضحًا.',400);return s;};
const integer=(v,min=1,max=1000000)=>{if(!Number.isSafeInteger(v)||v<min||v>max) fail('CUT_REV_INPUT','المقاس أو العدد غير صالح.',400);return v;};
function admin(a) {
  if(a?.role!=='admin'||a.requiredPermission!=='finance.manage'||a.entityType!=='workshop_order'||
    !['web','windows','admin-android'].includes(a.appCode)||![a.userId,a.deviceId,a.operationId,a.entityId].every(v=>uuid.test(v??'')))
    fail('CUT_REV_FORBIDDEN','إدارة مخطط القص للأدمن فقط.',403);
}
async function audit(tx,a,action,data) {
  await tx.query(`INSERT INTO audit_log(id,actor_id,device_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES ($1,$2,$3,$1,$4,'workshop_order',$5,NOW(),$6::jsonb)`,[a.operationId,a.userId,a.deviceId,action,a.entityId,JSON.stringify(data)]);
}
async function bumpOrder(tx,id) {
  return (await tx.query('UPDATE workshop_orders SET version=version+1 WHERE id=$1 RETURNING version',[id])).rows[0].version;
}
export async function releasePlanSources(tx,a,planId,why) {
  const rows=(await tx.query("SELECT offcut_id,allocation_id FROM workshop_cut_plan_sources WHERE plan_id=$1 AND source_kind='offcut' AND status='reserved' FOR UPDATE",[planId])).rows;
  const released=new Map(), adapter={transaction:fn=>fn(tx)};
  for(const row of rows) {
    const before=(await tx.query('SELECT version FROM offcuts WHERE id=$1',[row.offcut_id])).rows[0].version;
    await releaseOffcutReservation(adapter,{...a,entityId:row.allocation_id,operationId:randomUUID(),planRelease:true},{allocationId:row.allocation_id,reason:why});
    released.set(row.offcut_id,before);
  }
  await tx.query("UPDATE workshop_cut_plan_sources SET status='released' WHERE plan_id=$1 AND status='reserved'",[planId]);
  return released;
}
export async function saveWorkshopCutPlan(tx,a,input) {
  admin(a);const why=reason(input?.reason);
  const order=(await tx.query('SELECT approved_quote_version_id,status FROM workshop_orders WHERE id=$1 FOR UPDATE',[a.entityId])).rows[0];
  if(!order||!['queued','in_progress','quality_review'].includes(order.status)) fail('CUT_REV_ORDER','الأمر غير متاح للتخطيط.');
  const materialLocks=(await tx.query(`SELECT DISTINCT c.material_id FROM item_components c JOIN quote_items q ON q.id=c.quote_item_id
    WHERE q.quote_version_id=$1 ORDER BY c.material_id`,[order.approved_quote_version_id])).rows;
  for(const m of materialLocks) await lockWorkshopMaterial(tx,m.material_id);
  const prior=(await tx.query('SELECT * FROM workshop_cut_plan_revisions WHERE operation_id=$1',[a.operationId])).rows[0];
  // The dispatcher also deduplicates full request payloads. Direct replays fail closed.
  if(prior) fail('CUT_REV_REPLAY','معرّف العملية مستخدم بالفعل.');
  const latest=(await tx.query('SELECT id,revision,status FROM workshop_cut_plan_revisions WHERE workshop_order_id=$1 ORDER BY revision DESC LIMIT 1',[a.entityId])).rows[0];
  if((latest?.revision??0)!==(input?.expectedRevision??0)) fail('CUT_REV_STALE','المخطط اتغير؛ حدّث البيانات.');
  if((await tx.query('SELECT 1 FROM workshop_sheet_settlements WHERE workshop_order_id=$1 LIMIT 1',[a.entityId])).rows[0])
    fail('CUT_REV_STARTED','لا يمكن تغيير المخطط بعد بدء تسوية ألواحه.');
  if((await tx.query('SELECT 1 FROM offcut_cut_confirmations WHERE workshop_order_id=$1 AND cut_plan_revision_id IS NOT NULL LIMIT 1',[a.entityId])).rows[0])
    fail('CUT_REV_STARTED','بدأت تسوية مصادر المخطط.');
  const activeSources=latest?.status==='selected'?(await tx.query("SELECT * FROM workshop_cut_plan_sources WHERE plan_id=$1 AND status='reserved'",[latest.id])).rows:[];
  if(order.status!=='queued'&&activeSources.some(s=>s.source_kind==='offcut')) fail('CUT_REV_STARTED','حجز البواقي اتربط بالصرف؛ لا تغيره بعد بدء التصنيع.');
  const released=latest?.status==='selected'?await releasePlanSources(tx,a,latest.id,'Superseded cut plan'):new Map();
  if(!Array.isArray(input?.sources)||!input.sources.length||input.sources.length>200) fail('CUT_REV_INPUT','اختار ألواح الشراء.',400);
  const sources=[], seen=new Set();
  for(const s of input.sources) {
    if(s.type==='offcut') {
      if(order.status!=='queued') fail('CUT_REV_SOURCE','احجز البواقي في المخطط قبل بدء التصنيع.');
      const offcutId=validId(s.offcutId),key='offcut:'+offcutId;
      if(seen.has(key)) fail('CUT_REV_SOURCE','الباقي مكرر.');seen.add(key);
      const row=(await tx.query(`SELECT o.*,o.width::text AS w,o.length::text AS l,a.quantity::text AS source_quantity,
        a.amount_piasters::text AS source_value FROM offcuts o JOIN workshop_material_cost_allocations a ON a.offcut_id=o.id
        AND a.allocation_kind='offcut' AND a.status='posted' AND a.purchase_id=o.source_purchase_id
        WHERE o.id=$1 FOR UPDATE OF o`,[offcutId])).rows[0];
      if(!row||row.status!=='available'||row.source_value!==String(row.book_value_piasters)||
        !['rectangle','irregular'].includes(row.shape?.geometry)||
        (row.shape.geometry==='rectangle'?row.quality!=='usable':row.quality!=='limited'||row.shape.reviewRequired!==false)||
        (released.has(offcutId)?released.get(offcutId)!==s.expectedVersion:row.version!==s.expectedVersion))
        fail('CUT_REV_SOURCE','الباقي غير متاح أو تكلفته أو رسمه يحتاج مراجعة.');
      const source={type:'offcut',offcutId,materialId:row.material_id,widthMm:integer(Number(row.w)),lengthMm:integer(Number(row.l)),
        expectedVersion:row.version,sourceQuantity:row.source_quantity,sourceValue:row.source_value,geometry:row.shape.geometry,shape:row.shape};
      if(source.geometry==='irregular') {
        if(!s.manual||s.manual.confirmed!==true) fail('CUT_REV_SOURCE','حدد القطعة وموضعها داخل رسم الباقي واعتمدها يدويًا.');
        source.manual=s.manual;
      }
      sources.push(source);continue;
    }
    const purchaseId=validId(s.purchaseId), sheetIndex=integer(s.sheetIndex,0,199999), key=`${purchaseId}:${sheetIndex}`;
    if(seen.has(key)) fail('CUT_REV_SOURCE','اللوح مكرر.');seen.add(key);
    const row=(await tx.query(`SELECT p.material_id,p.quantity::text AS quantity,p.unit,p.status FROM workshop_material_purchases p
      WHERE p.id=$1 AND EXISTS(SELECT 1 FROM item_components c JOIN quote_items q ON q.id=c.quote_item_id
      WHERE q.quote_version_id=$2 AND c.material_id=p.material_id AND COALESCE(c.dimensions->>'customerOwned','false')<>'true')`,[purchaseId,order.approved_quote_version_id])).rows[0];
    if(!row||row.unit!=='sheet'||row.status!=='posted'||Number(row.quantity)<sheetIndex+1 ||
      (await tx.query('SELECT 1 FROM workshop_sheet_settlements WHERE purchase_id=$1 AND sheet_index=$2',[purchaseId,sheetIndex])).rows[0] ||
      (await tx.query("SELECT 1 FROM workshop_cut_plan_sources WHERE purchase_id=$1 AND purchase_sheet_index=$2 AND status IN ('reserved','settled')",[purchaseId,sheetIndex])).rows[0])
      fail('CUT_REV_SOURCE','مصدر اللوح غير متاح للأمر.');
    sources.push({type:'purchase',purchaseId,sheetIndex,materialId:row.material_id,widthMm:integer(s.widthMm),lengthMm:integer(s.lengthMm)});
  }
  const components=(await tx.query(`SELECT c.id,c.material_id,c.dimensions,c.unit,q.quantity::text AS products,q.description
    FROM item_components c JOIN quote_items q ON q.id=c.quote_item_id WHERE q.quote_version_id=$1
    AND COALESCE(c.dimensions->>'customerOwned','false')<>'true'`,[order.approved_quote_version_id])).rows;
  const parts=[];
  for(const c of components) {
    if(c.unit!=='sheet') continue;
    if(!sources.some(s=>s.materialId===c.material_id)) fail('CUT_REV_SOURCE','اختار مصدرًا لكل خامة ألواح في العرض المعتمد.');
    const d=c.dimensions??{}, widthMm=integer(Number(d.partWidthMm)), lengthMm=integer(Number(d.partLengthMm));
    const count=integer(Number(d.partsPerProduct??1)*Number(c.products),1,2000);
    const matching=sources.filter(s=>s.materialId===c.material_id&&s.type==='purchase');
    if(matching.some(s=>(d.sheetWidthMm&&Number(d.sheetWidthMm)!==s.widthMm)||(d.sheetLengthMm&&Number(d.sheetLengthMm)!==s.lengthMm)))
      fail('CUT_REV_DIMENSIONS','مقاسات المصدر لا تطابق مقاسات العرض.');
    parts.push({partId:c.id,materialId:c.material_id,widthMm,lengthMm,quantity:count,allowRotation:false});
  }
  if(!parts.length||sources.some(s=>!parts.some(p=>p.materialId===s.materialId))) fail('CUT_REV_COMPONENT','لا توجد قطع معتمدة لكل مصدر.');
  const kerfMm=integer(input.kerfMm??0,0,10000), marginMm=integer(input.marginMm??0,0,10000), gapMm=integer(input.gapMm??0,0,10000);
  for(const purchaseId of new Set(sources.filter(s=>s.type==='purchase').map(s=>s.purchaseId))) {
    const count=sources.filter(s=>s.purchaseId===purchaseId).length;
    const p=(await tx.query('SELECT id,quantity::text AS quantity,total_piasters::text AS total_piasters,material_id FROM workshop_material_purchases WHERE id=$1 FOR UPDATE',[purchaseId])).rows[0];
    const allocated=(await tx.query('SELECT COALESCE(SUM(quantity),0)::text AS quantity,COALESCE(SUM(amount_piasters),0)::text AS total FROM workshop_material_cost_allocations WHERE purchase_id=$1 AND status=\'posted\'',[purchaseId])).rows[0];
    const available=await purchaseAvailableAfterQuality(tx,p,allocated);
    const held=(await tx.query("SELECT COALESCE(SUM(source_quantity),0)::text AS quantity FROM workshop_cut_plan_sources WHERE purchase_id=$1 AND source_kind='purchase' AND status='reserved'",[purchaseId])).rows[0].quantity;
    const heldScaled=BigInt(held.split('.')[0])*10000n;
    if(BigInt(count)*10000n+heldScaled>available.quantity) fail('CUT_REV_SOURCE','كمية شراء المصدر غير المخصصة لا تكفي.');
  }
  for(const materialId of new Set(sources.filter(s=>s.type==='purchase').map(s=>s.materialId))) {
    const count=sources.filter(s=>s.type==='purchase'&&s.materialId===materialId).length;
    if(BigInt(count)*10000n>await availableWorkshopMaterial(tx,materialId,a.entityId)) fail('CUT_REV_SOURCE','ألواح الشراء محجوزة أو غير متاحة.');
  }
  const sheets=[], assigned=new Map(), sourceBySheet=[];
  for(const source of sources.filter(s=>s.geometry==='irregular')) {
    const m=source.manual, part=parts.find(p=>p.partId===m.componentId&&p.materialId===source.materialId);
    if(!part) fail('CUT_REV_COMPONENT','القطعة خارج الخامة المعتمدة.');
    const copyIndex=integer(m.copyIndex,1,part.quantity), key=`${part.partId}:${copyIndex}`;
    if(assigned.has(key)) fail('CUT_REV_COMPONENT','نفس القطعة متحجزة مرتين.');assigned.set(key,true);
    const x=integer(Number(m.xMm),0),y=integer(Number(m.yMm),0);
    if(x<marginMm||y<marginMm||x+part.widthMm+kerfMm+gapMm>source.widthMm-marginMm||
      y+part.lengthMm+kerfMm+gapMm>source.lengthMm-marginMm) fail('CUT_REV_SOURCE','القطعة تتجاوز هامش المصدر.');
    validateManualIrregularPlacement(source.shape,String(source.widthMm),String(source.lengthMm),String(part.widthMm),String(part.lengthMm),
      {xMm:String(x),yMm:String(y),confirmed:true,outlineVersion:source.expectedVersion},source.expectedVersion);
    const region=cutRegion(source.shape.outlineMm,source.shape.holesMm??[],source.widthMm,source.lengthMm);
    if(!regionContainsRing(region,rectangleRing({x,y,width:part.widthMm+kerfMm+gapMm,length:part.lengthMm+kerfMm+gapMm})))
      fail('CUT_REV_SOURCE','مسافة القص تتداخل مع حدود الباقي.');
    sheets.push({sheetIndex:sheets.length,sourceType:'offcut',materialId:source.materialId,widthMm:source.widthMm,lengthMm:source.lengthMm,
      outlineMm:region.outlineMm,holesMm:region.holesMm,remainderCandidates:[],placements:[{partId:part.partId,componentId:part.partId,copyIndex,
        materialId:part.materialId,xMm:x,yMm:y,widthMm:part.widthMm,lengthMm:part.lengthMm,occupiedWidthMm:part.widthMm+kerfMm+gapMm,
        occupiedLengthMm:part.lengthMm+kerfMm+gapMm,rotationDegrees:0}]});
    sourceBySheet.push(source);
  }
  for(const materialId of new Set(parts.map(p=>p.materialId))) {
    const local=sources.filter(s=>s.materialId===materialId&&s.type==='purchase'), offcuts=sources.filter(s=>s.materialId===materialId&&s.type==='offcut'&&s.geometry==='rectangle');
    const copyMap=new Map();
    const remaining=parts.filter(p=>p.materialId===materialId).map(p=>{
      const indexes=Array.from({length:p.quantity},(_,i)=>i+1).filter(i=>!assigned.has(`${p.partId}:${i}`));copyMap.set(p.partId,indexes);
      return {...p,quantity:indexes.length};
    }).filter(p=>p.quantity>0);
    if(!remaining.length) continue;
    const plan=proposeRectangularCutPlan({parts:remaining,
      sheets:local.map(s=>({materialId,widthMm:s.widthMm,lengthMm:s.lengthMm,quantity:1})),
      offcuts:offcuts.map(s=>({id:s.offcutId,materialId,widthMm:s.widthMm,lengthMm:s.lengthMm,status:'available'})),kerfMm,marginMm,gapMm});
    if(plan.status!=='complete') fail('CUT_REV_UNPLACED','المصادر لا تكفي لكل القطع المطلوبة.');
    for(const sheet of plan.sheets) {
      const source=sheet.sourceType==='offcut'?offcuts.find(s=>s.offcutId===sheet.sourceId):local[sheet.stockLine];
      sheets.push({...sheet,sheetIndex:sheets.length,placements:sheet.placements.map(p=>({...p,copyIndex:copyMap.get(p.partId)[p.copyIndex-1],componentId:p.partId}))});
      sourceBySheet.push(source);
    }
  }
  // Store only operational source identifiers in the plan shown to workshop staff.
  const adapter={transaction:fn=>fn(tx)};
  for(let i=0;i<sheets.length;i++) {
    const source=sourceBySheet[i];if(!source) fail('CUT_REV_SOURCE','مصدر المخطط غير صالح.');
    if(source.type==='offcut') {
      const allocationId=randomUUID(), p=sheets[i].placements[0];
      await reserveOffcut(adapter,{...a,entityId:allocationId,operationId:randomUUID()},{offcutId:source.offcutId,workshopOrderId:a.entityId,
        expectedVersion:source.expectedVersion,requiredWidthMm:String(source.geometry==='irregular'?p.widthMm:source.widthMm),
        requiredLengthMm:String(source.geometry==='irregular'?p.lengthMm:source.lengthMm),allowRotation:false,
        ...(source.geometry==='irregular'?{manualPlacement:{xMm:String(p.xMm),yMm:String(p.yMm),confirmed:true,outlineVersion:source.expectedVersion}}:{})});
      source.allocationId=allocationId;
      sheets[i].source={type:'offcut',offcutId:source.offcutId,allocationId};
    } else sheets[i].source={type:'purchase',purchaseId:source.purchaseId,sheetIndex:source.sheetIndex};
  }
  const revision=(latest?.revision??0)+1, plan={algorithmVersion:'madar-v3-rect-maxrects-1',unit:'mm',kerfMm,marginMm,gapMm,sheets};
  await tx.query("UPDATE workshop_cut_plan_revisions SET status='superseded' WHERE workshop_order_id=$1 AND status='selected'",[a.entityId]);
  await tx.query(`INSERT INTO workshop_cut_plan_revisions(id,workshop_order_id,quote_version_id,revision,status,plan,reason,created_by,operation_id)
    VALUES ($1,$2,$3,$4,'selected',$5::jsonb,$6,$7,$1)`,[a.operationId,a.entityId,order.approved_quote_version_id,revision,JSON.stringify(plan),why,a.userId]);
  for(let i=0;i<sheets.length;i++) {
    const s=sourceBySheet[i];await tx.query(`INSERT INTO workshop_cut_plan_sources(plan_id,sheet_index,material_id,source_kind,purchase_id,
      purchase_sheet_index,offcut_id,allocation_id,source_quantity,source_value_piasters,status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'reserved')`,
      [a.operationId,i,s.materialId,s.type,s.purchaseId??null,s.sheetIndex??null,s.offcutId??null,s.allocationId??null,
        s.type==='purchase'?'1':s.sourceQuantity,s.sourceValue??null]);
  }
  await audit(tx,a,'workshop.cut-plan.saved',{revision,reason:why});
  return {status:'applied',entityVersion:await bumpOrder(tx,a.entityId),planId:a.operationId,revision,details:{planId:a.operationId,revision}};
}
export async function rejectWorkshopCutPlan(tx,a,input) {
  admin(a);const why=reason(input?.reason), planId=validId(input?.planId);
  await tx.query('SELECT id FROM workshop_orders WHERE id=$1 FOR UPDATE',[a.entityId]);
  const result=await tx.query(`UPDATE workshop_cut_plan_revisions SET status='rejected' WHERE id=$1 AND workshop_order_id=$2 AND status='selected'
    AND NOT EXISTS(SELECT 1 FROM workshop_sheet_settlements WHERE cut_plan_revision_id=$1) RETURNING id`,[planId,a.entityId]);
  if(!result.rows[0]) fail('CUT_REV_STALE','المخطط اتغير أو اتسوّى بالفعل.');
  const order=(await tx.query('SELECT status FROM workshop_orders WHERE id=$1',[a.entityId])).rows[0];
  const hasOffcuts=(await tx.query("SELECT 1 FROM workshop_cut_plan_sources WHERE plan_id=$1 AND source_kind='offcut' AND status='reserved'",[planId])).rows[0];
  if(hasOffcuts&&order.status!=='queued') fail('CUT_REV_STARTED','لا تحرر بواقي اتربطت بصرف أمر بدأ.');
  await releasePlanSources(tx,a,planId,why);
  await audit(tx,a,'workshop.cut-plan.rejected',{planId,reason:why});return {status:'applied',entityVersion:await bumpOrder(tx,a.entityId)};
}

export async function confirmWorkshopCutPlanSheet(tx,a,input) {
  if(!a||a.entityType!=='workshop_order'||a.requiredPermission!=='workshop.production'||!['admin','operations'].includes(a.role)||
    !['web','windows',...(a.role==='admin'?['admin-android']:[])].includes(a.appCode)||
    ![a.userId,a.deviceId,a.operationId,a.entityId,...(a.role==='operations'?[a.employeeId]:[])].every(v=>uuid.test(v??'')))
    fail('CUT_REV_FORBIDDEN','الصلاحية غير متاحة.',403);
  const planId=validId(input?.planId), index=integer(input?.sheetIndex,0,199999);
  const order=(await tx.query('SELECT responsible_employee_id,approved_quote_version_id,status FROM workshop_orders WHERE id=$1 FOR UPDATE',[a.entityId])).rows[0];
  if(!order||!['in_progress','quality_review'].includes(order.status)||(a.role==='operations'&&order.responsible_employee_id!==a.employeeId))
    fail('CUT_REV_FORBIDDEN','الأمر غير متاح للتأكيد.',403);
  const plan=(await tx.query("SELECT * FROM workshop_cut_plan_revisions WHERE id=$1 AND workshop_order_id=$2 AND status='selected' AND quote_version_id=$3 FOR UPDATE",[planId,a.entityId,order.approved_quote_version_id])).rows[0];
  const sheet=plan?.plan?.sheets?.find(s=>s.sheetIndex===index);
  if(!sheet||input.revision!==plan.revision) fail('CUT_REV_STALE','المخطط قديم أو مرفوض.');
  if(input.confirmed!==true||input.widthMm!==sheet.widthMm||input.lengthMm!==sheet.lengthMm||input.piecesConfirmed!==true)
    fail('CUT_REV_MEASUREMENTS','أكد المقاسات الفعلية وكل القطع بعد المعاينة.');
  if(!Array.isArray(input.measurements)||input.measurements.length!==sheet.placements.length||sheet.placements.some((p,i)=>{
    const m=input.measurements[i];return !m||m.componentId!==p.componentId||m.copyIndex!==p.copyIndex||m.xMm!==p.xMm||m.yMm!==p.yMm||
      m.widthMm!==p.widthMm||m.lengthMm!==p.lengthMm||p.rotationDegrees!==0;
  })) fail('CUT_REV_MEASUREMENTS','المقاسات والمواضع الفعلية مختلفة عن الإصدار. احفظ إصدارًا جديدًا.');
  if((await tx.query('SELECT 1 FROM workshop_cut_plan_confirmations WHERE plan_id=$1 AND sheet_index=$2',[planId,index])).rows[0])
    fail('CUT_REV_CONFIRMED','اللوح متأكد بالفعل.');
  const measurements={widthMm:input.widthMm,lengthMm:input.lengthMm,piecesConfirmed:true,placements:input.measurements};
  await tx.query('INSERT INTO workshop_cut_plan_confirmations(plan_id,sheet_index,operation_id,confirmed_by,measurements) VALUES ($1,$2,$3,$4,$5::jsonb)',
    [planId,index,a.operationId,a.userId,JSON.stringify(measurements)]);
  await audit(tx,a,'workshop.cut-plan.sheet-confirmed',{planId,revision:plan.revision,sheetIndex:index});
  return {status:'applied',entityVersion:await bumpOrder(tx,a.entityId)};
}
