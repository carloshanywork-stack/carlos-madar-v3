import test from 'node:test';
import assert from 'node:assert/strict';
import { getDashboardOverview, getTreasuryOverview, listSalesInvoicesOverview, listWorkshopOrdersAdmin } from '../../src/dashboard/overview-query-service.mjs';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';

test('dashboard overview, invoices, treasury, and workshop queries read isolated synthetic in-memory dataset', async () => {
  const { adapter, meta } = await createSyntheticDemoDatabase();
  try {
    const admin = { userId: meta.adminUserId, role: 'admin', permissionCodes: ['users.manage', 'finance.manage', 'workshop.production'], permissions: ['users.manage', 'finance.manage', 'workshop.production'] };
    const overview = await getDashboardOverview(adapter, admin);
    assert.equal(overview.operations.clients, meta.clients);
    assert.equal(overview.operations.machines, meta.machines);
    assert.equal(overview.finance.invoiceCount, meta.invoices);

    const worker = { userId: meta.workerUserId, role: 'operations', permissionCodes: ['workshop.production'], permissions: ['workshop.production'] };
    const workerOverview = await getDashboardOverview(adapter, worker);
    assert.equal(workerOverview.finance, null);

    const inv = await listSalesInvoicesOverview(adapter, admin, { limit: 10 });
    assert.equal(inv.invoices.length, meta.invoices);
    assert.ok(inv.invoices.every((row) => /^\d+$/.test(row.paid_piasters) && /^\d+$/.test(row.remaining_piasters)));
    const first = inv.invoices.find((r) => r.document_number === 'INV-SYN-1');
    assert.equal(first.paid_piasters, '400000');
    assert.equal(first.remaining_piasters, '600000');

    const tr = await getTreasuryOverview(adapter, admin, { limit: 10 });
    assert.equal(tr.totals.totalEntries, meta.treasuryEntries);
    assert.equal(tr.entries.length, meta.treasuryEntries);

    const wo = await listWorkshopOrdersAdmin(adapter, admin, { limit: 10 });
    assert.equal(wo.orders.length, meta.workshopOrders);
  } finally {
    await adapter.end();
  }
});
