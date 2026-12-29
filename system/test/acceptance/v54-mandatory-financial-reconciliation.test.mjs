import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import { calculateUnifiedQuote } from '../../src/workshop/unified-pricing-engine.mjs';
import {
  approveQuotationAndConvert,
  createQuickQuotation,
  listQuotationsOverview,
  presentQuotation
} from '../../src/workshop/quotation-approval-service.mjs';
import { listCustomerSalesStatement } from '../../src/finance/sales-invoice-service.mjs';
import { buildSalesInvoiceHtml, getSalesInvoiceDocument } from '../../src/finance/invoice-document-service.mjs';
import { getCommandCenterSummary } from '../../src/dashboard/command-center-service.mjs';
import { getTreasuryOverview } from '../../src/dashboard/overview-query-service.mjs';
import { assignWorkshopOrder, listWorkerOrders } from '../../src/workshop/work-order-service.mjs';

const systemRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

async function seedFinanceBasics(pg, adminUserId) {
  await pg.exec(await readFile(resolve(systemRoot, 'db/migrations/004-v5-persistence-tables.sql'), 'utf8'));
  await pg.exec(await readFile(resolve(systemRoot, 'db/migrations/005-v53-completion-tables.sql'), 'utf8'));
  await pg.query('DELETE FROM payment_allocations');
  await pg.query('DELETE FROM payments');
  await pg.query('DELETE FROM invoice_versions');
  await pg.query('DELETE FROM invoice_items');
  await pg.query('DELETE FROM invoices');
  await pg.query('DELETE FROM treasury_entries');
  await pg.query('DELETE FROM deliveries');
  await pg.query('DELETE FROM workshop_orders');

  const accounts = { cash: randomUUID(), receivable: randomUUID(), revenue: randomUUID(), tax: randomUUID() };
  for (const [id, code, type] of [
    [accounts.cash, 'M-CASH', 'asset'],
    [accounts.receivable, 'M-AR', 'asset'],
    [accounts.revenue, 'M-SALES', 'revenue'],
    [accounts.tax, 'M-TAX', 'liability']
  ]) {
    await pg.query(
      'INSERT INTO accounts (id, code, name, account_type, active, created_at) VALUES ($1,$2,$2,$3,TRUE,NOW()) ON CONFLICT (code) DO NOTHING',
      [id, code, type]
    );
  }
  for (const [key, id] of [
    ['treasury_cash', accounts.cash],
    ['accounts_receivable', accounts.receivable],
    ['sales_revenue', accounts.revenue],
    ['sales_tax_payable', accounts.tax]
  ]) {
    await pg.query(
      'INSERT INTO account_mappings (id, mapping_key, account_id, approved, updated_at) VALUES ($1,$2,$3,TRUE,NOW()) ON CONFLICT (mapping_key) DO UPDATE SET account_id=$3, approved=TRUE',
      [randomUUID(), key, id]
    );
  }
  await pg.query(
    "INSERT INTO accounting_periods (id, month, status, created_at) VALUES ($1,'2026-12','open',NOW()) ON CONFLICT (month) DO NOTHING",
    [randomUUID()]
  );

  const matA = randomUUID();
  const matB = randomUUID();
  await pg.query(
    `INSERT INTO materials (id, code, name, unit, width, length, thickness, status, created_at, updated_at, version)
     VALUES ($1,'ACR-5','أكريليك شفاف 5مم','sheet',1220,2440,5,'active',NOW(),NOW(),1),
            ($2,'MDF-18','خشب MDF 18مم','sheet',1220,2440,18,'active',NOW(),NOW(),1)`,
    [matA, matB]
  );
  for (const [id, price] of [[matA, 100000], [matB, 60000]]) {
    for (const kind of ['reference', 'actual']) await pg.query(`INSERT INTO material_prices
      (id,material_id,price_kind,price_piasters,unit,effective_from,approved_by,operation_id)
      VALUES($1,$2,$3,$4,'sheet',NOW(),$5,$6)`, [randomUUID(),id,kind,price,adminUserId,randomUUID()]);
  }
  return { matA, matB };
}

test('V5.4 Mandatory Financial Acceptance: 10,000 products + 300 shipping (non-taxable, cost 200) + 14% tax = 11,700 total, 3,000 deposit, 8,700 balance across EVERY layer', async () => {
  const { pg, adapter, meta } = await createSyntheticDemoDatabase();
  try {
    const { matA, matB } = await seedFinanceBasics(pg, meta.adminUserId);
    const clientId = (await pg.query('SELECT id FROM clients ORDER BY client_code ASC LIMIT 1')).rows[0].id;
    const workerEmpId = (await pg.query('SELECT employee_id FROM users WHERE id=$1', [meta.workerUserId])).rows[0].employee_id;

    // 1. PRICING ENGINE (exact integer piasters: 7,000 EGP + 3,000 EGP = 10,000 EGP net products)
    const unifiedPricing = {
      products: [
        {
          id: 'prod-1',
          description: 'واجهة أكريليك مضيئة رئيسية',
          quantity: 2,
          materials: [{ materialId: matA, sheetWidthMm: 1220, sheetLengthMm: 2440, partWidthMm: 600, partLengthMm: 1000, partsPerProduct: 2, referenceUnitPricePiasters: 100000, actualUnitCostPiasters: 90000 }],
          manualSaleOverridePiasters: 700000,
          manualOverrideReason: 'سعر تعاقدي متفق عليه مع العميل'
        },
        {
          id: 'prod-2',
          description: 'قواعد خشب MDF مجهزة',
          quantity: 3,
          materials: [{ materialId: matB, sheetWidthMm: 1220, sheetLengthMm: 2440, partWidthMm: 400, partLengthMm: 600, partsPerProduct: 1, referenceUnitPricePiasters: 60000, actualUnitCostPiasters: 55000 }],
          manualSaleOverridePiasters: 300000,
          manualOverrideReason: 'سعر تعاقدي متفق عليه للوحدات'
        }
      ],
      shippingCollectedPiasters: 30000,   // 300 EGP charged to customer
      shippingActualCostPiasters: 20000,  // 200 EGP actual carrier cost
      shippingTaxable: false,             // explicitly non-taxable for this fixture
      taxRatePercent: '14'
    };

    const calc = calculateUnifiedQuote(unifiedPricing);
    assert.equal(calc.workshopSalesKpiPiasters, '1000000', 'Workshop sales KPI must be exactly 10,000 EGP');
    assert.equal(calc.shippingCollectedPiasters, '30000', 'Customer shipping must be 300 EGP');
    assert.equal(calc.shippingActualCostPiasters, '20000', 'Actual carrier cost must be 200 EGP');
    assert.equal(calc.shippingContributionPiasters, '10000', 'Shipping contribution must be exactly 100 EGP');
    assert.equal(calc.taxableBasePiasters, '1000000', 'Taxable base must exclude non-taxable shipping');
    assert.equal(calc.taxPiasters, '140000', 'Tax must be exactly 1,400 EGP (14% of 10,000)');
    assert.equal(calc.grandTotalWithTaxPiasters, '1170000', 'Customer total must be exactly 11,700 EGP');

    const adminActor = (entityType, entityId, operationId = randomUUID()) => ({
      userId: meta.adminUserId,
      deviceId: meta.adminDeviceId,
      role: 'admin',
      appCode: 'web',
      requiredPermission: 'finance.manage',
      permissionCodes: ['finance.manage', 'users.manage', 'approvals.manage', 'conflicts.manage', 'maintenance.manage'],
      entityType,
      entityId,
      operationId
    });
    const adminPrincipal = {
      userId: meta.adminUserId,
      deviceId: meta.adminDeviceId,
      role: 'admin',
      permissionCodes: ['finance.manage', 'users.manage', 'approvals.manage', 'conflicts.manage', 'maintenance.manage']
    };

    // 2. SAVED QUOTATION (preserving exact line totals & ALL item_components)
    const quoteId = randomUUID();
    const created = await adapter.transaction((tx) => createQuickQuotation(tx, adminActor('quotation', quoteId), {
      clientId,
      displayNumber: 'QT-V54-MAND',
      unifiedPricing,
      expectedTotals: {
        netSaleBeforeTaxPiasters: calc.netSaleBeforeTaxPiasters,
        grandTotalWithTaxPiasters: calc.grandTotalWithTaxPiasters,
        shippingContributionPiasters: calc.shippingContributionPiasters,
        workshopSalesKpiPiasters: calc.workshopSalesKpiPiasters
      }
    }));
    assert.equal(created.lineTotalPiasters, 1000000, 'Saved quote items must sum to exact 10,000 EGP');
    const savedComponents = (await pg.query(
      'SELECT COUNT(*)::int AS c FROM item_components ic JOIN quote_items qi ON qi.id=ic.quote_item_id WHERE qi.quote_version_id=$1',
      [created.quoteVersionId]
    )).rows[0].c;
    assert.equal(savedComponents, 2, 'ALL products material components must persist in item_components');

    // 3. RELOADED QUOTATION
    const reloaded = (await listQuotationsOverview(adapter, adminPrincipal)).quotations.find((q) => q.id === quoteId);
    assert.ok(reloaded, 'Reloaded quotation must exist');
    assert.equal(Number(reloaded.line_total_piasters), 1000000);
    assert.equal(reloaded.items_count, 2);
    assert.equal(reloaded.unified_calculation.grandTotalWithTaxPiasters, '1170000');
    assert.equal(reloaded.unified_calculation.shippingContributionPiasters, '10000');
    assert.equal(reloaded.unified_calculation.taxPiasters, '140000');

    // 4. PRESENT & APPROVE QUOTATION -> ATOMIC WORK ORDER + INVOICE + 3,000 EGP DEPOSIT
    const approveOpId = randomUUID();
    await pg.query(
      `INSERT INTO sync_operations (operation_id, device_id, actor_id, entity_type, entity_id, schema_version, occurred_at, received_at, payload_hash, payload, state)
       VALUES ($1,$2,$3,'quotation',$4,1,NOW(),NOW(),$5,'{"command":"quotation.approve"}'::jsonb,'received')`,
      [approveOpId, meta.adminDeviceId, meta.adminUserId, quoteId, 'a'.repeat(64)]
    );
    await adapter.transaction((tx) => presentQuotation(tx, adminActor('quotation', quoteId), { quotationId: quoteId }));
    const converted = await adapter.transaction((tx) => approveQuotationAndConvert(tx, adminActor('quotation', quoteId, approveOpId), {
      quotationId: quoteId,
      approvalDate: '2026-12-15',
      dueDate: '2026-12-30',
      depositAmountPiasters: 300000 // 3,000 EGP deposit
    }));

    // 5. GENERATED INVOICE — EXACT TOTALS
    assert.equal(converted.invoiceTotalPiasters, 1170000, 'Invoice total must be exactly 11,700 EGP');
    assert.equal(converted.depositAmountPiasters, 300000, 'Deposit must be 3,000 EGP');
    assert.equal(converted.invoiceStatus, 'partially_paid');

    const invRow = (await pg.query(
      'SELECT subtotal_piasters::text AS sub, discount_piasters::text AS disc, tax_piasters::text AS tax, total_piasters::text AS tot FROM invoices WHERE id=$1',
      [converted.invoiceId]
    )).rows[0];
    assert.deepEqual(invRow, { sub: '1030000', disc: '0', tax: '140000', tot: '1170000' });

    const invSnap = (await pg.query('SELECT snapshot FROM invoice_versions WHERE invoice_id=$1 ORDER BY version DESC LIMIT 1', [converted.invoiceId])).rows[0].snapshot;
    assert.equal(invSnap.shippingCollectedPiasters, '30000');
    assert.equal(invSnap.shippingActualCostPiasters, '20000');
    assert.equal(invSnap.shippingContributionPiasters, '10000');
    assert.equal(invSnap.taxableBasePiasters, '1000000');
    assert.equal(invSnap.workshopSalesKpiPiasters, '1000000');

    // 6. CUSTOMER STATEMENT — 11,700 total, 3,000 paid, 8,700 remaining!
    const stmt = await listCustomerSalesStatement(adapter, adminPrincipal, clientId);
    const stmtInv = stmt.invoices.find((i) => i.id === converted.invoiceId);
    assert.ok(stmtInv);
    assert.equal(stmtInv.totalPiasters, 1170000);
    assert.equal(stmtInv.paidPiasters, 300000);
    assert.equal(stmtInv.remainingPiasters, 870000, 'Outstanding balance must be exactly 8,700 EGP');

    // 7. DEPOSIT RECEIPT & 8. TREASURY — Cash is 3,000 EGP ONLY (NOT 11,700 EGP!)
    const payRow = (await pg.query('SELECT amount_piasters::text AS amt, status FROM payments WHERE id=$1', [converted.depositPaymentId])).rows[0];
    assert.deepEqual(payRow, { amt: '300000', status: 'posted' });
    const recRow = (await pg.query('SELECT document_number FROM receipts WHERE id=$1', [converted.depositReceiptId])).rows[0];
    assert.ok(recRow?.document_number, 'Deposit receipt row must exist in receipts table');
    const treasury = await getTreasuryOverview(adapter, adminPrincipal);
    assert.equal(Number(treasury.totals.totalInPiasters), 300000);
    assert.equal(Number(treasury.totals.netPiasters), 300000);

    // 9. WORKSHOP ORDER — ALL products + components transferred, ZERO financial/private fields!
    const woRow = (await pg.query('SELECT accepted_scope FROM workshop_orders WHERE id=$1', [converted.workOrderId])).rows[0];
    assert.equal(woRow.accepted_scope.totalItemsCount, 2, 'Workshop order MUST include BOTH products');
    assert.equal(woRow.accepted_scope.items.length, 2);
    assert.equal(woRow.accepted_scope.items[0].components.length, 1);
    assert.equal(woRow.accepted_scope.items[1].components.length, 1);
    assert.equal(woRow.accepted_scope.items[0].components[0].materialCode, 'ACR-5');
    assert.equal(woRow.accepted_scope.items[1].components[0].materialCode, 'MDF-18');
    const scopeStr = JSON.stringify(woRow.accepted_scope);
    assert.equal(/price|cost|margin|shipping|discount|tax|phone|700000|1170000/i.test(scopeStr), false, 'Workshop accepted_scope must leak ZERO financial/private data');

    // Also verify assignWorkshopOrder + listWorkerOrders for operations supervisor returns both products without prices
    await adapter.transaction((tx) => assignWorkshopOrder(tx, { ...adminActor('workshop_order', converted.workOrderId), requiredPermission: 'workshop.production' }, {
      workOrderId: converted.workOrderId,
      employeeId: workerEmpId
    }));
    const workerView = await listWorkerOrders(adapter, { userId: meta.workerUserId, deviceId: randomUUID(), appCode: 'web', employeeId: workerEmpId, role: 'operations', permissionCodes: ['workshop.production'] });
    assert.equal(workerView[0].items.length, 2, 'Worker view MUST include ALL approved products');
    assert.equal(workerView[0].items[0].components[0].dimensions.partWidthMm, 600);
    assert.equal(workerView[0].items[1].components[0].dimensions.partWidthMm, 400);
    assert.equal(/price|cost|margin|shipping|tax/i.test(JSON.stringify(workerView[0])), false);

    // 10. PRINTED INVOICE DOCUMENT — exact equality
    const doc = await getSalesInvoiceDocument(adapter, adminPrincipal, converted.invoiceId);
    const html = await buildSalesInvoiceHtml(doc);
    assert.equal(doc.totalPiasters, 1170000);
    assert.equal(doc.taxPiasters, 140000);
    assert.ok(html.includes('11,700.00') || html.includes('11700'), 'Printed invoice HTML must show 11,700 EGP');

    // 11. COMMAND CENTER (December 2026 Cairo!)
    const cc = await getCommandCenterSummary(adapter, adminPrincipal, { month: '2026-12' });
    assert.equal(cc.sources.finance.status, 'ok', cc.sources.finance.error ?? '');
    assert.equal(cc.sources.finance.data.invoiceTotalPiasters, 1170000);
    assert.equal(cc.sources.finance.data.invoicePaidPiasters, 300000);
    assert.equal(cc.sources.finance.data.receivablesPiasters, 870000);
    assert.equal(cc.sources.finance.data.treasuryNetPiasters, 300000);
    assert.equal(cc.sources.finance.data.workshopTargetKpi.netWorkshopSalesPiasters, '1000000', 'Command center workshop KPI must be exactly 10,000 EGP (shipping & tax excluded)');
    assert.equal(cc.sources.finance.data.workshopTargetKpi.taxExcludedPiasters, '140000');

    // 12. DOUBLE-ENTRY JOURNAL BALANCE — SUM(debit) === SUM(credit)
    const jl = (await pg.query('SELECT COALESCE(SUM(debit_piasters),0)::text AS d, COALESCE(SUM(credit_piasters),0)::text AS c FROM journal_lines')).rows[0];
    assert.equal(jl.d, jl.c, 'All posted journal lines MUST balance to the exact piaster');
  } finally {
    await adapter.end();
  }
});

test('V5.4 Rounding reconciliation: 1,000 EGP divided across 3 units stays EXACTLY 1,000.00 EGP (never 999.99 EGP)', async () => {
  const { pg, adapter, meta } = await createSyntheticDemoDatabase();
  try {
    await seedFinanceBasics(pg, meta.adminUserId);
    const clientId = (await pg.query('SELECT id FROM clients ORDER BY client_code ASC LIMIT 1')).rows[0].id;
    const adminActor = (entityType, entityId) => ({
      userId: meta.adminUserId,
      deviceId: meta.adminDeviceId,
      role: 'admin',
      appCode: 'web',
      requiredPermission: 'finance.manage',
      permissionCodes: ['finance.manage'],
      entityType,
      entityId,
      operationId: randomUUID()
    });

    const quoteId = randomUUID();
    const created = await adapter.transaction((tx) => createQuickQuotation(tx, adminActor('quotation', quoteId), {
      clientId,
      displayNumber: 'QT-1000-DIV-3',
      items: [{ description: 'طقم ثلاث قطع متطابقة', quantity: 3, lineTotalPiasters: 100000 }] // 1,000 EGP across 3 units!
    }));
    assert.equal(created.lineTotalPiasters, 100000, 'Saved quote must keep EXACT 100,000 piasters (1,000 EGP)');

    const approveOp2 = randomUUID();
    await pg.query(
      `INSERT INTO sync_operations (operation_id, device_id, actor_id, entity_type, entity_id, schema_version, occurred_at, received_at, payload_hash, payload, state)
       VALUES ($1,$2,$3,'quotation',$4,1,NOW(),NOW(),$5,'{"command":"quotation.approve"}'::jsonb,'received')`,
      [approveOp2, meta.adminDeviceId, meta.adminUserId, quoteId, 'b'.repeat(64)]
    );
    await adapter.transaction((tx) => presentQuotation(tx, adminActor('quotation', quoteId), { quotationId: quoteId }));
    const converted = await adapter.transaction((tx) => approveQuotationAndConvert(tx, { ...adminActor('quotation', quoteId), operationId: approveOp2 }, {
      quotationId: quoteId,
      approvalDate: '2026-12-16',
      depositExemptionReason: 'موافقة اختبار التقريب'
    }));
    assert.equal(converted.invoiceTotalPiasters, 100000, 'Generated invoice MUST be EXACTLY 1,000.00 EGP (100,000 piasters, NEVER 99,999)');

    const dbTotal = (await pg.query('SELECT total_piasters::text AS t FROM invoices WHERE id=$1', [converted.invoiceId])).rows[0].t;
    assert.equal(dbTotal, '100000');
  } finally {
    await adapter.end();
  }
});
