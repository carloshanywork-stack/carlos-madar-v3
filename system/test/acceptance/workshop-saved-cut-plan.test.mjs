import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import { startWorkshopOrder } from '../../src/workshop/work-order-service.mjs';
import { saveWorkshopCutPlan, rejectWorkshopCutPlan, confirmWorkshopCutPlanSheet } from '../../src/workshop/saved-cut-plan-service.mjs';
import { settleWorkshopSheet } from '../../src/workshop/sheet-settlement-service.mjs';
import { createManualOffcut, reviewOffcutOutline, reserveOffcut } from '../../src/finance/offcut-service.mjs';
import { confirmOffcutCut } from '../../src/workshop/offcut-cut-service.mjs';
import { createV3OperationDispatcher } from '../../src/sync/v3-operation-dispatcher.mjs';
import { listWorkshopOrdersAdmin } from '../../src/dashboard/overview-query-service.mjs';

test('saved revisions require measured confirmation and preserve source value; irregular reuse stays inside outline',async()=>{
  const {pg,adapter,meta}=await createSyntheticDemoDatabase();
  try {
    const uid=meta.adminUserId, did=meta.adminDeviceId;
    const order=(await pg.query("SELECT id,approved_quote_version_id AS q FROM workshop_orders WHERE display_number='WO-SYN-2'")).rows[0];
    const employee=(await pg.query('SELECT employee_id FROM users WHERE id=$1',[uid])).rows[0].employee_id;
    const actor=(permission='finance.manage',entityId=order.id)=>({userId:uid,deviceId:did,employeeId:employee,role:'admin',appCode:'web',
      requiredPermission:permission,operationId:randomUUID(),entityType:'workshop_order',entityId});
    const material=randomUUID(),purchase=randomUUID(),warehouse=randomUUID(),item=randomUUID(),component=randomUUID();
    await pg.query("INSERT INTO materials(id,code,name,unit,status,created_at,updated_at) VALUES ($1,'CUT-R7','Cut R7','sheet','active',NOW(),NOW())",[material]);
    await pg.query("INSERT INTO warehouses(id,code,name,kind) VALUES ($1,'CUT-R7','Offcuts','offcuts')",[warehouse]);
    await pg.query("INSERT INTO quote_items(id,quote_version_id,description,quantity,selling_price_piasters,display_position) VALUES ($1,$2,'Cut item',2,10000,1)",[item,order.q]);
    await pg.query(`INSERT INTO item_components(id,quote_item_id,material_id,dimensions,quantity,unit,display_position)
      VALUES ($1,$2,$3,$4::jsonb,1,'sheet',1)`,[component,item,material,JSON.stringify({sheetWidthMm:100,sheetLengthMm:100,partWidthMm:30,partLengthMm:40,partsPerProduct:1})]);
    for(const [key,type] of [['inventory_materials','asset'],['workshop_materials_unallocated','asset'],['workshop_material_consumption','expense']]) {
      const account=randomUUID();await pg.query('INSERT INTO accounts(id,code,name,account_type,active,created_at) VALUES ($1,$2,$2,$3,TRUE,NOW())',[account,key,type]);
      await pg.query('INSERT INTO account_mappings(id,mapping_key,account_id,approved,updated_by,updated_at) VALUES ($1,$2,$3,TRUE,$4,NOW())',[randomUUID(),key,account,uid]);
    }
    await pg.query(`INSERT INTO workshop_material_purchases(id,material_id,quantity,unit,total_piasters,unit_cost_piasters,purchased_at,paid_from,status,operation_id,created_by,created_at)
      VALUES ($1,$2,1,'sheet',100000,100000,NOW(),'treasury','posted',$3,$4,NOW())`,[purchase,material,randomUUID(),uid]);
    await pg.query("UPDATE workshop_orders SET status='queued',received_at=NOW(),responsible_employee_id=$2 WHERE id=$1",[order.id,employee]);
    await adapter.transaction(tx=>startWorkshopOrder(tx,actor('workshop.production')));
    const sid=randomUUID();await pg.query(`INSERT INTO sessions(id,user_id,device_id,token_hash,issued_at,expires_at)
      VALUES ($1,$2,$3,$4,NOW(),NOW()+INTERVAL '1 hour')`,[sid,uid,did,'c'.repeat(64)]);
    const principal={userId:uid,deviceId:did,sessionId:sid,appCode:'web',role:'admin',permissionCodes:['finance.manage','workshop.production']};
    const worker=(await pg.query("SELECT id,employee_id FROM users WHERE login='demo.worker1'")).rows[0],wd=randomUUID(),ws=randomUUID();
    await pg.query(`INSERT INTO user_roles(user_id,role_id,app_code,valid_from) SELECT $1,id,'web',NOW()-INTERVAL '1 minute' FROM roles WHERE code='operations'`,[worker.id]);
    await pg.query("INSERT INTO app_access(user_id,app_code,enabled,changed_by,changed_at) VALUES ($1,'web',TRUE,$2,NOW())",[worker.id,uid]);
    await pg.query("INSERT INTO devices(id,owner_user_id,app_code,platform,installation_id,status,version,approved_by,approved_at,created_at) VALUES ($1,$2,'web','web','r7-worker','approved',1,$3,NOW(),NOW())",[wd,worker.id,uid]);
    await pg.query("INSERT INTO sessions(id,user_id,device_id,token_hash,issued_at,expires_at) VALUES ($1,$2,$3,$4,NOW(),NOW()+INTERVAL '1 hour')",[ws,worker.id,wd,'d'.repeat(64)]);
    await pg.query('UPDATE workshop_orders SET responsible_employee_id=$2 WHERE id=$1',[order.id,worker.employee_id]);
    const workerPrincipal={userId:worker.id,employeeId:worker.employee_id,deviceId:wd,sessionId:ws,appCode:'web',role:'operations',permissionCodes:['workshop.production']};
    const dispatch=createV3OperationDispatcher(adapter);
    const op=(command,payload)=>({command,payload,envelope:{operationId:randomUUID(),entityType:'workshop_order',entityId:order.id,
      schemaVersion:1,baseVersion:null,occurredAt:new Date().toISOString()}});
    const send=async(operation,who=principal)=>{const r=(await dispatch(who,[operation])).results[0];assert.equal(r.response?.status,'applied',JSON.stringify(r));return r.response;};
    const input={expectedRevision:0,reason:'Measured source',sources:[{purchaseId:purchase,sheetIndex:0,widthMm:100,lengthMm:100}],kerfMm:0};
    const first=await adapter.transaction(tx=>saveWorkshopCutPlan(tx,actor(),input));
    const second=await adapter.transaction(tx=>saveWorkshopCutPlan(tx,actor(),{...input,expectedRevision:1}));
    await adapter.transaction(tx=>rejectWorkshopCutPlan(tx,actor(),{planId:second.planId,reason:'Review changes'}));
    const saveOp=op('workshop.cut-plan.save',{...input,expectedRevision:2}), saved=await send(saveOp);
    assert.equal((await send(saveOp)).duplicate,true);
    const third=saved.details;
    const visible=await listWorkshopOrdersAdmin(pg,workerPrincipal);
    assert.equal(visible.orders.find(o=>o.id===order.id).saved_cut_plan.id,third.planId);
    const hidden=await listWorkshopOrdersAdmin(pg,{...workerPrincipal,employeeId:randomUUID()});
    assert.equal(hidden.orders.find(o=>o.id===order.id).saved_cut_plan,null);
    await assert.rejects(()=>adapter.transaction(tx=>saveWorkshopCutPlan(tx,actor(),input)),e=>e.code==='CUT_REV_STALE');
    await assert.rejects(()=>adapter.transaction(tx=>confirmWorkshopCutPlanSheet(tx,actor('workshop.production'),
      {planId:first.planId,revision:1,sheetIndex:0,widthMm:100,lengthMm:100,confirmed:true,piecesConfirmed:true})),e=>e.code==='CUT_REV_STALE');
    const plan=(await pg.query('SELECT plan FROM workshop_cut_plan_revisions WHERE id=$1',[third.planId])).rows[0].plan.sheets[0];
    assert.equal(plan.placements.length,2);assert.ok(plan.placements.every(p=>p.rotationDegrees===0&&p.componentId===component));
    const measurements=plan.placements.map(({componentId,copyIndex,xMm,yMm,widthMm,lengthMm})=>({componentId,copyIndex,xMm,yMm,widthMm,lengthMm}));
    const settlement={planId:third.planId,revision:3,planSheetIndex:0,purchaseId:purchase,sheetIndex:0,warehouseId:warehouse,width:100,length:100,
      parts:plan.placements.map(p=>({componentId:p.componentId,x:p.xMm,y:p.yMm,width:p.widthMm,length:p.lengthMm})),remainders:[],reason:'Actual cut'};
    await assert.rejects(()=>adapter.transaction(tx=>settleWorkshopSheet(tx,actor(),settlement)),e=>e.code==='CUT_REV_CONFIRM_REQUIRED');
    await assert.rejects(()=>adapter.transaction(tx=>confirmWorkshopCutPlanSheet(tx,actor('workshop.production'),
      {planId:third.planId,revision:3,sheetIndex:0,widthMm:99,lengthMm:100,confirmed:true,piecesConfirmed:true})),e=>e.code==='CUT_REV_MEASUREMENTS');
    await send(op('workshop.cut-plan.confirm',{planId:third.planId,revision:3,sheetIndex:0,widthMm:100,lengthMm:100,confirmed:true,piecesConfirmed:true,measurements}),workerPrincipal);
    await assert.rejects(()=>adapter.transaction(tx=>confirmWorkshopCutPlanSheet(tx,actor('workshop.production'),
      {planId:third.planId,revision:3,sheetIndex:0,widthMm:100,lengthMm:100,confirmed:true,piecesConfirmed:true,measurements})),e=>e.code==='CUT_REV_CONFIRMED');
    await assert.rejects(()=>adapter.transaction(tx=>rejectWorkshopCutPlan(tx,actor(),{planId:first.planId,reason:'Old plan'})),e=>e.code==='CUT_REV_STALE');
    await assert.rejects(()=>adapter.transaction(tx=>settleWorkshopSheet(tx,actor(),{...settlement,parts:[{...settlement.parts[0],x:1},...settlement.parts.slice(1)]})),e=>['CUT_REV_GEOMETRY','SHEET_OVERLAP'].includes(e.code));
    const settleOp=op('workshop.sheet.settle',settlement), applied=(await send(settleOp)).details;
    assert.equal(applied.consumedPiasters,'100000');
    assert.equal((await send(settleOp)).duplicate,true);
    assert.equal((await pg.query('SELECT status FROM workshop_cut_plan_revisions WHERE id=$1',[third.planId])).rows[0].status,'consumed');
    const production=op('workshop.production.record',{quoteItemId:item,kind:'produced',quantity:'1',reason:'Measured production'});
    assert.ok((await send(production)).entityVersion>0);assert.equal((await send(production)).duplicate,true);

    const offcut=randomUUID(),adminOff={...actor('finance.manage',offcut),entityType:'offcut'};
    await createManualOffcut(adapter,adminOff,{materialId:material,warehouseId:warehouse,widthMm:'100',lengthMm:'100',bookValuePiasters:'10000',
      geometry:'irregular',outlineMm:[['0','0'],['100','0'],['0','100']],reason:'Measured outline'});
    await reviewOffcutOutline(adapter,{...adminOff,operationId:randomUUID()},{offcutId:offcut,expectedVersion:1,
      outlineMm:[['0','0'],['100','0'],['0','100']],reason:'Approved outline'});
    const allocation=randomUUID(),reserve={offcutId:offcut,workshopOrderId:order.id,requiredWidthMm:'20',requiredLengthMm:'20',expectedVersion:2,
      allowRotation:false,manualPlacement:{xMm:'10',yMm:'10',outlineVersion:2,confirmed:true}};
    await assert.rejects(()=>reserveOffcut(adapter,{...actor('finance.manage',allocation),entityType:'offcut_allocation'},
      {...reserve,manualPlacement:{...reserve.manualPlacement,xMm:'70',yMm:'70'}}),e=>e.code==='OFFCUT_OUTLINE_DOES_NOT_FIT');
    await reserveOffcut(adapter,{...actor('finance.manage',allocation),entityType:'offcut_allocation'},reserve);
    await assert.rejects(()=>confirmOffcutCut(adapter,{...actor('workshop.production',allocation),employeeId:worker.employee_id,role:'operations'},
      {allocationId:allocation,expectedVersion:3,actualWidthMm:'20',actualLengthMm:'20',remainderDisposition:'usable',remainderSide:'right'}),e=>e.code==='OFFCUT_IRREGULAR_REVIEW_REQUIRED');
    const cut=await confirmOffcutCut(adapter,{...actor('workshop.production',allocation),employeeId:worker.employee_id,role:'operations'},
      {allocationId:allocation,expectedVersion:3,actualWidthMm:'20',actualLengthMm:'20',remainderDisposition:'scrap',reason:'Irregular remainder scrap'});
    assert.equal(cut.remainderOffcutId,null);
    assert.equal((await pg.query('SELECT consumed_value_piasters::text AS n FROM offcut_cut_confirmations WHERE allocation_id=$1',[allocation])).rows[0].n,'10000');
  } finally {await pg.close();}
});
