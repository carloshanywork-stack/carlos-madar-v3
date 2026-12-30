import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { applyPendingSqlMigrations } from '../../src/db/sql-migrations.mjs';
import {
  approveQuotationAndConvert,
  createQuickQuotation,
  presentQuotation
} from '../../src/workshop/quotation-approval-service.mjs';
import {
  decideWorkshopOrderHold,
  listWorkerOrders,
  requestWorkshopOrderHold,
  setWorkshopOrderDeadline,
  setWorkshopOrderUrgency
} from '../../src/workshop/work-order-service.mjs';
import { listWorkshopOrdersAdmin } from '../../src/dashboard/overview-query-service.mjs';
import { getCommandCenterSummary, saveDecisionRule } from '../../src/dashboard/command-center-service.mjs';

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

function addDays(dateString, days) {
  const d = new Date(`${dateString}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function seedWorld() {
  const db = new PGlite();
  for (const file of schemaFiles) {
    await db.exec(await readFile(resolve(root, 'db/design', file), 'utf8'));
  }
  await applyPendingSqlMigrations(db);
  const userId = randomUUID();
  const deviceId = randomUUID();
  const empId = randomUUID();
  const deptId = randomUUID();
  const clientId = randomUUID();
  const periodId = randomUUID();

  await db.query(`INSERT INTO departments (id,code,name,created_at,updated_at) VALUES ($1,'WK','Workshop',NOW(),NOW())`, [deptId]);
  await db.query(`INSERT INTO employees (id,department_id,employee_code,full_name,status,created_at,updated_at) VALUES ($1,$2,'E-1','Synthetic Worker','active',NOW(),NOW())`, [empId, deptId]);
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
  return { db, userId, deviceId, empId, clientId };
}

function anyActor(w, { entityType, entityId, role = 'admin', appCode = 'web', requiredPermission = 'workshop.production', operationId = randomUUID() } = {}) {
  return {
    userId: w.userId,
    deviceId: w.deviceId,
    employeeId: w.empId,
    role,
    appCode,
    permissionCodes: ['finance.manage', 'workshop.production', 'users.manage', 'approvals.manage'],
    requiredPermission,
    operationId,
    entityType,
    entityId
  };
}

async function createConvertedOrder(w, displayNumber) {
  const qId = randomUUID();
  await w.db.transaction(async (tx) => {
    await createQuickQuotation(tx, anyActor(w, { entityType: 'quotation', entityId: qId, requiredPermission: 'finance.manage' }), {
      clientId: w.clientId,
      displayNumber,
      items: [{ description: 'Synthetic product', quantity: 1, unitPricePiasters: 50_000 }]
    });
    await presentQuotation(tx, anyActor(w, { entityType: 'quotation', entityId: qId, requiredPermission: 'finance.manage' }), { quotationId: qId });
  });
  const opId = randomUUID();
  await w.db.query(`
    INSERT INTO sync_operations (operation_id,device_id,actor_id,entity_type,entity_id,schema_version,occurred_at,payload_hash,payload,state)
    VALUES ($1,$2,$3,'quotation',$4,1,NOW(),$5,'{}'::jsonb,'applied')
  `, [opId, w.deviceId, w.userId, qId, 'c'.repeat(64)]);
  return w.db.transaction((tx) => approveQuotationAndConvert(
    tx,
    anyActor(w, { entityType: 'quotation', entityId: qId, requiredPermission: 'finance.manage', operationId: opId }),
    { quotationId: qId, approvalDate: TODAY, depositExemptionReason: 'موافقة اختبار الجدولة' }
  ));
}

const run = (db, handler, actor, input) => db.transaction((tx) => handler(tx, actor, input));

test('V5.4 D015/D016/D025/D059/D089: manual deadlines, urgency priority, overdue alerts and configurable lead time across service, admin list, worker list and command center', async () => {
  const w = await seedWorld();
  try {
    const orderA = await createConvertedOrder(w, 'Q-SCHED-A');
    const orderB = await createConvertedOrder(w, 'Q-SCHED-B');
    const orderC = await createConvertedOrder(w, 'Q-SCHED-C');

    const ops = (orderId, operationId) => anyActor(w, {
      entityType: 'workshop_order', entityId: orderId, role: 'operations', operationId
    });
    const admin = (orderId, operationId) => anyActor(w, {
      entityType: 'workshop_order', entityId: orderId, role: 'admin', operationId
    });

    const deadlineA = addDays(TODAY, 10);
    const deadlineB = addDays(TODAY, 2);
    const deadlineC = addDays(TODAY, -2);
    await run(w.db, setWorkshopOrderDeadline, ops(orderA.workOrderId), { workOrderId: orderA.workOrderId, deliveryDeadline: deadlineA });
    await run(w.db, setWorkshopOrderDeadline, ops(orderB.workOrderId), { workOrderId: orderB.workOrderId, deliveryDeadline: deadlineB });
    const cSet = await run(w.db, setWorkshopOrderDeadline, ops(orderC.workOrderId), { workOrderId: orderC.workOrderId, deliveryDeadline: deadlineC });
    assert.equal(cSet.deliveryDeadline, deadlineC);

    // D059: only admin or workshop supervisor (operations) may change urgency; rep is rejected.
    await assert.rejects(
      run(w.db, setWorkshopOrderUrgency, anyActor(w, {
        entityType: 'workshop_order', entityId: orderB.workOrderId, role: 'rep'
      }), { workOrderId: orderB.workOrderId, isUrgent: true }),
      (err) => err.code === 'WORKSHOP_FORBIDDEN' || err.code === 'FORBIDDEN'
    );
    const urgencyOpId = randomUUID();
    const urgent = await run(w.db, setWorkshopOrderUrgency, ops(orderB.workOrderId, urgencyOpId), {
      workOrderId: orderB.workOrderId, isUrgent: true
    });
    assert.equal(urgent.isUrgent, true);
    assert.equal(urgent.changedBy, w.userId);
    assert.ok(urgent.changedAt);
    const urgencyRow = (await w.db.query(
      'SELECT is_urgent, urgent_changed_by, urgent_changed_at FROM workshop_orders WHERE id=$1',
      [orderB.workOrderId]
    )).rows[0];
    assert.equal(urgencyRow.is_urgent, true);
    assert.equal(urgencyRow.urgent_changed_by, w.userId);
    assert.ok(urgencyRow.urgent_changed_at);
    const urgencyAudit = (await w.db.query(
      "SELECT action, actor_id, after_data FROM audit_log WHERE operation_id=$1",
      [urgencyOpId]
    )).rows[0];
    assert.equal(urgencyAudit.action, 'workshop.order.urgency-changed');
    assert.equal(urgencyAudit.actor_id, w.userId);
    assert.equal(urgencyAudit.after_data.changedBy, w.userId);
    assert.ok(urgencyAudit.after_data.changedAt);

    // D025: worker queue orders urgent first, then nearest deadline.
    const workerPrincipal = {
      userId: w.userId, deviceId: w.deviceId, employeeId: w.empId,
      role: 'operations', appCode: 'web', permissionCodes: ['workshop.production']
    };
    const workerOrders = await listWorkerOrders(w.db, workerPrincipal);
    assert.deepEqual(workerOrders.map((o) => o.id), [orderB.workOrderId, orderC.workOrderId, orderA.workOrderId]);
    assert.equal(workerOrders[0].isUrgent, true);
    assert.equal(workerOrders[1].deliveryDeadline, deadlineC);
    assert.equal(workerOrders[2].deliveryDeadline, deadlineA);

    // D016 / D089: admin list exposes deadline fields + alert state (default 1-day lead).
    const adminPrincipal = {
      userId: w.userId, deviceId: w.deviceId, role: 'admin',
      permissionCodes: ['finance.manage', 'users.manage', 'workshop.production']
    };
    const adminList = await listWorkshopOrdersAdmin(w.db, adminPrincipal, { limit: 10 });
    assert.equal(adminList.deliveryAlertLeadDays, 1);
    const byId = new Map(adminList.orders.map((o) => [o.id, o]));
    assert.equal(byId.get(orderB.workOrderId).isUrgent, true);
    assert.equal(byId.get(orderB.workOrderId).deliveryDeadline, deadlineB);
    assert.equal(byId.get(orderC.workOrderId).deliveryAlert, 'overdue');
    assert.equal(byId.get(orderC.workOrderId).daysRemaining, -2);
    assert.equal(byId.get(orderA.workOrderId).deliveryAlert, 'on_track');

    // Overdue order appears in command center workshop source and attention list.
    const summary = await getCommandCenterSummary(w.db, adminPrincipal, { deviceScope: 'desktop-main' });
    assert.equal(summary.sources.workshop.status, 'ok');
    assert.equal(summary.sources.workshop.data.deliveryAlertLeadDays, 1);
    assert.deepEqual(summary.sources.workshop.data.lateOrders.map((o) => o.id), [orderC.workOrderId]);
    assert.equal(summary.sources.workshop.data.dueSoonOrders.length, 0);
    const lateAlert = summary.attention.find((item) => item.id === 'late-workshop-orders');
    assert.ok(lateAlert, 'late workshop orders must surface in command center attention');
    assert.equal(lateAlert.value, 1);

    // Configurable pre-delivery lead days via decision_rules (D016).
    const rule = await saveDecisionRule(w.db, adminPrincipal, {
      ruleKey: 'delivery_alert_lead_days',
      scopeLevel: 'global',
      label: 'تذكير التسليم قبل 5 أيام',
      thresholdValue: { days: 5 },
      priority: 10
    });
    assert.equal(rule.thresholdValue.days, 5);
    const summaryWithLead = await getCommandCenterSummary(w.db, adminPrincipal, { deviceScope: 'desktop-main' });
    assert.equal(summaryWithLead.sources.workshop.data.deliveryAlertLeadDays, 5);
    assert.deepEqual(summaryWithLead.sources.workshop.data.dueSoonOrders.map((o) => o.id), [orderB.workOrderId]);
    assert.ok(summaryWithLead.attention.find((item) => item.id === 'due-soon-workshop-orders'));
    const adminListWithLead = await listWorkshopOrdersAdmin(w.db, adminPrincipal, { limit: 10 });
    assert.equal(adminListWithLead.deliveryAlertLeadDays, 5);
    assert.equal(adminListWithLead.orders.find((o) => o.id === orderB.workOrderId).deliveryAlert, 'due_soon');

    // D089: changing an overdue order's deadline needs owner approval; operations is rejected.
    await assert.rejects(
      run(w.db, setWorkshopOrderDeadline, ops(orderC.workOrderId), {
        workOrderId: orderC.workOrderId, deliveryDeadline: addDays(TODAY, 10)
      }),
      (err) => err.code === 'WORKSHOP_OVERDUE_APPROVAL_REQUIRED' && err.status === 409
    );
    const adminDeadlineOp = randomUUID();
    const rescheduled = await run(w.db, setWorkshopOrderDeadline, admin(orderC.workOrderId, adminDeadlineOp), {
      workOrderId: orderC.workOrderId, deliveryDeadline: addDays(TODAY, 10)
    });
    assert.equal(rescheduled.deliveryDeadline, addDays(TODAY, 10));
    assert.equal(rescheduled.overdueApproval, true);
    const auditRow = (await w.db.query(
      "SELECT before_data, after_data FROM audit_log WHERE operation_id=$1 AND action='workshop.order.deadline-set'",
      [adminDeadlineOp]
    )).rows[0];
    assert.equal(auditRow.before_data.deliveryDeadline, deadlineC);
    assert.equal(auditRow.after_data.deliveryDeadline, addDays(TODAY, 10));

    // Overdue alert clears once the deadline is moved forward with admin approval.
    const summaryAfter = await getCommandCenterSummary(w.db, adminPrincipal, { deviceScope: 'desktop-main' });
    assert.equal(summaryAfter.sources.workshop.data.lateOrders.length, 0);
    assert.equal(summaryAfter.attention.find((item) => item.id === 'late-workshop-orders'), undefined);

    // Deadline validation rejects impossible dates and closed-order changes.
    await assert.rejects(
      run(w.db, setWorkshopOrderDeadline, ops(orderA.workOrderId), {
        workOrderId: orderA.workOrderId, deliveryDeadline: '2026-02-31'
      }),
      (err) => err.code === 'WORKSHOP_DEADLINE_INVALID'
    );

    // Idempotent replay of the same operation id returns duplicate without double audit.
    const replay = await run(w.db, setWorkshopOrderUrgency, ops(orderB.workOrderId, urgencyOpId), {
      workOrderId: orderB.workOrderId, isUrgent: true
    });
    assert.equal(replay.duplicate, true);
    const auditCount = (await w.db.query(
      "SELECT COUNT(*)::int AS c FROM audit_log WHERE operation_id=$1",
      [urgencyOpId]
    )).rows[0].c;
    assert.equal(auditCount, 1);
  } finally {
    await w.db.close();
  }
});

test('V5.4 D087/D088: customer-caused hold records reason/duration, proposes a new deadline, and only admin approval applies it', async () => {
  const w = await seedWorld();
  try {
    const converted = await createConvertedOrder(w, 'Q-HOLD-1');
    const orderId = converted.workOrderId;
    const ops = (operationId = randomUUID()) => anyActor(w, {
      entityType: 'workshop_order', entityId: orderId, role: 'operations', operationId
    });
    const admin = (operationId = randomUUID()) => anyActor(w, {
      entityType: 'workshop_order', entityId: orderId, role: 'admin', operationId
    });

    // Hold without a deadline is rejected.
    await assert.rejects(
      run(w.db, requestWorkshopOrderHold, ops(), { workOrderId: orderId, reason: 'Customer site not ready', holdDays: 3 }),
      (err) => err.code === 'WORKSHOP_DEADLINE_REQUIRED'
    );
    const originalDeadline = addDays(TODAY, 5);
    await run(w.db, setWorkshopOrderDeadline, ops(), { workOrderId: orderId, deliveryDeadline: originalDeadline });

    // D087: request records reason + duration + impact and pauses order while awaiting admin decision.
    const holdOpId = randomUUID();
    const hold = await run(w.db, requestWorkshopOrderHold, ops(holdOpId), {
      workOrderId: orderId, reason: 'Customer site not ready', holdDays: 3
    });
    assert.equal(hold.status, 'applied');
    assert.equal(hold.originalDeadline, originalDeadline);
    assert.equal(hold.proposedDeadline, addDays(originalDeadline, 3));
    assert.equal(hold.requiresAdminApproval, true);
    assert.equal(hold.autoApplied, false);
    const orderRow = (await w.db.query(
      'SELECT delivery_deadline::text AS deadline, on_hold FROM workshop_orders WHERE id=$1',
      [orderId]
    )).rows[0];
    assert.equal(orderRow.deadline, originalDeadline, 'hold must not auto-apply proposed deadline');
    assert.equal(orderRow.on_hold, true);
    const holdRow = (await w.db.query(
      'SELECT status, hold_days, reason, requested_by FROM workshop_order_holds WHERE id=$1',
      [hold.holdId]
    )).rows[0];
    assert.equal(holdRow.status, 'pending_admin_approval');
    assert.equal(holdRow.hold_days, 3);
    assert.equal(holdRow.reason, 'Customer site not ready');
    assert.equal(holdRow.requested_by, w.userId);

    // Replaying same operation returns duplicate; a second pending hold is refused.
    const replay = await run(w.db, requestWorkshopOrderHold, ops(holdOpId), {
      workOrderId: orderId, reason: 'Customer site not ready', holdDays: 3
    });
    assert.equal(replay.duplicate, true);
    await assert.rejects(
      run(w.db, requestWorkshopOrderHold, ops(), {
        workOrderId: orderId, reason: 'Another hold', holdDays: 1
      }),
      (err) => err.code === 'WORKSHOP_HOLD_PENDING'
    );
    await assert.rejects(
      run(w.db, setWorkshopOrderDeadline, ops(), {
        workOrderId: orderId, deliveryDeadline: addDays(TODAY, 20)
      }),
      (err) => err.code === 'WORKSHOP_HOLD_PENDING'
    );

    // D088: operations cannot approve its own hold proposal; only admin can decide.
    await assert.rejects(
      run(w.db, decideWorkshopOrderHold, ops(), { holdId: hold.holdId, decision: 'approve' }),
      (err) => err.code === 'WORKSHOP_FORBIDDEN'
    );
    const decideOpId = randomUUID();
    const approved = await run(w.db, decideWorkshopOrderHold, admin(decideOpId), {
      holdId: hold.holdId, decision: 'approve', note: 'Approved customer delay'
    });
    assert.equal(approved.holdStatus, 'approved');
    assert.equal(approved.deliveryDeadline, addDays(originalDeadline, 3));
    assert.equal(approved.onHold, false);
    const afterApprove = (await w.db.query(
      'SELECT delivery_deadline::text AS deadline, on_hold FROM workshop_orders WHERE id=$1',
      [orderId]
    )).rows[0];
    assert.equal(afterApprove.deadline, addDays(originalDeadline, 3));
    assert.equal(afterApprove.on_hold, false);
    const decidedHold = (await w.db.query(
      'SELECT status, decided_by, decided_at, decision_note FROM workshop_order_holds WHERE id=$1',
      [hold.holdId]
    )).rows[0];
    assert.equal(decidedHold.status, 'approved');
    assert.equal(decidedHold.decided_by, w.userId);
    assert.ok(decidedHold.decided_at);
    assert.equal(decidedHold.decision_note, 'Approved customer delay');
    const decideAudit = (await w.db.query(
      "SELECT before_data, after_data FROM audit_log WHERE operation_id=$1 AND action='workshop.order.hold-decided'",
      [decideOpId]
    )).rows[0];
    assert.equal(decideAudit.before_data.deliveryDeadline, originalDeadline);
    assert.equal(decideAudit.after_data.deliveryDeadline, addDays(originalDeadline, 3));

    // Second decision on same hold is rejected; rejection path keeps the approved deadline.
    await assert.rejects(
      run(w.db, decideWorkshopOrderHold, admin(), { holdId: hold.holdId, decision: 'approve' }),
      (err) => err.code === 'WORKSHOP_HOLD_ALREADY_DECIDED'
    );
    const secondHold = await run(w.db, requestWorkshopOrderHold, admin(), {
      workOrderId: orderId, reason: 'Second delay requested', holdDays: 2
    });
    const rejected = await run(w.db, decideWorkshopOrderHold, admin(), {
      holdId: secondHold.holdId, decision: 'reject', note: 'Delay not justified'
    });
    assert.equal(rejected.holdStatus, 'rejected');
    assert.equal(rejected.deliveryDeadline, addDays(originalDeadline, 3));
    const afterReject = (await w.db.query(
      'SELECT delivery_deadline::text AS deadline, on_hold FROM workshop_orders WHERE id=$1',
      [orderId]
    )).rows[0];
    assert.equal(afterReject.deadline, addDays(originalDeadline, 3));
    assert.equal(afterReject.on_hold, false);

    // Invalid hold inputs.
    await assert.rejects(
      run(w.db, requestWorkshopOrderHold, ops(), { workOrderId: orderId, reason: 'x', holdDays: 2 }),
      (err) => err.code === 'HOLD_REASON_REQUIRED'
    );
    await assert.rejects(
      run(w.db, requestWorkshopOrderHold, ops(), { workOrderId: orderId, reason: 'Valid reason', holdDays: 0 }),
      (err) => err.code === 'WORKSHOP_HOLD_INVALID'
    );
    await assert.rejects(
      run(w.db, decideWorkshopOrderHold, admin(), { holdId: hold.holdId, decision: 'maybe' }),
      (err) => err.code === 'WORKSHOP_HOLD_INVALID'
    );
  } finally {
    await w.db.close();
  }
});
