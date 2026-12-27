import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { PGlite } from '@electric-sql/pglite';
import { createApiHandler } from '../../apps/api/server.mjs';
import { createV3ApiIntegrations } from '../../apps/api/integrations.mjs';
import { seedSystemAuthorization } from '../../src/auth/authorization-seed.mjs';
import { createSession, hashPassword, resolveBearerPrincipal } from '../../src/auth/sessions.mjs';
import { createV3OperationDispatcher } from '../../src/sync/v3-operation-dispatcher.mjs';
import { applyPendingSqlMigrations } from '../../src/db/sql-migrations.mjs';

const env = {
  MADAR_V3_MODE: 'local-test',
  MADAR_V3_HOST: '127.0.0.1',
  MADAR_V3_API_PORT: '4174',
  MADAR_V3_WEB_PORT: '4173',
  MADAR_V3_DATA_ROOT: './.local-data'
};

const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql',
  'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql',
  'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];

async function callApi(handler, method, url, token, body = null) {
  const payload = body ? JSON.stringify(body) : null;
  const request = Readable.from(payload ? [Buffer.from(payload)] : []);
  request.method = method;
  request.url = url;
  request.headers = {
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(payload ? { 'content-type': 'application/json' } : {})
  };
  const response = {
    writeHead(status, headers) { this.statusCode = status; this.headers = headers; },
    end(chunk) { this.body = chunk ? String(chunk) : ''; }
  };
  await handler(request, response);
  return response;
}

function op(command, entityType, entityId, payload, operationId = randomUUID(), baseVersion = null) {
  return {
    command,
    envelope: {
      operationId,
      entityType,
      entityId,
      schemaVersion: 1,
      baseVersion,
      occurredAt: '2026-12-15T10:00:00.000Z'
    },
    payload
  };
}

async function setupWorkshopFixture() {
  const pg = new PGlite();
  for (const file of schemaFiles) {
    await pg.exec(await readFile(resolve(process.cwd(), 'db/design', file), 'utf8'));
  }
  await applyPendingSqlMigrations(pg);
  await seedSystemAuthorization(pg);

  const deptId = '31000000-0000-4000-8000-000000000001';
  const adminEmpId = '31000000-0000-4000-8000-000000000002';
  const workerEmpId = '31000000-0000-4000-8000-000000000003';
  const adminUserId = '31000000-0000-4000-8000-000000000004';
  const workerUserId = '31000000-0000-4000-8000-000000000005';
  const adminDeviceId = '31000000-0000-4000-8000-000000000006';
  const workerDeviceId = '31000000-0000-4000-8000-000000000007';

  await pg.query("INSERT INTO departments (id, code, name, created_at, updated_at) VALUES ($1, 'WRK', 'الورشة', NOW(), NOW())", [deptId]);
  await pg.query(
    "INSERT INTO employees (id, department_id, employee_code, full_name, status, created_at, updated_at) VALUES ($1,$2,'ADM-31','مدير الورشة','active',NOW(),NOW()), ($3,$2,'WRK-31','فني الورشة','active',NOW(),NOW())",
    [adminEmpId, deptId, workerEmpId]
  );
  const pwHash = await hashPassword('Slice03Secure!12345');
  await pg.query(
    "INSERT INTO users (id, employee_id, login, login_key, password_hash, status, created_at, updated_at) VALUES ($1,$2,'slice03admin','slice03admin',$3,'active',NOW(),NOW()), ($4,$5,'slice03worker','slice03worker',$3,'active',NOW(),NOW())",
    [adminUserId, adminEmpId, pwHash, workerUserId, workerEmpId]
  );
  await pg.query("INSERT INTO app_access (user_id, app_code, enabled, changed_at) VALUES ($1,'web',TRUE,NOW()), ($2,'web',TRUE,NOW())", [adminUserId, workerUserId]);
  await pg.query("INSERT INTO user_roles (user_id, role_id, app_code, valid_from) SELECT $1, id, 'web', NOW() - INTERVAL '1 minute' FROM roles WHERE code='admin'", [adminUserId]);
  await pg.query("INSERT INTO user_roles (user_id, role_id, app_code, valid_from) SELECT $1, id, 'web', NOW() - INTERVAL '1 minute' FROM roles WHERE code='operations'", [workerUserId]);
  await pg.query(
    "INSERT INTO devices (id, owner_user_id, app_code, platform, installation_id, status, approved_at, created_at) VALUES ($1,$2,'web','web','slice03-admin-web','approved',NOW(),NOW()), ($3,$4,'web','web','slice03-worker-web','approved',NOW(),NOW())",
    [adminDeviceId, adminUserId, workerDeviceId, workerUserId]
  );

  await pg.query("INSERT INTO accounting_periods (id, month, status, created_at) VALUES ('31000000-0000-4000-8000-000000000030','2026-12','open',NOW())");
  const clientId = '31000000-0000-4000-8000-000000000031';
  await pg.query("INSERT INTO clients (id,client_code,name,status,created_at,updated_at) VALUES ($1,'S03-C','Synthetic client','active',NOW(),NOW())", [clientId]);
  const accIds = {
    receivable: '31000000-0000-4000-8000-000000000041',
    revenue: '31000000-0000-4000-8000-000000000042',
    tax: '31000000-0000-4000-8000-000000000043',
    cash: '31000000-0000-4000-8000-000000000044'
  };
  await pg.query(
    "INSERT INTO accounts (id, code, name, account_type, active, created_at) VALUES ($1,'1100','ذمم العملاء','asset',TRUE,NOW()),($2,'4100','إيراد البيع','revenue',TRUE,NOW()),($3,'2200','ضريبة القيمة المضافة','liability',TRUE,NOW()),($4,'1000','خزنة التشغيل','asset',TRUE,NOW())",
    [accIds.receivable, accIds.revenue, accIds.tax, accIds.cash]
  );
  await pg.query(
    "INSERT INTO account_mappings (id, mapping_key, account_id, approved, updated_at) VALUES ('31000000-0000-4000-8000-000000000051','accounts_receivable',$1,TRUE,NOW()),('31000000-0000-4000-8000-000000000052','sales_revenue',$2,TRUE,NOW()),('31000000-0000-4000-8000-000000000053','sales_tax_payable',$3,TRUE,NOW()),('31000000-0000-4000-8000-000000000054','treasury_cash',$4,TRUE,NOW())",
    [accIds.receivable, accIds.revenue, accIds.tax, accIds.cash]
  );

  const adminLogin = await createSession(pg, {
    login: 'slice03admin', password: 'Slice03Secure!12345', appCode: 'web',
    installationId: 'slice03-admin-web', platform: 'web'
  });
  const workerLogin = await createSession(pg, {
    login: 'slice03worker', password: 'Slice03Secure!12345', appCode: 'web',
    installationId: 'slice03-worker-web', platform: 'web'
  });
  const adminPrincipal = await resolveBearerPrincipal(pg, { headers: { authorization: `Bearer ${adminLogin.accessToken}` } });
  const workerPrincipal = await resolveBearerPrincipal(pg, { headers: { authorization: `Bearer ${workerLogin.accessToken}` } });
  const integrations = createV3ApiIntegrations(pg, { env });
  const handler = createApiHandler(env, integrations);
  const dispatch = createV3OperationDispatcher(pg);

  return {
    pg,
    handler,
    dispatch,
    adminToken: adminLogin.accessToken,
    workerToken: workerLogin.accessToken,
    adminPrincipal,
    workerPrincipal,
    clientId,
    workerEmpId
  };
}

test('Slice 03: operations web role executes workshop commands, gets 403 on all financial routes, and sees zero price fields in listWorkerOrders', async () => {
  const fixture = await setupWorkshopFixture();
  try {
    assert.equal(fixture.workerPrincipal.role, 'operations');
    assert.equal(fixture.workerPrincipal.appCode, 'web');
    const financialRoutes = [
      ['POST', '/api/v3/pricing/calculate', { complexity: 'standard', materials: [], pricingCosts: {} }],
      ['POST', '/api/v3/pricing/quotes', {}],
      ['GET', '/api/v3/sales/quotations', null],
      ['GET', '/api/v3/sales/invoices', null],
      ['GET', '/api/v3/sales/overdue', null],
      ['GET', '/api/v3/treasury/overview', null],
      ['GET', '/api/v3/finance/profitability', null],
      ['GET', '/api/v3/payroll/overview', null]
    ];
    for (const [method, url, body] of financialRoutes) {
      const res = await callApi(fixture.handler, method, url, fixture.workerToken, body);
      assert.equal(res.statusCode, 403, `Expected 403 for operations on ${method} ${url}, got ${res.statusCode}: ${res.body}`);
    }

    const quoteId = '31000000-0000-4000-8000-000000000101';
    const r1 = await fixture.dispatch(fixture.adminPrincipal, [op('quotation.create', 'quotation', quoteId, {
      clientId: fixture.clientId, displayNumber: 'Q-S03-01', description: 'لوحة صاج 2×1 متر', quantity: 2, unitPricePiasters: 150000
    })]);
    assert.equal(r1.results[0].response?.status, 'applied', JSON.stringify(r1.results[0]));
    const r2 = await fixture.dispatch(fixture.adminPrincipal, [op('quotation.present', 'quotation', quoteId, { quotationId: quoteId })]);
    assert.equal(r2.results[0].response?.status, 'applied');
    const r3 = await fixture.dispatch(fixture.adminPrincipal, [op('quotation.approve', 'quotation', quoteId, {
      quotationId: quoteId, stageNames: ['design', 'cut'], depositExemptionReason: 'موافقة اختبار الصلاحيات'
    })]);
    assert.equal(r3.results[0].response?.status, 'applied');

    const ordersRes = await callApi(fixture.handler, 'GET', '/api/v3/workshop/orders', fixture.workerToken);
    assert.equal(ordersRes.statusCode, 200);
    assert.doesNotMatch(ordersRes.body, /price|cost|piasters|total|300000|150000/i);
  } finally {
    await fixture.pg.close();
  }
});

test('Slice 03: full lifecycle Quote Approved -> Work Order -> Stages + Timer -> Extra Cost -> Delivery -> Invoice', async () => {
  const fixture = await setupWorkshopFixture();
  try {
    const quoteId = '31000000-0000-4000-8000-000000000201';
    await fixture.dispatch(fixture.adminPrincipal, [op('quotation.create', 'quotation', quoteId, {
      clientId: fixture.clientId, displayNumber: 'Q-S03-02', description: 'كابينة ATM ستانلس', quantity: 1, unitPricePiasters: 500000
    })]);
    await fixture.dispatch(fixture.adminPrincipal, [op('quotation.present', 'quotation', quoteId, { quotationId: quoteId })]);
    const approve = await fixture.dispatch(fixture.adminPrincipal, [op('quotation.approve', 'quotation', quoteId, {
      quotationId: quoteId, stageNames: ['design', 'cut'], responsibleEmployeeId: fixture.workerEmpId, depositExemptionReason: 'موافقة اختبار الدورة'
    })]);
    assert.equal(approve.results[0].response?.status, 'applied', JSON.stringify(approve.results[0]));
    const workOrderId = approve.results[0].response?.details?.workOrderId;
    const invoiceId = approve.results[0].response?.details?.invoiceId;
    assert.ok(workOrderId);
    assert.ok(invoiceId);

    const accept = await fixture.dispatch(fixture.workerPrincipal, [op('workshop.order.accept', 'workshop_order', workOrderId, { workOrderId }, randomUUID(), 1)]);
    assert.equal(accept.results[0].response?.status, 'applied', JSON.stringify(accept.results[0]));

    const startTimer = await fixture.dispatch(fixture.workerPrincipal, [op('workshop.session.start', 'workshop_order', workOrderId, { workOrderId }, randomUUID(), 2)]);
    assert.equal(startTimer.results[0].response?.status, 'applied', JSON.stringify(startTimer.results[0]));

    for (const stageName of ['design', 'cut']) {
      const sStart = await fixture.dispatch(fixture.workerPrincipal, [op('workshop.stage.start', 'workshop_order', workOrderId, { workOrderId, stageName })]);
      assert.equal(sStart.results[0].response?.status, 'applied', JSON.stringify(sStart.results[0]));
      const sComp = await fixture.dispatch(fixture.workerPrincipal, [op('workshop.stage.complete', 'workshop_order', workOrderId, { workOrderId, stageName })]);
      assert.equal(sComp.results[0].response?.status, 'applied', JSON.stringify(sComp.results[0]));
    }

    const extraSubmitOpId = randomUUID();
    const extraSubmit = await fixture.dispatch(fixture.workerPrincipal, [op('workshop.extra-cost.submit', 'workshop_order', workOrderId, {
      category: 'نقل إضافي', amountPiasters: 25000
    }, extraSubmitOpId)]);
    assert.equal(extraSubmit.results[0].response?.status, 'applied', JSON.stringify(extraSubmit.results[0]));
    const submittedExtraCostId = (await fixture.pg.query('SELECT id FROM order_extra_costs WHERE operation_id=$1', [extraSubmitOpId])).rows[0]?.id;
    assert.ok(submittedExtraCostId);

    const extraApprove = await fixture.dispatch(fixture.adminPrincipal, [op('workshop.extra-cost.approve', 'order_extra_cost', submittedExtraCostId, {
      extraCostId: submittedExtraCostId, customerSharePiasters: 25000, invoiceDate: '2026-12-15'
    })]);
    assert.equal(extraApprove.results[0].response?.status, 'applied', JSON.stringify(extraApprove.results[0]));
    assert.ok(extraApprove.results[0].response?.details?.additionalInvoiceId);

    const pauseTimer = await fixture.dispatch(fixture.workerPrincipal, [op('workshop.session.pause', 'workshop_order', workOrderId, { workOrderId })]);
    assert.equal(pauseTimer.results[0].response?.status, 'applied', JSON.stringify(pauseTimer.results[0]));

    const orderComplete = await fixture.dispatch(fixture.workerPrincipal, [op('workshop.order.complete', 'workshop_order', workOrderId, { workOrderId })]);
    assert.equal(orderComplete.results[0].response?.status, 'applied', JSON.stringify(orderComplete.results[0]));

    const deliver = await fixture.dispatch(fixture.adminPrincipal, [op('workshop.delivery.confirm', 'workshop_order', workOrderId, {
      deliveredQuantity: '1', customerAccepted: true
    })]);
    assert.equal(deliver.results[0].response?.status, 'applied', JSON.stringify(deliver.results[0]));
  } finally {
    await fixture.pg.close();
  }
});
