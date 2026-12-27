import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { applyPendingSqlMigrations } from '../../src/db/sql-migrations.mjs';
import {
  createQuickQuotation,
  presentQuotation,
  approveQuotationAndConvert
} from '../../src/workshop/quotation-approval-service.mjs';
import { confirmWorkshopDelivery } from '../../src/workshop/work-order-service.mjs';
import {
  createWorkshopChangeOrder,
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
    return approveQuotationAndConvert(tx, act, { quotationId: qId, approvalDate: TODAY });
  });
}

test('V5.4 D014/D092: delivery gate uses quote quantity plus approved change-order delta and rejects partial delivery', async () => {
  const w = await seedWorld();
  try {
    const converted = await createConvertedOrder(w, { quantity: 2 });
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
    const admin = { userId: w.userId, role: 'admin' };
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
