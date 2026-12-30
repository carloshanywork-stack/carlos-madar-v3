import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { generateOffcutBarcode } from '../../src/finance/offcut-barcode.mjs';
import { approveStockCountAdjustment, createStockCountSession, listStockCounts } from '../../src/finance/stock-count-service.mjs';
import { calculateProfileCutPlan } from '../../src/workshop/profile-cut-planner.mjs';
import { getWorkshopCostComparison } from '../../src/workshop/cost-comparison-service.mjs';
import { listJobTemplates, saveJobTemplate } from '../../src/workshop/job-templates-service.mjs';
import { getMonthlyTargetAchievement, listBusinessTargets, upsertBusinessTarget } from '../../src/finance/business-targets-service.mjs';
import { listWorkshopServiceExpenses, recordWorkshopServiceExpense } from '../../src/finance/workshop-service-expenses-service.mjs';
import { dispatchN8nWebhookEvent, getN8nWebhookStatus, resolveN8nConfig, signWebhookPayload } from '../../src/operations/n8n-webhook-service.mjs';
import { listRepCustodyBalances, listSupportIncidentReports } from '../../src/operations/custody-and-support-service.mjs';
import { getSupervisorMapStatus, getSupervisorMapTile } from '../../src/maintenance/supervisor-radar-service.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql',
  'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql',
  'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];

async function createTestDb() {
  const db = new PGlite();
  for (const name of schemaFiles) {
    await db.exec(await readFile(resolve(root, 'db/design', name), 'utf8'));
  }
  return db;
}

async function seedBase(db) {
  const ids = {
    dept: randomUUID(), emp: randomUUID(), user: randomUUID(), device: randomUUID(),
    client: randomUUID(), warehouse: randomUUID(), material: randomUUID(),
    quote: randomUUID(), qv: randomUUID(), qi: randomUUID(), snapshot: randomUUID(), wo: randomUUID(),
    purchase: randomUUID(), custody: randomUUID(), incident: randomUUID()
  };
  await db.query('INSERT INTO departments (id, code, name, created_at, updated_at) VALUES ($1, $2, $3, NOW(), NOW())', [ids.dept, 'OPS', 'Operations']);
  await db.query("INSERT INTO employees (id, department_id, employee_code, full_name, status, created_at, updated_at) VALUES ($1, $2, 'E-1', 'Admin Emp', 'active', NOW(), NOW())", [ids.emp, ids.dept]);
  await db.query("INSERT INTO users (id, employee_id, login, login_key, password_hash, status, created_at, updated_at) VALUES ($1, $2, 'admin', 'admin', 'hash', 'active', NOW(), NOW())", [ids.user, ids.emp]);
  await db.query("INSERT INTO devices (id, owner_user_id, app_code, platform, installation_id, status, created_at) VALUES ($1, $2, 'web', 'web', 'inst-1', 'approved', NOW())", [ids.device, ids.user]);
  await db.query("INSERT INTO clients (id, client_code, name, status, created_at, updated_at) VALUES ($1, 'C1', 'Test Client', 'active', NOW(), NOW())", [ids.client]);
  await db.query("INSERT INTO warehouses (id, code, name, kind, active) VALUES ($1, 'MAIN', 'Main Warehouse', 'maintenance_stock', TRUE)", [ids.warehouse]);
  await db.query("INSERT INTO materials (id, code, name, unit, status, created_at, updated_at) VALUES ($1, 'ALU-6M', 'Aluminum Bar', 'piece', 'active', NOW(), NOW())", [ids.material]);
  await db.query("INSERT INTO stock_movements (id, material_id, warehouse_id, movement_kind, quantity_delta, amount_piasters, source_type, source_id, operation_id, occurred_at, created_by) VALUES ($1, $2, $3, 'purchase', 10, 100000, 'manual', $4, $5, NOW(), $6)", [randomUUID(), ids.material, ids.warehouse, randomUUID(), randomUUID(), ids.user]);

  await db.query("INSERT INTO quotations (id, client_id, display_number, status, created_by, created_at, version) VALUES ($1, $2, 'QT-1', 'approved', $3, NOW(), 1)", [ids.quote, ids.client, ids.user]);
  await db.query("INSERT INTO quote_versions (id, quotation_id, version, status, created_at, created_by) VALUES ($1, $2, 1, 'approved', NOW(), $3)", [ids.qv, ids.quote, ids.user]);
  await db.query("INSERT INTO quote_items (id, quote_version_id, description, quantity, selling_price_piasters, display_position) VALUES ($1, $2, 'ATM Cabin', 1, 900000, 0)", [ids.qi, ids.qv]);
  await db.query("INSERT INTO cost_snapshots (id, quote_version_id, formula_version, input_snapshot, total_cost_piasters, calculated_at, calculated_by) VALUES ($1, $2, 'madar-v3-pricing-1', '{}'::jsonb, 500000, NOW(), $3)", [ids.snapshot, ids.qv, ids.user]);
  await db.query('UPDATE quote_versions SET selected_cost_snapshot_id = $2 WHERE id = $1', [ids.qv, ids.snapshot]);
  await db.query("INSERT INTO workshop_orders (id, approved_quote_version_id, responsible_employee_id, display_number, status, accepted_scope, approved_at, created_by, version) VALUES ($1, $2, $3, 'WO-1', 'in_progress', '{}'::jsonb, NOW(), $4, 1)", [ids.wo, ids.qv, ids.emp, ids.user]);

  await db.query("INSERT INTO workshop_material_purchases (id, material_id, quantity, unit, total_piasters, unit_cost_piasters, purchased_at, paid_from, status, operation_id, created_by, created_at) VALUES ($1, $2, 5, 'piece', 300000, 60000, NOW(), 'treasury', 'posted', $3, $4, NOW())", [ids.purchase, ids.material, randomUUID(), ids.user]);
  await db.query("INSERT INTO workshop_material_cost_allocations (id, purchase_id, material_id, allocation_kind, workshop_order_id, quantity, amount_piasters, reason, operation_id, allocated_by, allocated_at, status) VALUES ($1, $2, $3, 'consumption', $4, 5, 300000, 'frame', $5, $6, NOW(), 'posted')", [randomUUID(), ids.purchase, ids.material, ids.wo, randomUUID(), ids.user]);
  await db.query("INSERT INTO order_extra_costs (id, workshop_order_id, category, amount_piasters, entered_by, approved_by, occurred_at, operation_id) VALUES ($1, $2, 'transport', 50000, $3, $3, NOW(), $4)", [randomUUID(), ids.wo, ids.user, randomUUID()]);

  await db.query("INSERT INTO custody_accounts (id, employee_id, kind, status, opened_at, operation_id) VALUES ($1, $2, 'cash', 'active', NOW(), $3)", [ids.custody, ids.emp, randomUUID()]);
  await db.query("INSERT INTO custody_movements (id, custody_account_id, direction, amount_piasters, source_type, source_id, operation_id, occurred_at, created_by) VALUES ($1, $2, 'in', 200000, 'manual', $3, $4, NOW(), $5)", [randomUUID(), ids.custody, randomUUID(), randomUUID(), ids.user]);
  await db.query("INSERT INTO custody_movements (id, custody_account_id, direction, amount_piasters, source_type, source_id, operation_id, occurred_at, created_by) VALUES ($1, $2, 'out', 45000, 'manual', $3, $4, NOW(), $5)", [randomUUID(), ids.custody, randomUUID(), randomUUID(), ids.user]);

  await db.query("INSERT INTO incident_reports (id, report_uuid, reporter_user_id, device_id, category, severity, description, status, created_at, updated_at) VALUES ($1, $2, $3, $4, 'sync', 'high', 'Sync delay reported', 'new', NOW(), NOW())", [ids.incident, randomUUID(), ids.user, ids.device]);

  const admin = {
    role: 'admin',
    userId: ids.user,
    deviceId: ids.device,
    permissionCodes: ['finance.manage', 'workshop.production', 'users.manage', 'maintenance.manage']
  };
  return { ids, admin };
}

test('offcut barcode generates deterministic CSP-safe SVG with Western digits', () => {
  const result = generateOffcutBarcode({
    id: 'abc12345-0000-4000-8000-000000000000',
    materialCode: 'ACRYL-3',
    thicknessMm: 3,
    widthMm: 450,
    lengthMm: 900,
    bookValuePiasters: 125050
  });
  assert.match(result.barcode, /^MADAR-OFC-ACRYL3-3MM-450X900-ABC12345$/);
  assert.match(result.checksum, /^[0-9A-F]{6}$/);
  assert.equal(result.bookValueEgp, '1,250.50 ج.م');
  assert.ok(result.svg.startsWith('<svg '));
  assert.ok(!result.svg.includes('<script'));
});

test('1D profile cut planner reuses remnants first and accounts for kerf', () => {
  const plan = calculateProfileCutPlan({
    barLengthMm: 6000,
    kerfMm: 3,
    remnants: [{ id: 'REM-A', lengthMm: 2000 }],
    parts: [
      { label: 'Side', lengthMm: 990, quantity: 2 },
      { label: 'Beam', lengthMm: 2500, quantity: 2 }
    ]
  });
  assert.equal(plan.algorithm, 'madar-1d-bfd-v1');
  assert.equal(plan.summary.remnantsUsed, 1);
  assert.equal(plan.summary.newBarsUsed, 1);
  assert.equal(plan.summary.totalKerfMm, 6);
  assert.equal(plan.summary.unplacedCount, 0);

  const tight = calculateProfileCutPlan({
    barLengthMm: 6000,
    kerfMm: 5,
    remnants: [{ id: 'REM-SMALL', lengthMm: 1000 }],
    parts: [{ label: 'Long', lengthMm: 1500, quantity: 1 }],
    allowNewBars: false
  });
  assert.equal(tight.summary.unplacedCount, 1);
});

test('M3 DB services: stock count, cost comparison, job templates, targets, service expenses, custody, support', async () => {
  const db = await createTestDb();
  try {
    const { ids, admin } = await seedBase(db);

    // Stock count session + variance + atomic posting + audit_log
    const opId = randomUUID();
    const sc = await createStockCountSession(db, admin, {
      warehouseId: ids.warehouse,
      operationId: opId,
      lines: [{ materialId: ids.material, observedQuantity: 7, reason: 'shortage' }]
    });
    assert.equal(sc.duplicate, false);
    assert.equal(sc.lines[0].expectedQuantity, 10);
    assert.equal(sc.lines[0].varianceQuantity, -3);
    const scDup = await createStockCountSession(db, admin, {
      warehouseId: ids.warehouse,
      operationId: opId,
      lines: [{ materialId: ids.material, observedQuantity: 7 }]
    });
    assert.equal(scDup.duplicate, true);
    const posted = await approveStockCountAdjustment(db, admin, sc.id, { reason: 'Approved shortage' });
    assert.equal(posted.status, 'posted');
    assert.equal(posted.adjustmentsPosted, 1);
    const balAfter = await db.query('SELECT SUM(quantity_delta)::float AS qty FROM stock_movements WHERE warehouse_id=$1 AND material_id=$2', [ids.warehouse, ids.material]);
    assert.equal(balAfter.rows[0].qty, 7);
    const countsList = await listStockCounts(db, admin);
    assert.equal(countsList.counts.length, 1);

    // Workshop service expense + cost comparison
    const wseOp = randomUUID();
    const wse = await recordWorkshopServiceExpense(db, admin, {
      workshopOrderId: ids.wo,
      vendorName: 'Coating Lab',
      serviceType: 'Electrostatic Paint',
      amountPiasters: '75000',
      operationId: wseOp
    });
    assert.equal(wse.duplicate, false);
    const wseList = await listWorkshopServiceExpenses(db, admin, { workshopOrderId: ids.wo });
    assert.equal(wseList.totalPostedPiasters, '75000');

    const cmp = await getWorkshopCostComparison(db, admin, { workshopOrderId: ids.wo });
    assert.equal(cmp.orders.length, 1);
    assert.equal(cmp.orders[0].expectedCostPiasters, '500000');
    // 300000 material + 50000 extra + 75000 service = 425000
    assert.equal(cmp.orders[0].actualTotalCostPiasters, '425000');
    assert.equal(cmp.orders[0].variancePiasters, '-75000');
    assert.equal(cmp.orders[0].actualProfitPiasters, '475000');
    assert.equal(cmp.orders[0].overBudget, false);
    // Stored selling_price_piasters is the extended line total, even for
    // quantities greater than one. Reports must not multiply it again.
    await db.query('UPDATE quote_items SET quantity=3 WHERE id=$1', [ids.qi]);
    const multiQuantity = await getWorkshopCostComparison(db, admin, { workshopOrderId: ids.wo });
    assert.equal(multiQuantity.orders[0].quotedRevenuePiasters, '900000');
    assert.equal(multiQuantity.orders[0].actualProfitPiasters, '475000');
    assert.equal(multiQuantity.orders[0].estimatedProfitPiasters, '400000');
    assert.equal(multiQuantity.orders[0].profitVariancePiasters, '75000');
    assert.equal(multiQuantity.orders[0].profitState, 'provisional');
    await assert.rejects(() => getWorkshopCostComparison(db, { role: 'operations', userId: ids.user, permissionCodes: ['workshop.production'] }), { status: 403 });

    // Job templates upsert
    const tpl1 = await saveJobTemplate(db, admin, { code: 'ATM-STD', name: 'ATM Cabin Std', category: 'cabin', spec: { widthMm: 1200 } });
    const tpl2 = await saveJobTemplate(db, admin, { code: 'ATM-STD', name: 'ATM Cabin V2', category: 'cabin', defaultComplexity: 'large_or_difficult', spec: { widthMm: 1350 } });
    assert.equal(tpl1.id, tpl2.id);
    assert.equal(tpl2.name, 'ATM Cabin V2');
    const tplList = await listJobTemplates(db, admin);
    assert.equal(tplList.templates.length, 1);

    // Business targets & achievement %
    const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit' }).format(new Date());
    await db.query("INSERT INTO invoices (id, document_number, kind, client_id, status, subtotal_piasters, total_piasters, created_at, issued_at, created_by) VALUES ($1, 'INV-T1', 'sales', $2, 'issued', 250000, 250000, NOW(), NOW(), $3)", [randomUUID(), ids.client, ids.user]);
    await db.query("INSERT INTO payments (id, client_id, method, amount_piasters, received_at, received_by, operation_id, status) VALUES ($1, $2, 'cash', 100000, NOW(), $3, $4, 'posted')", [randomUUID(), ids.client, ids.user, randomUUID()]);
    await upsertBusinessTarget(db, admin, { effectiveMonth: month, salesTargetPiasters: '500000', fixedExpenseBudgetPiasters: '200000', notes: 'Monthly goal' });
    const targets = await listBusinessTargets(db, admin);
    assert.equal(targets.targets.length, 1);
    const ach = await getMonthlyTargetAchievement(db, admin, { month });
    assert.equal(ach.salesAchievementPercent, 50);
    assert.equal(ach.collectionAchievementPercent, 20);

    // Custody balances & support incidents
    const custody = await listRepCustodyBalances(db, admin);
    assert.equal(custody.accounts.length, 1);
    assert.equal(custody.accounts[0].cashBalancePiasters, '155000');
    const incidents = await listSupportIncidentReports(db, admin, { severity: 'high' });
    assert.equal(incidents.reports.length, 1);
    assert.equal(incidents.reports[0].category, 'sync');

    // Audit log captured stock count + service expense + target
    const audits = await db.query("SELECT action FROM audit_log WHERE action IN ('inventory.stock_count.posted','finance.workshop_service_expense.recorded','finance.business_target.upserted')");
    assert.equal(audits.rows.length, 3);

    // n8n disabled safe no-op + HMAC signing
    const offCfg = resolveN8nConfig({});
    assert.equal(offCfg.enabled, false);
    const httpBad = resolveN8nConfig({ N8N_WEBHOOK_URL: 'http://example.com/hook' });
    assert.equal(httpBad.enabled, false);
    assert.equal(httpBad.error, 'HTTPS_REQUIRED');
    const disabledRes = await dispatchN8nWebhookEvent(db, admin, { eventType: 'order.ready', payload: { code: 'WO-1' } }, { env: {} });
    assert.equal(disabledRes.enabled, false);
    assert.equal(disabledRes.delivered, 0);

    let capturedHeader = '';
    let capturedBody = '';
    const okRes = await dispatchN8nWebhookEvent(db, admin, { eventType: 'order.ready', payload: { code: 'WO-1' } }, {
      env: { N8N_WEBHOOK_URL: 'https://n8n.internal.example/webhook', N8N_WEBHOOK_SECRET: 'test-secret' },
      fetchImpl: async (_url, opts) => {
        capturedHeader = opts.headers['x-madar-signature'];
        capturedBody = opts.body;
        return { ok: true, status: 200 };
      }
    });
    assert.equal(okRes.delivered, 1);
    assert.equal(capturedHeader, `sha256=${signWebhookPayload(capturedBody, 'test-secret')}`);
    const n8nStatus = await getN8nWebhookStatus(db, admin, { env: {} });
    assert.equal(n8nStatus.recentDeliveries.length, 2);
  } finally {
    await db.close();
  }
});

test('local map tiles support MADAR_MAP_TILES_ROOT, block path traversal, and return null when missing', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'madar-tiles-'));
  try {
    const emptyStatus = await getSupervisorMapStatus({ env: { MADAR_MAP_TILES_ROOT: dir } });
    assert.equal(emptyStatus.localTilesConfigured, false);
    assert.equal(emptyStatus.mode, 'offline_grid');
    assert.equal(await getSupervisorMapTile(12, 2399, 1690, dir, { MADAR_MAP_TILES_ROOT: dir }), null);

    await mkdir(join(dir, '12', '2399'), { recursive: true });
    const fakePng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    await writeFile(join(dir, '12', '2399', '1690.png'), fakePng);

    const status = await getSupervisorMapStatus({ env: { MADAR_MAP_TILES_ROOT: dir } });
    assert.equal(status.localTilesConfigured, true);
    assert.equal(status.mode, 'local_tiles');
    assert.deepEqual(status.availableZoomLevels, [12]);

    const tile = await getSupervisorMapTile('12', '2399', '1690', dir, { MADAR_MAP_TILES_ROOT: dir });
    assert.deepEqual(tile, fakePng);
    assert.equal(await getSupervisorMapTile('..', '2399', '1690', dir, { MADAR_MAP_TILES_ROOT: dir }), null);
    assert.equal(await getSupervisorMapTile('12', '../etc', 'passwd', dir, { MADAR_MAP_TILES_ROOT: dir }), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
