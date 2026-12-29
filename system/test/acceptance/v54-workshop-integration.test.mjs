import test from 'node:test';
import { approveSyntheticWorkshopQuality } from '../helpers/synthetic-workshop-quality.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { applyPendingSqlMigrations } from '../../src/db/sql-migrations.mjs';
import { seedSystemAuthorization } from '../../src/auth/authorization-seed.mjs';
import { createV3OperationDispatcher } from '../../src/sync/v3-operation-dispatcher.mjs';
import {
  createQuickQuotation,
  presentQuotation,
  approveQuotationAndConvert
} from '../../src/workshop/quotation-approval-service.mjs';
import { confirmWorkshopDelivery } from '../../src/workshop/work-order-service.mjs';
import { decideWorkshopFinalCost } from '../../src/workshop/cost-approval-service.mjs';
import { getWorkshopCostComparison } from '../../src/workshop/cost-comparison-service.mjs';
import { reassignWorkshopServiceExpense } from '../../src/finance/workshop-service-expenses-service.mjs';
import { reportMaterialQuality, decideMaterialQuality, purchaseAvailableAfterQuality } from '../../src/finance/material-quality-service.mjs';
import { initializeAccountCatalog, saveAccountCatalogEntry } from '../../src/finance/account-catalog-service.mjs';
import { getPricingPolicy, savePricingPolicy } from '../../src/workshop/pricing-policy-service.mjs';
import { getFinanceProfitabilityReport, saveFinanceReportSnapshot, listFinanceReportSnapshots } from '../../src/finance/finance-report-service.mjs';
import {
  createRecurringExpense, changeRecurringExpenseRate, generateRecurringExpenseObligations, payRecurringExpense
} from '../../src/finance/recurring-expense-service.mjs';
import {
  createWorkshopChangeOrder,
  priceWorkshopChangeOrder,
  decideWorkshopChangeOrder,
  recordWorkerReassignment,
  recordWorkshopChangeOrderCustomerDecision
} from '../../src/finance/v5-persistence-service.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql',
  'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql',
  'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];

const TODAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
}).format(new Date());

async function seedWorld() {
  const db = new PGlite();
  for (const file of schemaFiles) {
    await db.exec(await readFile(resolve(root, 'db/design', file), 'utf8'));
  }
  await applyPendingSqlMigrations(db);
  const userId = randomUUID();
  const deviceId = randomUUID();
  const empId = randomUUID();
  const secondEmpId = randomUUID();
  const inactiveEmpId = randomUUID();
  const deptId = randomUUID();
  const clientId = randomUUID();
  const periodId = randomUUID();

  await db.query(`INSERT INTO departments (id,code,name,created_at,updated_at) VALUES ($1,'WK','Workshop',NOW(),NOW())`, [deptId]);
  await db.query(`INSERT INTO employees (id,department_id,employee_code,full_name,status,created_at,updated_at) VALUES ($1,$2,'E-1','Synthetic Worker','active',NOW(),NOW())`, [empId, deptId]);
  await db.query(`INSERT INTO employees (id,department_id,employee_code,full_name,status,created_at,updated_at) VALUES ($1,$2,'E-2','Second Worker','active',NOW(),NOW())`, [secondEmpId, deptId]);
  await db.query(`INSERT INTO employees (id,department_id,employee_code,full_name,status,created_at,updated_at) VALUES ($1,$2,'E-3','Inactive Worker','inactive',NOW(),NOW())`, [inactiveEmpId, deptId]);
  await db.query(`INSERT INTO users (id,employee_id,login,login_key,password_hash,status,created_at,updated_at) VALUES ($1,$2,'owner','owner','hash','active',NOW(),NOW())`, [userId, empId]);
  await db.query(`INSERT INTO devices (id,owner_user_id,app_code,platform,installation_id,status,approved_by,approved_at,created_at) VALUES ($1,$2,'web','web','dev-1','approved',$2,NOW(),NOW())`, [deviceId, userId]);
  await db.query(`INSERT INTO clients (id,client_code,name,status,created_at,updated_at) VALUES ($1,'C-1','Synthetic Client','active',NOW(),NOW())`, [clientId]);
  await db.query(`INSERT INTO accounting_periods (id,month,status,created_at) VALUES ($1,$2,'open',NOW())`, [periodId, TODAY.slice(0, 7)]);

  const accounts = [
    ['1001', 'Treasury Cash', 'asset', 'treasury_cash'],
    ['1200', 'Accounts Receivable', 'asset', 'accounts_receivable'],
    ['4000', 'Sales Revenue', 'revenue', 'sales_revenue'],
    ['2100', 'Sales Tax Payable', 'liability', 'sales_tax_payable']
  ];
  for (const [code, name, type, key] of accounts) {
    const accId = randomUUID();
    await db.query(`INSERT INTO accounts (id,code,name,account_type,active,created_at) VALUES ($1,$2,$3,$4,TRUE,NOW())`, [accId, code, name, type]);
    await db.query(`INSERT INTO account_mappings (id,mapping_key,account_id,approved,updated_by,updated_at) VALUES ($1,$2,$3,TRUE,$4,NOW())`, [randomUUID(), key, accId, userId]);
  }

  return { db, userId, deviceId, empId, secondEmpId, inactiveEmpId, clientId };
}

function adminActor(w, entityType, entityId, requiredPermission = 'finance.manage') {
  return {
    userId: w.userId,
    deviceId: w.deviceId,
    employeeId: w.empId,
    role: 'admin',
    appCode: 'web',
    permissionCodes: ['finance.manage', 'workshop.production'],
    requiredPermission,
    operationId: randomUUID(),
    entityType,
    entityId
  };
}

test('Policy activation reprices drafts with history and preserves presented quotations', async () => {
  const w=await seedWorld();
  try {
    const draft=randomUUID(), sent=randomUUID();
    const pricing={products:[{description:'خدمة تصنيع',quantity:1,serviceCostPiasters:'10000',materials:[]}]};
    for (const [id,number] of [[draft,'POL-D'],[sent,'POL-S']]) {
      await w.db.transaction(tx=>createQuickQuotation(tx,adminActor(w,'quotation',id),
        {clientId:w.clientId,displayNumber:number,unifiedPricing:pricing}));
    }
    await w.db.transaction(tx=>presentQuotation(tx,adminActor(w,'quotation',sent),{quotationId:sent}));
    const before=await w.db.query(`SELECT q.id,qi.selling_price_piasters::text AS price FROM quotations q
      JOIN quote_versions v ON v.quotation_id=q.id JOIN quote_items qi ON qi.quote_version_id=v.id WHERE q.id=ANY($1::uuid[])`,[[draft,sent]]);
    const policy=await getPricingPolicy(w.db);
    const saved=await w.db.transaction(tx=>savePricingPolicy(tx,adminActor(w,'pricing_policy',randomUUID()),
      {...policy,defaultMultiplier:'4',reason:'تحديث سياسة التسعير'}));
    assert.equal(saved.details.updated,1);
    assert.equal(saved.details.notified,1);
    assert.equal((await w.db.query("SELECT COUNT(*)::int AS n FROM notifications WHERE event_type='quotation.pricing_policy_changed' AND payload->>'quotationId'=$1",[sent])).rows[0].n,1);
    const rows=(await w.db.query(`SELECT q.id,qi.selling_price_piasters::text AS price,s.input_snapshot FROM quotations q
      JOIN quote_versions v ON v.quotation_id=q.id JOIN quote_items qi ON qi.quote_version_id=v.id
      JOIN cost_snapshots s ON s.id=v.selected_cost_snapshot_id WHERE q.id=ANY($1::uuid[])`,[[draft,sent]])).rows;
    assert.notEqual(rows.find(r=>r.id===draft).price,before.rows.find(r=>r.id===draft).price);
    assert.equal(rows.find(r=>r.id===sent).price,before.rows.find(r=>r.id===sent).price);
    assert.equal(rows.find(r=>r.id===draft).input_snapshot.calculation.policyVersion,'madar-pricing-1');
    assert.ok(rows.find(r=>r.id===draft).input_snapshot.policyChange.oldTotalPiasters);
    assert.equal((await w.db.query('SELECT COUNT(*)::int AS n FROM cost_snapshots')).rows[0].n,3);
    await assert.rejects(()=>w.db.transaction(tx=>savePricingPolicy(tx,adminActor(w,'pricing_policy',randomUUID()),
      {...policy,defaultMultiplier:'0',reason:'Invalid'})),e=>e.code==='PRICING_POLICY_INVALID');
    assert.equal((await getPricingPolicy(w.db)).version,1);
  } finally { await w.db.close(); }
});

test('Financial report snapshots remain unchanged after later cash movements', async () => {
  const w=await seedWorld();
  try {
    const month=(await w.db.query("SELECT to_char(NOW() AT TIME ZONE 'Africa/Cairo','YYYY-MM') AS month")).rows[0].month;
    const actor=adminActor(w,'financial_report_snapshot',randomUUID());
    const filters={fromMonth:month,toMonth:month};
    await w.db.transaction(tx=>saveFinanceReportSnapshot(tx,actor,{filters,reason:'قبل التسوية'}));
    await w.db.query(`INSERT INTO treasury_entries (id,direction,kind,amount_piasters,source_type,source_id,operation_id,occurred_at,posted_by,status)
      VALUES ($1,'in','receipt',10000,'test',$2,$3,NOW(),$4,'posted')`,[randomUUID(),randomUUID(),randomUUID(),w.userId]);
    const live=await getFinanceProfitabilityReport(w.db,actor,filters);
    const saved=await listFinanceReportSnapshots(w.db,actor);
    assert.equal(live.treasury.inflowPiasters,10000);
    assert.equal(saved[0].report_json.treasury.inflowPiasters,0);
    await assert.rejects(()=>listFinanceReportSnapshots(w.db,{...actor,role:'operations'}),e=>e.code==='FINANCE_REPORT_FORBIDDEN');
  } finally { await w.db.close(); }
});

test('Starter accounts remain unapproved until reviewed and categories require an expense account', async () => {
  const w = await seedWorld();
  try {
    const actor = adminActor(w,'account_catalog',randomUUID());
    const first = await w.db.transaction((tx) => initializeAccountCatalog(tx,actor));
    assert.ok(first.created > 0);
    const second = await w.db.transaction((tx) => initializeAccountCatalog(tx,{...actor,operationId:randomUUID()}));
    assert.equal(second.created,0);
    const mapping = (await w.db.query("SELECT account_id,approved FROM account_mappings WHERE mapping_key='inventory_disposal_loss'")).rows[0];
    assert.equal(mapping.approved,false);
    await w.db.transaction((tx) => saveAccountCatalogEntry(tx,{...actor,operationId:randomUUID()},
      {kind:'mapping',mappingKey:'inventory_disposal_loss',accountId:mapping.account_id,approved:true,reviewed:true,reason:'Reviewed synthetic account'}));
    await assert.rejects(() => w.db.transaction((tx) => saveAccountCatalogEntry(tx,{...actor,operationId:randomUUID()},
      {kind:'mapping',mappingKey:'treasury_cash',accountId:mapping.account_id,approved:true,reviewed:true,reason:'Reviewed synthetic account'})), e => e.code === 'ACCOUNT_TYPE_MISMATCH');
    const category = randomUUID();
    await w.db.transaction((tx) => saveAccountCatalogEntry(tx,{...actor,entityId:category,operationId:randomUUID()},
      {kind:'category',code:'RENT',name:'إيجار',accountId:mapping.account_id,active:true,isFixed:true}));
    const savedCategory=(await w.db.query('SELECT account_id,is_fixed FROM expense_categories WHERE id=$1',[category])).rows[0];
    assert.equal(savedCategory.account_id,mapping.account_id);
    assert.equal(savedCategory.is_fixed,true);
    const expenseAccount=(await w.db.query('SELECT * FROM accounts WHERE id=$1',[mapping.account_id])).rows[0];
    await w.db.transaction(tx=>saveAccountCatalogEntry(tx,{...actor,operationId:randomUUID()},
      {kind:'account',id:expenseAccount.id,code:expenseAccount.code,name:expenseAccount.name,
        accountType:'expense',parentId:expenseAccount.parent_id,active:true,isFixedExpense:true}));
    assert.equal((await w.db.query('SELECT is_fixed_expense FROM accounts WHERE id=$1',[expenseAccount.id])).rows[0].is_fixed_expense,true);
  } finally { await w.db.close(); }
});

test('Material quality holds block allocation, release restores availability and scrap posts company loss', async () => {
  const w = await seedWorld();
  try {
    const material = randomUUID(), purchase = randomUUID(), offcut = randomUUID();
    await w.db.query("INSERT INTO materials (id,code,name,unit,status,created_at,updated_at) VALUES ($1,'Q1','Acrylic','sheet','active',NOW(),NOW())", [material]);
    await w.db.query(`INSERT INTO workshop_material_purchases
      (id,material_id,quantity,unit,total_piasters,unit_cost_piasters,purchased_at,paid_from,status,operation_id,created_by,created_at)
      VALUES ($1,$2,10,'sheet',100000,10000,NOW(),'treasury','posted',$3,$4,NOW())`,[purchase,material,randomUUID(),w.userId]);
    await w.db.query(`INSERT INTO offcuts (id,material_id,origin_type,origin_id,width,length,remaining_area,book_value_piasters,
      quality,status,created_at,operation_id,created_by) VALUES ($1,$2,'manual_import',$3,10,20,200,2000,'usable','available',NOW(),$4,$5)`,
    [offcut,material,randomUUID(),randomUUID(),w.userId]);
    for (const [key,type,code] of [['inventory_disposal_loss','expense','QLOSS'],['workshop_materials_unallocated','asset','QUN'],['inventory_materials','asset','QINV']]) {
      const id = randomUUID();
      await w.db.query('INSERT INTO accounts (id,code,name,account_type,active,created_at) VALUES ($1,$2,$2,$3,TRUE,NOW())',[id,code,type]);
      await w.db.query('INSERT INTO account_mappings (id,mapping_key,account_id,approved,updated_by,updated_at) VALUES ($1,$2,$3,TRUE,$4,NOW())',[randomUUID(),key,id,w.userId]);
    }
    const reporter = adminActor(w,'material_quality_review',randomUUID(),'workshop.production');
    reporter.role = 'operations';
    const request = {purchaseId:purchase,quantity:'4',reason:'Cracked sheets'};
    await reportMaterialQuality(w.db,reporter,request);
    const duplicate = await reportMaterialQuality(w.db,reporter,request);
    assert.equal(duplicate.duplicate,true);
    const p = {id:purchase,quantity:'10.0000',total_piasters:'100000'};
    const avail = await purchaseAvailableAfterQuality(w.db,p,{quantity:'0',total:'0'});
    assert.equal(avail.quantity,60000n);
    assert.equal(avail.value,60000n);
    await assert.rejects(() => decideMaterialQuality(w.db,reporter,{reviewId:reporter.entityId,decision:'released',reason:'Checked'}), e => e.code === 'QUALITY_FORBIDDEN');
    const admin = adminActor(w,'material_quality_review',reporter.entityId);
    await decideMaterialQuality(w.db,admin,{reviewId:reporter.entityId,decision:'scrapped',reason:'Confirmed damage'});
    assert.equal((await w.db.query("SELECT COUNT(*)::int AS n FROM journal_entries WHERE source_type='material_quality_scrap'")).rows[0].n,1);
    const offReview = adminActor(w,'material_quality_review',randomUUID(),'workshop.production');
    await reportMaterialQuality(w.db,offReview,{offcutId:offcut,widthMm:'10',lengthMm:'20',condition:'Broken',reason:'Cutting defect'});
    assert.equal((await w.db.query('SELECT status FROM offcuts WHERE id=$1',[offcut])).rows[0].status,'review');
    await decideMaterialQuality(w.db,adminActor(w,'material_quality_review',offReview.entityId),{reviewId:offReview.entityId,decision:'released',reason:'Inspected and usable'});
    assert.equal((await w.db.query('SELECT status FROM offcuts WHERE id=$1',[offcut])).rows[0].status,'available');
    await seedSystemAuthorization(w.db);
    const sessionId = randomUUID();
    await w.db.query("INSERT INTO app_access (user_id,app_code,enabled,changed_at) VALUES ($1,'web',TRUE,NOW())",[w.userId]);
    await w.db.query("INSERT INTO user_roles (user_id,role_id,app_code,valid_from) SELECT $1,id,'web',NOW()-INTERVAL '1 minute' FROM roles WHERE code='admin'",[w.userId]);
    await w.db.query("INSERT INTO sessions (id,user_id,device_id,token_hash,issued_at,expires_at) VALUES ($1,$2,$3,$4,NOW(),NOW()+INTERVAL '1 hour')",
      [sessionId,w.userId,w.deviceId,'a'.repeat(64)]);
    const principal = {userId:w.userId,deviceId:w.deviceId,sessionId,role:'admin',appCode:'web',
      permissionCodes:['finance.manage','workshop.production']};
    const dispatch = createV3OperationDispatcher(w.db);
    const reviewId = randomUUID();
    const envelope = {operationId:randomUUID(),entityType:'material_quality_review',entityId:reviewId,
      schemaVersion:1,baseVersion:null,occurredAt:new Date().toISOString()};
    const command = {command:'inventory.quality.report',envelope,payload:{offcutId:offcut,widthMm:'10',lengthMm:'20',condition:'Damaged',reason:'New inspection'}};
    const result = await dispatch(principal,[command]);
    assert.equal(result.results[0].response?.status,'applied',JSON.stringify(result.results[0]));
    assert.equal((await dispatch(principal,[command])).results[0].response?.duplicate,true);
    const decision = await dispatch(principal,[{command:'inventory.quality.decide',
      envelope:{...envelope,operationId:randomUUID()},payload:{reviewId,decision:'released',reason:'Verified'}}]);
    assert.equal(decision.results[0].response?.status,'applied',JSON.stringify(decision.results[0]));
  } finally { await w.db.close(); }
});

function operationsActor(w) {
  return {
    userId: w.userId,
    deviceId: w.deviceId,
    employeeId: w.empId,
    role: 'operations',
    appCode: 'web',
    permissionCodes: ['workshop.production'],
    requiredPermission: 'workshop.production',
    operationId: randomUUID()
  };
}

async function recordSyncOp(tx, actor) {
  await tx.query(`
    INSERT INTO sync_operations (operation_id,device_id,actor_id,entity_type,entity_id,schema_version,occurred_at,payload_hash,payload,state)
    VALUES ($1,$2,$3,$4,$5,1,NOW(),$6,'{}'::jsonb,'applied')
  `, [actor.operationId, actor.deviceId, actor.userId, actor.entityType, actor.entityId, 'b'.repeat(64)]);
  return actor;
}

async function createConvertedOrder(w, { quantity = 2, unitPricePiasters = 50_000, displayNumber = 'Q-TEST' } = {}) {
  const qId = randomUUID();
  await w.db.transaction(async (tx) => {
    await createQuickQuotation(tx, adminActor(w, 'quotation', qId), {
      clientId: w.clientId,
      displayNumber,
      items: [{ description: 'Synthetic product', quantity, unitPricePiasters }]
    });
    await presentQuotation(tx, adminActor(w, 'quotation', qId), { quotationId: qId });
  });
  return w.db.transaction(async (tx) => {
    const act = await recordSyncOp(tx, adminActor(w, 'quotation', qId));
    return approveQuotationAndConvert(tx, act, { quotationId: qId, approvalDate: TODAY, depositExemptionReason: 'موافقة اختبار الورشة' });
  });
}

test('Final cost approval requires delivery, preserves history and detects later cost changes', async () => {
  const w = await seedWorld();
  try {
    const converted = await createConvertedOrder(w);
    const orderId = converted.workOrderId;
    const actor = () => adminActor(w, 'workshop_order', orderId);
    const decide = (action) => w.db.transaction(async (tx) => {
      const a = await recordSyncOp(tx, actor());
      return decideWorkshopFinalCost(tx, a, { workshopOrderId: orderId, action, reason: 'Synthetic review' });
    });
    await assert.rejects(() => decide('finalized'), (e) => e.code === 'COST_NOT_READY');
    await w.db.query("UPDATE workshop_orders SET status='delivered' WHERE id=$1", [orderId]);
    await decide('finalized');
    const read = async () => (await getWorkshopCostComparison(w.db, actor(), { workshopOrderId: orderId })).orders[0];
    assert.equal((await read()).profitState, 'final');
    await assert.rejects(() => decide('finalized'), (e) => e.code === 'COST_NOT_READY');
    await w.db.query(`INSERT INTO workshop_production_variances
      (id, workshop_order_id, variance_kind, quantity, description, company_cost_piasters, recorded_by, recorded_at)
      VALUES ($1,$2,'manufacturing_loss',1,'Synthetic loss',1000,$3,NOW())`, [randomUUID(), orderId, w.userId]);
    assert.equal((await read()).profitState, 'provisional');
    await decide('reopened');
    assert.equal((await read()).profitState, 'provisional');
    assert.equal(Number((await w.db.query('SELECT COUNT(*) AS n FROM workshop_cost_approvals WHERE workshop_order_id=$1', [orderId])).rows[0].n), 2);
  } finally {
    await w.db.close();
  }
});

test('Reassigning a service expense changes order costs without a second cash movement', async () => {
  const w = await seedWorld();
  try {
    const first = await createConvertedOrder(w, { displayNumber: 'Q-FIRST' });
    const second = await createConvertedOrder(w, { displayNumber: 'Q-SECOND' });
    const expenseId = randomUUID();
    await w.db.query(`INSERT INTO workshop_service_expenses
      (id,workshop_order_id,vendor_name,service_type,amount_piasters,status,operation_id,occurred_at,created_by)
      VALUES ($1,$2,'Synthetic vendor','Finishing',25000,'posted',$3,NOW(),$4)`,
    [expenseId, first.workOrderId, randomUUID(), w.userId]);
    await w.db.transaction(async (tx) => {
      const actor = await recordSyncOp(tx, adminActor(w, 'workshop_service_expense', expenseId));
      await reassignWorkshopServiceExpense(tx, actor, { expenseId, workshopOrderId: second.workOrderId, reason: 'Correct attribution' });
    });
    const read = async (id) => (await getWorkshopCostComparison(w.db, adminActor(w, 'workshop_order', id), { workshopOrderId: id })).orders[0];
    assert.equal((await read(first.workOrderId)).serviceExpensePiasters, '0');
    assert.equal((await read(second.workOrderId)).serviceExpensePiasters, '25000');
    assert.equal(Number((await w.db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action='finance.workshop_service_expense.reassigned'")).rows[0].n), 1);
  } finally {
    await w.db.close();
  }
});

test('Recurring obligations preserve prior rates and only move cash when paid', async () => {
  const w = await seedWorld();
  try {
    const categoryId = randomUUID();
    const accountId = randomUUID();
    const ruleId = randomUUID();
    await w.db.query("INSERT INTO accounts (id,code,name,account_type,active,created_at) VALUES ($1,'5001','Rent','expense',TRUE,NOW())", [accountId]);
    await w.db.query("INSERT INTO expense_categories (id,code,name,normalized_name,account_id,active,created_at,updated_at) VALUES ($1,'RENT','Rent','rent',$2,TRUE,NOW(),NOW())", [categoryId, accountId]);
    const run = (id, fn, data) => w.db.transaction(async (tx) => {
      const actor = await recordSyncOp(tx, adminActor(w, 'expense', id));
      return fn(tx, actor, data);
    });
    await run(ruleId, createRecurringExpense, { categoryId, description: 'Monthly rent', startMonth: TODAY.slice(0, 7), amountPiasters: 10000 });
    const generated = await run(ruleId, generateRecurringExpenseObligations, { ruleId, throughMonth: TODAY.slice(0, 7) });
    assert.equal(generated.created, 1);
    assert.equal((await run(ruleId, generateRecurringExpenseObligations, { ruleId, throughMonth: TODAY.slice(0, 7) })).created, 0);
    const obligation = (await w.db.query('SELECT id,amount_piasters FROM recurring_expense_obligations WHERE rule_id=$1', [ruleId])).rows[0];
    const [year, month] = TODAY.slice(0, 7).split('-').map(Number);
    const next = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
    await run(ruleId, changeRecurringExpenseRate, { ruleId, effectiveMonth: next, amountPiasters: 12000 });
    await run(ruleId, generateRecurringExpenseObligations, { ruleId, throughMonth: next });
    const amounts = (await w.db.query('SELECT amount_piasters FROM recurring_expense_obligations WHERE rule_id=$1 ORDER BY due_month', [ruleId])).rows;
    assert.deepEqual(amounts.map((r) => Number(r.amount_piasters)), [10000, 12000]);
    await assert.rejects(() => run(randomUUID(), payRecurringExpense, { obligationId: obligation.id, amountPiasters: 100, spentDate: TODAY }),
      (e) => e.code === 'TREASURY_INSUFFICIENT');
    assert.equal(Number((await w.db.query('SELECT paid_piasters FROM recurring_expense_obligations WHERE id=$1', [obligation.id])).rows[0].paid_piasters), 0);
    await w.db.query(`INSERT INTO treasury_entries
      (id,direction,kind,amount_piasters,source_type,source_id,operation_id,occurred_at,posted_by,status)
      VALUES ($1,'in','fixture',10000,'fixture',$2,$3,NOW(),$4,'posted')`,
    [randomUUID(), randomUUID(), randomUUID(), w.userId]);
    await run(randomUUID(), payRecurringExpense, { obligationId: obligation.id, amountPiasters: 4000, spentDate: TODAY });
    assert.equal(Number((await w.db.query('SELECT paid_piasters FROM recurring_expense_obligations WHERE id=$1', [obligation.id])).rows[0].paid_piasters), 4000);
    await assert.rejects(() => run(randomUUID(), payRecurringExpense, { obligationId: obligation.id, amountPiasters: 7000, spentDate: TODAY }),
      (e) => e.code === 'RECURRING_PAYMENT_EXCEEDS_BALANCE');
  } finally {
    await w.db.close();
  }
});

test('V5.4 D014/D092: delivery gate uses quote quantity plus approved change-order delta and rejects partial delivery', async () => {
  const w = await seedWorld();
  try {
    const converted = await createConvertedOrder(w, { quantity: 2 });
    await w.db.query('UPDATE workshop_orders SET responsible_employee_id=$2 WHERE id=$1',[converted.workOrderId,w.empId]);
    await w.db.query(`UPDATE workshop_orders SET status='ready' WHERE id=$1`, [converted.workOrderId]);

    // Partial delivery of 1 of 2 is forbidden and leaves no delivery row.
    await assert.rejects(
      w.db.transaction((tx) => confirmWorkshopDelivery(tx, adminActor(w, 'workshop_order', converted.workOrderId, 'workshop.production'), {
        deliveredQuantity: '1',
        customerAccepted: true
      })),
      (err) => err.code === 'PARTIAL_DELIVERY_FORBIDDEN' && err.status === 409
    );
    const beforeRows = (await w.db.query('SELECT COUNT(*)::int AS c FROM deliveries')).rows[0].c;
    assert.equal(beforeRows, 0);

    // Change order requires customer approval before admin approval.
    const ops = operationsActor(w);
    const admin = { ...adminActor(w, undefined, undefined), entityType:undefined, entityId:undefined };
    const change = await createWorkshopChangeOrder(w.db, admin, {
      workshopOrderId: converted.workOrderId,
      title: 'Add one unit',
      description: 'Customer requested an extra unit',
      quantityDelta: 1,
      priceDeltaPiasters: 50_000
    });
    assert.equal(change.quantityDelta, '1.0000');
    await assert.rejects(
      () => decideWorkshopChangeOrder(w.db, admin, { changeOrderId: change.id, decision: 'approved' }),
      (err) => err.code === 'CHANGE_ORDER_CUSTOMER_APPROVAL_REQUIRED'
    );
    await recordWorkshopChangeOrderCustomerDecision(w.db, ops, { changeOrderId: change.id, decision: 'approved', note: 'Customer accepted' });
    const decided = await decideWorkshopChangeOrder(w.db, admin, { changeOrderId: change.id, decision: 'approved', note: 'Approved' });
    assert.equal(Number(decided.resultingRequiredQuantity), 3);

    // Still rejects 2 of now-required 3.
    await assert.rejects(
      w.db.transaction((tx) => confirmWorkshopDelivery(tx, adminActor(w, 'workshop_order', converted.workOrderId, 'workshop.production'), {
        deliveredQuantity: '2',
        customerAccepted: true
      })),
      (err) => err.code === 'PARTIAL_DELIVERY_FORBIDDEN'
    );

    // Full adjusted quantity succeeds.
    await approveSyntheticWorkshopQuality(w.db, adminActor(w, 'workshop_order', converted.workOrderId, 'workshop.production'));
    const delivered = await w.db.transaction((tx) => confirmWorkshopDelivery(tx, adminActor(w, 'workshop_order', converted.workOrderId, 'workshop.production'), {
      deliveredQuantity: '3',
      customerAccepted: true
    }));
    assert.equal(delivered.status, 'applied');
    assert.equal(delivered.requiredQuantity, '3.0000');
    assert.equal(delivered.excessQuantity, 0);
    const row = (await w.db.query('SELECT delivered_quantity::text AS q FROM deliveries WHERE id=$1', [delivered.deliveryId])).rows[0];
    assert.equal(Number(row.q), 3);
  } finally {
    await w.db.close();
  }
});

test('V5.4 D013/D094: change-order chain rejects non-positive resulting quantity, duplicate customer decisions, and reflects operations limits', async () => {
  const w = await seedWorld();
  try {
    const converted = await createConvertedOrder(w, { quantity: 2, displayNumber: 'Q-CHANGE' });
    await w.db.query('UPDATE workshop_orders SET responsible_employee_id=$2 WHERE id=$1',[converted.workOrderId,w.empId]);
    const ops = operationsActor(w);
    const admin = { userId: w.userId, role: 'admin' };

    // Operations cannot inject price/cost deltas; quantity delta is recorded.
    const opsChange = await createWorkshopChangeOrder(w.db, ops, {
      workshopOrderId: converted.workOrderId,
      title: 'Ops quantity tweak',
      description: 'Reduce one unit',
      quantityDelta: -2,
      priceDeltaPiasters: 999_999,
      costDeltaPiasters: 888_888
    });
    const stored = (await w.db.query(
      'SELECT price_delta_piasters::text AS p, cost_delta_piasters::text AS c, quantity_delta::text AS q FROM workshop_change_orders WHERE id=$1',
      [opsChange.id]
    )).rows[0];
    assert.equal(stored.p, '0');
    assert.equal(stored.c, '0');
    assert.equal(Number(stored.q), -2);

    // Negative delta that would result in zero required quantity is rejected at admin approval.
    await assert.rejects(() => recordWorkshopChangeOrderCustomerDecision(w.db, ops, { changeOrderId: opsChange.id, decision: 'approved' }),
      e => e.code === 'CHANGE_ORDER_PRICE_REQUIRED');
    await priceWorkshopChangeOrder(w.db, admin, { changeOrderId:opsChange.id, priceDeltaPiasters:0, costDeltaPiasters:0 });
    await recordWorkshopChangeOrderCustomerDecision(w.db, ops, { changeOrderId: opsChange.id, decision: 'approved' });
    await assert.rejects(
      () => decideWorkshopChangeOrder(w.db, admin, { changeOrderId: opsChange.id, decision: 'approved' }),
      (err) => err.code === 'CHANGE_ORDER_QUANTITY_INVALID' && err.status === 409
    );
    // Second customer decision refused while still pending admin.
    await assert.rejects(
      () => recordWorkshopChangeOrderCustomerDecision(w.db, ops, { changeOrderId: opsChange.id, decision: 'rejected' }),
      (err) => err.code === 'CHANGE_ORDER_CUSTOMER_ALREADY_DECIDED'
    );
    // Rejecting at admin closes it; further decisions are unavailable.
    const rejected = await decideWorkshopChangeOrder(w.db, admin, { changeOrderId: opsChange.id, decision: 'rejected' });
    assert.equal(rejected.decision, 'rejected');
    await assert.rejects(
      () => decideWorkshopChangeOrder(w.db, admin, { changeOrderId: opsChange.id, decision: 'approved' }),
      (err) => err.code === 'CHANGE_ORDER_UNAVAILABLE'
    );

    // Customer rejection also closes a pending change immediately.
    const rejectedByCustomer = await createWorkshopChangeOrder(w.db, admin, {
      workshopOrderId: converted.workOrderId,
      title: 'Customer cancels change',
      description: 'Customer refuses extra work',
      quantityDelta: 1
    });
    const custReject = await recordWorkshopChangeOrderCustomerDecision(w.db, ops, {
      changeOrderId: rejectedByCustomer.id,
      decision: 'rejected',
      note: 'Customer declined'
    });
    assert.equal(custReject.state, 'rejected');
    await assert.rejects(
      () => decideWorkshopChangeOrder(w.db, admin, { changeOrderId: rejectedByCustomer.id, decision: 'approved' }),
      (err) => err.code === 'CHANGE_ORDER_UNAVAILABLE'
    );
  } finally {
    await w.db.close();
  }
});

test('V5.4 D086: reassignment updates responsible worker, pauses running session, and validates target/current state', async () => {
  const w = await seedWorld();
  try {
    const converted = await createConvertedOrder(w, { quantity: 1, displayNumber: 'Q-REASSIGN' });
    const orderId = converted.workOrderId;
    await w.db.query(`UPDATE workshop_orders SET status='in_progress', responsible_employee_id=$2 WHERE id=$1`, [orderId, w.empId]);
    await w.db.query(
      `INSERT INTO work_sessions (id, workshop_order_id, employee_id, started_at, status, operation_id)
       VALUES ($1,$2,$3,NOW(),'running',$4)`,
      [randomUUID(), orderId, w.empId, randomUUID()]
    );

    const ops = operationsActor(w);
    const reassigned = await recordWorkerReassignment(w.db, ops, {
      workshopOrderId: orderId,
      fromEmployeeId: w.empId,
      toEmployeeId: w.secondEmpId,
      reason: 'Line balancing'
    });
    assert.equal(reassigned.status, 'applied');
    assert.equal(reassigned.fromEmployeeId, w.empId);
    assert.equal(reassigned.toEmployeeId, w.secondEmpId);
    const orderRow = (await w.db.query('SELECT responsible_employee_id, status FROM workshop_orders WHERE id=$1', [orderId])).rows[0];
    assert.equal(orderRow.responsible_employee_id, w.secondEmpId);
    assert.equal(orderRow.status, 'in_progress');
    const session = (await w.db.query('SELECT status FROM work_sessions WHERE workshop_order_id=$1', [orderId])).rows[0];
    assert.equal(session.status, 'paused');

    // Target inactive worker rejected.
    await assert.rejects(
      () => recordWorkerReassignment(w.db, ops, {
        workshopOrderId: orderId,
        toEmployeeId: w.inactiveEmpId,
        reason: 'Invalid target'
      }),
      (err) => err.code === 'REASSIGN_WORKER_INACTIVE'
    );
    // Stale current worker rejected.
    await assert.rejects(
      () => recordWorkerReassignment(w.db, ops, {
        workshopOrderId: orderId,
        fromEmployeeId: w.empId,
        toEmployeeId: w.empId,
        reason: 'Stale worker'
      }),
      (err) => err.code === 'REASSIGN_STALE_WORKER'
    );
    // Same worker rejected.
    await assert.rejects(
      () => recordWorkerReassignment(w.db, ops, {
        workshopOrderId: orderId,
        fromEmployeeId: w.secondEmpId,
        toEmployeeId: w.secondEmpId,
        reason: 'Same worker'
      }),
      (err) => err.code === 'REASSIGN_SAME_WORKER'
    );
    // Closed order rejected after delivery.
    await w.db.query(`UPDATE workshop_orders SET status='ready' WHERE id=$1`, [orderId]);
    await approveSyntheticWorkshopQuality(w.db, adminActor(w, 'workshop_order', orderId, 'workshop.production'));
    await w.db.transaction((tx) => confirmWorkshopDelivery(tx, adminActor(w, 'workshop_order', orderId, 'workshop.production'), {
      deliveredQuantity: '1',
      customerAccepted: true
    }));
    await assert.rejects(
      () => recordWorkerReassignment(w.db, ops, {
        workshopOrderId: orderId,
        toEmployeeId: w.empId,
        reason: 'After delivery'
      }),
      (err) => err.code === 'REASSIGN_ORDER_CLOSED'
    );
  } finally {
    await w.db.close();
  }
});
