import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import { createManualOffcut, reviewOffcutOutline } from '../../src/finance/offcut-service.mjs';
import { saveWorkshopCutPlan, rejectWorkshopCutPlan, confirmWorkshopCutPlanSheet } from '../../src/workshop/saved-cut-plan-service.mjs';
import { settlePlannedOffcut } from '../../src/workshop/planned-offcut-settlement.mjs';
import { startWorkshopOrder } from '../../src/workshop/work-order-service.mjs';
import { validateResiduals, cutRegion } from '../../src/workshop/cut-geometry.mjs';
import { listWorkshopOrdersAdmin } from '../../src/dashboard/overview-query-service.mjs';
import { createV3OperationDispatcher } from '../../src/sync/v3-operation-dispatcher.mjs';

test('reviewed irregular source is reserved once, settled without revaluing historical consumption, and reusable only after review',async()=>{
  const {pg,adapter,meta}=await createSyntheticDemoDatabase();
  try {
    const uid=meta.adminUserId,did=meta.adminDeviceId, employee=(await pg.query('SELECT employee_id FROM users WHERE id=$1',[uid])).rows[0].employee_id;
    const orders=(await pg.query("SELECT id,approved_quote_version_id AS q FROM workshop_orders WHERE display_number IN ('WO-SYN-1','WO-SYN-2') ORDER BY display_number")).rows;
    const [order,other]=orders, material=randomUUID(),purchase=randomUUID(),warehouse=randomUUID(),offcut=randomUUID(),component=randomUUID();
    const actor=(entityId=order.id,entityType='workshop_order',permission='finance.manage')=>({userId:uid,deviceId:did,employeeId:employee,
      role:'admin',appCode:'web',requiredPermission:permission,operationId:randomUUID(),entityType,entityId});
    await pg.query("INSERT INTO materials(id,code,name,unit,status,created_at,updated_at) VALUES ($1,'CUT-R8','Acrylic','sheet','active',NOW(),NOW())",[material]);
    await pg.query("INSERT INTO warehouses(id,code,name,kind) VALUES ($1,'CUT-R8','Offcuts','offcuts')",[warehouse]);
    for(const [i,o] of orders.entries()) {
      const item=randomUUID();
      await pg.query("INSERT INTO quote_items(id,quote_version_id,description,quantity,selling_price_piasters,display_position) VALUES ($1,$2,'Cut item',1,10000,1)",[item,o.q]);
      await pg.query(`INSERT INTO item_components(id,quote_item_id,material_id,dimensions,quantity,unit,display_position)
        VALUES ($1,$2,$3,$4::jsonb,1,'sheet',1)`,[i===0?component:randomUUID(),item,material,
        JSON.stringify({sheetWidthMm:100,sheetLengthMm:100,partWidthMm:20,partLengthMm:20,partsPerProduct:1})]);
      await pg.query("UPDATE workshop_orders SET status='queued',received_at=NOW(),responsible_employee_id=$2 WHERE id=$1",[o.id,employee]);
    }
    for(const [key,type] of [['inventory_materials','asset'],['workshop_materials_unallocated','asset'],['workshop_material_consumption','expense']]) {
      const account=randomUUID();await pg.query('INSERT INTO accounts(id,code,name,account_type,active,created_at) VALUES ($1,$2,$2,$3,TRUE,NOW())',[account,key,type]);
      await pg.query('INSERT INTO account_mappings(id,mapping_key,account_id,approved,updated_by,updated_at) VALUES ($1,$2,$3,TRUE,$4,NOW())',[randomUUID(),key,account,uid]);
    }
    await pg.query(`INSERT INTO workshop_material_purchases(id,material_id,quantity,unit,total_piasters,unit_cost_piasters,purchased_at,paid_from,status,operation_id,created_by,created_at)
      VALUES ($1,$2,1,'sheet',100000,100000,NOW(),'treasury','posted',$3,$4,NOW())`,[purchase,material,randomUUID(),uid]);
    const outlineMm=[[0,0],[100,0],[100,100],[0,100]],holesMm=[[[60,60],[80,60],[80,80],[60,80]]];
    await createManualOffcut(adapter,actor(offcut,'offcut'),{materialId:material,warehouseId:warehouse,widthMm:'100',lengthMm:'100',
      bookValuePiasters:'96000',geometry:'irregular',outlineMm,holesMm,sourcePurchaseId:purchase,sourceQuantity:'0.9600',reason:'Measured source'});
    const review=()=>reviewOffcutOutline(adapter,actor(offcut,'offcut'),{offcutId:offcut,expectedVersion:1,outlineMm,holesMm,reason:'Approved source'});
    const input={expectedRevision:0,reason:'Measured layout',sources:[{type:'offcut',offcutId:offcut,expectedVersion:2,
      manual:{componentId:component,copyIndex:1,xMm:10,yMm:10,confirmed:true}}]};
    await assert.rejects(()=>adapter.transaction(tx=>saveWorkshopCutPlan(tx,actor(),input)),e=>e.code==='CUT_REV_SOURCE');
    await review();
    await assert.rejects(()=>adapter.transaction(tx=>saveWorkshopCutPlan(tx,actor(),{...input,sources:[...input.sources,...input.sources]})),e=>e.code==='CUT_REV_SOURCE');
    await assert.rejects(()=>adapter.transaction(tx=>saveWorkshopCutPlan(tx,actor(),{...input,sources:[{...input.sources[0],manual:{...input.sources[0].manual,xMm:65,yMm:65}}]})),e=>e.code==='OFFCUT_OUTLINE_DOES_NOT_FIT');
    const first=await adapter.transaction(tx=>saveWorkshopCutPlan(tx,actor(),input));
    const status=async id=>(await pg.query('SELECT status,version,book_value_piasters::text AS value FROM offcuts WHERE id=$1',[id])).rows[0];
    assert.equal((await status(offcut)).status,'reserved');
    await assert.rejects(()=>adapter.transaction(tx=>saveWorkshopCutPlan(tx,actor(other.id),{...input,sources:[{...input.sources[0],expectedVersion:3}]})),e=>e.code==='CUT_REV_SOURCE');
    await adapter.transaction(tx=>rejectWorkshopCutPlan(tx,actor(),{planId:first.planId,reason:'Correct layout'}));
    const version=(await status(offcut)).version;assert.equal((await status(offcut)).status,'available');
    const saved=await adapter.transaction(tx=>saveWorkshopCutPlan(tx,actor(),{...input,expectedRevision:1,sources:[{...input.sources[0],expectedVersion:version}]}));
    await adapter.transaction(tx=>startWorkshopOrder(tx,actor(order.id,'workshop_order','workshop.production')));
    const issue=(await pg.query('SELECT planned_quantity::text AS planned,issued_quantity::text AS issued FROM workshop_material_issues WHERE workshop_order_id=$1',[order.id])).rows[0];
    assert.equal(Number(issue.planned),0.96);assert.equal(Number(issue.issued),0.96);
    const sheet=(await pg.query('SELECT plan FROM workshop_cut_plan_revisions WHERE id=$1',[saved.planId])).rows[0].plan.sheets[0];
    const measurements=sheet.placements.map(({componentId,copyIndex,xMm,yMm,widthMm,lengthMm})=>({componentId,copyIndex,xMm,yMm,widthMm,lengthMm}));
    const confirmation={planId:saved.planId,revision:2,sheetIndex:0,widthMm:100,lengthMm:100,confirmed:true,piecesConfirmed:true,measurements};
    const settlement={planId:saved.planId,revision:2,planSheetIndex:0,remainders:[{outlineMm,holesMm:[...holesMm,[[9,9],[31,9],[31,31],[9,31]]]}],
      lossConfirmed:true,reason:'Actual residual measured'};
    await assert.rejects(()=>adapter.transaction(tx=>settlePlannedOffcut(tx,actor(),settlement)),e=>e.code==='CUT_REV_CONFIRM_REQUIRED');
    await adapter.transaction(tx=>confirmWorkshopCutPlanSheet(tx,actor(order.id,'workshop_order','workshop.production'),confirmation));
    await assert.rejects(()=>adapter.transaction(tx=>settlePlannedOffcut(tx,{...actor(),role:'operations'},settlement)),e=>e.code==='CUT_OFFCUT_FORBIDDEN');
    await assert.rejects(()=>adapter.transaction(tx=>settlePlannedOffcut(tx,actor(),{...settlement,remainders:[{outlineMm,holesMm}]})),e=>e.code==='CUT_OUTLINE_INVALID');
    await pg.query("UPDATE account_mappings SET approved=FALSE WHERE mapping_key='workshop_material_consumption'");
    await assert.rejects(()=>adapter.transaction(tx=>settlePlannedOffcut(tx,actor(),settlement)),e=>e.code==='FINANCE_ACCOUNT_MAPPING_REQUIRED');
    assert.equal((await status(offcut)).status,'reserved');
    assert.equal((await pg.query('SELECT COUNT(*)::int AS n FROM offcut_cut_confirmations WHERE source_offcut_id=$1',[offcut])).rows[0].n,0);
    await pg.query("UPDATE account_mappings SET approved=TRUE WHERE mapping_key='workshop_material_consumption'");
    const session=randomUUID();await pg.query(`INSERT INTO sessions(id,user_id,device_id,token_hash,issued_at,expires_at)
      VALUES ($1,$2,$3,$4,NOW(),NOW()+INTERVAL '1 hour')`,[session,uid,did,'e'.repeat(64)]);
    const principal={userId:uid,deviceId:did,sessionId:session,appCode:'web',role:'admin',permissionCodes:['finance.manage']};
    const dispatch=createV3OperationDispatcher(adapter),settleActor=actor();
    const operation={command:'workshop.cut-plan.offcut.settle',payload:settlement,envelope:{operationId:settleActor.operationId,
      entityType:'workshop_order',entityId:order.id,schemaVersion:1,baseVersion:null,occurredAt:new Date().toISOString()}};
    const response=(await dispatch(principal,[operation])).results[0].response;
    assert.equal(response?.status,'applied',JSON.stringify(response));
    const result=response;assert.equal((await dispatch(principal,[operation])).results[0].response.duplicate,true);
    const replay=await adapter.transaction(tx=>settlePlannedOffcut(tx,settleActor,settlement));assert.equal(replay.details.confirmationId,result.details.confirmationId);
    await assert.rejects(()=>adapter.transaction(tx=>settlePlannedOffcut(tx,settleActor,{...settlement,reason:'Changed request'})),e=>e.code==='CUT_OFFCUT_REPLAY');
    const rem=result.details.offcutIds[0];assert.equal((await status(offcut)).value,'96000');assert.equal((await status(offcut)).status,'consumed');
    assert.equal((await status(rem)).status,'review');assert.equal(result.details.consumedPiasters,'4840');assert.equal(result.details.remainderPiasters,'91160');
    const nextVersion=(await status(rem)).version;
    const otherComponent=(await pg.query('SELECT id FROM item_components WHERE quote_item_id IN (SELECT id FROM quote_items WHERE quote_version_id=$1)',[other.q])).rows[0].id;
    const next={expectedRevision:0,reason:'Reuse residual',sources:[{type:'offcut',offcutId:rem,expectedVersion:nextVersion,
      manual:{componentId:otherComponent,copyIndex:1,xMm:40,yMm:10,confirmed:true}}]};
    await assert.rejects(()=>adapter.transaction(tx=>saveWorkshopCutPlan(tx,actor(other.id),next)),e=>e.code==='CUT_REV_SOURCE');
    const reviewed=await reviewOffcutOutline(adapter,actor(rem,'offcut'),{offcutId:rem,expectedVersion:nextVersion,
      ...settlement.remainders[0],reason:'Approve measured residual'});
    const reused=await adapter.transaction(tx=>saveWorkshopCutPlan(tx,actor(other.id),{...next,sources:[{...next.sources[0],expectedVersion:reviewed.entityVersion}]}));
    assert.ok(reused.planId);assert.equal((await status(rem)).status,'reserved');
    const values=(await pg.query("SELECT allocation_kind,SUM(amount_piasters)::text AS value FROM workshop_material_cost_allocations WHERE purchase_id=$1 AND status='posted' GROUP BY allocation_kind",[purchase])).rows;
    assert.equal(values.reduce((n,r)=>n+BigInt(r.value),0n),96000n);
    const hidden=await listWorkshopOrdersAdmin(pg,{userId:uid,deviceId:did,employeeId:randomUUID(),role:'operations',appCode:'web',permissionCodes:['workshop.production']});
    assert.deepEqual(hidden.orders.find(o=>o.id===other.id)?.plan_offcut_sources??[],[]);
    await adapter.transaction(tx=>rejectWorkshopCutPlan(tx,actor(other.id),{planId:reused.planId,reason:'Change source'}));
    await pg.query('UPDATE quote_items SET quantity=2 WHERE quote_version_id=$1',[other.q]);
    const rectangle=randomUUID(),secondPurchase=randomUUID();
    await createManualOffcut(adapter,actor(rectangle,'offcut'),{materialId:material,warehouseId:warehouse,widthMm:'20',lengthMm:'20',
      bookValuePiasters:'4000',sourcePurchaseId:purchase,sourceQuantity:'0.0400',reason:'Measured rectangle'});
    await pg.query(`INSERT INTO workshop_material_purchases(id,material_id,quantity,unit,total_piasters,unit_cost_piasters,purchased_at,paid_from,status,operation_id,created_by,created_at)
      VALUES ($1,$2,1,'sheet',100000,100000,NOW(),'treasury','posted',$3,$4,NOW())`,[secondPurchase,material,randomUUID(),uid]);
    const mixed=await adapter.transaction(tx=>saveWorkshopCutPlan(tx,actor(other.id),{expectedRevision:1,reason:'Mixed sources',
      sources:[{type:'offcut',offcutId:rectangle,expectedVersion:1},{purchaseId:secondPurchase,sheetIndex:0,widthMm:100,lengthMm:100}]}));
    const mixedSheets=(await pg.query('SELECT plan FROM workshop_cut_plan_revisions WHERE id=$1',[mixed.planId])).rows[0].plan.sheets;
    assert.equal(mixedSheets.length,2);assert.deepEqual(mixedSheets.map(s=>s.source.type).sort(),['offcut','purchase']);
    assert.deepEqual(mixedSheets.flatMap(s=>s.placements.map(p=>p.copyIndex)).sort(),[1,2]);
    await adapter.transaction(tx=>startWorkshopOrder(tx,actor(other.id,'workshop_order','workshop.production')));
    const offSheet=mixedSheets.find(s=>s.source.type==='offcut');
    await adapter.transaction(tx=>confirmWorkshopCutPlanSheet(tx,actor(other.id,'workshop_order','workshop.production'),{
      planId:mixed.planId,revision:2,sheetIndex:offSheet.sheetIndex,widthMm:20,lengthMm:20,confirmed:true,piecesConfirmed:true,
      measurements:offSheet.placements.map(({componentId,copyIndex,xMm,yMm,widthMm,lengthMm})=>({componentId,copyIndex,xMm,yMm,widthMm,lengthMm}))}));
    const mixedSettlement=await adapter.transaction(tx=>settlePlannedOffcut(tx,actor(other.id),{
      planId:mixed.planId,revision:2,planSheetIndex:offSheet.sheetIndex,remainders:[],lossConfirmed:true,reason:'Full rectangle used'}));
    assert.equal(mixedSettlement.details.consumedPiasters,'4000');assert.equal(mixedSettlement.details.remainderPiasters,'0');
    assert.equal((await status(rectangle)).status,'consumed');
    assert.equal((await pg.query('SELECT selling_price_piasters::text AS price FROM quote_items WHERE quote_version_id=$1',[other.q])).rows[0].price,'10000');
    const legacyPurchase=randomUUID(),legacyPlan=randomUUID();
    await pg.query(`INSERT INTO workshop_material_purchases(id,material_id,quantity,unit,total_piasters,unit_cost_piasters,purchased_at,paid_from,status,operation_id,created_by,created_at)
      VALUES ($1,$2,1,'sheet',100000,100000,NOW(),'treasury','posted',$3,$4,NOW())`,[legacyPurchase,material,randomUUID(),uid]);
    await pg.query(`INSERT INTO workshop_cut_plan_revisions(id,workshop_order_id,quote_version_id,revision,status,plan,reason,created_by,operation_id)
      VALUES ($1,$2,$3,3,'selected',$4::jsonb,'Legacy plan',$5,$1)`,[legacyPlan,order.id,order.q,JSON.stringify({sheets:[{
        sheetIndex:0,materialId:material,source:{purchaseId:legacyPurchase,sheetIndex:0}}]}),uid]);
    const migration=await readFile(new URL('../../db/migrations/035-workshop-plan-source-reservations.sql',import.meta.url),'utf8');
    const backfill=migration.slice(migration.indexOf('INSERT INTO workshop_cut_plan_sources'),migration.indexOf('ALTER TABLE offcut_cut_confirmations'));
    await pg.query(backfill);await pg.query(backfill);
    const legacy=(await pg.query('SELECT purchase_id,status FROM workshop_cut_plan_sources WHERE plan_id=$1',[legacyPlan])).rows[0];
    assert.deepEqual(legacy,{purchase_id:legacyPurchase,status:'reserved'});
  } finally {await pg.close();}
});

test('residual geometry rejects overlap, holes, self intersections and outside boundaries',()=>{
  const outer=[[0,0],[100,0],[100,100],[0,100]], hole=[[60,60],[80,60],[80,80],[60,80]];
  const region=cutRegion(outer,[hole],100,100),parts=[{x:10,y:10,width:20,length:20}];
  assert.throws(()=>validateResiduals(region,parts,[{outlineMm:outer}],100,100));
  assert.throws(()=>validateResiduals(region,parts,[{outlineMm:[[0,0],[101,0],[0,100]]}],100,100));
  assert.throws(()=>cutRegion([[0,0],[100,100],[0,100],[100,0]],[],100,100));
  const checked=validateResiduals(region,parts,[{outlineMm:outer,holesMm:[hole,[[9,9],[31,9],[31,31],[9,31]]]}],100,100);
  assert.equal(checked.lossArea2,168);
});
