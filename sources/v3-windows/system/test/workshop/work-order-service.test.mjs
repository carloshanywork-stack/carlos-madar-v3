import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { seedWorkshopQualityPhoto } from '../helpers/synthetic-workshop-quality.mjs';
import { reconcileWorkshopMaterialIssue } from '../../src/workshop/material-issue-service.mjs';
import { assertWorkshopMaterialAvailable } from '../../src/finance/workshop-material-availability.mjs';
import { applyPendingSqlMigrations } from '../../src/db/sql-migrations.mjs';
import { recordProduction } from '../../src/workshop/production-tracking-service.mjs';
import {
  acceptWorkshopOrder,
  cancelWorkshopOrderWithSettlement,
  completeWorkshopOrder,
  completeWorkshopStage,
  confirmWorkshopDelivery,
  decideWorkshopQuality,
  listWorkerOrders,
  pauseWorkshopSession,
  resumeWorkshopSession,
  startWorkshopSession,
  startWorkshopOrder,
  startWorkshopStage,
  submitWorkshopExtraCost
} from '../../src/workshop/work-order-service.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql', 'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql', 'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];

async function createTarget() {
  const db = new PGlite();
  for (const file of schemaFiles) await db.exec(await readFile(resolve(root, 'db/design', file), 'utf8'));
  await applyPendingSqlMigrations(db);
  const userId = randomUUID(); const deviceId = randomUUID(); const employeeId = randomUUID();
  const quoteId = randomUUID(); const quoteVersionId = randomUUID(); const orderId = randomUUID();
  await db.query(`INSERT INTO departments (id, code, name, created_at, updated_at) VALUES ($1,'WORKSHOP','Workshop',NOW(),NOW())`, [randomUUID()]);
  const departmentId = (await db.query("SELECT id FROM departments WHERE code='WORKSHOP'")).rows[0].id;
  await db.query(`INSERT INTO employees (id, department_id, employee_code, full_name, status, created_at, updated_at)
    VALUES ($1,$2,'W-001','Synthetic Worker','active',NOW(),NOW())`, [employeeId, departmentId]);
  await db.query(`INSERT INTO users (id, employee_id, login, login_key, password_hash, status, created_at, updated_at)
    VALUES ($1,$2,'workshop-worker','workshop-worker','synthetic-hash','active',NOW(),NOW())`, [userId, employeeId]);
  await db.query(`INSERT INTO devices (id, owner_user_id, app_code, platform, installation_id, status, approved_by, approved_at, created_at)
    VALUES ($1,$2,'windows','windows','synthetic-workshop-device','approved',$2,NOW(),NOW())`, [deviceId, userId]);
  await db.query(`INSERT INTO quotations (id, display_number, status, created_at) VALUES ($1,'Q-ORDER-1','approved',NOW())`, [quoteId]);
  await db.query(`INSERT INTO quote_versions (id, quotation_id, version, status, created_at, created_by)
    VALUES ($1,$2,1,'approved',NOW(),$3)`, [quoteVersionId, quoteId, userId]);
  const itemId = randomUUID(); const materialId = randomUUID();
  await db.query(`INSERT INTO quote_items (id, quote_version_id, description, quantity, selling_price_piasters, display_position)
    VALUES ($1,$2,'حامل تجريبي',1.5000,700000,0)`, [itemId, quoteVersionId]);
  await db.query(`INSERT INTO materials (id, code, name, unit, status, created_at, updated_at)
    VALUES ($1,'SHEET-TEST','لوح تجريبي','sheet','active',NOW(),NOW())`, [materialId]);
  await db.query(`INSERT INTO item_components (id, quote_item_id, material_id, dimensions, quantity, unit, display_position)
    VALUES ($1,$2,$3,$4::jsonb,1,'sheet',0)`, [randomUUID(), itemId, materialId,
      JSON.stringify({ widthMm: 100, lengthMm: 200, unitPricePiasters: 999_999_999 })]);
  await db.query(`INSERT INTO workshop_orders (id, approved_quote_version_id, responsible_employee_id, display_number, status, accepted_scope, approved_at)
    VALUES ($1,$2,NULL,'WO-TEST-1','queued',$3::jsonb,NOW())`, [orderId, quoteVersionId, JSON.stringify({ stageNames: ['design', 'cut'], workNotes: 'مقاس تجريبي' })]);
  return { db, userId, deviceId, employeeId, orderId, materialId };
}

function actor(target, { role = 'operations', entityType = 'workshop_order', appCode = 'windows', operationId = randomUUID() } = {}) {
  return { userId: target.userId, deviceId: target.deviceId, employeeId: target.employeeId,
    role, appCode, permissionCodes: ['workshop.production'], requiredPermission: 'workshop.production',
    operationId, entityType, entityId: target.orderId };
}

const execute = (db, handler, operationActor, input) => db.transaction((tx) => handler(tx, operationActor, input));

test('worker accepts one queued order, persists timer segments, and sees item specifications without pricing', async () => {
  const target = await createTarget();
  try {
    const worker = actor(target);
    const accepted = await execute(target.db, acceptWorkshopOrder, worker);
    assert.equal(accepted.status, 'applied');
    assert.equal((await target.db.query('SELECT status FROM workshop_orders WHERE id=$1',[target.orderId])).rows[0].status,'queued');
    await execute(target.db, startWorkshopOrder, actor(target));
    assert.equal((await target.db.query('SELECT issued_quantity::text AS issued,shortage_id FROM workshop_material_issues WHERE workshop_order_id=$1',[target.orderId])).rows[0].issued,'0.0000');
    await assert.rejects(execute(target.db,startWorkshopOrder,actor(target)),error=>error.code==='WORKSHOP_ORDER_NOT_RECEIVED');
    assert.equal((await target.db.query('SELECT responsible_employee_id,status FROM workshop_orders WHERE id=$1', [target.orderId])).rows[0].responsible_employee_id, target.employeeId);
    const visible = await listWorkerOrders(target.db, { ...worker, permissionCodes: ['workshop.production'] });
    assert.equal(visible.length, 1);
    assert.deepEqual(visible[0].items[0], {
      description: 'حامل تجريبي', quantity: '1.5000',
      components: [{ materialCode: 'SHEET-TEST', materialName: 'لوح تجريبي', dimensions: { widthMm: 100, lengthMm: 200 } }]
    });
    assert.equal('sellingPricePiasters' in visible[0].items[0], false);
    assert.equal('acceptedScope' in visible[0], false);
    assert.equal((await listWorkerOrders(target.db, { ...worker, appCode: 'web' })).length, 1);
    await assert.rejects(listWorkerOrders(target.db, { ...worker, appCode: 'rep-android' }), (error) => error.code === 'WORKSHOP_FORBIDDEN');

    const started = await execute(target.db, startWorkshopSession, actor(target));
    assert.equal(started.status, 'applied');
    await assert.rejects(execute(target.db, startWorkshopSession, actor(target)), (error) => error.code === 'WORKSHOP_TIMER_ALREADY_RUNNING');
    await execute(target.db, pauseWorkshopSession, actor(target));
    const resumed = await execute(target.db, resumeWorkshopSession, actor(target));
    assert.notEqual(resumed.sessionId, started.sessionId);
    const rows = await target.db.query("SELECT status, ended_at FROM work_sessions WHERE workshop_order_id=$1 ORDER BY started_at", [target.orderId]);
    assert.deepEqual(rows.rows.map((row) => row.status), ['paused', 'running']);
    assert.ok(rows.rows[0].ended_at);
  } finally { await target.db.close(); }
});

test('material issue reserves available stock and reconciles only against posted actual costs',async()=>{
  const t=await createTarget();
  try {
    const purchaseId=randomUUID();
    await t.db.query(`INSERT INTO workshop_material_purchases (id,material_id,quantity,unit,total_piasters,unit_cost_piasters,
      purchased_at,paid_from,status,operation_id,created_by,created_at) VALUES ($1,$2,2,'sheet',20000,10000,NOW(),'treasury','posted',$3,$4,NOW())`,
    [purchaseId,t.materialId,randomUUID(),t.userId]);
    await execute(t.db,acceptWorkshopOrder,actor(t));
    await execute(t.db,startWorkshopOrder,actor(t));
    const issue=(await t.db.query('SELECT * FROM workshop_material_issues WHERE workshop_order_id=$1',[t.orderId])).rows[0];
    assert.equal(issue.issued_quantity,'1.0000');
    await assert.rejects(t.db.transaction(tx=>assertWorkshopMaterialAvailable(tx,t.materialId,20000n,randomUUID())),e=>e.code==='WORKSHOP_MATERIAL_RESERVED');
    const admin={...actor(t,{role:'admin',appCode:'web'}),entityType:'workshop_material_issue',entityId:issue.id,requiredPermission:'finance.manage'};
    const input={consumed:'1',scrap:'0',returned:'0',offcutIds:[],reason:'Synthetic reconciliation'};
    await assert.rejects(execute(t.db,reconcileWorkshopMaterialIssue,admin,input),e=>e.code==='WORKSHOP_ISSUE_COST_MISMATCH');
    await t.db.query(`INSERT INTO workshop_material_cost_allocations (id,purchase_id,material_id,allocation_kind,workshop_order_id,
      quantity,amount_piasters,reason,operation_id,allocated_by,allocated_at,status)
      VALUES ($1,$2,$3,'consumption',$4,1,10000,'Synthetic cost',$5,$6,NOW(),'posted')`,
    [randomUUID(),purchaseId,t.materialId,t.orderId,randomUUID(),t.userId]);
    assert.equal((await execute(t.db,reconcileWorkshopMaterialIssue,admin,input)).status,'applied');
    assert.equal((await t.db.query('SELECT status FROM workshop_material_issues WHERE id=$1',[issue.id])).rows[0].status,'reconciled');
  } finally { await t.db.close(); }
});

test('cancelled manufacturing can settle an unpurchased shortage without inventing consumption',async()=>{
  const t=await createTarget();
  try {
    await execute(t.db,acceptWorkshopOrder,actor(t));
    await execute(t.db,startWorkshopOrder,actor(t));
    const issue=(await t.db.query('SELECT * FROM workshop_material_issues WHERE workshop_order_id=$1',[t.orderId])).rows[0];
    assert.equal(issue.issued_quantity,'0.0000');
    const admin=()=>({...actor(t,{role:'admin',appCode:'web'}),requiredPermission:'finance.manage'});
    await execute(t.db,cancelWorkshopOrderWithSettlement,admin(),{reason:'Client cancelled'});
    await execute(t.db,reconcileWorkshopMaterialIssue,{...admin(),entityType:'workshop_material_issue',entityId:issue.id},
      {consumed:'0',scrap:'0',returned:'0',offcutIds:[],reason:'No material was purchased'});
    const result=(await t.db.query('SELECT status,reconciliation FROM workshop_material_issues WHERE id=$1',[issue.id])).rows[0];
    assert.equal(result.status,'reconciled');
    assert.equal(result.reconciliation.cancelledUnissued,'1.0000');
    assert.equal((await t.db.query('SELECT status FROM material_shortages WHERE id=$1',[issue.shortage_id])).rows[0].status,'resolved');
  } finally { await t.db.close(); }
});

test('worker production stages are scope-limited and order completion requires stages and a stopped timer', async () => {
  const target = await createTarget();
  try {
    await execute(target.db, acceptWorkshopOrder, actor(target));
    await execute(target.db, startWorkshopOrder, actor(target));
    await execute(target.db, startWorkshopSession, actor(target));
    await execute(target.db, startWorkshopStage, actor(target), { stageName: 'design' });
    await execute(target.db, completeWorkshopStage, actor(target), { stageName: 'design' });
    await execute(target.db, startWorkshopStage, actor(target), { stageName: 'cut' });
    await execute(target.db, completeWorkshopStage, actor(target), { stageName: 'cut' });
    await assert.rejects(execute(target.db, completeWorkshopStage, actor(target), { stageName: 'packaging' }), (error) => error.code === 'WORKSHOP_STAGE_OUT_OF_SCOPE');
    await assert.rejects(execute(target.db, completeWorkshopOrder, actor(target)), (error) => error.code === 'WORKSHOP_TIMER_ACTIVE');
    await execute(target.db, pauseWorkshopSession, actor(target));
    const completed = await execute(target.db, completeWorkshopOrder, actor(target));
    assert.equal(completed.status, 'applied');
    assert.equal((await target.db.query('SELECT status FROM workshop_orders WHERE id=$1', [target.orderId])).rows[0].status, 'quality_review');
    await execute(target.db, submitWorkshopExtraCost, actor(target), { category: 'مستهلكات', amountPiasters: 12_500 });
    const extra = (await target.db.query('SELECT amount_piasters, approved_by FROM order_extra_costs WHERE workshop_order_id=$1', [target.orderId])).rows[0];
    assert.equal(extra.amount_piasters, 12_500);
    assert.equal(extra.approved_by, null);
  } finally { await target.db.close(); }
});

test('only the admin confirms delivery and payment remains a separate operation', async () => {
  const target = await createTarget();
  try {
    const purchaseId = randomUUID();
    await target.db.query(`INSERT INTO workshop_material_purchases (id,material_id,quantity,unit,total_piasters,unit_cost_piasters,
      purchased_at,paid_from,status,operation_id,created_by,created_at) VALUES ($1,$2,2,'sheet',20000,10000,NOW(),'treasury','posted',$3,$4,NOW())`,
      [purchaseId,target.materialId,randomUUID(),target.userId]);
    await execute(target.db, acceptWorkshopOrder, actor(target));
    await execute(target.db, startWorkshopOrder, actor(target));
    const issue = (await target.db.query('SELECT id FROM workshop_material_issues WHERE workshop_order_id=$1',[target.orderId])).rows[0];
    await target.db.query(`INSERT INTO workshop_material_cost_allocations (id,purchase_id,material_id,allocation_kind,workshop_order_id,
      quantity,amount_piasters,reason,operation_id,allocated_by,allocated_at,status)
      VALUES ($1,$2,$3,'consumption',$4,1,10000,'Synthetic cost',$5,$6,NOW(),'posted')`,
      [randomUUID(),purchaseId,target.materialId,target.orderId,randomUUID(),target.userId]);
    await execute(target.db,reconcileWorkshopMaterialIssue,{...actor(target,{role:'admin',appCode:'web'}),
      entityType:'workshop_material_issue',entityId:issue.id,requiredPermission:'finance.manage'},
      {consumed:'1',scrap:'0',returned:'0',offcutIds:[],reason:'Synthetic reconciliation'});
    await execute(target.db, startWorkshopSession, actor(target));
    for (const stageName of ['design', 'cut']) {
      await execute(target.db, startWorkshopStage, actor(target), { stageName });
      await execute(target.db, completeWorkshopStage, actor(target), { stageName });
    }
    await execute(target.db, pauseWorkshopSession, actor(target));
    await execute(target.db, completeWorkshopOrder, actor(target));
    await assert.rejects(execute(target.db, confirmWorkshopDelivery, actor(target), { deliveredQuantity: '1.5', customerAccepted: true }), (error) => error.code === 'WORKSHOP_FORBIDDEN');
    const admin = actor(target, { role: 'admin', appCode: 'web' });
    const itemId = (await target.db.query('SELECT id FROM quote_items WHERE quote_version_id=(SELECT approved_quote_version_id FROM workshop_orders WHERE id=$1)', [target.orderId])).rows[0].id;
    await execute(target.db, recordProduction, actor(target), { quoteItemId: itemId, kind: 'produced', quantity: '1.5000', reason: 'Synthetic verified output' });
    await assert.rejects(execute(target.db, decideWorkshopQuality, admin, { decision:'approved', reason:'Review' }),
      error => error.code === 'WORKSHOP_QUALITY_PHOTO_REQUIRED');
    const photoFileId = await seedWorkshopQualityPhoto(target.db, target.orderId, target.userId);
    const rework = await execute(target.db, recordProduction, actor(target), { quoteItemId: itemId, kind: 'rework_open', quantity: '1.5000', reason: 'Synthetic rework' });
    await execute(target.db, decideWorkshopQuality, actor(target, { role:'admin', appCode:'web' }),
      { decision:'rework', reason:'Needs rework' });
    await assert.rejects(execute(target.db, confirmWorkshopDelivery, admin,
      { deliveredQuantity:'1.5', customerAccepted:true, requireQualityPhoto:false }), error => error.code === 'WORKSHOP_ORDER_NOT_READY');
    for (const stageName of ['design','cut']) {
      await execute(target.db, startWorkshopStage, actor(target), { stageName });
      await execute(target.db, completeWorkshopStage, actor(target), { stageName });
    }
    await execute(target.db, completeWorkshopOrder, actor(target));
    await execute(target.db, recordProduction, actor(target), { quoteItemId: itemId, kind: 'rework_close', cycleId: rework.cycleId, quantity: '1.5000', reason: 'Synthetic rework complete' });
    await execute(target.db, decideWorkshopQuality, actor(target, { role:'admin', appCode:'web' }),
      { decision:'approved', photoFileId, reason:'Quality passed' });
    const delivery = await execute(target.db, confirmWorkshopDelivery, admin, { deliveredQuantity: '1.5000', customerAccepted: true });
    assert.equal(delivery.status, 'applied');
    assert.equal((await target.db.query('SELECT status FROM workshop_orders WHERE id=$1', [target.orderId])).rows[0].status, 'delivered');
    assert.equal((await target.db.query('SELECT accepted_at IS NOT NULL AS accepted FROM deliveries WHERE id=$1', [delivery.deliveryId])).rows[0].accepted, true);
  } finally { await target.db.close(); }
});
