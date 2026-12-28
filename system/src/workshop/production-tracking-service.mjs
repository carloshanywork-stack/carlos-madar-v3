import { DomainError } from '../core/api-errors.mjs';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,msg,status=409)=>{throw new DomainError(code,status,msg);};
const id=v=>{if(!UUID.test(v??'')) fail('PRODUCTION_INPUT','معرّف غير صالح.',400);return v;};
const reason=v=>{const s=String(v??'').trim();if(s.length<3||s.length>500) fail('PRODUCTION_REASON','سجل سببًا واضحًا.',400);return s;};
const qty=v=>{const m=/^(0|[1-9]\d{0,13})(?:\.(\d{1,4}))?$/.exec(String(v));
  if(!m) fail('PRODUCTION_QUANTITY','الكمية غير صالحة.',400);
  return BigInt(m[1])*10000n+BigInt((m[2]??'').padEnd(4,'0')||'0');};
const fmt=n=>`${n/10000n}.${(n%10000n).toString().padStart(4,'0')}`;
function auth(a,admin=false) {
  if (!a || a.entityType!=='workshop_order' || !UUID.test(a.userId??'') || !UUID.test(a.operationId??'') || !UUID.test(a.entityId??'')
      || !UUID.test(a.deviceId??'') || !['web','windows',...(a.role==='admin'?['admin-android']:[])].includes(a.appCode)
      || (a.role==='operations' && !UUID.test(a.employeeId??''))
      || a.requiredPermission!==(admin?'finance.manage':'workshop.production')
      || (admin?a.role!=='admin':!['admin','operations'].includes(a.role))) fail('PRODUCTION_FORBIDDEN','الصلاحية غير متاحة.',403);
}
async function order(tx,a) {
  const o=(await tx.query('SELECT id,status,responsible_employee_id,approved_quote_version_id,manufacturing_started_at FROM workshop_orders WHERE id=$1 FOR UPDATE',[a.entityId])).rows[0];
  if(!o || (a.role==='operations' && o.responsible_employee_id!==a.employeeId)) fail('PRODUCTION_ORDER_FORBIDDEN','الأمر غير متاح للحساب الحالي.',403);
  return o;
}
async function audit(tx,a,action,data) {
  await tx.query(`INSERT INTO audit_log (id,actor_id,device_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES ($1,$2,$3,$4,$5,'workshop_order',$6,NOW(),$7::jsonb)`,[a.operationId,a.userId,a.deviceId,a.operationId,action,a.entityId,JSON.stringify(data)]);
}
async function bumpOrder(tx,id) {
  return (await tx.query('UPDATE workshop_orders SET version=version+1 WHERE id=$1 RETURNING version',[id])).rows[0].version;
}
export async function productionProgress(tx,orderId) {
  const rows=(await tx.query(`SELECT qi.id,qi.description,qi.quantity::text AS base,
    COALESCE((SELECT SUM(c.quantity_delta) FROM workshop_change_orders c LEFT JOIN workshop_production_scope s ON s.change_order_id=c.id
      WHERE c.workshop_order_id=w.id AND c.status='approved' AND (s.quote_item_id=qi.id OR
       (s.quote_item_id IS NULL AND (SELECT COUNT(*) FROM quote_items q WHERE q.quote_version_id=w.approved_quote_version_id)=1))),0)::text AS delta,
    COALESCE((SELECT SUM(CASE WHEN e.kind='rework_open' THEN -e.quantity ELSE e.quantity END)
      FROM workshop_production_events e WHERE e.workshop_order_id=w.id AND e.quote_item_id=qi.id),0)::text AS good
    FROM workshop_orders w JOIN quote_items qi ON qi.quote_version_id=w.approved_quote_version_id WHERE w.id=$1 ORDER BY qi.display_position`,[orderId])).rows;
  const unmapped=(await tx.query(`SELECT COUNT(*)::int AS n FROM workshop_change_orders c JOIN workshop_orders w ON w.id=c.workshop_order_id
    LEFT JOIN workshop_production_scope s ON s.change_order_id=c.id WHERE w.id=$1 AND c.status='approved' AND c.quantity_delta<>0
    AND s.change_order_id IS NULL AND (SELECT COUNT(*) FROM quote_items q WHERE q.quote_version_id=w.approved_quote_version_id)<>1`,[orderId])).rows[0].n;
  const cycles=(await tx.query(`SELECT e.cycle_id,e.quote_item_id,e.quantity::text AS quantity,
    EXISTS(SELECT 1 FROM workshop_production_events c WHERE c.cycle_id=e.cycle_id AND c.kind='rework_close') AS closed,
    EXISTS(SELECT 1 FROM workshop_rework_cost_reviews r WHERE r.cycle_id=e.cycle_id) AS cost_reviewed
    FROM workshop_production_events e WHERE e.workshop_order_id=$1 AND e.kind='rework_open' ORDER BY e.recorded_at,e.id`,[orderId])).rows;
  const items=rows.map(r=>{
    const required=qty(r.base)+BigInt(String(r.delta).startsWith('-')?-1:1)*qty(String(r.delta).replace(/^-/,'')||'0');
    if(required<=0n) fail('PRODUCTION_SCOPE','الكمية المعتمدة للمنتج لازم تكون موجبة.');
    return {...r,required:fmt(required)};
  });
  return {items,cycles,unmapped};
}
export async function requireCompleteProduction(tx,orderId) {
  const p=await productionProgress(tx,orderId);
  if(p.unmapped || !p.items.length || p.cycles.some(c=>!c.closed) || p.items.some(i=>qty(i.good)<qty(i.required)))
    fail('WORKSHOP_PRODUCTION_INCOMPLETE','سجل الكميات السليمة وأغلق إعادة التصنيع واربط تعديلات الكمية بكل منتج قبل التسليم.');
  return p;
}
export async function recordProduction(tx,a,input) {
  auth(a); const o=await order(tx,a), why=reason(input?.reason), kind=input?.kind, item=id(input?.quoteItemId), n=qty(input?.quantity);
  if(!['in_progress','quality_review','ready'].includes(o.status)||!['produced','rework_open','rework_close'].includes(kind)||n<=0n)
    fail('PRODUCTION_STATE','حالة الإنتاج أو الكمية غير صالحة.');
  const cycle=kind==='produced'?null:kind==='rework_open'?a.operationId:id(input?.cycleId);
  const prior=(await tx.query('SELECT * FROM workshop_production_events WHERE operation_id=$1',[a.operationId])).rows[0];
  if(prior) {
    if(prior.workshop_order_id!==a.entityId||prior.quote_item_id!==item||prior.kind!==kind||qty(prior.quantity)!==n||prior.reason!==why||prior.cycle_id!==cycle||prior.recorded_by!==a.userId)
      fail('PRODUCTION_REPLAY','معرّف العملية مستخدم بتفاصيل مختلفة.');
    return {status:'applied',entityVersion:(await tx.query('SELECT version FROM workshop_orders WHERE id=$1',[a.entityId])).rows[0].version,duplicate:true,cycleId:cycle};
  }
  const p=await productionProgress(tx,a.entityId), row=p.items.find(i=>i.id===item);
  if(!row) fail('PRODUCTION_ITEM','المنتج خارج نطاق الأمر.');
  if(kind==='rework_open' && n>qty(row.good)) fail('PRODUCTION_REWORK_BALANCE','كمية المراجعة تتجاوز الإنتاج السليم.');
  if(kind==='rework_close') {
    const c=p.cycles.find(c=>c.cycle_id===cycle);
    if(!c||c.closed||c.quote_item_id!==item||qty(c.quantity)!==n) fail('PRODUCTION_CYCLE','راجع دورة إعادة التصنيع وكميتها.');
  }
  await tx.query(`INSERT INTO workshop_production_events (id,workshop_order_id,quote_item_id,kind,quantity,cycle_id,reason,operation_id,recorded_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$1,$8)`,[a.operationId,a.entityId,item,kind,fmt(n),cycle,why,a.userId]);
  if(kind==='produced') {
    const good=qty(row.good), required=qty(row.required), excess=(good+n>required?good+n-required:0n)-(good>required?good-required:0n);
    if(excess>0n) await tx.query('INSERT INTO workshop_excess_reviews(production_event_id,quantity) VALUES ($1,$2)',[a.operationId,fmt(excess)]);
  }
  const version=(await tx.query("UPDATE workshop_orders SET status=CASE WHEN $2='rework_open' AND status='ready' THEN 'in_progress' ELSE status END,version=version+1 WHERE id=$1 RETURNING version",[a.entityId,kind])).rows[0].version;
  await audit(tx,a,'workshop.production.recorded',{kind,quoteItemId:item,quantity:fmt(n),cycleId:cycle,reason:why});
  return {status:'applied',entityVersion:version,duplicate:false,cycleId:cycle,details:{cycleId:cycle}};
}
export async function mapProductionScope(tx,a,input) {
  auth(a,true);const o=await order(tx,a), change=id(input?.changeOrderId), item=id(input?.quoteItemId), why=reason(input?.reason);
  const valid=(await tx.query(`SELECT 1 FROM workshop_change_orders c JOIN quote_items q ON q.id=$3 AND q.quote_version_id=$2
    WHERE c.id=$1 AND c.workshop_order_id=$4 AND c.status='approved'`,[change,o.approved_quote_version_id,item,a.entityId])).rows[0];
  if(!valid) fail('PRODUCTION_SCOPE','التعديل أو المنتج غير معتمد للأمر.');
  await tx.query('INSERT INTO workshop_production_scope(change_order_id,quote_item_id,approved_by,operation_id,reason) VALUES ($1,$2,$3,$4,$5)',[change,item,a.userId,a.operationId,why]);
  await audit(tx,a,'workshop.production.scope-mapped',{changeOrderId:change,quoteItemId:item,reason:why});
  return {status:'applied',entityVersion:await bumpOrder(tx,a.entityId)};
}
export async function reviewReworkCost(tx,a,input) {
  auth(a,true);await order(tx,a);const cycle=id(input?.cycleId), why=reason(input?.reason), allocation=input?.allocationId?id(input.allocationId):null;
  const valid=(await tx.query(`SELECT 1 FROM workshop_production_events e WHERE e.cycle_id=$1 AND e.workshop_order_id=$2 AND e.kind='rework_close'`,[cycle,a.entityId])).rows[0];
  if(!valid) fail('PRODUCTION_CYCLE','اقفل دورة إعادة التصنيع أولًا.');
  if(allocation && !(await tx.query(`SELECT 1 FROM workshop_material_cost_allocations WHERE id=$1 AND workshop_order_id=$2 AND allocation_kind='consumption' AND status='posted'`,[allocation,a.entityId])).rows[0])
    fail('PRODUCTION_COST_SOURCE','اربط تكلفة صرف فعلية مرحلة لنفس الأمر.');
  await tx.query(`INSERT INTO workshop_rework_cost_reviews(cycle_id,workshop_order_id,allocation_id,reason,reviewed_by,operation_id)
    VALUES ($1,$2,$3,$4,$5,$6)`,[cycle,a.entityId,allocation,why,a.userId,a.operationId]);
  await audit(tx,a,'workshop.rework.cost-reviewed',{cycleId:cycle,allocationId:allocation,reason:why});
  return {status:'applied',entityVersion:await bumpOrder(tx,a.entityId)};
}
export async function reviewProductionExcess(tx,a,input) {
  auth(a,true);await order(tx,a);const event=id(input?.eventId), why=reason(input?.reason);
  const updated=await tx.query(`UPDATE workshop_excess_reviews r SET reviewed_by=$3,review_reason=$4,review_operation_id=$5,reviewed_at=NOW()
    FROM workshop_production_events e WHERE r.production_event_id=e.id AND e.id=$1 AND e.workshop_order_id=$2
    AND r.reviewed_by IS NULL RETURNING r.production_event_id`,[event,a.entityId,a.userId,why,a.operationId]);
  if(!updated.rows[0]) fail('PRODUCTION_EXCESS_REVIEW','الزيادة غير متاحة للمراجعة أو تمت مراجعتها.');
  await audit(tx,a,'workshop.production.excess-reviewed',{eventId:event,reason:why});
  return {status:'applied',entityVersion:await bumpOrder(tx,a.entityId)};
}
