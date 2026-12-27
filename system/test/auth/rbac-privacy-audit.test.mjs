import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { applyPendingSqlMigrations } from '../../src/db/sql-migrations.mjs';
import {
  getDashboardOverview,
  getTreasuryOverview,
  listSalesInvoicesOverview,
  listWorkshopExtraCosts,
  listWorkshopOrdersAdmin
} from '../../src/dashboard/overview-query-service.mjs';
import {
  getAttendanceOverview,
  getCutPlanTemplatesOverview,
  getGeneralLedgerOverview,
  getNotificationsOverview,
  getPurchasesOverview,
  getSupervisorRadar,
  getSystemSettingsOverview
} from '../../src/dashboard/v2-screens-service.mjs';
import { getCommandCenterSummary } from '../../src/dashboard/command-center-service.mjs';
import { getClientUnifiedProfile, quickCreateClient } from '../../src/maintenance/client-master-service.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql',
  'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql',
  'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];

test('RBAC privacy audit blocks financial and admin leaks for workshop supervisor and rep', async () => {
  const pg = new PGlite();
  try {
    for (const file of schemaFiles) await pg.exec(await readFile(resolve(root, 'db/design', file), 'utf8'));
    await applyPendingSqlMigrations(pg);
    const deptId = randomUUID();
    const empId = randomUUID();
    const adminId = randomUUID();
    const opsId = randomUUID();
    const repId = randomUUID();
    await pg.query(`INSERT INTO departments (id, code, name, created_at, updated_at) VALUES ($1,'OPS','تشغيل',NOW(),NOW())`, [deptId]);
    await pg.query(`INSERT INTO employees (id, department_id, employee_code, full_name, start_date, status, created_at, updated_at) VALUES ($1,$2,'E-ADM','مالك',CURRENT_DATE,'active',NOW(),NOW())`, [empId, deptId]);
    await pg.query(`INSERT INTO users (id, employee_id, login, login_key, password_hash, status, created_at, updated_at) VALUES ($1,$2,'adm','adm','syn','active',NOW(),NOW())`, [adminId, empId]);
    await pg.query(`INSERT INTO users (id, login, login_key, password_hash, status, created_at, updated_at) VALUES ($1,'ops','ops','syn','active',NOW(),NOW()),($2,'rep','rep','syn','active',NOW(),NOW())`, [opsId, repId]);

    const admin = { userId: adminId, role: 'admin', appCode: 'web', permissionCodes: ['users.manage', 'finance.manage', 'directory.manage', 'maintenance.manage', 'payroll.manage', 'workshop.production', 'approvals.manage', 'conflicts.manage', 'diagnostics.read'] };
    const ops = { userId: opsId, role: 'operations', appCode: 'web', permissionCodes: ['workshop.production'] };
    const rep = { userId: repId, role: 'rep', appCode: 'rep-android', permissionCodes: ['visit.create', 'maintenance.work.read'] };

    // Seed a workshop order whose accepted_scope maliciously holds a price field + material purchase + broadcast notification
    const clientId = randomUUID();
    const qtId = randomUUID();
    const qvId = randomUUID();
    const matId = randomUUID();
    await pg.query(`INSERT INTO clients (id, client_code, name, status, created_at, updated_at) VALUES ($1,'RB-1','عميل أمان','active',NOW(),NOW())`, [clientId]);
    await pg.query(`INSERT INTO quotations (id, client_id, display_number, status, created_by, created_at, version) VALUES ($1,$2,'QT-RB-1','converted',$3,NOW(),1)`, [qtId, clientId, adminId]);
    await pg.query(`INSERT INTO quote_versions (id, quotation_id, version, status, created_at, created_by) VALUES ($1,$2,1,'approved',NOW(),$3)`, [qvId, qtId, adminId]);
    await pg.query(`INSERT INTO workshop_orders (id, approved_quote_version_id, display_number, status, accepted_scope, approved_at, created_by, version)
      VALUES ($1,$2,'WO-RB-1','queued','{"itemDescription":"لوحة أكريليك","quantity":5,"unitPricePiasters":99000,"profitMargin":50}'::jsonb,NOW(),$3,1)`, [randomUUID(), qvId, adminId]);
    await pg.query(`INSERT INTO materials (id, code, name, unit, status, created_at, updated_at) VALUES ($1,'M-RB','أكريليك','sheet','active',NOW(),NOW())`, [matId]);
    await pg.query(`INSERT INTO workshop_material_purchases (id, material_id, quantity, unit, total_piasters, unit_cost_piasters, paid_from, purchased_at, status, operation_id, created_by, created_at)
      VALUES ($1,$2,2,'sheet',250000,125000,'treasury',NOW(),'posted',$3,$4,NOW())`, [randomUUID(), matId, randomUUID(), adminId]);
    await pg.query(`INSERT INTO notifications (id, recipient_user_id, app_code, event_type, payload, created_at)
      VALUES ($1,NULL,'web','admin.finance_alert','{"secret":true}'::jsonb,NOW())`, [randomUUID()]);

    // 1. Workshop supervisor (operations) MUST receive 403 on ALL financial/admin endpoints
    for (const [label, fn] of [
      ['listWorkshopExtraCosts', () => listWorkshopExtraCosts(pg, ops)],
      ['listSalesInvoicesOverview', () => listSalesInvoicesOverview(pg, ops)],
      ['getTreasuryOverview', () => getTreasuryOverview(pg, ops)],
      ['getGeneralLedgerOverview', () => getGeneralLedgerOverview(pg, ops)],
      ['getPurchasesOverview', () => getPurchasesOverview(pg, ops)],
      ['getAttendanceOverview', () => getAttendanceOverview(pg, ops)],
      ['getSupervisorRadar', () => getSupervisorRadar(pg, ops)],
      ['getSystemSettingsOverview', () => getSystemSettingsOverview(pg, ops)],
      ['getCommandCenterSummary', () => getCommandCenterSummary(pg, ops)],
      ['quickCreateClient', () => quickCreateClient(pg, ops, { name: 'X', phone: '01011112222' })],
      ['getClientUnifiedProfile', () => getClientUnifiedProfile(pg, ops, clientId)]
    ]) {
      await assert.rejects(fn, (err) => err.status === 403, `operations MUST get 403 on ${label}`);
    }

    // 2. Workshop supervisor sees NO prices/purchases in allowed workshop reads
    const opsOverview = await getDashboardOverview(pg, ops);
    assert.equal(opsOverview.finance, null);
    assert.equal('clients' in opsOverview.operations, false);
    assert.equal('pending_approvals' in opsOverview.operations, false);

    const opsOrders = await listWorkshopOrdersAdmin(pg, ops);
    assert.equal(opsOrders.orders.length, 1);
    assert.equal(opsOrders.orders[0].accepted_scope.itemDescription, 'لوحة أكريليك');
    assert.equal('unitPricePiasters' in opsOrders.orders[0].accepted_scope, false, 'Price must be stripped for operations');
    assert.equal('profitMargin' in opsOrders.orders[0].accepted_scope, false, 'Margin must be stripped for operations');

    const opsCutTemplates = await getCutPlanTemplatesOverview(pg, ops);
    assert.equal(opsCutTemplates.workshopPurchases.length, 0, 'Purchase prices MUST NOT leak to operations');

    const opsNotifs = await getNotificationsOverview(pg, ops);
    assert.equal(opsNotifs.notifications.length, 0, 'Global admin broadcast MUST NOT leak to operations');

    // 3. Field Rep MUST get 403 on financial, workshop, and admin endpoints
    for (const [label, fn] of [
      ['listWorkshopExtraCosts', () => listWorkshopExtraCosts(pg, rep)],
      ['listSalesInvoicesOverview', () => listSalesInvoicesOverview(pg, rep)],
      ['getTreasuryOverview', () => getTreasuryOverview(pg, rep)],
      ['listWorkshopOrdersAdmin', () => listWorkshopOrdersAdmin(pg, rep)],
      ['getCutPlanTemplatesOverview', () => getCutPlanTemplatesOverview(pg, rep)],
      ['getGeneralLedgerOverview', () => getGeneralLedgerOverview(pg, rep)],
      ['getPurchasesOverview', () => getPurchasesOverview(pg, rep)],
      ['getSystemSettingsOverview', () => getSystemSettingsOverview(pg, rep)],
      ['getCommandCenterSummary', () => getCommandCenterSummary(pg, rep)]
    ]) {
      await assert.rejects(fn, (err) => err.status === 403, `rep MUST get 403 on ${label}`);
    }

    // 4. Administrator gets full authorized access including extra costs, purchases, prices, broadcasts
    assert.ok(Array.isArray((await listWorkshopExtraCosts(pg, admin)).extraCosts));
    assert.equal((await getCutPlanTemplatesOverview(pg, admin)).workshopPurchases.length, 1);
    assert.equal((await listWorkshopOrdersAdmin(pg, admin)).orders[0].accepted_scope.unitPricePiasters, 99000);
    assert.equal((await getNotificationsOverview(pg, admin)).notifications.length, 1);
  } finally {
    await pg.close();
  }
});
