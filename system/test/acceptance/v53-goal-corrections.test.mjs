import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import { assertConsistentQuoteCalculation, calculateUnifiedQuote } from '../../src/workshop/unified-pricing-engine.mjs';
import {
  createWorkshopChangeOrder,
  decideWorkshopChangeOrder,
  getQuotationAutosave,
  getV5WorkflowsOverview,
  recordProductionVariance,
  recordWorkerReassignment,
  recordWorkshopChangeOrderCustomerDecision,
  saveQuotationAutosave
} from '../../src/finance/v5-persistence-service.mjs';

const systemRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

test('Shipping profitability: 300 EGP charge vs 200 EGP actual cost = 100 EGP contribution outside discounts & workshop KPI', () => {
  const quote = calculateUnifiedQuote({
    products: [{
      id: 'p-ship',
      description: 'لافتة',
      quantity: 1,
      materials: [{ materialId: 'm1', sheetWidthMm: 2000, sheetLengthMm: 800, partWidthMm: 400, partLengthMm: 400, partsPerProduct: 5, referenceUnitPricePiasters: 100000, actualUnitCostPiasters: 100000 }],
      discount: { ratePercent: '10' }
    }],
    shippingCollectedPiasters: 30000,   // 300 EGP charged to customer
    shippingActualCostPiasters: 20000,  // 200 EGP actual carrier cost
    taxRatePercent: '14'
  });

  assert.equal(quote.shippingCollectedPiasters, '30000');
  assert.equal(quote.shippingActualCostPiasters, '20000');
  assert.equal(quote.shippingContributionPiasters, '10000'); // +100 EGP exact!
  // Shipping must NOT be affected by 10% product discount or included in workshop KPI:
  // 2000x800 holds 10 parts of 400x400; 5 parts = 0.5 sheet (50,000 piasters).
  // 50,000 * 1.05 = 52,500; * 3 = 157,500; -10% line disc = 141,750
  // Pre-round = 141,750 + 30,000 = 171,750 -> step 10 EGP (1000 piasters) -> 172,000 (adj +250)
  // Workshop KPI = 141,750 + 250 = 142,000 (shipping 30,000 strictly excluded!)
  assert.equal(quote.workshopSalesKpiPiasters, '142000');
  assert.equal(quote.netSaleBeforeTaxPiasters, '172000');
  // Estimated profit includes shipping contribution (+100 EGP):
  assert.equal(BigInt(quote.estimatedProfitPiasters), BigInt(quote.netSaleBeforeTaxPiasters) - BigInt(quote.estimatedCostPiasters));
});

test('Stale quotation calculations rejected across quantity, material, dimensions, discount, shipping, and tax edits', () => {
  const base = {
    products: [{
      id: 'p1', description: 'بند', quantity: 2,
      materials: [{ materialId: 'm1', sheetWidthMm: 2000, sheetLengthMm: 800, partWidthMm: 400, partLengthMm: 400, partsPerProduct: 2, referenceUnitPricePiasters: 100000, actualUnitCostPiasters: 90000 }]
    }],
    shippingCollectedPiasters: 30000,
    shippingActualCostPiasters: 20000,
    taxRatePercent: '0'
  };
  const fresh = calculateUnifiedQuote(base);
  const expectedTotals = {
    netSaleBeforeTaxPiasters: fresh.netSaleBeforeTaxPiasters,
    grandTotalWithTaxPiasters: fresh.grandTotalWithTaxPiasters,
    shippingContributionPiasters: fresh.shippingContributionPiasters,
    workshopSalesKpiPiasters: fresh.workshopSalesKpiPiasters
  };
  // Fresh totals pass
  assert.doesNotThrow(() => assertConsistentQuoteCalculation(fresh, expectedTotals));

  const mutations = [
    { ...base, products: [{ ...base.products[0], quantity: 3 }] },
    { ...base, products: [{ ...base.products[0], materials: [{ ...base.products[0].materials[0], referenceUnitPricePiasters: 120000 }] }] },
    { ...base, products: [{ ...base.products[0], materials: [{ ...base.products[0].materials[0], partWidthMm: 750 }] }] },
    { ...base, quoteDiscount: { fixedPiasters: 5000 } },
    { ...base, shippingCollectedPiasters: 40000 },
    { ...base, shippingActualCostPiasters: 10000 },
    { ...base, taxRatePercent: '14' }
  ];
  for (const m of mutations) {
    const recalc = calculateUnifiedQuote(m);
    assert.throws(() => assertConsistentQuoteCalculation(recalc, expectedTotals), (err) => err.code === 'QUOTE_CALC_MISMATCH' && err.status === 409);
  }
});

test('Migration 005: true autosave conflict/retry/isolation, change orders, reassignment history, variances, and real catalogs', async () => {
  const { pg, adapter, meta } = await createSyntheticDemoDatabase();
  await pg.exec(await readFile(resolve(systemRoot, 'db/migrations/004-v5-persistence-tables.sql'), 'utf8'));
  await pg.exec(await readFile(resolve(systemRoot, 'db/migrations/005-v53-completion-tables.sql'), 'utf8'));

  const deptId = (await pg.query('SELECT id FROM departments LIMIT 1')).rows[0].id;
  const admin2Emp = randomUUID();
  const admin2Id = randomUUID();
  await pg.query(`INSERT INTO employees (id, department_id, employee_code, full_name, start_date, status, created_at, updated_at) VALUES ($1,$2,'ADM-2','مدير ثانٍ',CURRENT_DATE,'active',NOW(),NOW())`, [admin2Emp, deptId]);
  await pg.query(`INSERT INTO users (id, employee_id, login, login_key, password_hash, status, created_at, updated_at) VALUES ($1,$2,'admin2','admin2','h','active',NOW(),NOW())`, [admin2Id, admin2Emp]);

  const admin1 = { userId: meta.adminUserId, role: 'admin' };
  const admin2 = { userId: admin2Id, role: 'admin' };
  const workerEmployeeId = (await pg.query('SELECT employee_id FROM users WHERE id=$1', [meta.workerUserId])).rows[0].employee_id;
  const ops = { userId: meta.workerUserId, employeeId: workerEmployeeId, role: 'operations' };

  // 1. Autosave isolation per user & per quotation + idempotent retry + conflict protection
  const op1 = randomUUID();
  const s1 = await saveQuotationAutosave(adapter, admin1, 'new-quote', { step: 1, ship: 300 }, { operationId: op1 });
  assert.equal(s1.version, 1);
  assert.equal(s1.duplicate, false);

  // Retry with same operationId -> duplicate: true, version unchanged
  const retry = await saveQuotationAutosave(adapter, admin1, 'new-quote', { step: 1, ship: 300 }, { operationId: op1 });
  assert.equal(retry.duplicate, true);
  assert.equal(retry.version, 1);

  // Separate quotation draft for same user does not collide
  const sq = await saveQuotationAutosave(adapter, admin1, 'quote:qt-42', { step: 9 }, { operationId: randomUUID() });
  assert.equal(sq.version, 1);

  // Separate user does not see admin1's draft
  assert.equal(await getQuotationAutosave(adapter, admin2, 'new-quote'), null);

  // Valid update with expectedVersion=1 advances to version 2
  const s2 = await saveQuotationAutosave(adapter, admin1, 'new-quote', { step: 2, ship: 300 }, { expectedVersion: 1, operationId: randomUUID() });
  assert.equal(s2.version, 2);

  // Stale expectedVersion=1 throws AUTOSAVE_CONFLICT (409)
  await assert.rejects(
    () => saveQuotationAutosave(adapter, admin1, 'new-quote', { step: 3 }, { expectedVersion: 1, operationId: randomUUID() }),
    (err) => err.code === 'AUTOSAVE_CONFLICT' && err.status === 409
  );

  // 2. Seed real material + material_prices so catalogs come from DB
  const matId = randomUUID();
  await pg.query(`INSERT INTO materials (id, code, name, unit, width, length, thickness, status, created_at, updated_at, version) VALUES ($1,'ACR-CLEAR','أكريليك شفاف','sheet',1220,2440,5,'active',NOW(),NOW(),1)`, [matId]);
  await pg.query(`INSERT INTO material_prices (id, material_id, price_kind, price_piasters, unit, effective_from, approved_by, operation_id) VALUES ($1,$2,'reference',120000,'sheet',NOW(),$3,$4), ($5,$2,'actual',110000,'sheet',NOW(),$3,$6)`, [randomUUID(), matId, meta.adminUserId, randomUUID(), randomUUID(), randomUUID()]);

  // 3. Change orders, reassignment history, and production variances
  const woId = (await pg.query('SELECT id FROM workshop_orders LIMIT 1')).rows[0].id;
  await pg.query('UPDATE workshop_orders SET responsible_employee_id=$2 WHERE id=$1', [woId, workerEmployeeId]);
  const qv = (await pg.query('SELECT approved_quote_version_id FROM workshop_orders WHERE id=$1', [woId])).rows[0].approved_quote_version_id;
  let item = (await pg.query('SELECT id FROM quote_items WHERE quote_version_id=$1 LIMIT 1', [qv])).rows[0];
  if (!item) {
    item = { id: randomUUID() };
    await pg.query("INSERT INTO quote_items(id,quote_version_id,description,quantity,selling_price_piasters,display_position) VALUES($1,$2,'Synthetic item',1,10000,0)", [item.id,qv]);
  }
  const workerEmpId = (await pg.query('SELECT employee_id FROM users WHERE id=$1', [meta.workerUserId])).rows[0].employee_id;

  const co = await createWorkshopChangeOrder(pg, admin1, { workshopOrderId: woId, quoteItemId: item.id, title: 'إضافة إضاءة', description: 'إضافة شريط LED أبيض', priceDeltaPiasters: 0, costDeltaPiasters: 20000, quantityDelta: 1 });
  assert.equal(co.state, 'pending');
  assert.equal(co.customerApprovalStatus, 'pending');
  await assert.rejects(() => decideWorkshopChangeOrder(pg, ops, { changeOrderId: co.id, decision: 'approved' }), (e) => e.status === 403);
  await assert.rejects(
    () => decideWorkshopChangeOrder(pg, admin1, { changeOrderId: co.id, decision: 'approved', note: 'قبل موافقة العميل' }),
    (e) => e.code === 'CHANGE_ORDER_CUSTOMER_APPROVAL_REQUIRED' && e.status === 409
  );
  const coCustomer = await recordWorkshopChangeOrderCustomerDecision(pg, ops, { changeOrderId: co.id, decision: 'approved', note: 'موافقة العميل' });
  assert.equal(coCustomer.customerDecision, 'approved');
  const coDec = await decideWorkshopChangeOrder(pg, admin1, { changeOrderId: co.id, decision: 'approved', note: 'اعتماد الإدارة' });
  assert.equal(coDec.decision, 'approved');
  assert.equal(Number(coDec.resultingRequiredQuantity), 2);

  const re = await recordWorkerReassignment(pg, ops, { workshopOrderId: woId, fromEmployeeId: workerEmpId, toEmployeeId: admin2Emp, reason: 'ضغط عمل في الخط الأول' });
  assert.equal(re.status, 'applied');
  const reassignedWorkerId = (await pg.query('SELECT responsible_employee_id FROM workshop_orders WHERE id=$1', [woId])).rows[0].responsible_employee_id;
  assert.equal(reassignedWorkerId, admin2Emp);

  const va = await recordProductionVariance(pg, admin1, { workshopOrderId: woId, varianceKind: 'rework', quantity: 2, description: 'إعادة قص بسبب خطأ تثبيت', companyCostPiasters: 15000 });
  assert.equal(va.companyCostPiasters, '15000');

  // 4. Verify role-scoped catalogs & cost redaction in getV5WorkflowsOverview
  const admOv = await getV5WorkflowsOverview(adapter, admin1);
  assert.equal(admOv.catalogs.materials.length, 1);
  assert.equal(admOv.catalogs.materials[0].reference_unit_price_piasters, '120000');
  assert.equal(admOv.catalogs.materials[0].actual_unit_cost_piasters, '110000');
  assert.equal(admOv.changeOrders.length, 1);
  assert.equal(admOv.reassignments.length, 1);
  assert.equal(admOv.variances.length, 1);

  const opsOv = await getV5WorkflowsOverview(adapter, ops);
  assert.equal(opsOv.catalogs.clients.length, 0, 'operations must not receive client catalog');
  assert.equal('reference_unit_price_piasters' in opsOv.catalogs.materials[0], false, 'operations must not see material prices');
  assert.equal(opsOv.changeOrders.length, 0, 'previous assignee must not see change orders');
  assert.equal(opsOv.variances.length, 0, 'previous assignee must not see variances');

  await adapter.end();
});

test('UX cleanup audit: v5-workflows.mjs contains zero technical codes, zero UUID labels, zero hardcoded demo materials, zero inline styles', async () => {
  const src = await readFile(resolve(systemRoot, 'apps/web/assets/v5-workflows.mjs'), 'utf8');
  const codeLines = src.split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
  assert.equal(/\bD\d{3}\b/.test(codeLines), false, 'UI must not expose D-codes');
  assert.equal(/\bFIX-\d{3}\b/.test(codeLines), false, 'UI must not expose FIX-codes');
  assert.equal(/\(UUID\)/i.test(codeLines), false, 'UI must not ask users for UUIDs');
  assert.equal(/\bBigInt\b(?!\()/.test(codeLines), false, 'UI must not expose BigInt label');
  assert.equal(codeLines.includes('mat-acr-5'), false, 'UI must not hardcode mat-acr-5');
  assert.equal(codeLines.includes('mat-mdf-18'), false, 'UI must not hardcode mat-mdf-18');
  assert.equal((codeLines.match(/style=["']/gi) || []).length, 0, 'UI must have zero inline styles');
});
