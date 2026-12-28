import { DomainError } from '../core/api-errors.mjs';
import { proposeRectangularCutPlan } from './rectangular-cut-planner.mjs';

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
export async function saveWorkshopCutPlan(tx,a,input) {
  admin(a);const why=reason(input?.reason);
  const order=(await tx.query('SELECT approved_quote_version_id,status FROM workshop_orders WHERE id=$1 FOR UPDATE',[a.entityId])).rows[0];
  if(!order||!['queued','in_progress','quality_review'].includes(order.status)) fail('CUT_REV_ORDER','الأمر غير متاح للتخطيط.');
  const prior=(await tx.query('SELECT * FROM workshop_cut_plan_revisions WHERE operation_id=$1',[a.operationId])).rows[0];
  // The dispatcher also deduplicates full request payloads. Direct replays fail closed.
  if(prior) fail('CUT_REV_REPLAY','معرّف العملية مستخدم بالفعل.');
  const latest=(await tx.query('SELECT id,revision,status FROM workshop_cut_plan_revisions WHERE workshop_order_id=$1 ORDER BY revision DESC LIMIT 1',[a.entityId])).rows[0];
  if((latest?.revision??0)!==(input?.expectedRevision??0)) fail('CUT_REV_STALE','المخطط اتغير؛ حدّث البيانات.');
  if((await tx.query('SELECT 1 FROM workshop_sheet_settlements WHERE workshop_order_id=$1 LIMIT 1',[a.entityId])).rows[0])
    fail('CUT_REV_STARTED','لا يمكن تغيير المخطط بعد بدء تسوية ألواحه.');
  if(!Array.isArray(input?.sources)||!input.sources.length||input.sources.length>200) fail('CUT_REV_INPUT','اختار ألواح الشراء.',400);
  const sources=[], seen=new Set();
  for(const s of input.sources) {
    const purchaseId=validId(s.purchaseId), sheetIndex=integer(s.sheetIndex,0,199999), key=`${purchaseId}:${sheetIndex}`;
    if(seen.has(key)) fail('CUT_REV_SOURCE','اللوح مكرر.');seen.add(key);
    const row=(await tx.query(`SELECT p.material_id,p.quantity::text AS quantity,p.unit,p.status FROM workshop_material_purchases p
      WHERE p.id=$1 AND EXISTS(SELECT 1 FROM workshop_material_issues i WHERE i.workshop_order_id=$2 AND i.material_id=p.material_id AND i.status='open')`,[purchaseId,a.entityId])).rows[0];
    if(!row||row.unit!=='sheet'||row.status!=='posted'||Number(row.quantity)<sheetIndex+1 ||
      (await tx.query('SELECT 1 FROM workshop_sheet_settlements WHERE purchase_id=$1 AND sheet_index=$2',[purchaseId,sheetIndex])).rows[0])
      fail('CUT_REV_SOURCE','مصدر اللوح غير متاح للأمر.');
    sources.push({purchaseId,sheetIndex,materialId:row.material_id,widthMm:integer(s.widthMm),lengthMm:integer(s.lengthMm)});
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
    const matching=sources.filter(s=>s.materialId===c.material_id);
    if(matching.some(s=>(d.sheetWidthMm&&Number(d.sheetWidthMm)!==s.widthMm)||(d.sheetLengthMm&&Number(d.sheetLengthMm)!==s.lengthMm)))
      fail('CUT_REV_DIMENSIONS','مقاسات المصدر لا تطابق مقاسات العرض.');
    parts.push({partId:c.id,materialId:c.material_id,widthMm,lengthMm,quantity:count,allowRotation:false});
  }
  if(!parts.length||sources.some(s=>!parts.some(p=>p.materialId===s.materialId))) fail('CUT_REV_COMPONENT','لا توجد قطع معتمدة لكل مصدر.');
  const kerfMm=integer(input.kerfMm??0,0,10000), marginMm=integer(input.marginMm??0,0,10000), gapMm=integer(input.gapMm??0,0,10000);
  const sheets=[];
  for(const materialId of new Set(parts.map(p=>p.materialId))) {
    const local=sources.filter(s=>s.materialId===materialId);
    const plan=proposeRectangularCutPlan({parts:parts.filter(p=>p.materialId===materialId),
      sheets:local.map(s=>({materialId,widthMm:s.widthMm,lengthMm:s.lengthMm,quantity:1})),offcuts:[],kerfMm,marginMm,gapMm});
    if(plan.status!=='complete') fail('CUT_REV_UNPLACED','المصادر لا تكفي لكل القطع المطلوبة.');
    for(const sheet of plan.sheets) sheets.push({...sheet,sheetIndex:sheets.length,source:local[sheet.stockLine],
      placements:sheet.placements.map(p=>({...p,componentId:p.partId}))});
  }
  const revision=(latest?.revision??0)+1, plan={algorithmVersion:'madar-v3-rect-maxrects-1',unit:'mm',kerfMm,marginMm,gapMm,sheets};
  await tx.query("UPDATE workshop_cut_plan_revisions SET status='superseded' WHERE workshop_order_id=$1 AND status='selected'",[a.entityId]);
  await tx.query(`INSERT INTO workshop_cut_plan_revisions(id,workshop_order_id,quote_version_id,revision,status,plan,reason,created_by,operation_id)
    VALUES ($1,$2,$3,$4,'selected',$5::jsonb,$6,$7,$1)`,[a.operationId,a.entityId,order.approved_quote_version_id,revision,JSON.stringify(plan),why,a.userId]);
  await audit(tx,a,'workshop.cut-plan.saved',{revision,reason:why});
  return {status:'applied',entityVersion:await bumpOrder(tx,a.entityId),planId:a.operationId,revision,details:{planId:a.operationId,revision}};
}
export async function rejectWorkshopCutPlan(tx,a,input) {
  admin(a);const why=reason(input?.reason), planId=validId(input?.planId);
  await tx.query('SELECT id FROM workshop_orders WHERE id=$1 FOR UPDATE',[a.entityId]);
  const result=await tx.query(`UPDATE workshop_cut_plan_revisions SET status='rejected' WHERE id=$1 AND workshop_order_id=$2 AND status='selected'
    AND NOT EXISTS(SELECT 1 FROM workshop_sheet_settlements WHERE cut_plan_revision_id=$1) RETURNING id`,[planId,a.entityId]);
  if(!result.rows[0]) fail('CUT_REV_STALE','المخطط اتغير أو اتسوّى بالفعل.');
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
