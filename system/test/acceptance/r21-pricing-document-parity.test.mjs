import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import { calculateSheetQuote } from '../../src/workshop/sheet-quote-pricing.mjs';
import { createQuickQuotation, presentQuotation, approveQuotationAndConvert, listQuotationsOverview } from '../../src/workshop/quotation-approval-service.mjs';
import { getQuotationDocument, buildQuotationHtml } from '../../src/workshop/quotation-document-service.mjs';
import { getSalesInvoiceDocument, buildSalesInvoiceHtml } from '../../src/finance/invoice-document-service.mjs';

test('R21 legacy sheet quote retains exact rounded total, shipping and tax in print and invoice', async () => {
  const { pg, adapter, meta } = await createSyntheticDemoDatabase();
  const principal = { userId: meta.adminUserId, role: 'admin', permissionCodes: ['finance.manage', 'users.manage'] };
  const quoteId = randomUUID(), operationId = randomUUID(), materialId = randomUUID();
  const actor = { ...principal, deviceId: meta.adminDeviceId, appCode: 'web', requiredPermission: 'finance.manage',
    entityType: 'quotation', entityId: quoteId, operationId };
  try {
    for (const [key, type] of [['accounts_receivable','asset'], ['sales_revenue','revenue'], ['sales_tax_payable','liability']]) {
      const account = randomUUID();
      await pg.query('INSERT INTO accounts(id,code,name,account_type,active,created_at) VALUES($1,$2,$2,$3,TRUE,NOW())', [account,key,type]);
      await pg.query('INSERT INTO account_mappings(id,mapping_key,account_id,approved,updated_at) VALUES($1,$2,$3,TRUE,NOW())', [randomUUID(),key,account]);
    }
    const clientId = (await pg.query('SELECT id FROM clients ORDER BY client_code LIMIT 1')).rows[0].id;
    await pg.query("INSERT INTO materials(id,code,name,unit,status,created_at,updated_at) VALUES($1,'R21-S','Synthetic','sheet','active',NOW(),NOW())", [materialId]);
    for (const kind of ['reference', 'actual']) await pg.query(`INSERT INTO material_prices
      (id,material_id,price_kind,price_piasters,unit,effective_from,approved_by,operation_id)
      VALUES($1,$2,$3,100000,'sheet',NOW(),$4,$5)`, [randomUUID(), materialId, kind, meta.adminUserId, randomUUID()]);
    const sheetPricing = { quantity: 3, materials: [{ materialId, sheetWidthMm: 1000, sheetLengthMm: 1000,
      partWidthMm: 500, partLengthMm: 200, referenceUnitPricePiasters: 100000, actualUnitCostPiasters: 90000 }],
      shippingCollectedPiasters: 30001, shippingActualCostPiasters: 20000, taxRatePercent: '14' };
    const calc = calculateSheetQuote(sheetPricing);
    const created = await adapter.transaction(tx => createQuickQuotation(tx, actor, { clientId, displayNumber: 'R21-SHEET',
      items: [{ description: 'Synthetic sheet', quantity: 3, unitPricePiasters: calc.unitPricePiasters }], sheetPricing }));
    assert.equal(BigInt(created.lineTotalPiasters), BigInt(calc.netPiasters) - 30001n);
    const listed = (await listQuotationsOverview(adapter, principal)).quotations.find(q => q.id === quoteId);
    assert.equal(String(listed.line_total_piasters), String(created.lineTotalPiasters));
    await adapter.transaction(tx => presentQuotation(tx, actor, { quotationId: quoteId }));
    const doc = await getQuotationDocument(adapter, principal, quoteId);
    assert.equal(doc.totalPiasters, calc.totalPiasters);
    assert.equal(doc.shippingPiasters, '30001');
    assert.match(await buildQuotationHtml(doc, { fontBase64: 'AA==' }), /الضريبة/);
    await pg.query(`INSERT INTO sync_operations(operation_id,device_id,actor_id,entity_type,entity_id,schema_version,
      occurred_at,received_at,payload_hash,payload,state) VALUES($1,$2,$3,'quotation',$4,1,NOW(),NOW(),$5,'{}','received')`,
      [operationId, meta.adminDeviceId, meta.adminUserId, quoteId, 'a'.repeat(64)]);
    const approved = await adapter.transaction(tx => approveQuotationAndConvert(tx, actor, { quotationId: quoteId,
      approvalDate: '2026-12-15', depositAmountPiasters: 0, depositExemptionReason: 'اختبار' }));
    assert.equal(String(approved.invoiceTotalPiasters), calc.totalPiasters);
    const invoice = await getSalesInvoiceDocument(adapter, principal, approved.invoiceId);
    assert.equal(String(invoice.totalPiasters), calc.totalPiasters);
    assert.equal(invoice.taxPiasters, Number(BigInt(calc.totalPiasters) - BigInt(calc.netPiasters)));
    assert.equal(invoice.items.reduce((sum, item) => sum + item.lineTotalPiasters, 0), Number(calc.netPiasters));
    assert.match(await buildSalesInvoiceHtml(invoice, { fontBase64: 'AA==' }), /الإجمالي النهائي/);
    await assert.rejects(() => getQuotationDocument(adapter, { ...principal, role: 'operations' }, quoteId), { code: 'FORBIDDEN' });
    await assert.rejects(() => getSalesInvoiceDocument(adapter, { ...principal, role: 'operations' }, approved.invoiceId), { code: 'FINANCE_FORBIDDEN' });
  } finally { await pg.close(); }
});
