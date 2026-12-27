import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import {
  createDefectReviewCase,
  createRefundObligation,
  getQuotationAutosave,
  importAttendanceBatch,
  persistInventoryRevaluation,
  recordMaterialShortage,
  saveQuotationAutosave,
  saveUserTablePreference
} from '../../src/finance/v5-persistence-service.mjs';
import { listOverdueSalesInvoices } from '../../src/finance/sales-invoice-service.mjs';

const systemRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

test('V5 Migration 004 end-to-end DB persistence: revaluation, shortages, D102, attendance, defects, prefs, autosave & D018 aging', async () => {
  const { pg, adapter, meta } = await createSyntheticDemoDatabase();
  try {
    // Apply Migrations 004 & 005 twice to prove idempotency
    const migSql = await readFile(resolve(systemRoot, 'db/migrations/004-v5-persistence-tables.sql'), 'utf8');
    await pg.exec(migSql);
    await pg.exec(migSql);
    const mig5Sql = await readFile(resolve(systemRoot, 'db/migrations/005-v53-completion-tables.sql'), 'utf8');
    await pg.exec(mig5Sql);
    await pg.exec(mig5Sql);

    const admin = { userId: meta.adminUserId, role: 'admin', permissionCodes: ['finance.manage', 'users.manage'], operationId: randomUUID() };
    const ops = { userId: meta.workerUserId, role: 'operations', permissionCodes: ['workshop.production'] };

    // 1. D004/005/021 persistent revaluation history
    const matId = randomUUID();
    await pg.query("INSERT INTO materials (id, code, name, unit, status, created_at, updated_at) VALUES ($1,'M-V5','أكريليك 5مم','sheet','active',NOW(),NOW())", [matId]);
    const reval = await adapter.transaction((tx) => persistInventoryRevaluation(tx, admin, {
      materialId: matId,
      newLastPurchasePricePiasters: 140_000,
      issuedAllocations: [{ orderId: 'wo-hist', costPiasters: 50_000 }],
      remainingOffcuts: [{ offcutId: randomUUID(), originalCostPiasters: 50_000, currentValuePiasters: 50_000, fractionNumerator: 1, fractionDenominator: 2 }]
    }));
    assert.equal(reval.totalRevaluationDeltaPiasters, '20000');
    const histRows = await pg.query('SELECT original_cost_piasters::text AS orig, revalued_value_piasters::text AS rev, delta_piasters::text AS d FROM inventory_revaluation_history WHERE material_id=$1', [matId]);
    assert.deepEqual(histRows.rows[0], { orig: '50000', rev: '70000', d: '20000' });

    // 2. D046/090 shortage: unknown stays NULL; supervisor does NOT see estimated cost
    const woId = (await pg.query('SELECT id FROM workshop_orders LIMIT 1')).rows[0].id;
    const shUnknown = await adapter.transaction((tx) => recordMaterialShortage(tx, admin, {
      workshopOrderId: woId, materialId: matId, shortageQuantity: '1.5000', latestKnownUnitCostPiasters: null
    }));
    assert.equal(shUnknown.costStatus, 'unknown');
    assert.equal(shUnknown.estimatedCostPiasters, null);
    const shOps = await adapter.transaction((tx) => recordMaterialShortage(tx, ops, {
      workshopOrderId: woId, materialId: matId, shortageQuantity: '1.0000', latestKnownUnitCostPiasters: 140_000
    }));
    assert.equal('estimatedCostPiasters' in shOps, false);

    // 3. D102 persistent refund obligation
    const invId = (await pg.query('SELECT id FROM invoices LIMIT 1')).rows[0].id;
    const oblig = await adapter.transaction((tx) => createRefundObligation(tx, admin, {
      invoiceId: invId, workshopOrderId: woId, amountPiasters: 700_000, reason: 'إلغاء قبل البدء — خزنة غير كافية'
    }));
    assert.equal(oblig.status, 'pending');
    assert.equal(oblig.paidPiasters, '0');
    await assert.rejects(() => adapter.transaction((tx) => createRefundObligation(tx, ops, {
      invoiceId: invId, amountPiasters: 100, reason: 'unauthorized'
    })), (e) => e.status === 403);

    // 4. D030/036/044 attendance import persistence & conflict preservation
    const empId = (await pg.query('SELECT id FROM employees LIMIT 1')).rows[0].id;
    const batch1 = await adapter.transaction((tx) => importAttendanceBatch(tx, admin, {
      employeeId: empId, monthlySalaryPiasters: 900_000,
      rows: [
        { employeeId: empId, workDate: '2026-12-01', checkIn: '09:00', checkOut: '17:00' },
        { employeeId: empId, workDate: '2026-12-02', checkIn: '09:00', checkOut: null } // missing checkout -> needs_review
      ]
    }));
    assert.deepEqual(batch1, { insertedCount: 2, duplicatesSkippedCount: 0, conflictsCount: 0 });
    const batch2 = await adapter.transaction((tx) => importAttendanceBatch(tx, admin, {
      employeeId: empId, monthlySalaryPiasters: 900_000,
      rows: [
        { employeeId: empId, workDate: '2026-12-01', checkIn: '09:00', checkOut: '17:00' }, // duplicate
        { employeeId: empId, workDate: '2026-12-01', checkIn: '09:45', checkOut: '17:00' }  // conflict!
      ]
    }));
    // duplicate in file skipped (only first entry for date is evaluated against existing)
    assert.equal(batch2.duplicatesSkippedCount, 2);
    const batch3 = await adapter.transaction((tx) => importAttendanceBatch(tx, admin, {
      employeeId: empId, monthlySalaryPiasters: 900_000,
      rows: [{ employeeId: empId, workDate: '2026-12-01', checkIn: '09:45', checkOut: '17:00' }]
    }));
    assert.equal(batch3.conflictsCount, 1);
    const kept = await pg.query("SELECT check_in FROM attendance_records WHERE employee_id=$1 AND work_date='2026-12-01'", [empId]);
    assert.equal(kept.rows[0].check_in, '09:00');
    const missing = await pg.query("SELECT day_status, proposed_absence_piasters::int AS abs_p FROM attendance_records WHERE employee_id=$1 AND work_date='2026-12-02'", [empId]);
    assert.deepEqual(missing.rows[0], { day_status: 'needs_review', abs_p: 0 });

    // 5. D017/028/097 defect case linked to workshop order
    const def = await adapter.transaction((tx) => createDefectReviewCase(tx, ops, {
      workshopOrderId: woId, caseKind: 'post_delivery_complaint', productLabel: 'لافتة أكريليك',
      affectedQuantity: '2.0000', reason: 'خدش سطحي', companyCostPiasters: 99999
    }));
    assert.equal(def.status, 'open');
    const defCost = (await pg.query('SELECT company_cost_piasters::text AS c FROM workshop_defect_cases WHERE id=$1', [def.id])).rows[0].c;
    assert.equal(defCost, '0'); // ops cannot set financial cost!

    // 6. D122 & D061 per-user isolation
    await saveUserTablePreference(pg, ops, 'workshop_orders', ['displayNumber', 'status']);
    await saveQuotationAutosave(pg, admin, 'draft-1', { customer: 'CIB', note: 'secret' });
    assert.equal((await getQuotationAutosave(pg, admin, 'draft-1')).payload.note, 'secret');
    await assert.rejects(() => getQuotationAutosave(pg, ops, 'draft-1'), (e) => e.status === 403);

    // 7. D018: Undelivered workshop order with past due_date MUST NOT appear overdue;
    //    Delivered order 8 days ago MUST appear overdue in bucket 7!
    const clientId = (await pg.query('SELECT id FROM clients LIMIT 1')).rows[0].id;
    const invUndeliv = randomUUID();
    const invDeliv = randomUUID();
    const woDeliv = (await pg.query('SELECT id FROM workshop_orders LIMIT 1 OFFSET 1')).rows[0].id;
    await pg.query(`INSERT INTO invoices (id, document_number, kind, client_id, status, currency, subtotal_piasters, discount_piasters, tax_piasters, total_piasters, due_date, created_at, created_by)
      VALUES ($1,'INV-D018-U','sales',$3,'issued','EGP',50000,0,0,50000,'2020-01-01',NOW(),$4),
             ($2,'INV-D018-D','sales',$3,'issued','EGP',75000,0,0,75000,'2030-01-01',NOW(),$4)`, [invUndeliv, invDeliv, clientId, meta.adminUserId]);
    await pg.query(`INSERT INTO invoice_versions (id, invoice_id, version, snapshot, changed_by, changed_at, reason)
      VALUES ($1,$2,1,$4::jsonb,$5,NOW(),'init'), ($3,$6,1,$7::jsonb,$5,NOW(),'init')`,
      [randomUUID(), invUndeliv, randomUUID(), JSON.stringify({ linkage: { source: 'quotation_approval', workOrderId: woId } }), meta.adminUserId,
       invDeliv, JSON.stringify({ linkage: { source: 'quotation_approval', workOrderId: woDeliv } })]);
    await pg.query(`INSERT INTO deliveries (id, workshop_order_id, delivered_by, delivered_at, delivered_quantity, operation_id)
      VALUES ($1,$2,$3,NOW() - INTERVAL '9 days',5,$4)`, [randomUUID(), woDeliv, meta.adminUserId, randomUUID()]);

    const overdue = await listOverdueSalesInvoices(pg, admin, { limit: 50, thresholds: [7, 14, 30] });
    assert.equal(overdue.invoices.some((i) => i.id === invUndeliv), false, 'Undelivered workshop order MUST NOT be overdue');
    const foundDeliv = overdue.invoices.find((i) => i.id === invDeliv);
    assert.ok(foundDeliv, 'Delivered workshop order 9 days ago MUST be overdue');
    assert.equal(foundDeliv.alertBucket, 7);
  } finally {
    await adapter.end();
  }
});
