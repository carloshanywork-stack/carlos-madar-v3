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
import { createV3OperationDispatcher } from '../../src/sync/v3-operation-dispatcher.mjs';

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

    const admin = { userId: meta.adminUserId, role: 'admin', requiredPermission: 'finance.manage', permissionCodes: ['finance.manage', 'users.manage'], operationId: randomUUID() };
    const employeeId = (await pg.query('SELECT employee_id FROM users WHERE id=$1', [meta.workerUserId])).rows[0].employee_id;
    const ops = { userId: meta.workerUserId, employeeId, role: 'operations', permissionCodes: ['workshop.production'] };

    // 1. D004/005/021 persistent revaluation history
    const matId = randomUUID();
    await pg.query("INSERT INTO materials (id, code, name, unit, width, length, status, created_at, updated_at) VALUES ($1,'M-V5','أكريليك 5مم','sheet',1000,1000,'active',NOW(),NOW())", [matId]);
    const offcutId = randomUUID();
    await pg.query(`INSERT INTO offcuts (id,material_id,origin_type,origin_id,width,length,remaining_area,book_value_piasters,quality,status,created_at,operation_id)
      VALUES ($1,$2,'manual_import',$3,500,1000,500000,50000,'usable','available',NOW(),$4)`, [offcutId,matId,randomUUID(),randomUUID()]);
    const priceId = randomUUID();
    await pg.query(`INSERT INTO material_prices (id,material_id,price_kind,price_piasters,unit,effective_from,approved_by,operation_id)
      VALUES ($1,$2,'actual',140000,'sheet',NOW(),$3,$4)`, [priceId,matId,meta.adminUserId,randomUUID()]);
    const reval = await adapter.transaction((tx) => persistInventoryRevaluation(tx, admin, {
      materialId: matId,
      newLastPurchasePricePiasters: 140_000,
      issuedAllocations: [{ orderId: 'wo-hist', costPiasters: 50_000 }],
      remainingOffcuts: [{ offcutId: randomUUID(), originalCostPiasters: 50_000, currentValuePiasters: 50_000, fractionNumerator: 1, fractionDenominator: 2 }]
    }));
    assert.equal(reval.totalRevaluationDeltaPiasters, '20000');
    const histRows = await pg.query('SELECT original_cost_piasters::text AS orig, revalued_value_piasters::text AS rev, delta_piasters::text AS d FROM inventory_revaluation_history WHERE material_id=$1', [matId]);
    assert.deepEqual(histRows.rows[0], { orig: '50000', rev: '70000', d: '20000' });
    assert.equal((await pg.query('SELECT book_value_piasters::text AS value FROM offcuts WHERE id=$1', [offcutId])).rows[0].value, '70000');
    assert.equal(reval.revaluedOffcuts[0].offcutId, offcutId);
    assert.equal((await pg.query('SELECT COUNT(*)::int AS n FROM inventory_revaluation_history WHERE offcut_id<>$1 AND material_id=$2', [offcutId, matId])).rows[0].n, 0);
    await assert.rejects(adapter.transaction(tx => persistInventoryRevaluation(tx, ops, {
      materialId: matId, newLastPurchasePricePiasters: 140000
    })), e => e.code === 'FORBIDDEN');
    await assert.rejects(adapter.transaction(tx => persistInventoryRevaluation(tx, { ...admin, operationId: randomUUID() }, {
      materialId: matId, newLastPurchasePricePiasters: 999999
    })), e => e.code === 'INVENTORY_LAST_PURCHASE_PRICE_REQUIRED');
    await pg.query('UPDATE material_prices SET price_piasters=120000 WHERE id=$1', [priceId]);
    const sessionId = randomUUID();
    await pg.query(`INSERT INTO sessions (id,user_id,device_id,token_hash,issued_at,expires_at)
      VALUES ($1,$2,$3,$4,NOW(),NOW()+INTERVAL '1 hour')`, [sessionId,meta.adminUserId,meta.adminDeviceId,'a'.repeat(64)]);
    const principal = { userId: meta.adminUserId, deviceId: meta.adminDeviceId, sessionId, appCode: 'web', role: 'admin', permissionCodes: ['finance.manage'] };
    const operation = { command: 'inventory.revaluation.record', envelope: { operationId: randomUUID(), entityId: matId,
      entityType: 'material', schemaVersion: 1, baseVersion: null, occurredAt: new Date().toISOString() },
      payload: { materialId: matId, newLastPurchasePricePiasters: 120000 } };
    const dispatch = createV3OperationDispatcher(adapter);
    const again = (await dispatch(principal, [operation])).results[0].response;
    assert.equal(again?.status, 'applied', JSON.stringify(again));
    assert.equal(again.details.totalRevaluationDeltaPiasters, '-10000');
    assert.equal((await dispatch(principal, [operation])).results[0].response.status, 'applied');
    assert.equal((await pg.query('SELECT COUNT(*)::int AS n FROM inventory_revaluation_history WHERE operation_id=$1', [operation.envelope.operationId])).rows[0].n, 1);
    assert.equal((await pg.query('SELECT original_cost_piasters::text AS value FROM inventory_revaluation_history WHERE operation_id=$1', [operation.envelope.operationId])).rows[0].value, '50000');
    const asset=randomUUID(),gain=randomUUID(),loss=randomUUID();
    await pg.query(`INSERT INTO accounts (id,code,name,account_type,active,created_at) VALUES
      ($1,'OFF-A','Synthetic offcuts','asset',TRUE,NOW()),($2,'OFF-G','Synthetic gain','revenue',TRUE,NOW()),($3,'OFF-L','Synthetic loss','expense',TRUE,NOW())`,[asset,gain,loss]);
    for (const [key,account] of [['inventory_offcuts',asset],['inventory_revaluation_gain',gain],['inventory_revaluation_loss',loss]])
      await pg.query('INSERT INTO account_mappings (id,mapping_key,account_id,approved,updated_at) VALUES ($1,$2,$3,TRUE,NOW())',[randomUUID(),key,account]);
    const history=(await pg.query('SELECT id FROM inventory_revaluation_history WHERE offcut_id=$1',[offcutId])).rows;
    for (const item of history) {
      const post={command:'inventory.offcut-valuation.post',envelope:{...operation.envelope,operationId:randomUUID(),entityId:item.id},payload:{}};
      for (let i=0;i<2;i++) assert.equal((await dispatch(principal,[post])).results[0].response?.status,'applied');
    }
    assert.equal((await pg.query("SELECT COUNT(*)::int AS n FROM journal_entries WHERE source_type='offcut_valuation'")).rows[0].n,2);

    // 2. D046/090 shortage: unknown stays NULL; supervisor does NOT see estimated cost
    const woId = (await pg.query('SELECT id FROM workshop_orders LIMIT 1')).rows[0].id;
    const qv=(await pg.query('SELECT approved_quote_version_id AS id FROM workshop_orders WHERE id=$1',[woId])).rows[0].id;
    const qi=randomUUID();
    await pg.query("INSERT INTO quote_items (id,quote_version_id,description,quantity,selling_price_piasters,display_position) VALUES ($1,$2,'Synthetic material',1,100,0)",[qi,qv]);
    await pg.query("INSERT INTO item_components (id,quote_item_id,material_id,dimensions,quantity,unit,display_position) VALUES ($1,$2,$3,'{}',1,'sheet',0)",[randomUUID(),qi,matId]);
    await pg.query('DELETE FROM material_prices WHERE id=$1',[priceId]);
    const shUnknown = await adapter.transaction((tx) => recordMaterialShortage(tx, admin, {
      workshopOrderId: woId, materialId: matId, shortageQuantity: '1.5000', latestKnownUnitCostPiasters: null
    }));
    assert.equal(shUnknown.costStatus, 'unknown');
    assert.equal(shUnknown.estimatedCostPiasters, null);
    await pg.query("UPDATE material_shortages SET status='resolved',resolution_note='Synthetic resolution',resolved_at=NOW() WHERE id=$1",[shUnknown.id]);
    await pg.query("INSERT INTO material_prices (id,material_id,price_kind,price_piasters,unit,effective_from,approved_by,operation_id) VALUES ($1,$2,'actual',140000,'sheet',NOW(),$3,$4)",[randomUUID(),matId,meta.adminUserId,randomUUID()]);
    const shOps = await adapter.transaction((tx) => recordMaterialShortage(tx, ops, {
      workshopOrderId: woId, materialId: matId, shortageQuantity: '1.0000', latestKnownUnitCostPiasters: 140_000
    }));
    assert.equal('estimatedCostPiasters' in shOps, false);
    assert.equal((await pg.query('SELECT estimated_cost_piasters::text AS n FROM material_shortages WHERE id=$1',[shOps.id])).rows[0].n,'140000');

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
    await pg.query('UPDATE workshop_orders SET responsible_employee_id=$2 WHERE id=$1', [woId, employeeId]);
    const def = await adapter.transaction((tx) => createDefectReviewCase(tx, ops, {
      workshopOrderId: woId, quoteItemId: qi, caseKind: 'manufacturing_defect', productLabel: 'Synthetic material',
      affectedQuantity: '1.0000', reason: 'خدش سطحي', companyCostPiasters: 99999
    }));
    assert.equal(def.status, 'applied');
    assert.equal(def.state, 'open');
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
    const woDeliv = (await pg.query('SELECT id FROM workshop_orders WHERE id<>$1 LIMIT 1', [woId])).rows[0].id;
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
