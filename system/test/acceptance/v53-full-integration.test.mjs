import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import { generateOverdueSalesReminders } from '../../src/finance/sales-invoice-service.mjs';
import { computeWorkshopTargetKpi, cairoBusinessMonth } from '../../src/dashboard/workshop-target-kpi.mjs';
import { executeGlobalSearch } from '../../src/dashboard/global-search-service.mjs';
import { getV3OperationRegistry } from '../../src/sync/v3-operation-dispatcher.mjs';
import {
  createDefectReviewCase,
  createRefundObligation,
  decideDefectReviewCase,
  importAttendanceBatch,
  resolveAttendanceConflict,
  settleRefundObligation
} from '../../src/finance/v5-persistence-service.mjs';

const systemRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

test('V5.3 D018 reminders ignore undelivered workshop orders and honor configurable thresholds idempotently', async () => {
  const { pg, adapter, meta } = await createSyntheticDemoDatabase();
  try {
    const admin = { userId: meta.adminUserId, deviceId: meta.adminDeviceId, appCode: 'web', role: 'admin', requiredPermission: 'finance.manage', permissionCodes: ['finance.manage'], operationId: randomUUID() };
    const clientId = (await pg.query('SELECT id FROM clients LIMIT 1')).rows[0].id;
    const woUndeliv = (await pg.query('SELECT id FROM workshop_orders LIMIT 1')).rows[0].id;
    const woDeliv = (await pg.query('SELECT id FROM workshop_orders LIMIT 1 OFFSET 1')).rows[0].id;
    const invU = randomUUID();
    const invD = randomUUID();
    await pg.query(`INSERT INTO invoices (id, document_number, kind, client_id, status, currency, subtotal_piasters, discount_piasters, tax_piasters, total_piasters, due_date, created_at, created_by)
      VALUES ($1,'INV-REM-U','sales',$3,'issued','EGP',50000,0,0,50000,'2020-01-01',NOW(),$4),
             ($2,'INV-REM-D','sales',$3,'issued','EGP',75000,0,0,75000,'2030-01-01',NOW(),$4)`, [invU, invD, clientId, meta.adminUserId]);
    await pg.query(`INSERT INTO invoice_versions (id, invoice_id, version, snapshot, changed_by, changed_at, reason)
      VALUES ($1,$2,1,$4::jsonb,$5,NOW(),'init'), ($3,$6,1,$7::jsonb,$5,NOW(),'init')`,
      [randomUUID(), invU, randomUUID(), JSON.stringify({ linkage: { source: 'quotation_approval', workOrderId: woUndeliv } }), meta.adminUserId,
       invD, JSON.stringify({ linkage: { source: 'quotation_approval', workOrderId: woDeliv } })]);
    await pg.query(`INSERT INTO deliveries (id, workshop_order_id, delivered_by, delivered_at, delivered_quantity, operation_id)
      VALUES ($1,$2,$3,NOW() - INTERVAL '9 days',5,$4)`, [randomUUID(), woDeliv, meta.adminUserId, randomUUID()]);

    // Run with default [7,14,30]
    const first = await adapter.transaction((tx) => generateOverdueSalesReminders(tx, admin, { thresholds: [7, 14, 30] }));
    assert.ok(first.invoiceIds.includes(invD));
    assert.equal(first.invoiceIds.includes(invU), false);
    const rule = (await pg.query("SELECT due_rule FROM reminders WHERE invoice_id=$1", [invD])).rows[0]?.due_rule;
    assert.equal(rule, 'overdue_delivery_7d');

    // Second identical run creates ZERO duplicates
    const second = await adapter.transaction((tx) => generateOverdueSalesReminders(tx, { ...admin, operationId: randomUUID() }, { thresholds: [7, 14, 30] }));
    assert.equal(second.invoiceIds.includes(invD), false);

    // Custom threshold [3,10] maps 9 days ago to 3d rule cleanly
    const custom = await adapter.transaction((tx) => generateOverdueSalesReminders(tx, { ...admin, operationId: randomUUID() }, { thresholds: [3, 10] }));
    assert.ok(custom.invoiceIds.includes(invD));
    assert.equal(custom.invoiceIds.includes(invU), false);
  } finally {
    await adapter.end();
  }
});

test('V5.3 D052 adjacent Cairo business month boundary (UTC 23:00 Nov 30 == Dec 01 Cairo)', () => {
  assert.equal(cairoBusinessMonth('2026-11-30T21:00:00Z'), '2026-11');
  assert.equal(cairoBusinessMonth('2026-11-30T23:00:00Z'), '2026-12');

  const docs = [
    { activity: 'workshop', kind: 'invoice', issuedAt: '2026-11-30T20:00:00Z', netProductsPiasters: 100_000, shippingPiasters: 2_000, taxPiasters: 14_000 },
    { activity: 'workshop', kind: 'invoice', issuedAt: '2026-11-30T23:00:00Z', netProductsPiasters: 200_000, shippingPiasters: 3_000, taxPiasters: 28_000 },
    { activity: 'maintenance', kind: 'invoice', issuedAt: '2026-12-05T10:00:00Z', netProductsPiasters: 999_000, shippingPiasters: 0, taxPiasters: 0 }
  ];
  const nov = computeWorkshopTargetKpi({ documents: docs, month: '2026-11' });
  const dec = computeWorkshopTargetKpi({ documents: docs, month: '2026-12' });
  assert.equal(nov.netWorkshopSalesPiasters, '100000');
  assert.equal(dec.netWorkshopSalesPiasters, '200000');
  assert.equal(dec.maintenanceRevenueExcludedPiasters, '999000');
  assert.equal(dec.otherMonthsExcluded, 1);
  assert.equal(computeWorkshopTargetKpi({ documents: [
    { activity: 'direct', kind: 'invoice', netProductsPiasters: 90000 },
    { activity: 'workshop', kind: 'invoice', netProductsPiasters: 10000 }
  ] }).netWorkshopSalesPiasters, '10000');
});

test('V5.3 dispatcher registry wiring, D102 refund settlement, D044 conflict resolve, D017 defect decision & D123 global search', async () => {
  // Every v5-persistence command registered in dispatcher!
  const registry = getV3OperationRegistry();
  for (const cmd of [
    'inventory.revaluation.record',
    'workshop.shortage.record',
    'finance.refund-obligation.create',
    'finance.refund-obligation.settle',
    'payroll.attendance.import',
    'payroll.attendance.conflict.resolve',
    'workshop.defect-case.create',
    'workshop.defect-case.decide',
    'ui.table-pref.save',
    'quotation.draft.autosave'
  ]) {
    assert.equal(typeof registry[cmd]?.handle, 'function', `Missing dispatcher command ${cmd}`);
  }

  const { pg, adapter, meta } = await createSyntheticDemoDatabase();
  try {
    await pg.exec(await readFile(resolve(systemRoot, 'db/migrations/004-v5-persistence-tables.sql'), 'utf8'));
    const admin = { userId: meta.adminUserId, role: 'admin', operationId: randomUUID() };
    const ops = { userId: meta.workerUserId, role: 'operations' };
    const rep = { userId: randomUUID(), role: 'rep' };
    const invId = (await pg.query('SELECT id FROM invoices LIMIT 1')).rows[0].id;
    const woId = (await pg.query('SELECT id FROM workshop_orders LIMIT 1')).rows[0].id;
    const empId = (await pg.query('SELECT id FROM employees LIMIT 1')).rows[0].id;

    // D102 settle refund obligation: fail when insufficient, succeed when funded, forbid double settle
    const oblig = await adapter.transaction((tx) => createRefundObligation(tx, admin, {
      invoiceId: invId, workshopOrderId: woId, amountPiasters: 5_000_000, reason: 'اختبار D102'
    }));
    await assert.rejects(() => adapter.transaction((tx) => settleRefundObligation(tx, { ...admin, operationId: randomUUID() }, {
      obligationId: oblig.id, amountPiasters: 5_000_000
    })), (e) => e.code === 'TREASURY_INSUFFICIENT');
    await pg.query(`INSERT INTO treasury_entries (id, direction, kind, amount_piasters, source_type, source_id, operation_id, occurred_at, posted_by, status)
      VALUES ($1,'in','receipt',6000000,'synthetic',$2,$3,NOW(),$4,'posted')`, [randomUUID(), randomUUID(), randomUUID(), meta.adminUserId]);
    const settled = await adapter.transaction((tx) => settleRefundObligation(tx, { ...admin, operationId: randomUUID() }, {
      obligationId: oblig.id, amountPiasters: 5_000_000
    }));
    assert.equal(settled.obligationStatus, 'settled');
    await assert.rejects(() => adapter.transaction((tx) => settleRefundObligation(tx, { ...admin, operationId: randomUUID() }, {
      obligationId: oblig.id, amountPiasters: 100
    })), (e) => e.code === 'REFUND_OBLIGATION_UNAVAILABLE');

    // D044 conflict resolve updates record explicitly
    await adapter.transaction((tx) => importAttendanceBatch(tx, admin, {
      employeeId: empId, monthlySalaryPiasters: 900_000,
      rows: [{ employeeId: empId, workDate: '2026-12-10', checkIn: '09:00', checkOut: '17:00' }]
    }));
    await adapter.transaction((tx) => importAttendanceBatch(tx, admin, {
      employeeId: empId, monthlySalaryPiasters: 900_000,
      rows: [{ employeeId: empId, workDate: '2026-12-10', checkIn: '09:30', checkOut: '17:00' }]
    }));
    const conflictId = (await pg.query("SELECT id FROM attendance_import_conflicts WHERE status='pending_review' LIMIT 1")).rows[0].id;
    await adapter.transaction((tx) => resolveAttendanceConflict(tx, admin, { conflictId, resolution: 'accepted_imported' }));
    const updatedIn = (await pg.query("SELECT check_in FROM attendance_records WHERE employee_id=$1 AND work_date='2026-12-10'", [empId])).rows[0].check_in;
    assert.equal(updatedIn, '09:30');

    // D017/028 defect decision admin-only
    const workerEmployee = (await pg.query('SELECT employee_id FROM users WHERE id=$1',[meta.workerUserId])).rows[0].employee_id;
    await pg.query('UPDATE workshop_orders SET responsible_employee_id=$2 WHERE id=$1',[woId,workerEmployee]);
    const qv = (await pg.query('SELECT approved_quote_version_id FROM workshop_orders WHERE id=$1',[woId])).rows[0].approved_quote_version_id;
    await pg.query("INSERT INTO quote_items(id,quote_version_id,description,quantity,selling_price_piasters,display_position) VALUES($1,$2,'لافتة',2,10000,0)",[randomUUID(),qv]);
    const dCase = await adapter.transaction((tx) => createDefectReviewCase(tx, { ...ops, employeeId:workerEmployee }, {
      workshopOrderId: woId, caseKind:'manufacturing_defect', productLabel: 'لافتة', affectedQuantity: 2, reason: 'عيب دهان'
    }));
    await assert.rejects(() => adapter.transaction((tx) => decideDefectReviewCase(tx, ops, { caseId: dCase.id, decision: 'repair', companyCostPiasters: 5000 })), (e) => e.status === 403);
    const decided = await adapter.transaction((tx) => decideDefectReviewCase(tx, admin, { caseId: dCase.id, decision: 'repair', companyCostPiasters: 15_000 }));
    assert.equal(decided.decision, 'repair');
    assert.equal(decided.companyCostPiasters, '15000');

    // D123 permission-aware global search
    const adminSearch = await executeGlobalSearch(pg, admin, 'SYN');
    assert.ok(adminSearch.results.some((r) => r.entityType === 'invoice'));
    assert.ok(adminSearch.results.some((r) => r.entityType === 'client'));
    const opsSearch = await executeGlobalSearch(pg, ops, 'SYN');
    assert.ok(opsSearch.results.every((r) => r.entityType === 'workshop_order'));
    const repSearch = await executeGlobalSearch(pg, rep, 'SYN');
    assert.ok(repSearch.results.every((r) => r.entityType === 'machine'));
  } finally {
    await adapter.end();
  }
});
