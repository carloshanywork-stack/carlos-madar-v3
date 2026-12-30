import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateUnifiedQuote, assertLowMarginApproval } from '../../src/workshop/unified-pricing-engine.mjs';
import { createQuickQuotation } from '../../src/workshop/quotation-approval-service.mjs';
import { calculateWorkshopPrice } from '../../src/workshop/pricing-calculator.mjs';
import { issueSalesInvoice } from '../../src/finance/sales-invoice-service.mjs';
import { postStockValuation, postOffcutValuation } from '../../src/finance/stock-valuation-service.mjs';
import { saveAccountCatalogEntry } from '../../src/finance/account-catalog-service.mjs';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import { randomUUID } from 'node:crypto';

test('R20 account mapping requires a compatible active account and explicit review', async () => {
  const { pg, adapter, meta } = await createSyntheticDemoDatabase();
  const actor = { role: 'admin', requiredPermission: 'finance.manage', userId: meta.adminUserId,
    deviceId: meta.adminDeviceId, operationId: randomUUID(), entityId: randomUUID() };
  const asset = randomUUID(), revenue = randomUUID();
  try {
    for (const [id, type] of [[asset, 'asset'], [revenue, 'revenue']])
      await pg.query('INSERT INTO accounts(id,code,name,account_type,active,created_at) VALUES($1,$2,$2,$3,TRUE,NOW())', [id, id, type]);
    const snapshot = async () => ({ mappings: (await pg.query('SELECT * FROM account_mappings ORDER BY mapping_key')).rows,
      cash: (await pg.query('SELECT * FROM treasury_entries ORDER BY id')).rows,
      journals: (await pg.query('SELECT * FROM journal_entries ORDER BY id')).rows });
    const before = await snapshot();
    const save = input => adapter.transaction(tx => saveAccountCatalogEntry(tx, actor, input));
    const base = { kind: 'mapping', mappingKey: 'carrier_compensation_receivable', approved: true, reviewed: true, reason: 'synthetic review' };
    await assert.rejects(save({ ...base, accountId: revenue }), e => e.code === 'ACCOUNT_TYPE_MISMATCH');
    await assert.rejects(save({ ...base, accountId: asset, reviewed: false }), e => e.code === 'ACCOUNT_MAPPING_REVIEW_REQUIRED');
    assert.deepEqual(await snapshot(), before);
    await save({ ...base, accountId: asset });
    const after = await snapshot();
    assert.equal(after.mappings.find(r => r.mapping_key === base.mappingKey).account_id, asset);
    assert.deepEqual(after.cash, before.cash);
    assert.deepEqual(after.journals, before.journals);
    const material = randomUUID(), warehouse = randomUUID(), valuation = randomUUID();
    await pg.query("INSERT INTO materials(id,code,name,unit,status,created_at,updated_at) VALUES($1,'R20-M','Synthetic','piece','active',NOW(),NOW())", [material]);
    await pg.query("INSERT INTO warehouses(id,code,name,kind) VALUES($1,'R20-W','Synthetic','maintenance_stock')", [warehouse]);
    await pg.query(`INSERT INTO stock_valuation_adjustments
      (id,material_id,warehouse_id,source_id,operation_id,quantity,unit_price_piasters,previous_piasters,new_piasters,
       delta_piasters,valued_at,actor_id,posting_status) VALUES($1,$2,$3,$4,$5,2,1400,2000,2800,800,NOW(),$6,'pending_mapping')`,
      [valuation, material, warehouse, randomUUID(), randomUUID(), actor.userId]);
    const post = () => adapter.transaction(tx => postStockValuation(tx, actor, valuation));
    assert.equal((await post()).status, 'pending_mapping');
    assert.deepEqual((await snapshot()).journals, before.journals);
    for (const [mappingKey, accountId] of [['inventory_materials', asset], ['inventory_revaluation_gain', revenue]])
      await save({ kind: 'mapping', mappingKey, accountId, approved: true, reviewed: true, reason: 'synthetic review' });
    assert.equal((await post()).status, 'applied');
    assert.equal((await post()).duplicate, true);
    const posted = await snapshot();
    assert.equal(posted.journals.filter(j => j.source_id === valuation).length, 1);
    assert.deepEqual(posted.cash, before.cash);
  } finally { await pg.close(); }
});

test('R20 valuation and account mapping deny missing finance permission before reads', async () => {
  const tx = { query() { throw new Error('unexpected database access'); } };
  const actor = { role: 'admin', userId: '60000000-0000-4000-8000-000000000001' };
  for (const call of [() => postStockValuation(tx, actor, 'id'), () => postOffcutValuation(tx, actor, 'id'),
    () => saveAccountCatalogEntry(tx, actor, { kind: 'mapping' })]) {
    await assert.rejects(call, error => error.code === 'FORBIDDEN');
  }
});

test('R20 invoice validation accepts more than one hundred quote lines', async () => {
  const id = '60000000-0000-4000-8000-000000000001';
  const actor = { role: 'admin', requiredPermission: 'finance.manage', appCode: 'windows',
    userId: id, deviceId: id, operationId: id, entityId: id, entityType: 'invoice' };
  let queries = 0;
  const tx = { async query() { queries++; return { rows: [] }; } };
  const request = { rangeId: id, number: '1', invoiceDate: '2026-12-01', clientId: id,
    items: Array.from({ length: 101 }, () => ({ description: 'synthetic', quantity: '1', unitPricePiasters: 100 })) };
  await assert.rejects(issueSalesInvoice(tx, actor, request), e => e.code === 'SALES_INVOICE_NUMBER_UNAVAILABLE');
  assert.equal(queries, 1);
  await assert.rejects(issueSalesInvoice(tx, { ...actor, role: 'operations' }, request), e => e.code === 'FINANCE_FORBIDDEN');
  assert.equal(queries, 1);
});

test('R20 legacy pricing accepts more than one hundred materials', () => {
  const materials = Array.from({ length: 101 }, () => ({ quantity: '1', actualUnitCostPiasters: '100',
    referenceUnitPricePiasters: '100', physicalPercent: '100', billingRule: 'exact' }));
  const result = calculateWorkshopPrice({ complexity: 'standard', materials,
    pricingCosts: { suppliesPiasters: '0', packagingPiasters: '0', transportPiasters: '0', directPiasters: '0' } });
  assert.equal(result.materials.length, 101);
  assert.equal(result.pricingMaterialCostPiasters, '10100');
});

test('R20 exact margin threshold cannot be bypassed by display rounding', () => {
  const input = { disableRounding: true, products: [{ quantity: 1, serviceCostPiasters: '75000001',
    manualSaleOverridePiasters: '100000000', manualOverrideReason: 'synthetic review' }] };
  const quote = calculateUnifiedQuote(input);
  assert.equal(quote.belowMarginThreshold, true);
  assert.equal(quote.marginPercent, '24.9999');
  assert.throws(() => assertLowMarginApproval(quote, { role: 'admin' }, {}), e => e.code === 'MARGIN_APPROVAL_REQUIRED');
  assert.throws(() => assertLowMarginApproval(quote, { role: 'operations' }, { approved: true, reason: 'reviewed' }), e => e.code === 'MARGIN_APPROVAL_FORBIDDEN');
  assert.throws(() => assertLowMarginApproval(quote, { role: 'admin' }, { approved: true, reason: 'x'.repeat(501) }), e => e.code === 'MARGIN_APPROVAL_REQUIRED');
  assert.doesNotThrow(() => assertLowMarginApproval(quote, { role: 'admin' }, { approved: true, reason: 'reviewed' }));
  const boundary = calculateUnifiedQuote({ ...input, products: [{ ...input.products[0], serviceCostPiasters: '75000000' }] });
  assert.equal(boundary.belowMarginThreshold, false);
});

test('R20 quote rejects competing pricing snapshots before any database write', async () => {
  const actor = { role: 'admin', appCode: 'web', userId: '60000000-0000-4000-8000-000000000001',
    deviceId: '60000000-0000-4000-8000-000000000002', permissionCodes: ['finance.manage'] };
  const tx = { query() { throw new Error('unexpected database access'); } };
  await assert.rejects(createQuickQuotation(tx, actor, { unifiedPricing: {}, sheetPricing: {} }), e => e.code === 'QUOTE_PRICING_CONFLICT');
  await assert.rejects(createQuickQuotation(tx, { ...actor, role: 'operations' }, { unifiedPricing: {}, sheetPricing: {} }), e => e.code === 'FORBIDDEN');
});
