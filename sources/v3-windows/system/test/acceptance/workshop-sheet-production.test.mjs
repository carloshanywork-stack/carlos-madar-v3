import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import { startWorkshopOrder, decideWorkshopQuality, confirmWorkshopDelivery } from '../../src/workshop/work-order-service.mjs';
import { settleWorkshopSheet, validateSheetGeometry } from '../../src/workshop/sheet-settlement-service.mjs';
import { recordProduction, requireCompleteProduction, productionProgress, reviewReworkCost, reviewProductionExcess } from '../../src/workshop/production-tracking-service.mjs';
import { reconcileWorkshopMaterialIssue } from '../../src/workshop/material-issue-service.mjs';
import { seedWorkshopQualityPhoto } from '../helpers/synthetic-workshop-quality.mjs';
import { reserveOffcut } from '../../src/finance/offcut-service.mjs';
import { confirmOffcutCut } from '../../src/workshop/offcut-cut-service.mjs';
import { confirmWorkshopCutPlanSheet } from '../../src/workshop/saved-cut-plan-service.mjs';
import { postOffcutCutCost } from '../../src/workshop/offcut-cost-review-service.mjs';

test('mixed sheet and repeated rework retain physical and monetary balances',async()=>{
  const {pg,adapter,meta}=await createSyntheticDemoDatabase();
  try {
    const uid=meta.adminUserId, did=meta.adminDeviceId;
    const order=(await pg.query("SELECT id,approved_quote_version_id AS q FROM workshop_orders WHERE display_number='WO-SYN-2'")).rows[0];
    const employee=(await pg.query('SELECT employee_id FROM users WHERE id=$1',[uid])).rows[0].employee_id;
    const actor=(permission='workshop.production',entity=order.id)=>({userId:uid,deviceId:did,employeeId:employee,role:'admin',appCode:'web',
      requiredPermission:permission,operationId:randomUUID(),entityType:'workshop_order',entityId:entity});
    const material=randomUUID(), customer=randomUUID(), purchase=randomUUID(), warehouse=randomUUID(), items=[randomUUID(),randomUUID()], comps=[randomUUID(),randomUUID(),randomUUID()];
    for(const [id,code] of [[material,'R6'],[customer,'R6-C']]) await pg.query(`INSERT INTO materials(id,code,name,unit,status,created_at,updated_at)
      VALUES ($1,$2,$2,'sheet','active',NOW(),NOW())`,[id,code]);
    await pg.query("INSERT INTO warehouses(id,code,name,kind) VALUES ($1,'R6-O','Offcuts','offcuts')",[warehouse]);
    for(let i=0;i<2;i++) await pg.query(`INSERT INTO quote_items(id,quote_version_id,description,quantity,selling_price_piasters,display_position)
      VALUES ($1,$2,$3,$4,10000,$5)`,[items[i],order.q,'Product '+i,i===0?2:1,i]);
    for(let i=0;i<3;i++) await pg.query(`INSERT INTO item_components(id,quote_item_id,material_id,dimensions,quantity,unit,display_position)
      VALUES ($1,$2,$3,$4::jsonb,$5,'sheet',$6)`,[comps[i],items[i===1?1:0],i===2?customer:material,
      JSON.stringify(i===2?{customerOwned:true}:{sheetWidthMm:100,sheetLengthMm:100,partWidthMm:40,partLengthMm:i===0?50:30}),i===2?1:0.5,i]);
    for(const [key,type] of [['inventory_materials','asset'],['workshop_materials_unallocated','asset'],['workshop_material_consumption','expense']]) {
      const account=randomUUID();await pg.query('INSERT INTO accounts(id,code,name,account_type,active,created_at) VALUES ($1,$2,$2,$3,TRUE,NOW())',[account,key,type]);
      await pg.query('INSERT INTO account_mappings(id,mapping_key,account_id,approved,updated_by,updated_at) VALUES ($1,$2,$3,TRUE,$4,NOW())',[randomUUID(),key,account,uid]);
    }
    await pg.query(`INSERT INTO workshop_material_purchases(id,material_id,quantity,unit,total_piasters,unit_cost_piasters,purchased_at,paid_from,status,operation_id,created_by,created_at)
      VALUES ($1,$2,1,'sheet',100000,100000,NOW(),'treasury','posted',$3,$4,NOW())`,[purchase,material,randomUUID(),uid]);
    await pg.query("UPDATE workshop_orders SET status='queued',received_at=NOW(),responsible_employee_id=$2 WHERE id=$1",[order.id,employee]);
    await adapter.transaction(tx=>startWorkshopOrder(tx,actor()));
    const issues=(await pg.query('SELECT * FROM workshop_material_issues WHERE workshop_order_id=$1',[order.id])).rows;
    assert.equal(issues.length,1);assert.equal(Number(issues[0].planned_quantity),1);
    assert.equal((await pg.query('SELECT COUNT(*)::int AS n FROM workshop_customer_material_receipts WHERE workshop_order_id=$1',[order.id])).rows[0].n,1);
    const input={purchaseId:purchase,warehouseId:warehouse,sheetIndex:0,width:100,length:100,reason:'Mixed actual cut',
      parts:[{componentId:comps[0],x:0,y:0,width:40,length:50},{componentId:comps[1],x:40,y:0,width:40,length:30}],
      remainders:[{x:80,y:0,width:20,length:100},{x:0,y:50,width:40,length:50}]};
    assert.throws(()=>validateSheetGeometry({...input,remainders:[{x:0,y:0,width:10,length:10}]}),e=>e.code==='SHEET_OVERLAP');
    const financial=actor('finance.manage');
    await assert.rejects(()=>adapter.transaction(tx=>settleWorkshopSheet(tx,{...financial,role:'operations'},input)),e=>e.code==='SHEET_FORBIDDEN');
    await assert.rejects(()=>adapter.transaction(tx=>settleWorkshopSheet(tx,financial,input)),e=>e.code==='CUT_REV_CONFIRM_REQUIRED');
    const planId=randomUUID(),sheet={sheetIndex:0,widthMm:100,lengthMm:100,source:{purchaseId:purchase,sheetIndex:0},
      placements:input.parts.map(p=>({componentId:p.componentId,copyIndex:0,xMm:p.x,yMm:p.y,widthMm:p.width,lengthMm:p.length,
        occupiedWidthMm:p.width,occupiedLengthMm:p.length,rotationDegrees:0}))};
    await pg.query(`INSERT INTO workshop_cut_plan_revisions(id,workshop_order_id,quote_version_id,revision,status,plan,reason,created_by,operation_id)
      VALUES ($1,$2,$3,1,'selected',$4::jsonb,'Synthetic measured plan',$5,$1)`,[planId,order.id,order.q,JSON.stringify({sheets:[sheet],marginMm:0}),uid]);
    await adapter.transaction(tx=>confirmWorkshopCutPlanSheet(tx,actor(),{planId,revision:1,sheetIndex:0,widthMm:100,lengthMm:100,confirmed:true,piecesConfirmed:true,measurements:sheet.placements}));
    Object.assign(input,{planId,revision:1,planSheetIndex:0});
    const settled=await adapter.transaction(tx=>settleWorkshopSheet(tx,financial,input));
    assert.equal(settled.offcutIds.length,2);assert.equal(settled.consumedPiasters,'60000');assert.equal(settled.remainderPiasters,'40000');
    assert.equal((await adapter.transaction(tx=>settleWorkshopSheet(tx,financial,input))).duplicate,true);
    await assert.rejects(()=>adapter.transaction(tx=>settleWorkshopSheet(tx,actor('finance.manage'),input)),e=>e.code==='SHEET_ALREADY_SETTLED');
    const totals=(await pg.query(`SELECT SUM(quantity)::text AS q,SUM(amount_piasters)::text AS v FROM workshop_material_cost_allocations
      WHERE purchase_id=$1 AND status='posted'`,[purchase])).rows[0];
    assert.equal(Number(totals.q),1);assert.equal(totals.v,'100000');
    await adapter.transaction(tx=>reconcileWorkshopMaterialIssue(tx,{...actor('finance.manage',issues[0].id),entityType:'workshop_material_issue'},
      {consumed:'0.6',scrap:'0',returned:'0',offcutIds:settled.offcutIds,reason:'Actual balance'}));
    const record=(kind,item,quantity,cycleId)=>adapter.transaction(tx=>recordProduction(tx,actor(),{kind,quoteItemId:item,quantity,reason:'Synthetic production',cycleId}));
    await record('produced',items[0],'2');await record('produced',items[1],'1');
    await assert.rejects(()=>adapter.transaction(tx=>requireCompleteProduction(tx,randomUUID())),e=>e.code==='WORKSHOP_PRODUCTION_INCOMPLETE');
    const cycles=[];
    for(let i=0;i<2;i++) {
      const opened=await record('rework_open',items[0],'1');cycles.push(opened.cycleId);
      await assert.rejects(()=>adapter.transaction(tx=>requireCompleteProduction(tx,order.id)),e=>e.code==='WORKSHOP_PRODUCTION_INCOMPLETE');
      await record('rework_close',items[0],'1',opened.cycleId);
    }
    const progress=await productionProgress(pg,order.id);assert.equal(progress.cycles.length,2);
    await record('produced',items[1],'1');
    const excess=(await pg.query('SELECT production_event_id,quantity FROM workshop_excess_reviews')).rows[0];
    assert.equal(Number(excess.quantity),1);
    await adapter.transaction(tx=>reviewProductionExcess(tx,actor('finance.manage'),{eventId:excess.production_event_id,reason:'Retain excess for review'}));
    await assert.rejects(()=>adapter.transaction(tx=>reviewReworkCost(tx,actor('finance.manage'),{cycleId:cycles[0],allocationId:settled.id,reason:'Reviewed'})),e=>e.code==='PRODUCTION_COST_SOURCE');
    const allocation=(await pg.query('SELECT consumption_allocation_id AS id FROM workshop_sheet_settlements WHERE id=$1',[financial.operationId])).rows[0].id;
    for(let i=0;i<2;i++) await adapter.transaction(tx=>reviewReworkCost(tx,actor('finance.manage'),{cycleId:cycles[i],...(i===0?{allocationId:allocation}:{}),reason:'Reviewed cost'}));
    await pg.query("UPDATE workshop_orders SET status='quality_review' WHERE id=$1",[order.id]);
    const photo=await seedWorkshopQualityPhoto(pg,order.id,uid);
    await adapter.transaction(tx=>decideWorkshopQuality(tx,actor(),{decision:'approved',photoFileId:photo,reason:'Quality accepted'}));
    await assert.rejects(()=>adapter.transaction(tx=>confirmWorkshopDelivery(tx,actor(),{deliveredQuantity:'2',customerAccepted:true})),e=>e.code==='PARTIAL_DELIVERY_FORBIDDEN');
    await adapter.transaction(tx=>confirmWorkshopDelivery(tx,actor(),{deliveredQuantity:'3',customerAccepted:true,
      deliveredItems:[{quoteItemId:items[0],quantity:'2'},{quoteItemId:items[1],quantity:'1'}]}));
    assert.equal((await pg.query('SELECT status FROM workshop_orders WHERE id=$1',[order.id])).rows[0].status,'delivered');
    assert.equal((await pg.query('SELECT SUM(selling_price_piasters)::text AS v FROM quote_items WHERE quote_version_id=$1',[order.q])).rows[0].v,'20000');
    // A second order consumes one independently stored remainder, with two new remainders.
    const second=(await pg.query("SELECT id,approved_quote_version_id AS q FROM workshop_orders WHERE display_number='WO-SYN-1'")).rows[0];
    const secondItem=randomUUID(),secondComponent=randomUUID();
    await pg.query(`INSERT INTO quote_items(id,quote_version_id,description,quantity,selling_price_piasters,display_position)
      VALUES ($1,$2,'Offcut product',1,10000,0)`,[secondItem,second.q]);
    await pg.query(`INSERT INTO item_components(id,quote_item_id,material_id,dimensions,quantity,unit,display_position)
      VALUES ($1,$2,$3,'{}',0.2,'sheet',0)`,[secondComponent,secondItem,material]);
    const allocationId=randomUUID(), sourceOffcut=settled.offcutIds[0];
    await reserveOffcut(adapter,actor('finance.manage',allocationId),{offcutId:sourceOffcut,workshopOrderId:second.id,
      requiredWidthMm:'10',requiredLengthMm:'50',expectedVersion:1});
    await pg.query("UPDATE workshop_orders SET status='queued',received_at=NOW(),responsible_employee_id=$2 WHERE id=$1",[second.id,employee]);
    await adapter.transaction(tx=>startWorkshopOrder(tx,actor('workshop.production',second.id)));
    const issue2=(await pg.query('SELECT * FROM workshop_material_issues WHERE workshop_order_id=$1',[second.id])).rows[0];
    assert.equal(Number(issue2.planned_quantity),0.2);assert.equal(Number(issue2.issued_quantity),0.2);assert.equal(issue2.shortage_id,null);
    const reconcile={consumed:'0.05',scrap:'0',returned:'0',offcutIds:[],reason:'Offcut balance'};
    await assert.rejects(()=>adapter.transaction(tx=>reconcileWorkshopMaterialIssue(tx,{...actor('finance.manage',issue2.id),entityType:'workshop_material_issue'},reconcile)),e=>e.code==='WORKSHOP_OFFCUT_COST_PENDING');
    const cutActor={...actor('workshop.production',allocationId),role:'operations'};
    const cut=await confirmOffcutCut(adapter,cutActor,{allocationId,actualWidthMm:'10',actualLengthMm:'50',remainderDisposition:'usable',remainderSide:'both',expectedVersion:2});
    assert.equal(cut.remainderPieces.length,2);
    const confirmation=(await pg.query('SELECT id FROM offcut_cut_confirmations WHERE allocation_id=$1',[allocationId])).rows[0].id;
    await postOffcutCutCost(adapter,actor('finance.manage',confirmation),{confirmationId:confirmation});
    await adapter.transaction(tx=>reconcileWorkshopMaterialIssue(tx,{...actor('finance.manage',issue2.id),entityType:'workshop_material_issue'},
      {...reconcile,offcutIds:cut.remainderPieces.map(p=>p.id)}));
    const balance=(await pg.query(`SELECT SUM(quantity)::text AS q,SUM(amount_piasters)::text AS v FROM workshop_material_cost_allocations
      WHERE purchase_id=$1 AND status='posted'`,[purchase])).rows[0];
    assert.equal(Number(balance.q),1);assert.equal(balance.v,'100000');
  } finally {await pg.close();}
});
