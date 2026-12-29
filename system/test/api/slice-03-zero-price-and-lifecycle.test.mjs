import test from 'node:test';
import { seedWorkshopQualityPhoto } from '../helpers/synthetic-workshop-quality.mjs';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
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
import { createFileDownloadTransfer, getFileDownloadTransfer, readFileDownloadChunk } from '../../src/files/file-transfer-service.mjs';
import sharp from 'sharp';
import { File } from 'node:buffer';
import { exerciseQuotationUi } from '../helpers/exercise-quotation-ui.mjs';
import { createWorkshopUiDriver } from '../helpers/exercise-workshop-ui.mjs';
import { exerciseClientQuoteUi } from '../helpers/exercise-client-quote-ui.mjs';
import { createMemoryFileStores } from '../helpers/memory-file-stores.mjs';
import { getWorkshopCostComparison } from '../../src/workshop/cost-comparison-service.mjs';
import { mergeClients } from '../../src/maintenance/client-master-service.mjs';
import { exerciseV5WorkshopUi } from '../helpers/exercise-v5-workshop-ui.mjs';
import { exerciseShipmentFinanceUi } from '../helpers/exercise-shipment-finance-ui.mjs';
import { exerciseAccountMappingUi } from '../helpers/exercise-account-mapping-ui.mjs';
import { allocateCostFromUi, decideCostFromUi } from '../helpers/exercise-workshop-cost-ui.mjs';
import { exerciseStockPostUi } from '../helpers/exercise-stock-post-ui.mjs';
import { getOperationReceipt } from '../../src/sync/operation-receipt-service.mjs';
import { getV5WorkflowsOverview } from '../../src/finance/v5-persistence-service.mjs';
import { createManualOffcut } from '../../src/finance/offcut-service.mjs';
import { cancelWorkshopOrderWithSettlement } from '../../src/workshop/work-order-service.mjs';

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

async function callApi(handler, method, url, token, body = null, extraHeaders = {}) {
  const binary = ArrayBuffer.isView(body);
  const payload = binary ? Buffer.from(body) : body ? JSON.stringify(body) : null;
  const request = Readable.from(payload ? [Buffer.from(payload)] : []);
  request.method = method;
  request.url = url;
  request.headers = {
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(payload && !binary ? { 'content-type': 'application/json' } : {}),
    ...extraHeaders
  };
  const response = {
    writeHead(status, headers) { this.statusCode = status; this.headers = headers; },
    end(chunk) {
      this.rawBody = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk || '');
      this.body = this.rawBody.toString('utf8');
    }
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
  const stores = createMemoryFileStores();
  const integrations = createV3ApiIntegrations(pg, { env, fileStore: stores.files, transferStagingStore: stores.staging });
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
    stores,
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

    const startOrder=await fixture.dispatch(fixture.workerPrincipal,[op('workshop.order.start','workshop_order',workOrderId,{workOrderId},randomUUID(),2)]);
    assert.equal(startOrder.results[0].response?.status,'applied',JSON.stringify(startOrder.results[0]));

    const startTimer = await fixture.dispatch(fixture.workerPrincipal, [op('workshop.session.start', 'workshop_order', workOrderId, { workOrderId }, randomUUID(), 3)]);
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
    const items = (await fixture.pg.query('SELECT id,quantity::text AS quantity FROM quote_items WHERE quote_version_id=(SELECT approved_quote_version_id FROM workshop_orders WHERE id=$1)', [workOrderId])).rows;
    for (const item of items) {
      const result = await fixture.dispatch(fixture.workerPrincipal, [op('workshop.production.record', 'workshop_order', workOrderId,
        { quoteItemId: item.id, kind: 'produced', quantity: item.quantity, reason: 'Synthetic verified output' })]);
      assert.equal(result.results[0].response?.status, 'applied', JSON.stringify(result.results[0]));
    }

    const photoFileId = await seedWorkshopQualityPhoto(fixture.pg, workOrderId, fixture.adminPrincipal.userId);
    const quality = await fixture.dispatch(fixture.adminPrincipal, [op('workshop.quality.decide', 'workshop_order', workOrderId, {
      decision:'approved', photoFileId, reason:'Synthetic quality passed'
    })]);
    assert.equal(quality.results[0].response?.status, 'applied', JSON.stringify(quality.results[0]));

    const deliver = await fixture.dispatch(fixture.adminPrincipal, [op('workshop.delivery.confirm', 'workshop_order', workOrderId, {
      deliveredQuantity: '1', customerAccepted: true
    })]);
    assert.equal(deliver.results[0].response?.status, 'applied', JSON.stringify(deliver.results[0]));
  } finally {
    await fixture.pg.close();
  }
});

test('R11 quotation actions: provisional draft, rejection, price modes and prior acceptance',async()=>{
  const f=await setupWorkshopFixture();
  let lastOperation;
  const request=async(path,options={})=>{
    if(path==='/api/v3/sync/push')lastOperation=JSON.parse(options.body).operations[0];
    const r=await callApi(f.handler,options.method||'GET',path,f.adminToken,options.body?JSON.parse(options.body):null);
    if(r.statusCode>=400)throw new Error(JSON.parse(r.body).error.message);
    return JSON.parse(r.body);
  };
  const submit=async(command,type,id,payload)=>{
    const r=(await f.dispatch(f.adminPrincipal,[op(command,type,id,JSON.parse(JSON.stringify(payload)))])).results[0];
    if(r.response?.status!=='applied')throw new Error(r.response?.errorCode||r.error?.code||'rejected');
    return r.response;
  };
  const listing=async id=>(await request('/api/v3/sales/quotations')).quotations.find(q=>q.id===id);
  try {
    const a=randomUUID(),b=randomUUID(),q=randomUUID();
    await f.pg.query("INSERT INTO materials(id,code,name,unit,status,created_at,updated_at) VALUES ($1,'R11-A','Acrylic','sheet','active',NOW(),NOW()),($2,'R11-B','Wood','sheet','active',NOW(),NOW())",[a,b]);
    const options={materialId:a,secondMaterialId:b,clientId:null,quoteId:q,apiRequest:request,submitOperation:submit};
    assert.match(await exerciseQuotationUi({...options,estimateApproved:false,expectFailure:true}),/MATERIAL_ESTIMATE_APPROVAL_REQUIRED/);
    assert.equal((await f.pg.query('SELECT id FROM quotations WHERE id=$1',[q])).rows.length,0);
    await exerciseQuotationUi(options);
    assert.equal((await f.pg.query('SELECT client_id FROM quotations WHERE id=$1',[q])).rows[0].client_id,null);
    const ui=await createWorkshopUiDriver(request,[],null,f.adminPrincipal.userId);
    await assert.rejects(()=>ui.quoteAction('present', {id:q}),/QUOTE_CLIENT_REQUIRED/);
    await submit('quotation.client.change','quotation',q,{quotationId:q,clientId:f.clientId});
    for(const id of [a,b]) for(const [kind,price] of [['reference',100000],['actual',100000]]) {
      await f.pg.query("INSERT INTO material_prices(id,material_id,price_kind,price_piasters,unit,effective_from,approved_by,operation_id) VALUES ($1,$2,$3,$4,'sheet',NOW(),$5,$6)",
        [randomUUID(),id,kind,price,f.adminPrincipal.userId,randomUUID()]);
    }
    await ui.quoteAction('present',await listing(q));
    const first=(await listing(q)).versions[0].id;
    await ui.quoteAction('reject',await listing(q),{reason:'العميل طلب تعديل المقاسات'});
    assert.equal((await f.pg.query('SELECT rejection_reason FROM quotations WHERE id=$1',[q])).rows[0].rejection_reason,'العميل طلب تعديل المقاسات');
    await ui.quoteAction('revise',await listing(q),{validUntil:''});
    const v=Number((await f.pg.query('SELECT version FROM quotations WHERE id=$1',[q])).rows[0].version);
    await exerciseQuotationUi({...options,clientId:f.clientId,draft:{id:q,version:v},referencePrice:'1500',actualPrice:'1200'});
    await ui.quoteAction('present',await listing(q));
    for(const id of [a,b]) await f.pg.query("UPDATE material_prices SET price_piasters=CASE price_kind WHEN 'reference' THEN 180000 ELSE 140000 END WHERE material_id=$1",[id]);
    await ui.quoteAction('clone',await listing(q),{displayNumber:'R11-OLD',priceMode:'old'});
    const cloneReplay=await callApi(f.handler,'POST','/api/v3/sync/push',f.adminToken,{operations:[lastOperation]});
    assert.equal(JSON.parse(cloneReplay.body).results[0].response?.duplicate,true);
    assert.equal((await f.pg.query("SELECT id FROM quotations WHERE display_number='R11-OLD'")).rows[0].id,lastOperation.envelope.entityId);
    await ui.quoteAction('clone',await listing(q),{displayNumber:'R11-CURRENT',priceMode:'current'});
    const snapshots=(await f.pg.query(`SELECT q.display_number,s.input_snapshot,s.total_cost_piasters::text AS cost FROM quotations q
      JOIN quote_versions v ON v.quotation_id=q.id JOIN cost_snapshots s ON s.id=v.selected_cost_snapshot_id
      WHERE q.display_number IN ('R11-OLD','R11-CURRENT')`)).rows;
    assert.equal(snapshots.length,2);
    assert.ok(BigInt(snapshots.find(s=>s.display_number==='R11-CURRENT').cost)>BigInt(snapshots.find(s=>s.display_number==='R11-OLD').cost));
    await f.pg.query('UPDATE material_prices SET effective_to=NOW() WHERE material_id=$1',[a]);
    await ui.quoteAction('clone',await listing(q),{displayNumber:'R11-MISSING',priceMode:'current'},true);
    assert.equal((await f.pg.query("SELECT COUNT(*)::int AS n FROM quotations WHERE display_number='R11-MISSING'")).rows[0].n,0);
    const quote=await listing(q);
    await ui.quoteWithVersions(q,quote.versions,{quoteVersionId:first,depositEgp:'0',depositExemptionReason:'اعتماد اختبار'});
    const order=(await f.pg.query('SELECT approved_quote_version_id FROM workshop_orders WHERE approved_quote_version_id IN (SELECT id FROM quote_versions WHERE quotation_id=$1)',[q])).rows;
    assert.equal(order.length,1);assert.equal(order[0].approved_quote_version_id,first);
    const denied=(await f.dispatch(f.workerPrincipal,[op('quotation.clone','quotation',randomUUID(),{sourceQuotationId:q,displayNumber:'DENIED',priceMode:'old'})])).results[0];
    assert.ok(denied.error||denied.response?.status==='rejected');
    assert.equal((await f.pg.query("SELECT COUNT(*)::int AS n FROM quotations WHERE display_number='DENIED'")).rows[0].n,0);
  } finally {await f.pg.close();}
});

test('R11 client merge: conflict details, rollback, preserved documents and retry',async()=>{
  const f=await setupWorkshopFixture();
  const request=async(path,options={})=>{
    const r=await callApi(f.handler,options.method||'GET',path,f.adminToken,options.body?JSON.parse(options.body):null);
    const body=JSON.parse(r.body);
    if(r.statusCode>=400){const e=new Error(body.error.message);e.details=body.error.details;e.code=body.error.code;throw e;}
    return body;
  };
  const create=(name,phone,branch)=>request('/api/v3/clients/quick',{method:'POST',body:JSON.stringify({name,phone,branches:branch?[branch]:[]})});
  try {
    const target=await create('R11 target','01055550101',{label:'HQ',address:'Cairo'});
    const source=await create('R11 source','01255550102',{label:'HQ',address:'Cairo'});
    const third=await create('R11 third','01155550103');
    const ta=target.id,so=source.id;
    await f.pg.query("UPDATE clients SET phone='01255550102' WHERE id=$1",[third.id]);
    await f.pg.query(`INSERT INTO areas(id,client_id,name,normalized_name,status,created_at,updated_at)
      VALUES ($1,$2,'Area','area','active',NOW(),NOW()),($3,$4,'Area','area','active',NOW(),NOW())`,[randomUUID(),ta,randomUUID(),so]);
    await f.pg.query("INSERT INTO maintenance_cycles(id,client_id,month,status,created_at) VALUES ($1,$2,'2026-01','open',NOW()),($3,$4,'2026-01','open',NOW())",[randomUUID(),ta,randomUUID(),so]);
    await f.pg.query(`INSERT INTO machines(id,client_id,code,status,created_at,updated_at)
      VALUES ($1,$2,'M1','active',NOW(),NOW()),($3,$4,'M1','active',NOW(),NOW())`,[randomUUID(),ta,randomUUID(),so]);
    await f.pg.query(`INSERT INTO report_versions(id,client_id,month,report_kind,version,status,operation_id,request_fingerprint,created_at)
      VALUES ($1,$2,'2026-01','pdf',1,'generated',$3,$4,NOW()),($5,$6,'2026-01','pdf',1,'generated',$7,$4,NOW())`,
      [randomUUID(),ta,randomUUID(),'a'.repeat(64),randomUUID(),so,randomUUID()]);
    await f.pg.query("INSERT INTO maintenance_revenues(id,client_id,month,amount_piasters,operation_id,created_at) VALUES ($1,$2,'2026-01',100,$3,NOW()),($4,$5,'2026-01',200,$6,NOW())",[randomUUID(),ta,randomUUID(),randomUUID(),so,randomUUID()]);
    const invoice=randomUUID(),payment=randomUUID();
    await f.pg.query("INSERT INTO invoices(id,document_number,kind,client_id,status,subtotal_piasters,total_piasters,created_at,issued_at,created_by) VALUES ($1,'R11-INV','sales',$2,'partially_paid',10000,10000,NOW(),NOW(),$3)",[invoice,so,f.adminPrincipal.userId]);
    await f.pg.query("INSERT INTO payments(id,client_id,method,amount_piasters,received_at,operation_id,status) VALUES ($1,$2,'cash',3000,NOW(),$3,'posted')",[payment,so,randomUUID()]);
    await f.pg.query("INSERT INTO payment_allocations(id,payment_id,invoice_id,amount_piasters,operation_id,created_at) VALUES ($1,$2,$3,3000,$4,NOW())",[randomUUID(),payment,invoice,randomUUID()]);
    const ui=await exerciseClientQuoteUi({apiRequest:request,clientId:ta,sourceId:so,expectMergeConflict:true});
    for(const label of ['فرع','منطقة','دورة صيانة','ماكينة','تقرير','إيراد','رقم هاتف']) assert.ok(ui.errorText.includes(label),label);
    assert.equal((await f.pg.query('SELECT client_id FROM invoices WHERE id=$1',[invoice])).rows[0].client_id,so);
    assert.equal((await f.pg.query('SELECT deleted_at FROM clients WHERE id=$1',[so])).rows[0].deleted_at,null);
    // Resolve ambiguous synthetic records explicitly, preserving both histories.
    await f.pg.query("UPDATE clients SET phone='01155550103' WHERE id=$1",[third.id]);
    await f.pg.query("UPDATE client_branches SET label='Other',address='Giza' WHERE client_id=$1",[so]);
    await f.pg.query("UPDATE areas SET normalized_name='other' WHERE client_id=$1",[so]);
    await f.pg.query("UPDATE maintenance_cycles SET month='2026-02' WHERE client_id=$1",[so]);
    await f.pg.query("UPDATE machines SET code='M2' WHERE client_id=$1",[so]);
    await f.pg.query("UPDATE report_versions SET version=2 WHERE client_id=$1",[so]);
    await f.pg.query("UPDATE maintenance_revenues SET month='2026-02' WHERE client_id=$1",[so]);
    const failing={query:(...args)=>f.pg.query(...args),transaction:callback=>f.pg.transaction(tx=>callback({
      query:(sql,args)=>{if(/^UPDATE payments SET/.test(sql))throw new Error('synthetic interruption');return tx.query(sql,args);}
    }))};
    await assert.rejects(()=>mergeClients(failing,f.adminPrincipal,ta,{sourceClientId:so,reason:'Reviewed',confirmed:true}),/synthetic interruption/);
    assert.equal((await f.pg.query('SELECT client_id FROM invoices WHERE id=$1',[invoice])).rows[0].client_id,so);
    assert.equal((await f.pg.query('SELECT deleted_at FROM clients WHERE id=$1',[so])).rows[0].deleted_at,null);
    const merge=()=>request('/api/v3/clients/'+ta+'/merge',{method:'POST',body:JSON.stringify({sourceClientId:so,reason:'Reviewed',confirmed:true})});
    assert.equal((await merge()).status,'merged');
    await assert.rejects(merge,{code:'CLIENT_NOT_FOUND'});
    for(const [table,id] of [['invoices',invoice],['payments',payment],['client_branches',source.branches[0].id]]) {
      assert.equal((await f.pg.query('SELECT client_id FROM '+table+' WHERE id=$1',[id])).rows[0].client_id,ta);
    }
    const balance=(await f.pg.query('SELECT i.total_piasters-a.amount_piasters AS balance FROM invoices i JOIN payment_allocations a ON a.invoice_id=i.id WHERE i.id=$1',[invoice])).rows[0];
    assert.equal(Number(balance.balance),7000);
    for(const table of ['areas','maintenance_cycles','machines','report_versions','maintenance_revenues'])
      assert.equal((await f.pg.query('SELECT COUNT(*)::int AS n FROM '+table+' WHERE client_id=$1',[so])).rows[0].n,0,table);
  } finally {await f.pg.close();}
});

test('R10 client quote UI: phone history, merge, branch selection and version attachment isolation',async()=>{
  const f=await setupWorkshopFixture();
  const request=async(path,options={})=>{
    const r=await callApi(f.handler,options.method||'GET',path,f.adminToken,options.body?JSON.parse(options.body):null);
    assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return JSON.parse(r.body);
  };
  const submit=async(command,type,id,payload)=>{
    const r=(await f.dispatch(f.adminPrincipal,[op(command,type,id,JSON.parse(JSON.stringify(payload)))])).results[0];
    assert.equal(r.response?.status,'applied',command+' '+JSON.stringify(r));return r.response;
  };
  try {
    const target=await request('/api/v3/clients/quick',{method:'POST',body:JSON.stringify({name:'R10 target',phone:'01055550101',branches:[{label:'Main',address:'Cairo'}]})});
    const source=await request('/api/v3/clients/quick',{method:'POST',body:JSON.stringify({name:'R10 source',phone:'01255550102',branches:[{label:'Other',address:'Giza'}]})});
    const q=randomUUID();
    await submit('quotation.create','quotation',q,{clientId:f.clientId,displayNumber:'R10-Q',description:'Frame',quantity:2,unitPricePiasters:10000});
    const bytes=await sharp({create:{width:2,height:2,channels:3,background:'red'}}).png().toBuffer();
    const oldBytes=await sharp({create:{width:2,height:2,channels:3,background:'blue'}}).png().toBuffer();
    const raw=async(path,options={})=>{
      const r=await callApi(f.handler,options.method||'GET',path,f.adminToken,options.body,options.headers);
      return {ok:r.statusCode===200||r.statusCode===201,json:async()=>JSON.parse(r.body),
        arrayBuffer:async()=>r.rawBody.buffer.slice(r.rawBody.byteOffset,r.rawBody.byteOffset+r.rawBody.byteLength)};
    };
    const workshop=await createWorkshopUiDriver(request,[],raw,f.adminPrincipal.userId);
    const originalVersion=(await f.pg.query('SELECT id FROM quote_versions WHERE quotation_id=$1',[q])).rows[0].id;
    await workshop.upload(new File([oldBytes],'original.png',{type:'image/png'}),'quotation_version',originalVersion,'attachment');
    await f.pg.query("UPDATE files SET scan_state='accepted' WHERE sha256 IS NOT NULL");
    await submit('quotation.present','quotation',q,{quotationId:q});
    await submit('quotation.revise','quotation',q,{quotationId:q});
    const quote=(await request('/api/v3/sales/quotations')).quotations.find(x=>x.id===q);
    let downloaded;
    const driver=await exerciseClientQuoteUi({apiRequest:request,upload:workshop.upload,
      download:async(link,type,id)=>{downloaded=await workshop.download(link,type,id);},
      submit,clientId:target.id,sourceId:source.id,branchId:target.branches[0].id,quote,
      file:new File([bytes],'r10.png',{type:'image/png'})});
    const history=await request('/api/v3/clients/'+target.id+'/phone-history');
    assert.ok(history.mergeHistory.length>=2);
    const profile=await request('/api/v3/clients/'+target.id+'/profile');
    assert.ok(profile.branches.some(b=>b.address==='Giza'));
    assert.ok(profile.phones.some(p=>p.normalized_phone==='201255550102'));
    const saved=(await f.pg.query('SELECT client_id,client_branch_id FROM quote_versions WHERE id=$1',[driver.draftVersion])).rows[0];
    assert.equal(saved.client_id,target.id);assert.equal(saved.client_branch_id,target.branches[0].id);
    const links=await request('/api/v3/files/links?entityType=quotation_version&entityId='+driver.draftVersion);
    assert.equal(links.links.length,2);
    await f.pg.query("UPDATE files SET scan_state='accepted'");
    await driver.switchVersion(originalVersion);
    await driver.downloadDraft();
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),oldBytes);
    await driver.switchVersion(driver.draftVersion);
    await driver.downloadDraft(1);
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),bytes);
    await driver.detachDraft(1);
    assert.equal((await request('/api/v3/files/links?entityType=quotation_version&entityId='+driver.draftVersion)).links.length,1);
    assert.equal((await request('/api/v3/files/links?entityType=quotation_version&entityId='+originalVersion)).links.length,1);
    const materialId=randomUUID(),secondMaterialId=randomUUID();
    await f.pg.query("INSERT INTO materials (id,code,name,unit,status,created_at,updated_at) VALUES ($1,'R10-AC','Acrylic','sheet','active',NOW(),NOW()),($2,'R10-WD','Wood','sheet','active',NOW(),NOW())",[materialId,secondMaterialId]);
    const draftVersion=Number((await f.pg.query('SELECT version FROM quotations WHERE id=$1',[q])).rows[0].version);
    await exerciseQuotationUi({materialId,secondMaterialId,clientId:target.id,clientBranchId:target.branches[0].id,
      quoteId:q,draft:{id:q,version:draftVersion},apiRequest:request,submitOperation:submit});
    const priced=(await f.pg.query(`SELECT v.selected_cost_snapshot_id,COUNT(i.id)::int AS items FROM quote_versions v
      JOIN quote_items i ON i.quote_version_id=v.id WHERE v.id=$1 GROUP BY v.id`,[driver.draftVersion])).rows[0];
    assert.ok(priced.selected_cost_snapshot_id);assert.equal(priced.items,2);
    assert.equal((await request('/api/v3/files/links?entityType=quotation_version&entityId='+driver.draftVersion)).links.length,1);
    const stale=(await f.dispatch(f.adminPrincipal,[op('quotation.draft.save','quotation',q,{quotationId:q,expectedVersion:draftVersion,clientId:target.id,items:[{description:'Stale',quantity:1,unitPricePiasters:100}]})])).results[0];
    assert.equal(stale.response?.status,'rejected');
    for (const [method,path,body] of [
      ['GET','/api/v3/files/links?entityType=quotation_version&entityId='+driver.draftVersion,null],
      ['POST','/api/v3/clients/'+target.id+'/primary-phone',{phone:'01655550103',reason:'test',expectedVersion:2}],
      ['POST','/api/v3/clients/'+target.id+'/merge',{sourceClientId:source.id,reason:'test',confirmed:true}]
    ]) {const denied=await callApi(f.handler,method,path,f.workerToken,body);assert.equal(denied.statusCode,403,denied.body);}
  } finally {await f.pg.close();}
});

async function runOfflineWorkshopJourney(scenarioR15=false) {
  const f = await setupWorkshopFixture();
  const date = (await f.pg.query("SELECT (NOW() AT TIME ZONE 'Africa/Cairo')::date::text AS day")).rows[0].day;
  let uiToken = f.adminToken;
  let lastUiResponse;
  let lastUiOperation;
  let loseUploadResponse = true;
  let loseLinkResponse = true;
  let loseDownloadResponse = true;
  let losePaymentResponse = true;
  let lostPaymentOperation;
  const effects = [];
  const observed = (key, role, actual) => effects.push({key,role,actual});
  const ui = await createWorkshopUiDriver(async (path, options = {}) => {
    const response = await callApi(f.handler, options.method || 'GET', path, uiToken,
      options.body ? JSON.parse(options.body) : null);
    assert.ok(response.statusCode >= 200 && response.statusCode < 300, response.body);
    const body = JSON.parse(response.body);
    if (path.startsWith('/api/v3/files/') && path.endsWith('/links') && options.method === 'POST' && loseLinkResponse) {
      loseLinkResponse = false;
      throw new Error('Synthetic interruption after link commit');
    }
    if (path === '/api/v3/sync/push') {
      lastUiResponse = body.results[0].response;
      lastUiOperation = JSON.parse(options.body).operations[0];
      if (lastUiOperation.command === 'sales.payment.collect' && lastUiResponse?.status === 'applied' && losePaymentResponse) {
        losePaymentResponse = false;
        lostPaymentOperation = lastUiOperation;
        throw new Error('Synthetic interruption after payment commit');
      }
    }
    return body;
  }, [{ id: f.workerEmpId, code: 'WRK-31', name: 'عامل الاختبار' }], async (path, options = {}) => {
    const result = await callApi(f.handler, options.method || 'GET', path, uiToken, options.body, options.headers);
    if (result.statusCode === 200 && options.method === 'PUT' && loseUploadResponse) {
      loseUploadResponse = false;
      throw new Error('Synthetic interruption after chunk commit');
    }
    if (result.statusCode === 200 && options.method !== 'PUT' && loseDownloadResponse) {
      loseDownloadResponse = false;
      throw new Error('Synthetic interruption after download chunk');
    }
    return { ok: result.statusCode === 200, json: async () => JSON.parse(result.body),
      arrayBuffer: async () => result.rawBody.buffer.slice(result.rawBody.byteOffset, result.rawBody.byteOffset + result.rawBody.byteLength) };
  }, f.adminPrincipal.userId);
  const orderVersion = async (id) => Number((await f.pg.query('SELECT version FROM workshop_orders WHERE id=$1', [id])).rows[0].version);
  const orderClick = async (action, id, values = {}, extra = {}) =>
    ui.order(action, id, await orderVersion(id), values, extra);
  const orderState = async id => (await f.pg.query(`SELECT status, responsible_employee_id, received_at IS NOT NULL AS received,
    manufacturing_started_at IS NOT NULL AS started FROM workshop_orders WHERE id=$1`,[id])).rows[0];
  const replayAndDenyWorker = async (operation, denyWorker = true, token = f.adminToken) => {
    const replay=await callApi(f.handler,'POST','/api/v3/sync/push',token,{operations:[operation]});
    assert.equal(replay.statusCode,200,replay.body);
    assert.equal(JSON.parse(replay.body).results[0].response?.duplicate,true);
    if (!denyWorker) return;
    const denied=await callApi(f.handler,'POST','/api/v3/sync/push',f.workerToken,{
      operations:[{...operation,envelope:{...operation.envelope,operationId:randomUUID()}}]});
    const result=JSON.parse(denied.body).results?.[0];
    assert.ok(denied.statusCode===403 || (denied.statusCode===200 && (result?.error || result?.response?.status==='rejected')),denied.body);
  };
  const run = async (principal, command, type, id, payload) => {
    const result = (await f.dispatch(principal, [op(command, type, id, payload)])).results[0];
    assert.equal(result.response?.status, 'applied', JSON.stringify(result));
    return result.response.details;
  };
  try {
    const draftOperation = op('quotation.draft.autosave', 'quotation', randomUUID(), {
      draftKey: 'offline-test', payload: { products: [{ description: 'Synthetic draft' }] }, expectedVersion: null
    });
    const pushDraft = async (operation) => {
      const response = await callApi(f.handler, 'POST', '/api/v3/sync/push', f.adminToken, { operations: [operation] });
      assert.equal(response.statusCode, 200, response.body);
      return JSON.parse(response.body).results[0].response;
    };
    const savedDraft = await pushDraft(draftOperation);
    assert.equal(savedDraft.status, 'applied', JSON.stringify(savedDraft));
    assert.equal(savedDraft.details.version, 1);
    const replayedDraft = await pushDraft(draftOperation);
    assert.equal(replayedDraft.duplicate, true);
    const conflictingDraft = await pushDraft(op('quotation.draft.autosave', 'quotation', randomUUID(), {
      draftKey: 'offline-test', payload: { products: [{ description: 'Other session' }] }, expectedVersion: null
    }));
    assert.equal(conflictingDraft.status, 'rejected');
    assert.equal(conflictingDraft.errorCode, 'AUTOSAVE_CONFLICT');
    const createClient=await callApi(f.handler,'POST','/api/v3/clients/quick',f.adminToken,
      {name:'Synthetic journey customer',phone:'01012345678'});
    assert.equal(createClient.statusCode,201,createClient.body);
    const clientId=JSON.parse(createClient.body).id;
    assert.ok(clientId);
    const phone=await callApi(f.handler,'POST','/api/v3/clients/'+clientId+'/phones',f.adminToken,
      {phone:'01112345678',label:'Contact'});
    const branch=await callApi(f.handler,'POST','/api/v3/clients/'+clientId+'/branches',f.adminToken,
      {label:'Branch',address:'Cairo'});
    assert.equal(phone.statusCode,201,phone.body);
    assert.equal(branch.statusCode,201,branch.body);
    const duplicateId=randomUUID();
    const duplicate=(await f.dispatch(f.adminPrincipal,[op('directory.client.create','client',duplicateId,
      {clientCode:'DUP-JOURNEY',name:'Duplicate',phone:'+20 10 1234 5678'})])).results[0];
    assert.equal(duplicate.response?.status,'rejected',JSON.stringify(duplicate));
    assert.equal((await f.pg.query('SELECT id FROM clients WHERE id=$1',[duplicateId])).rows.length,0);
    const directoryId=randomUUID();
    await run(f.adminPrincipal,'directory.client.create','client',directoryId,
      {clientCode:'DIR-JOURNEY',name:'Directory customer',phone:'01212345678'});
    const primary=(await f.pg.query('SELECT normalized_phone,is_primary FROM client_phones WHERE client_id=$1',[directoryId])).rows[0];
    assert.deepEqual(primary,{normalized_phone:'201212345678',is_primary:true});
    const materialId = randomUUID(), secondMaterialId=randomUUID(), purchaseId = randomUUID(), secondPurchaseId=randomUUID(), quoteId = randomUUID();
    await f.pg.query("INSERT INTO materials (id,code,name,unit,status,created_at,updated_at) VALUES ($1,'AC-TEST','Acrylic','sheet','active',NOW(),NOW()),($2,'MDF-TEST','MDF','sheet','active',NOW(),NOW())", [materialId,secondMaterialId]);
    for (const [key, type] of [['workshop_materials_unallocated','asset'],['workshop_material_consumption','expense'],['inventory_materials','asset']]) {
      const accountId = randomUUID();
      await f.pg.query("INSERT INTO accounts (id,code,name,account_type,active,created_at) VALUES ($1,$2,$2,$3,TRUE,NOW())", [accountId,key,type]);
      await f.pg.query("INSERT INTO account_mappings (id,mapping_key,account_id,approved,updated_at) VALUES ($1,$2,$3,TRUE,NOW())", [randomUUID(),key,accountId]);
    }
    await f.pg.query("INSERT INTO treasury_entries (id,direction,kind,amount_piasters,source_type,source_id,operation_id,occurred_at,status) VALUES ($1,'in','opening',400000,'test',$2,$3,NOW(),'posted')", [randomUUID(),randomUUID(),randomUUID()]);
    await run(f.adminPrincipal,'workshop.material-purchase.create','workshop_material_purchase',purchaseId,{
      materialId,quantity:'2',unit:'sheet',totalPiasters:'200000',purchaseDate:date,paidFrom:'treasury',reason:'Synthetic purchase'
    });
    await run(f.adminPrincipal,'workshop.material-purchase.create','workshop_material_purchase',secondPurchaseId,{
      materialId:secondMaterialId,quantity:'2',unit:'sheet',totalPiasters:'200000',purchaseDate:date,paidFrom:'treasury',reason:'Synthetic MDF purchase'
    });
    await exerciseQuotationUi({materialId,secondMaterialId,clientId,quoteId,scenarioR15,
      apiRequest:async (path,options)=>{
        const response=await callApi(f.handler,'POST',path,f.adminToken,JSON.parse(options.body));
        assert.equal(response.statusCode,200,response.body);
        return JSON.parse(response.body);
      },
      submitOperation:async (command,type,id,payload)=>{
        // Match the JSON boundary between the browser and the API.
        const result=(await f.dispatch(f.adminPrincipal,[op(command,type,id,JSON.parse(JSON.stringify(payload)))])).results[0];
        assert.equal(result.response?.status,'applied',JSON.stringify(result));
        return result.response;
      }
    });
    const quoteSnapshot=async()=> (await f.pg.query(`SELECT q.status,qv.selected_cost_snapshot_id,s.input_snapshot,s.total_cost_piasters::text AS cost
      FROM quotations q JOIN quote_versions qv ON qv.quotation_id=q.id
      JOIN cost_snapshots s ON s.id=qv.selected_cost_snapshot_id WHERE q.id=$1`,[quoteId])).rows[0];
    const beforePrice=await quoteSnapshot();
    const initialCalculation=beforePrice.input_snapshot.calculation;
    if(scenarioR15) observed('quote-calculate-save','admin','Two products and materials saved with reviewed price overrides');
    assert.equal(initialCalculation.products.length,2);
    if(scenarioR15) {
      assert.equal(initialCalculation.workshopSalesKpiPiasters,'1000000');
      assert.equal(initialCalculation.shippingCollectedPiasters,'30000');
      assert.equal(initialCalculation.shippingActualCostPiasters,'20000');
      assert.equal(initialCalculation.shippingTaxable,false);
      assert.equal(initialCalculation.taxPiasters,'140000');
      assert.equal(initialCalculation.grandTotalWithTaxPiasters,'1170000');
    } else {
      assert.ok(BigInt(initialCalculation.products[0].packagingPiasters)>0n);
      assert.ok(BigInt(initialCalculation.products[0].overheadPiasters)>0n);
      assert.ok(BigInt(initialCalculation.products[0].lineDiscountPiasters)>0n);
      assert.ok(BigInt(initialCalculation.quoteDiscountPiasters)>0n);
    }
    assert.ok(BigInt(initialCalculation.taxPiasters)>0n);
    await run(f.adminPrincipal,'inventory.reference-price.set','material_price',randomUUID(),{
      materialId,unit:'sheet',pricePiasters:120000,reason:'Updated reference'
    });
    const afterPrice=await quoteSnapshot();
    assert.notEqual(afterPrice.selected_cost_snapshot_id,beforePrice.selected_cost_snapshot_id);
    assert.equal(afterPrice.input_snapshot.unifiedPricing.products[0].materials[0].referenceUnitPricePiasters,'120000');
    if(!scenarioR15) assert.notEqual(afterPrice.input_snapshot.calculation.netSaleBeforeTaxPiasters,beforePrice.input_snapshot.calculation.netSaleBeforeTaxPiasters);
    const listed=await callApi(f.handler,'GET','/api/v3/sales/quotations',f.adminToken);
    assert.equal(listed.statusCode,200,listed.body);
    const listedQuote=JSON.parse(listed.body).quotations.find(q=>q.id===quoteId);
    assert.equal(listedQuote.material_price_change.newTotalPiasters,afterPrice.input_snapshot.calculation.netSaleBeforeTaxPiasters);
    if(scenarioR15) await ui.quoteAction('present',{id:quoteId});
    else await run(f.adminPrincipal,'quotation.present','quotation',quoteId,{quotationId:quoteId});
    await run(f.adminPrincipal,'inventory.reference-price.set','material_price',randomUUID(),{
      materialId,unit:'sheet',pricePiasters:130000,reason:'Second reference update'
    });
    const presented=await quoteSnapshot();
    assert.equal(presented.selected_cost_snapshot_id,afterPrice.selected_cost_snapshot_id);
    const notice=(await f.pg.query(`SELECT payload FROM notifications WHERE event_type='quotation.material_price_changed'
      AND payload->>'quotationId'=$1`,[quoteId])).rows;
    assert.equal(notice.length,1);
    assert.equal(notice[0].payload.pricePreserved,true);
    const cashBefore=(await f.pg.query("SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS n FROM treasury_entries")).rows[0].n;
    const tooMuch=String((BigInt(afterPrice.input_snapshot.calculation.grandTotalWithTaxPiasters)/100n)+1000n);
    if(scenarioR15) {
      await ui.quoteExpectFailure(quoteId,{depositEgp:tooMuch,depositExemptionReason:''});
      assert.equal(lastUiResponse.status,'rejected');
    } else {
      const refused=(await f.dispatch(f.adminPrincipal,[op('quotation.approve','quotation',quoteId,{quotationId:quoteId,depositEgp:tooMuch})])).results[0];
      assert.equal(refused.response?.status,'rejected',JSON.stringify(refused));
    }
    assert.equal((await f.pg.query('SELECT COUNT(*)::int AS n FROM workshop_orders w JOIN quote_versions v ON v.id=w.approved_quote_version_id WHERE v.quotation_id=$1',[quoteId])).rows[0].n,0);
    assert.equal((await f.pg.query('SELECT status FROM quotations WHERE id=$1',[quoteId])).rows[0].status,'presented');
    assert.equal((await f.pg.query("SELECT COUNT(*)::int AS n FROM invoices")).rows[0].n,0);
    assert.equal((await f.pg.query("SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS n FROM treasury_entries")).rows[0].n,cashBefore);
    const depositPiasters=scenarioR15?300000:10000;
    await ui.quote(quoteId, { depositEgp: scenarioR15?'3000':'100', depositExemptionReason: '' });
    const converted = lastUiResponse.details;
    const orderId = converted.workOrderId, invoiceId = converted.invoiceId;
    assert.ok(orderId && invoiceId);
    if(scenarioR15) {
      const deposit=(await f.pg.query(`SELECT i.total_piasters::text AS total,
        COALESCE((SELECT SUM(a.amount_piasters) FROM payment_allocations a WHERE a.invoice_id=i.id),0)::text AS paid
        FROM invoices i WHERE i.id=$1`,[invoiceId])).rows[0];
      assert.equal(deposit.total,'1170000');assert.equal(deposit.paid,'300000');
    }
    observed('quote-approve','admin','Converted quotation to order and invoice with deposit');
    const deniedFinance=await callApi(f.handler,'GET','/api/v3/sales/invoices',f.workerToken);
    assert.equal(deniedFinance.statusCode,403);
    await orderClick('assign', orderId, { employeeId: f.workerEmpId });
    assert.equal((await orderState(orderId)).responsible_employee_id,f.workerEmpId);
    observed('assign','admin','Assigned selected employee in workshop order');
    uiToken = f.workerToken;
    await orderClick('accept', orderId);
    assert.equal((await orderState(orderId)).received,true);
    assert.equal(Number((await f.pg.query('SELECT COUNT(*) AS n FROM workshop_material_issues WHERE workshop_order_id=$1',[orderId])).rows[0].n),0);
    observed('accept','operations','Receipt timestamp persisted');
    await orderClick('start', orderId);
    assert.equal((await orderState(orderId)).started,true);
    assert.equal((await orderState(orderId)).status,'in_progress');
    observed('start','operations','Manufacturing started and material issues created');
    uiToken = f.adminToken;
    const issues = (await f.pg.query("SELECT id,material_id,planned_quantity::text AS quantity FROM workshop_material_issues WHERE workshop_order_id=$1",[orderId])).rows;
    assert.equal(issues.length,2);
    const purchases=new Map([[materialId,purchaseId],[secondMaterialId,secondPurchaseId]]);
    const warehouseId=randomUUID(),offcutId=randomUUID();
    await f.pg.query("INSERT INTO warehouses (id,code,name,kind,active) VALUES ($1,'JOURNEY-OFFCUTS','Offcuts','offcuts',TRUE)",[warehouseId]);
    for (const issue of issues) {
      const purchase=purchases.get(issue.material_id);
      assert.ok(purchase);
      const hasRemainder=issue.material_id===materialId;
      const planned=Number(issue.quantity);
      const scrap=hasRemainder ? 0.05 : 0, remainder=hasRemainder ? 0.1 : 0;
      assert.ok(planned>scrap+remainder);
      if (hasRemainder) {
        await run(f.adminPrincipal,'inventory.offcut.create','offcut',offcutId,{
          materialId,warehouseId,widthMm:'1000',lengthMm:'100',bookValuePiasters:'10000',
          sourcePurchaseId:purchase,sourceQuantity:'0.1',workshopOrderId:orderId,reason:'Reusable acrylic remainder'
        });
      }
      const allocation={purchaseId:purchase,workshopOrderId:orderId,quantity:(planned-remainder).toFixed(4),allocationDate:date,reason:'Synthetic actual consumption and loss'};
      if(scenarioR15) await allocateCostFromUi((command,type,payload)=>run(f.adminPrincipal,command,type,randomUUID(),JSON.parse(JSON.stringify(payload))),purchase,
        {workshopOrderId:orderId,quantity:allocation.quantity,allocationDate:date,costCenterId:'',reason:allocation.reason});
      else await run(f.adminPrincipal,'workshop.material-cost.allocate','workshop_material_cost_allocation',randomUUID(),allocation);
      await ui.order('issue-reconcile', issue.id, 1, {
        consumed:(planned-remainder-scrap).toFixed(4),scrap:String(scrap),returned:'0',offcutIds:hasRemainder ? offcutId : '',reason:'Synthetic reconciliation'
      });
      assert.equal((await f.pg.query('SELECT status FROM workshop_material_issues WHERE id=$1',[issue.id])).rows[0].status,'reconciled');
    }
    observed('issue-reconcile','admin','Both material issues reconciled against posted costs');
    const offcut=(await f.pg.query('SELECT origin_id,book_value_piasters::text AS value FROM offcuts WHERE id=$1',[offcutId])).rows[0];
    assert.deepEqual(offcut,{origin_id:orderId,value:'10000'});
    uiToken = f.workerToken;
    for (const stage of ['design', 'cut', 'assembly', 'finishing', 'packaging']) {
      await ui.stage(orderId, await orderVersion(orderId), stage, 'workshop.stage.start');
      await ui.stage(orderId, await orderVersion(orderId), stage, 'workshop.stage.complete');
    }
    assert.equal(Number((await f.pg.query("SELECT COUNT(*) AS n FROM stage_logs WHERE workshop_order_id=$1 AND action='completed'",[orderId])).rows[0].n),5);
    observed('stage','operations','Five stage completions persisted');
    await orderClick('complete', orderId);
    assert.equal((await orderState(orderId)).status,'quality_review');
    observed('complete','operations','Order entered quality review');
    const productionItems=(await f.pg.query(`SELECT id,description,quantity::text AS quantity FROM quote_items
      WHERE quote_version_id=(SELECT approved_quote_version_id FROM workshop_orders WHERE id=$1) ORDER BY display_position`,[orderId])).rows;
    for(const item of productionItems) {
      await ui.production(orderId,await orderVersion(orderId),productionItems,{
        quoteItemId:item.id,kind:'produced',quantity:item.quantity,cycleId:'',reason:'Verified production'});
    }
    assert.equal((await f.pg.query("SELECT COUNT(*)::int AS n FROM workshop_production_events WHERE workshop_order_id=$1 AND kind='produced'",[orderId])).rows[0].n,productionItems.length);
    uiToken = f.adminToken;

    // Real image bytes and link/download authorization, using an in-memory store.
    const bytes = await sharp(randomBytes(400 * 400 * 3), { raw: { width: 400, height: 400, channels: 3 } }).png().toBuffer();
    assert.ok(bytes.length > 256 * 1024);
    const store = f.stores.files;
    const photo = new File([bytes], 'quality.png', { type: 'image/png' });
    await ui.orderExpectFailure('quality-photo', orderId, await orderVersion(orderId), { photo });
    await ui.orderExpectFailure('quality-photo', orderId, await orderVersion(orderId), { photo });
    await orderClick('quality-photo', orderId, { photo });
    const links = await callApi(f.handler, 'GET', '/api/v3/files/links?entityType=workshop_order&entityId='+orderId, f.adminToken);
    assert.equal(links.statusCode, 200, links.body);
    const file = JSON.parse(links.body).links.find((link) => link.role === 'quality_final');
    assert.ok(file?.fileId);
    assert.equal(JSON.parse(links.body).links.filter((link) => link.role === 'quality_final').length, 1);
    observed('quality-photo','admin','One linked quality image after interrupted upload and link retries');
    await assert.rejects(() => createFileDownloadTransfer(f.pg,f.adminPrincipal,{operationId:randomUUID(),fileId:file.fileId,entityType:'workshop_order',entityId:orderId}), e=>e.code==='FILE_SCAN_PENDING');
    // The physical scanner is outside this offline test; simulate its accepted result.
    await f.pg.query("UPDATE files SET scan_state='accepted' WHERE id=$1",[file.fileId]);
    const approvedLinks = await callApi(f.handler, 'GET', '/api/v3/files/links?entityType=workshop_order&entityId='+orderId, f.adminToken);
    const approvedFile = JSON.parse(approvedLinks.body).links.find((link) => link.fileId === file.fileId);
    assert.equal(approvedFile.downloadable, true);
    await assert.rejects(() => ui.download(approvedFile, 'workshop_order', orderId), /Synthetic interruption/);
    const downloaded = await ui.download(approvedFile, 'workshop_order', orderId);
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), bytes);
    const premature=(await f.dispatch(f.adminPrincipal,[op('workshop.delivery.confirm','workshop_order',orderId,
      {deliveredQuantity:'4',customerAccepted:true})])).results[0];
    assert.equal(premature.response?.status,'rejected',JSON.stringify(premature));
    const download = await createFileDownloadTransfer(f.pg,f.adminPrincipal,{operationId:randomUUID(),fileId:file.fileId,entityType:'workshop_order',entityId:orderId});
    assert.equal((await getFileDownloadTransfer(f.pg,f.adminPrincipal,download.transferId,'workshop_order',orderId)).state,'pending');
    const chunk = await readFileDownloadChunk(f.pg,f.adminPrincipal,store,download.transferId,'workshop_order',orderId,0);
    const tail = await readFileDownloadChunk(f.pg,f.adminPrincipal,store,download.transferId,'workshop_order',orderId,chunk.bytes.length);
    assert.deepEqual(Buffer.concat([chunk.bytes, tail.bytes]), bytes);
    uiToken = f.workerToken;
    await orderClick('quality', orderId, { decision: 'approved', photoFileId: file.fileId, reason: 'Image checked' });
    await replayAndDenyWorker(lastUiOperation,false,f.workerToken);
    uiToken = f.adminToken;
    assert.equal((await orderState(orderId)).status,'ready');
    assert.equal(Number((await f.pg.query('SELECT COUNT(*) AS n FROM workshop_quality_decisions WHERE workshop_order_id=$1',[orderId])).rows[0].n),1);
    observed('quality','operations','One quality approval by operations; replay deduplicated');
    await ui.orderExpectFailure('deliver',orderId,await orderVersion(orderId),{deliveredQuantity:'3',customerAccepted:'true'});
    assert.equal((await orderState(orderId)).status,'ready');
    const deliveryItems=(await f.pg.query(`SELECT q.id,q.description,q.quantity::text AS required FROM quote_items q
      JOIN workshop_orders w ON w.approved_quote_version_id=q.quote_version_id WHERE w.id=$1 ORDER BY q.display_position`,[orderId])).rows;
    assert.equal(deliveryItems.length,2);
    await ui.delivery(orderId,await orderVersion(orderId),deliveryItems,{deliveredItem0:'1',deliveredItem1:'3',customerAccepted:'true'},true);
    assert.equal((await orderState(orderId)).status,'ready');
    const duplicateItem=(await f.dispatch(f.adminPrincipal,[op('workshop.delivery.confirm','workshop_order',orderId,{
      deliveredQuantity:'4',customerAccepted:true,deliveredItems:deliveryItems.map(()=>({quoteItemId:deliveryItems[0].id,quantity:'2'}))
    })])).results[0];
    assert.equal(duplicateItem.response?.status,'rejected');
    await ui.delivery(orderId,await orderVersion(orderId),deliveryItems,{deliveredItem0:'2',deliveredItem1:'2',customerAccepted:'true'});
    await replayAndDenyWorker(lastUiOperation);
    const repeatedDelivery=(await f.dispatch(f.adminPrincipal,[{...lastUiOperation,envelope:{...lastUiOperation.envelope,operationId:randomUUID()}}])).results[0];
    assert.equal(repeatedDelivery.response?.status,'rejected');
    assert.equal((await orderState(orderId)).status,'delivered');
    assert.equal(Number((await f.pg.query('SELECT COUNT(*) AS n FROM deliveries WHERE workshop_order_id=$1',[orderId])).rows[0].n),1);
    assert.equal((await f.pg.query('SELECT COUNT(*)::int AS n FROM delivery_items i JOIN deliveries d ON d.id=i.delivery_id WHERE d.workshop_order_id=$1',[orderId])).rows[0].n,2);
    observed('deliver','admin','Partial delivery rejected; one full delivery, replay deduplicated and worker denied');
    const invoice = (await f.pg.query("SELECT total_piasters::text AS total,tax_piasters::text AS tax,status FROM invoices WHERE id=$1",[invoiceId])).rows[0];
    assert.equal(invoice.status,'partially_paid');
    const remaining = Number(invoice.total)-depositPiasters;
    if(scenarioR15) {assert.equal(Number(invoice.total),1170000);assert.equal(remaining,870000);}
    const fresh=await callApi(f.handler,'GET','/api/v3/sales/overdue',f.adminToken);
    assert.equal(JSON.parse(fresh.body).invoices.some(row=>row.id===invoiceId),false);
    // Advance the synthetic delivery date to exercise aging without waiting.
    const deliveryDate=(await f.pg.query(`UPDATE deliveries SET delivered_at=(
      (date_trunc('day',NOW() AT TIME ZONE 'Africa/Cairo') - INTERVAL '8 days' + INTERVAL '12 hours')
      AT TIME ZONE 'Africa/Cairo') WHERE workshop_order_id=$1
      RETURNING (delivered_at AT TIME ZONE 'Africa/Cairo')::date::text AS day`,[orderId])).rows[0].day;
    const overdue=await callApi(f.handler,'GET','/api/v3/sales/overdue',f.adminToken);
    assert.equal(overdue.statusCode,200,overdue.body);
    const aging=JSON.parse(overdue.body).invoices.find(row=>row.id===invoiceId);
    assert.equal(aging?.deliveredDate,deliveryDate);
    assert.equal(aging.daysSinceDelivery,8);
    assert.equal(aging.remainingPiasters,remaining);
    await ui.collect(clientId,'Synthetic journey customer',invoiceId,date,(remaining+100)/100,false,true);
    assert.equal(lastUiResponse.status,'rejected');
    assert.equal(Number((await f.pg.query('SELECT COALESCE(SUM(amount_piasters),0) AS n FROM payment_allocations WHERE invoice_id=$1',[invoiceId])).rows[0].n),depositPiasters);
    await ui.collect(clientId, 'Synthetic journey customer', invoiceId, date, remaining / 100, true);
    assert.equal(lastUiResponse.status, 'applied');
    assert.equal(lastUiResponse.duplicate,true);
    assert.deepEqual(lastUiOperation,lostPaymentOperation);
    await replayAndDenyWorker(lastUiOperation);
    observed('collect','admin','Overpayment rejected; lost receipt response retried with identical envelope; worker denied');
    const receiptOperation = lastUiOperation;
    const retried=(await f.dispatch(f.adminPrincipal,[receiptOperation])).results[0];
    assert.equal(retried.response?.duplicate,true,JSON.stringify(retried));
    const statement=await callApi(f.handler,'GET','/api/v3/sales/customers/'+clientId+'/statement',f.adminToken);
    assert.equal(statement.statusCode,200,statement.body);
    assert.equal(JSON.parse(statement.body).balancePiasters,0);
    const document=await callApi(f.handler,'GET','/api/v3/sales/invoices/'+invoiceId+'/document',f.adminToken);
    assert.equal(document.statusCode,200,document.body);
    assert.equal(JSON.parse(document.body).totalPiasters,Number(invoice.total));
    if(scenarioR15 && process.env.MADAR_R22_OFFLINE !== '1') for(const path of ['/api/v3/sales/quotations/'+quoteId+'/pdf','/api/v3/sales/invoices/'+invoiceId+'/pdf','/api/v3/sales/customers/'+clientId+'/statement/pdf']) {
      const pdf=await callApi(f.handler,'GET',path,f.adminToken);
      assert.equal(pdf.statusCode,200,pdf.body.slice(0,200));assert.equal(pdf.rawBody.subarray(0,4).toString(),'%PDF');
    }
    if(scenarioR15 && process.env.MADAR_R22_OFFLINE !== '1') observed('print-documents','admin','Quotation, invoice and customer statement PDF endpoints returned PDF');
    const comparison=async()=>(await getWorkshopCostComparison(f.pg,f.adminPrincipal,{workshopOrderId:orderId})).orders[0];
    const provisional=await comparison();
    assert.equal(provisional.profitState,'provisional');
    if(!scenarioR15) assert.ok(BigInt(provisional.estimatedOverheadPiasters)>0n);
    const missing=(await f.dispatch(f.adminPrincipal,[op('workshop.cost.decide','workshop_order',orderId,{
      workshopOrderId:orderId,action:'finalized',reason:'Missing allocation'
    })])).results[0];
    assert.equal(missing.response?.status,'rejected');
    if(scenarioR15) await decideCostFromUi((command,type,id,payload)=>run(f.adminPrincipal,command,type,id,JSON.parse(JSON.stringify(payload))),
      {workshopOrderId:orderId,action:'finalized',reason:'Synthetic final review',allocatedOverhead:'123.45',shippingCost:'200'});
    else await run(f.adminPrincipal,'workshop.cost.decide','workshop_order',orderId,{
      workshopOrderId:orderId,action:'finalized',reason:'Synthetic final review',allocatedOverheadPiasters:12345,shippingCostPiasters:0
    });
    const final=await comparison();
    if(scenarioR15) observed('cost-finalize','admin','Cost review form saved final overhead and shipping cost');
    assert.equal(final.profitState,'final');
    assert.equal(final.allocatedOverheadPiasters,'12345');
    assert.equal(BigInt(final.actualTotalCostPiasters),BigInt(final.postedDirectCostPiasters)+12345n+(scenarioR15?20000n:0n));
    assert.equal(BigInt(final.actualProfitPiasters),BigInt(invoice.total)-BigInt(invoice.tax)-BigInt(final.actualTotalCostPiasters));
    const totals = (await f.pg.query(`SELECT
      (SELECT status FROM invoices WHERE id=$1) AS invoice_status,
      (SELECT status FROM workshop_orders WHERE id=$2) AS order_status,
      (SELECT COUNT(*)::int FROM workshop_cost_approvals WHERE workshop_order_id=$2 AND action='finalized') AS approvals,
      (SELECT COUNT(*)::int FROM workshop_material_issues WHERE workshop_order_id=$2 AND status='reconciled') AS reconciled,
      (SELECT COALESCE(SUM(a.amount_piasters),0)::text FROM payment_allocations a WHERE a.invoice_id=$1) AS paid`,[invoiceId,orderId])).rows[0];
    assert.deepEqual(totals,{invoice_status:'paid',order_status:'delivered',approvals:1,reconciled:2,paid:invoice.total});
    const profile=await callApi(f.handler,'GET','/api/v3/clients/'+clientId+'/profile',f.adminToken);
    assert.equal(profile.statusCode,200,profile.body);
    const customer=JSON.parse(profile.body);
    assert.equal(customer.phones.length,2);
    assert.equal(customer.branches.length,1);
    assert.equal(Number(customer.finance.outstandingPiasters),0);
    const cash=(await f.pg.query(`SELECT SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END)::text AS balance
      FROM treasury_entries WHERE status='posted'`)).rows[0].balance;
    assert.equal(BigInt(cash),BigInt(invoice.total)); // opening cash funded the purchase
    assert.equal(Number((await f.pg.query('SELECT COUNT(*) AS n FROM payment_allocations WHERE invoice_id=$1',[invoiceId])).rows[0].n),2); // deposit and final receipt
    const dashboard=await callApi(f.handler,'GET','/api/v3/dashboard/command-center?month='+date.slice(0,7),f.adminToken);
    assert.equal(dashboard.statusCode,200,dashboard.body);
    const finance=JSON.parse(dashboard.body).sources.finance;
    assert.equal(finance.status,'ok',finance.error ?? '');
    const issuedKpi=(await f.pg.query(`SELECT snapshot->>'workshopSalesKpiPiasters' AS value
      FROM invoice_versions WHERE invoice_id=$1 ORDER BY version DESC LIMIT 1`,[invoiceId])).rows[0].value;
    if(scenarioR15) {assert.equal(issuedKpi,'1000000');observed('command-center','admin','Issued product KPI excludes shipping and tax');}
    assert.equal(finance.data.workshopTargetKpi.netWorkshopSalesPiasters,issuedKpi);
    const previous=await callApi(f.handler,'GET','/api/v3/dashboard/command-center?month=2026-11',f.adminToken);
    assert.equal(JSON.parse(previous.body).sources.finance.data.workshopTargetKpi.netWorkshopSalesPiasters,'0');
    const smartInput={products:[{description:'Service',quantity:1,serviceCostPiasters:10000}],
      overheadBasis:{method:'historical-or-monthly',monthlyFixedExpensePiasters:50000000,
        monthlySalesTargetPiasters:150000000,monthlyProfitTargetPiasters:50000000,
        historicalOverheadPiasters:'99999999',historicalDirectPiasters:'1'}};
    const smart=async()=>{
      const response=await callApi(f.handler,'POST','/api/v3/pricing/calculate-unified',f.adminToken,smartInput);
      assert.equal(response.statusCode,200,response.body);
      return JSON.parse(response.body);
    };
    assert.equal((await smart()).overheadBasisSource,'approved-order-history');
    await run(f.adminPrincipal,'workshop.cost.decide','workshop_order',orderId,{
      workshopOrderId:orderId,action:'reopened',reason:'Review allocation'
    });
    assert.equal((await smart()).overheadBasisSource,'monthly-budget-estimate');
    if(scenarioR15) console.log('R15_EFFECTS '+JSON.stringify({products:10000,shipping:300,shippingCost:200,tax:1400,total:11700,deposit:3000,finalCollection:8700,kpi:10000,observed:effects}));
    console.log('R1_EFFECTS '+JSON.stringify(effects));
  } finally { await f.pg.close(); }
}
test('Offline workshop journey: mixed materials, deposit, issue reconciliation, verified image, delivery, collection and final cost',()=>runOfflineWorkshopJourney());
test('R15 multi-product UI journey: shipping, tax, deposit, collection and KPI',
  { skip: process.env.MADAR_R21_OFFLINE === '1' && process.env.MADAR_R22_OFFLINE !== '1' && 'Native PDF rendering is outside the offline guard' }, ()=>runOfflineWorkshopJourney(true));

test('R12 workshop changes, carrier delivery and partial complaint persist their separate effects',async()=>{
  const f=await setupWorkshopFixture();
  const effects=[];
  let principal=f.adminPrincipal,last;
  const send=async(p,operation,expected='applied')=>{
    const result=(await f.dispatch(p,[operation])).results[0];
    if(expected==='rejected' && result.status===403) return {status:'rejected',errorCode:result.error?.code};
    assert.equal(result.response?.status,expected,JSON.stringify(result));
    return result.response;
  };
  const submit=async(command,type,id,payload)=>{
    last=op(command,type,id,JSON.parse(JSON.stringify(payload)));
    return send(principal,last);
  };
  const order=async(number)=>{
    const q=randomUUID();
    await submit('quotation.create','quotation',q,{clientId:f.clientId,displayNumber:number,
      description:'Synthetic frame',quantity:2,unitPricePiasters:10000});
    await submit('quotation.present','quotation',q,{quotationId:q});
    const approved=await submit('quotation.approve','quotation',q,{quotationId:q,stageNames:['design'],
      responsibleEmployeeId:f.workerEmpId,depositExemptionReason:'Synthetic test'});
    return approved.details;
  };
  const scalar=async(sql,args)=>(await f.pg.query(sql,args)).rows[0];
  try {
    const {workOrderId:id,invoiceId}=await order('R12-CHANGE');
    const item=await scalar('SELECT q.id FROM quote_items q JOIN workshop_orders w ON w.approved_quote_version_id=q.quote_version_id WHERE w.id=$1',[id]);
    principal=f.workerPrincipal;
    await submit('workshop.order.accept','workshop_order',id,{workOrderId:id});
    await submit('workshop.order.start','workshop_order',id,{workOrderId:id});
    const ui=await exerciseV5WorkshopUi({orders:[{id,items:[{id:item.id,description:'Synthetic frame',quantity:'2'}]}],
      submitOp:submit,uploadLinkedFile:async()=>({fileId:photo})});
    let photo;
    principal=f.workerPrincipal;
    await ui.change({workshopOrderId:id,title:'Extra frame',description:'Customer requested one more',
      quantityDelta:'1',quoteItemId:item.id,priceDeltaEgp:'100',costDeltaEgp:'30'});
    const change=last.envelope.entityId;
    await send(f.workerPrincipal,op('workshop.change-order.customer-decision','workshop_change_order',change,{changeOrderId:change,decision:'approved'}),'rejected');
    principal=f.adminPrincipal;
    await ui.price(change,'100','30');
    assert.equal((await scalar('SELECT pricing_confirmed FROM workshop_change_orders WHERE id=$1',[change])).pricing_confirmed,true);
    const approve=op('workshop.change-order.decide','workshop_change_order',change,{changeOrderId:change,decision:'approved'});
    assert.equal((await send(f.adminPrincipal,approve,'rejected')).errorCode,'CHANGE_ORDER_CUSTOMER_APPROVAL_REQUIRED');
    principal=f.workerPrincipal;
    await ui.customer(change,'approved');
    await send(f.workerPrincipal,op('workshop.change-order.decide','workshop_change_order',change,{changeOrderId:change,decision:'approved'}),'rejected');
    principal=f.adminPrincipal;
    await ui.approve(change,'approved');
    const approvedOperation=last;
    await send(f.adminPrincipal,approvedOperation);
    await send(f.adminPrincipal,op('workshop.change-order.price','workshop_change_order',change,{
      changeOrderId:change,priceDeltaPiasters:1,costDeltaPiasters:0
    }),'rejected');
    const rows=await scalar(`SELECT COUNT(*)::int AS n FROM invoice_versions v
      WHERE v.snapshot->'linkage'->>'extraCostId'=$1`,[change]);
    assert.equal(rows.n,1);
    assert.equal((await scalar('SELECT total_piasters::text AS n FROM invoices WHERE id=$1',[invoiceId])).n,'20000');
    assert.equal((await scalar('SELECT COUNT(*)::int AS n FROM workshop_production_scope WHERE change_order_id=$1',[change])).n,1);
    principal=f.workerPrincipal;
    await submit('workshop.production.record','workshop_order',id,{quoteItemId:item.id,kind:'produced',quantity:'3',reason:'Verified output'});
    await submit('workshop.stage.start','workshop_order',id,{stageName:'design'});
    await submit('workshop.stage.complete','workshop_order',id,{stageName:'design'});
    await submit('workshop.order.complete','workshop_order',id,{workOrderId:id});
    const quality=await seedWorkshopQualityPhoto(f.pg,id,f.adminPrincipal.userId);
    principal=f.adminPrincipal;
    await submit('workshop.quality.decide','workshop_order',id,{decision:'approved',photoFileId:quality,reason:'Checked'});
    const deliveryUi=await createWorkshopUiDriver(async(path,options={})=>{
      const r=await callApi(f.handler,options.method||'GET',path,f.adminToken,options.body?JSON.parse(options.body):null);
      if(r.statusCode>=400) throw new Error(JSON.parse(r.body).error.message);
      return JSON.parse(r.body);
    },[],null,f.adminPrincipal.userId);
    const version=(await scalar('SELECT version FROM workshop_orders WHERE id=$1',[id])).version;
    await deliveryUi.delivery(id,Number(version),[{id:item.id,description:'Synthetic frame',required:'3'}],{
      deliveredItem0:'3',customerAccepted:'true',shipmentMethod:'carrier',carrierName:'Synthetic carrier',
      carrierCost:'30',carrierCollected:'40',trackingNumber:'TRACK-12'
    });
    const shipment=await scalar(`SELECT s.* FROM workshop_shipment_details s JOIN deliveries d ON d.id=s.delivery_id WHERE d.workshop_order_id=$1`,[id]);
    assert.equal(shipment.carrier_name,'Synthetic carrier');assert.equal(String(shipment.cost_piasters),'3000');
    const cashBefore=await scalar("SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS n FROM treasury_entries WHERE status='posted'",[]);
    photo=await seedWorkshopQualityPhoto(f.pg,id,f.adminPrincipal.userId);
    await f.pg.query("UPDATE file_links SET role='defect_photo' WHERE file_id=$1",[photo]);
    principal=f.workerPrincipal;
    await ui.defect({workshopOrderId:id,caseKind:'post_delivery_complaint',quoteItemId:item.id,affectedQuantity:'1',reason:'One damaged frame'},[{type:'image/png'}]);
    const defect=last.envelope.entityId,defectOperation=last;
    await send(f.workerPrincipal,defectOperation);
    await send(f.workerPrincipal,op('workshop.defect-case.create','workshop_defect_case',randomUUID(),{
      workshopOrderId:id,caseKind:'post_delivery_complaint',quoteItemId:item.id,affectedQuantity:'1',reason:'One damaged frame',evidenceFileIds:[photo]
    }),'rejected');
    await send(f.workerPrincipal,op('workshop.defect-case.decide','workshop_defect_case',defect,{caseId:defect,decision:'repair',companyCostPiasters:1200}),'rejected');
    principal=f.adminPrincipal;
    await ui.decide(defect,'repair','12');
    const decision=last;await send(f.adminPrincipal,decision);
    const comparison=(await getWorkshopCostComparison(f.pg,f.adminPrincipal,{workshopOrderId:id})).orders[0];
    assert.equal(comparison.recordedLossAndDefectPiasters,'1200');
    assert.equal(comparison.approvedPriceDeltaPiasters,'10000');
    assert.equal(comparison.estimatedShippingCostPiasters,'3000');
    assert.deepEqual(await scalar("SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS n FROM treasury_entries WHERE status='posted'",[]),cashBefore);
    principal=f.workerPrincipal;
    await ui.defect({workshopOrderId:id,caseKind:'carrier_loss',quoteItemId:item.id,affectedQuantity:'1',reason:'Carrier lost one frame'});
    const loss=last.envelope.entityId;
    principal=f.adminPrincipal;
    await ui.decide(loss,'carrier_claim','0');
    assert.equal((await scalar('SELECT decision FROM workshop_defect_cases WHERE id=$1',[loss])).decision,'carrier_claim');
    principal=f.workerPrincipal;
    await ui.defect({workshopOrderId:id,caseKind:'post_delivery_complaint',quoteItemId:item.id,affectedQuantity:'1',reason:'Refund damaged frame'},[{type:'image/png'}]);
    const refundCase=last.envelope.entityId;
    principal=f.adminPrincipal;
    await ui.decide(refundCase,'refund','0','100');
    const refund=await scalar('SELECT refund_net_piasters::text AS n,refund_settlement_id FROM workshop_defect_cases WHERE id=$1',[refundCase]);
    assert.equal(refund.n,'10000');assert.ok(refund.refund_settlement_id);
    assert.equal((await scalar('SELECT total_piasters::text AS n FROM invoices WHERE id=$1',[invoiceId])).n,'10000');
    assert.equal((await getWorkshopCostComparison(f.pg,f.adminPrincipal,{workshopOrderId:id})).orders[0].quotedRevenuePiasters,'20000');
    assert.deepEqual(await scalar("SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS n FROM treasury_entries WHERE status='posted'",[]),cashBefore);
    const second=await order('R12-CANCEL');
    const day=(await scalar("SELECT to_char(NOW() AT TIME ZONE 'Africa/Cairo','YYYY-MM-DD') AS day",[])).day;
    await submit('sales.payment.collect','payment',randomUUID(),{clientId:f.clientId,receivedDate:day,
      amountPiasters:5000,allocations:[{invoiceId:second.invoiceId,amountPiasters:5000}]});
    const material=randomUUID();
    await f.pg.query("INSERT INTO treasury_entries(id,direction,kind,amount_piasters,source_type,source_id,operation_id,occurred_at,status) VALUES($1,'in','opening',10000,'synthetic',$2,$3,NOW(),'posted')",[randomUUID(),randomUUID(),randomUUID()]);
    await f.pg.query("INSERT INTO materials(id,code,name,unit,status,created_at,updated_at) VALUES($1,'R12-M','Synthetic material','sheet','active',NOW(),NOW())",[material]);
    for(const [key,type] of [['workshop_materials_unallocated','asset'],['inventory_materials','asset']]){
      const account=randomUUID();
      await f.pg.query('INSERT INTO accounts(id,code,name,account_type,active,created_at) VALUES($1,$2,$2,$3,TRUE,NOW())',[account,key,type]);
      await f.pg.query('INSERT INTO account_mappings(id,mapping_key,account_id,approved,updated_at) VALUES($1,$2,$3,TRUE,NOW())',[randomUUID(),key,account]);
    }
    const purchase=randomUUID();
    await submit('workshop.material-purchase.create','workshop_material_purchase',purchase,{
      materialId:material,quantity:'2',unit:'sheet',totalPiasters:'2000',purchaseDate:day,paidFrom:'treasury',reason:'Synthetic stock purchase'
    });
    const cashPurchased=await scalar("SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS n FROM treasury_entries WHERE status='posted'",[]);
    let cancelOperation;
    const cancelUi=await createWorkshopUiDriver(async(path,options={})=>{
      if(path==='/api/v3/sync/push') cancelOperation=JSON.parse(options.body).operations[0];
      const r=await callApi(f.handler,options.method||'GET',path,f.adminToken,options.body?JSON.parse(options.body):null);
      if(r.statusCode>=400) throw new Error(JSON.parse(r.body).error.message);
      return JSON.parse(r.body);
    },[],null,f.adminPrincipal.userId);
    await cancelUi.order('cancel',second.workOrderId,1,{cancellationDate:day,reason:'Customer cancelled before production'},{'data-wk-phase':'before'});
    await send(f.adminPrincipal,cancelOperation);
    await send(f.adminPrincipal,{...cancelOperation,envelope:{...cancelOperation.envelope,operationId:randomUUID()}},'rejected');
    const afterCancel=await scalar('SELECT status,manufacturing_started_at FROM workshop_orders WHERE id=$1',[second.workOrderId]);
    assert.equal(afterCancel.status,'cancelled');assert.equal(afterCancel.manufacturing_started_at,null);
    assert.equal((await scalar('SELECT status FROM workshop_material_purchases WHERE id=$1',[purchase])).status,'posted');
    assert.equal((await scalar('SELECT quantity::text AS n FROM workshop_material_purchases WHERE id=$1',[purchase])).n,'2.0000');
    assert.equal(BigInt((await scalar("SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS n FROM treasury_entries WHERE status='posted'",[])).n),BigInt(cashPurchased.n)-5000n);
    assert.equal((await scalar('SELECT status FROM invoices WHERE id=$1',[second.invoiceId])).status,'cancelled');
    effects.push('change: price fixed before customer and owner approval, linked invoice and scope, replay deduplicated',
      'carrier: saved cost and collection declaration, no cash posting',
      'complaint: linked photo, role denial, repair cost and partial refund reflected on original',
      'cancellation: purchased stock retained, paid amount refunded once, invoice cancelled');
    console.log('R12_EFFECTS '+JSON.stringify(effects));
  } finally {await f.pg.close();}
});

test('R13 shipment receipt, carrier settlement and compensation preserve cash, debt and order profit',async()=>{
  const f=await setupWorkshopFixture();
  const query=async(sql,args=[])=>(await f.pg.query(sql,args)).rows;
  const scalar=async(sql,args=[])=>(await query(sql,args))[0];
  const send=async(principal,operation,expected='applied')=>{
    const r=(await f.dispatch(principal,[operation])).results[0];
    if(expected==='rejected') {assert.ok(r.status===403||r.response?.status==='rejected',JSON.stringify(r));return r;}
    assert.equal(r.response?.status,expected,JSON.stringify(r));return r.response;
  };
  let last, principal=f.adminPrincipal;
  const submit=async(command,type,id,payload)=>{
    last=op(command,type,id,JSON.parse(JSON.stringify(payload)));
    return send(principal,last);
  };
  const cash=async()=>BigInt((await scalar("SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS n FROM treasury_entries WHERE status='posted'")).n);
  try {
    const q=randomUUID();
    await submit('quotation.create','quotation',q,{clientId:f.clientId,displayNumber:'R13-Q',unifiedPricing:{
      products:[{id:'frame',description:'Synthetic frame',quantity:2,materials:[],serviceCostPiasters:5000}],
      shippingCollectedPiasters:4000,shippingActualCostPiasters:3000
    }});
    await submit('quotation.present','quotation',q,{quotationId:q});
    const approved=await submit('quotation.approve','quotation',q,{quotationId:q,stageNames:['design'],
      responsibleEmployeeId:f.workerEmpId,depositExemptionReason:'Synthetic test'});
    const {workOrderId:id,invoiceId}=approved.details;
    const item=await scalar('SELECT id FROM quote_items WHERE quote_version_id=(SELECT approved_quote_version_id FROM workshop_orders WHERE id=$1)',[id]);
    principal=f.workerPrincipal;
    await submit('workshop.order.accept','workshop_order',id,{workOrderId:id});
    await submit('workshop.order.start','workshop_order',id,{workOrderId:id});
    const ui=await exerciseV5WorkshopUi({orders:[{id,items:[{id:item.id,description:'Synthetic frame',quantity:'2'}]}],submitOp:submit,uploadLinkedFile:async()=>({})});
    await ui.change({workshopOrderId:id,title:'Price reduction',description:'Agreed reduction',quantityDelta:'0',quoteItemId:item.id,priceDeltaEgp:'0',costDeltaEgp:'0'});
    const change=last.envelope.entityId;
    principal=f.adminPrincipal;
    await submit('workshop.change-order.price','workshop_change_order',change,{changeOrderId:change,priceDeltaPiasters:-5000,costDeltaPiasters:0});
    principal=f.workerPrincipal;await ui.customer(change,'approved');
    principal=f.adminPrincipal;await ui.approve(change,'approved');
    const changeOperation=last;await send(f.adminPrincipal,changeOperation);
    assert.equal((await scalar('SELECT COUNT(*)::int AS n FROM sales_return_notes WHERE invoice_id=$1',[invoiceId])).n,1);
    const reducedTotal=BigInt((await scalar('SELECT total_piasters::text AS n FROM invoices WHERE id=$1',[invoiceId])).n);
    principal=f.workerPrincipal;
    await submit('workshop.production.record','workshop_order',id,{quoteItemId:item.id,kind:'produced',quantity:'2',reason:'Verified output'});
    await submit('workshop.stage.start','workshop_order',id,{stageName:'design'});
    await submit('workshop.stage.complete','workshop_order',id,{stageName:'design'});
    await submit('workshop.order.complete','workshop_order',id,{workOrderId:id});
    principal=f.adminPrincipal;
    const photo=await seedWorkshopQualityPhoto(f.pg,id,f.adminPrincipal.userId);
    await submit('workshop.quality.decide','workshop_order',id,{decision:'approved',photoFileId:photo,reason:'Checked'});
    const deliveryUi=await createWorkshopUiDriver(async(path,options={})=>{
      const r=await callApi(f.handler,options.method||'GET',path,f.adminToken,options.body?JSON.parse(options.body):null);
      if(r.statusCode>=400) throw new Error(JSON.parse(r.body).error.message);return JSON.parse(r.body);
    },[],null,f.adminPrincipal.userId);
    const version=(await scalar('SELECT version FROM workshop_orders WHERE id=$1',[id])).version;
    await deliveryUi.delivery(id,Number(version),[{id:item.id,description:'Synthetic frame',required:'2'}],{
      deliveredItem0:'2',customerAccepted:'true',shipmentMethod:'carrier',carrierName:'Synthetic carrier',
      carrierCost:'30',carrierCollected:'40',trackingNumber:'R13'
    });
    const delivery=(await scalar('SELECT s.delivery_id FROM workshop_shipment_details s JOIN deliveries d ON d.id=s.delivery_id WHERE d.workshop_order_id=$1',[id])).delivery_id;
    const day=(await scalar("SELECT to_char(NOW() AT TIME ZONE 'Africa/Cairo','YYYY-MM-DD') AS day")).day;
    const paymentId=randomUUID();
    await submit('sales.payment.collect','payment',paymentId,{clientId:f.clientId,receivedDate:day,amountPiasters:10000,
      allocations:[{invoiceId,amountPiasters:10000}]});
    const initialCash=await cash();
    const overview=()=>getV5WorkflowsOverview(f.pg,f.adminPrincipal);
    const missingCarrier=(await f.dispatch(f.adminPrincipal,[op('workshop.shipment.finance','workshop_shipment',delivery,{
      kind:'cost_approve',amountPiasters:3000,reason:'Missing carrier mapping'
    })])).results[0].response;
    assert.equal(missingCarrier.errorCode,'FINANCE_ACCOUNT_MAPPING_REQUIRED');
    assert.equal(missingCarrier.mappingKey,'carrier_shipping_expense');
    assert.equal(missingCarrier.mappingLabel,'مصروف شركة الشحن');
    for(const [key,type] of [['carrier_shipping_expense','expense'],['carrier_payable','liability'],
      ['carrier_compensation_receivable','asset'],['carrier_compensation_income','revenue']]) {
      const acct=randomUUID();
      await f.pg.query('INSERT INTO accounts(id,code,name,account_type,active,created_at) VALUES($1,$2,$2,$3,TRUE,NOW())',[acct,key,type]);
      const msg=await exerciseAccountMappingUi(await overview(),submit,{key,accountId:acct});
      assert.equal(msg,'تم حفظ دليل الحسابات.');
    }
    const uiAction=async(kind,values={})=>{
      const o=await overview();
      assert.ok(o.shipmentFinance.some(s=>s.delivery_id===delivery),JSON.stringify(o.shipmentFinance));
      const msg=await exerciseShipmentFinanceUi(o,async(command,type,entity,payload)=>submit(command,type,entity,payload),
        {shipment:delivery,kind,reason:'Synthetic verification',...values});
      assert.equal(msg,'تم حفظ تسوية الشحن.');
      return last.envelope.operationId;
    };
    const link=await uiAction('receipt_link',{payment:paymentId,amount:'40'});
    const linkOp=last;assert.equal((await send(f.adminPrincipal,linkOp)).duplicate,true);
    assert.equal(await cash(),initialCash);
    assert.deepEqual((await getV5WorkflowsOverview(f.pg,f.workerPrincipal)).shipmentFinance,[]);
    await send(f.workerPrincipal,op('workshop.shipment.finance','workshop_shipment',delivery,{kind:'reversal',parentId:link,reason:'Unauthorized'}),'rejected');
    const reversePay=op('finance.settlement.reverse','financial_settlement',randomUUID(),{paymentId,reason:'Reverse receipt'});
    const blocked=(await f.dispatch(f.adminPrincipal,[reversePay])).results[0];
    assert.equal(blocked.response?.errorCode,'SHIPMENT_RECEIPT_LINKED',JSON.stringify(blocked));
    for(const operation of [
      op('finance.settlement.reallocate','financial_settlement',randomUUID(),{paymentId,fromInvoiceId:invoiceId,toInvoiceId:randomUUID(),amountPiasters:100,reason:'Move allocation'}),
      op('finance.settlement.return','financial_settlement',randomUUID(),{invoiceId,netPiasters:100,taxPiasters:0,reason:'Return sale'}),
      op('sales.invoice.cancel','invoice',invoiceId,{cancellationDate:day,refundedPiasters:0,reason:'Cancel invoice'})
    ]) {
      const result=(await f.dispatch(f.adminPrincipal,[operation])).results[0];
      assert.equal(result.response?.errorCode,operation.command==='sales.invoice.cancel'?'SALES_RETURN_REVIEW_REQUIRED':'SHIPMENT_RECEIPT_LINKED',JSON.stringify(result));
    }
    await f.pg.query("UPDATE account_mappings SET approved=FALSE WHERE mapping_key='carrier_payable'");
    const failed=(await f.dispatch(f.adminPrincipal,[op('workshop.shipment.finance','workshop_shipment',delivery,{
      kind:'cost_approve',amountPiasters:3000,reason:'Missing mapping'
    })])).results[0];
    assert.equal(failed.response?.errorCode,'FINANCE_ACCOUNT_MAPPING_REQUIRED',JSON.stringify(failed));
    assert.equal((await scalar("SELECT COUNT(*)::int AS n FROM workshop_shipment_financial_events WHERE delivery_id=$1 AND kind='cost_approve'",[delivery])).n,0);
    assert.equal(await cash(),initialCash);
    await f.pg.query("UPDATE account_mappings SET approved=TRUE WHERE mapping_key='carrier_payable'");
    const cost=await uiAction('cost_approve',{amount:'30'});
    const finalCost=(shipping)=>op('workshop.cost.decide','workshop_order',id,{
      workshopOrderId:id,action:'finalized',reason:'Review posted shipping',allocatedOverheadPiasters:0,shippingCostPiasters:shipping
    });
    const mismatched=(await f.dispatch(f.adminPrincipal,[finalCost(2000)])).results[0];
    assert.equal(mismatched.response?.errorCode,'COST_SHIPPING_POSTED_MISMATCH',JSON.stringify(mismatched));
    await send(f.adminPrincipal,finalCost(3000));
    const locked=(await f.dispatch(f.adminPrincipal,[op('workshop.shipment.finance','workshop_shipment',delivery,{
      kind:'reversal',parentId:cost,reason:'Reopen first'
    })])).results[0];
    assert.equal(locked.response?.errorCode,'COST_REOPEN_REQUIRED',JSON.stringify(locked));
    await submit('workshop.cost.decide','workshop_order',id,{workshopOrderId:id,action:'reopened',reason:'Review further costs'});
    const paid=await uiAction('carrier_payment',{parent:cost,amount:'10'});
    assert.equal(await cash(),initialCash-1000n);
    await send(f.adminPrincipal,op('workshop.shipment.finance','workshop_shipment',delivery,{kind:'carrier_payment',parentId:cost,amountPiasters:3000,reason:'Too much'}),'rejected');
    const paidRemainder=await uiAction('carrier_payment',{parent:cost,amount:'20'});
    assert.equal(await cash(),initialCash-3000n);
    await send(f.adminPrincipal,op('workshop.shipment.finance','workshop_shipment',delivery,{kind:'reversal',parentId:cost,reason:'Dependent'}),'rejected');
    principal=f.workerPrincipal;
    await ui.defect({workshopOrderId:id,caseKind:'carrier_loss',quoteItemId:item.id,affectedQuantity:'1',reason:'Carrier lost frame'});
    const claim=last.envelope.entityId;
    principal=f.adminPrincipal;await ui.decide(claim,'carrier_claim','0');
    const before=(await getWorkshopCostComparison(f.pg,f.adminPrincipal,{workshopOrderId:id})).orders[0];
    const compensation=await uiAction('compensation_approve',{claim,amount:'25'});
    const after=(await getWorkshopCostComparison(f.pg,f.adminPrincipal,{workshopOrderId:id})).orders[0];
    assert.equal(BigInt(after.actualProfitPiasters),BigInt(before.actualProfitPiasters)+2500n);
    await uiAction('compensation_receive',{parent:compensation,amount:'10'});
    await uiAction('compensation_receive',{parent:compensation,amount:'15'});
    assert.equal(await cash(),initialCash-500n);
    await send(f.adminPrincipal,op('workshop.shipment.finance','workshop_shipment',delivery,{kind:'compensation_receive',parentId:compensation,amountPiasters:1,reason:'Overpayment'}),'rejected');
    assert.equal((await scalar('SELECT total_piasters::text AS n FROM invoices WHERE id=$1',[invoiceId])).n,String(reducedTotal));
    assert.equal((await scalar("SELECT COALESCE(SUM(amount_piasters),0)::text AS n FROM active_workshop_shipment_events WHERE delivery_id=$1 AND kind='compensation_receive'",[delivery])).n,'2500');
    const receipts=(await query("SELECT id FROM active_workshop_shipment_events WHERE delivery_id=$1 AND kind='compensation_receive'",[delivery])).map(r=>r.id);
    const availableCash=String(await cash());
    await f.pg.query("INSERT INTO treasury_entries(id,direction,kind,amount_piasters,source_type,source_id,operation_id,occurred_at,status) VALUES($1,'out','synthetic',$2,'synthetic',$3,$4,NOW(),'posted')",[randomUUID(),availableCash,randomUUID(),randomUUID()]);
    const noCash=(await f.dispatch(f.adminPrincipal,[op('workshop.shipment.finance','workshop_shipment',delivery,{
      kind:'reversal',parentId:receipts[0],reason:'Insufficient treasury'
    })])).results[0];
    assert.equal(noCash.response?.errorCode,'TREASURY_INSUFFICIENT',JSON.stringify(noCash));
    assert.equal((await scalar('SELECT COUNT(*)::int AS n FROM active_workshop_shipment_events WHERE id=$1',[receipts[0]])).n,1);
    await f.pg.query("INSERT INTO treasury_entries(id,direction,kind,amount_piasters,source_type,source_id,operation_id,occurred_at,status) VALUES($1,'in','synthetic',$2,'synthetic',$3,$4,NOW(),'posted')",[randomUUID(),availableCash,randomUUID(),randomUUID()]);
    for(const receipt of receipts) await uiAction('reversal',{parent:receipt});
    await uiAction('reversal',{parent:compensation});
    await uiAction('reversal',{parent:paid});
    await uiAction('reversal',{parent:paidRemainder});
    await uiAction('reversal',{parent:link});
    await send(f.adminPrincipal,op('workshop.shipment.finance','workshop_shipment',delivery,{kind:'reversal',parentId:link,reason:'Duplicate reversal'}),'rejected');
    assert.equal(await cash(),initialCash);
    assert.equal((await scalar('SELECT total_piasters::text AS n FROM invoices WHERE id=$1',[invoiceId])).n,String(reducedTotal));
    const journals=await query(`SELECT j.id,SUM(l.debit_piasters)::text AS d,SUM(l.credit_piasters)::text AS c FROM journal_entries j
      JOIN journal_lines l ON l.journal_entry_id=j.id WHERE j.source_type IN ('shipment_finance','shipment_finance_reversal') GROUP BY j.id`);
    assert.ok(journals.length>=8);for(const j of journals) assert.equal(j.d,j.c);
    await submit('finance.settlement.reverse','financial_settlement',randomUUID(),{paymentId,reason:'Reverse unlinked receipt'});
    assert.equal(await cash(),0n);
    assert.equal((await scalar('SELECT status FROM payments WHERE id=$1',[paymentId])).status,'reversed');
    console.log('R13_EFFECTS '+JSON.stringify(['negative change credited once after both approvals','receipt linked to cash allocation; reversal protected',
      'carrier expense and payable separate from partial payments','approved compensation affects profit once; partial receipts and reversals reconcile','roles, duplicates, limits and balanced journals verified']));
  } finally {await f.pg.close();}
});

test('R13 cancellation releases a reserved offcut once and rolls back on failure',async()=>{
  const f=await setupWorkshopFixture(), material=randomUUID(),warehouse=randomUUID(),purchase=randomUUID(),offcut=randomUUID();
  const query=async(sql,args=[])=>(await f.pg.query(sql,args)).rows;
  const scalar=async(sql,args=[])=>(await query(sql,args))[0];
  const send=async(p,operation,expected='applied')=>{
    const r=(await f.dispatch(p,[operation])).results[0];
    if(expected==='rejected') {assert.ok(r.status===403||r.response?.status==='rejected',JSON.stringify(r));return r;}
    assert.equal(r.response?.status,expected,JSON.stringify(r));return r.response;
  };
  try {
    const q=randomUUID();
    await send(f.adminPrincipal,op('quotation.create','quotation',q,{clientId:f.clientId,displayNumber:'R13-CANCEL',
      description:'Synthetic cut',quantity:1,unitPricePiasters:10000}));
    await send(f.adminPrincipal,op('quotation.present','quotation',q,{quotationId:q}));
    const approved=await send(f.adminPrincipal,op('quotation.approve','quotation',q,{quotationId:q,stageNames:['design'],
      responsibleEmployeeId:f.workerEmpId,depositExemptionReason:'Synthetic test'}));
    const {workOrderId:id,invoiceId}=approved.details;
    await send(f.workerPrincipal,op('workshop.order.accept','workshop_order',id,{workOrderId:id}));
    const item=await scalar('SELECT id FROM quote_items WHERE quote_version_id=(SELECT approved_quote_version_id FROM workshop_orders WHERE id=$1)',[id]);
    await f.pg.query("INSERT INTO materials(id,code,name,unit,status,created_at,updated_at) VALUES($1,'R13-M','Synthetic sheet','sheet','active',NOW(),NOW())",[material]);
    await f.pg.query("INSERT INTO warehouses(id,code,name,kind) VALUES($1,'R13-W','Synthetic offcuts','offcuts')",[warehouse]);
    for(const key of ['inventory_materials','workshop_materials_unallocated']) {
      const acct=randomUUID();
      await f.pg.query('INSERT INTO accounts(id,code,name,account_type,active,created_at) VALUES($1,$2,$2,\'asset\',TRUE,NOW())',[acct,key]);
      await f.pg.query('INSERT INTO account_mappings(id,mapping_key,account_id,approved,updated_at) VALUES($1,$2,$3,TRUE,NOW())',[randomUUID(),key,acct]);
    }
    await f.pg.query(`INSERT INTO item_components(id,quote_item_id,material_id,dimensions,quantity,unit,display_position)
      VALUES($1,$2,$3,$4::jsonb,1,'sheet',1)`,[randomUUID(),item.id,material,JSON.stringify({sheetWidthMm:100,sheetLengthMm:100,partWidthMm:20,partLengthMm:20,partsPerProduct:1})]);
    await f.pg.query(`INSERT INTO workshop_material_purchases(id,material_id,quantity,unit,total_piasters,unit_cost_piasters,purchased_at,paid_from,status,operation_id,created_by,created_at)
      VALUES($1,$2,1,'sheet',100000,100000,NOW(),'treasury','posted',$3,$4,NOW())`,[purchase,material,randomUUID(),f.adminPrincipal.userId]);
    const actor={...f.adminPrincipal,requiredPermission:'finance.manage',entityType:'offcut',entityId:offcut,operationId:randomUUID()};
    await createManualOffcut(f.pg,actor,{materialId:material,warehouseId:warehouse,widthMm:'20',lengthMm:'20',
      bookValuePiasters:'4000',sourcePurchaseId:purchase,sourceQuantity:'0.0400',reason:'Synthetic measured offcut'});
    const saved=await send(f.adminPrincipal,op('workshop.cut-plan.save','workshop_order',id,{expectedRevision:0,
      reason:'Reserve before start',sources:[{type:'offcut',offcutId:offcut,expectedVersion:1}]}));
    assert.ok(saved.details.planId);
    const state=()=>scalar('SELECT status,version,book_value_piasters::text AS value FROM offcuts WHERE id=$1',[offcut]);
    const reserved=await state();assert.equal(reserved.status,'reserved');assert.equal(reserved.value,'4000');
    const invoiceBefore=await scalar('SELECT status,total_piasters::text AS total FROM invoices WHERE id=$1',[invoiceId]);
    const day=(await scalar("SELECT to_char(NOW() AT TIME ZONE 'Africa/Cairo','YYYY-MM-DD') AS day")).day;
    const payload={cancellationDate:day,reason:'Customer cancelled before start'};
    const cancelActor={...f.adminPrincipal,requiredPermission:'finance.manage',entityType:'workshop_order',entityId:id,operationId:randomUUID()};
    await assert.rejects(()=>f.pg.transaction(async tx=>{
      await cancelWorkshopOrderWithSettlement(tx,cancelActor,payload);
      throw new Error('Synthetic failure after release');
    }),/Synthetic failure/);
    assert.deepEqual(await state(),reserved);
    assert.deepEqual(await scalar('SELECT status,total_piasters::text AS total FROM invoices WHERE id=$1',[invoiceId]),invoiceBefore);
    assert.equal((await scalar('SELECT status FROM workshop_cut_plan_revisions WHERE id=$1',[saved.details.planId])).status,'selected');
    await send(f.workerPrincipal,op('workshop.order.cancel','workshop_order',id,payload),'rejected');
    let cancelOperation;
    const ui=await createWorkshopUiDriver(async(path,options={})=>{
      if(path==='/api/v3/sync/push') cancelOperation=JSON.parse(options.body).operations[0];
      const r=await callApi(f.handler,options.method||'GET',path,f.adminToken,options.body?JSON.parse(options.body):null);
      if(r.statusCode>=400) throw new Error(JSON.parse(r.body).error.message);return JSON.parse(r.body);
    },[],null,f.adminPrincipal.userId);
    const version=(await scalar('SELECT version FROM workshop_orders WHERE id=$1',[id])).version;
    await ui.order('cancel',id,Number(version),payload,{'data-wk-phase':'before'});
    const released=await state();assert.equal(released.status,'available');assert.equal(released.value,'4000');
    assert.equal((await send(f.adminPrincipal,cancelOperation)).duplicate,true);
    await send(f.adminPrincipal,op('workshop.order.cancel','workshop_order',id,payload),'rejected');
    assert.deepEqual(await state(),released);
    assert.equal((await scalar("SELECT COUNT(*)::int AS n FROM audit_log WHERE action='inventory.offcut.release' AND entity_id IN (SELECT id FROM offcut_allocations WHERE workshop_order_id=$1)",[id])).n,1);
    assert.equal((await scalar('SELECT status FROM invoices WHERE id=$1',[invoiceId])).status,'cancelled');
    console.log('R13_CANCEL_EFFECTS reserved offcut released once; rollback preserves reservation, value and invoice');
  } finally {await f.pg.close();}
});

test('R14 stock valuation mapping review preserves history and posts each adjustment once',async()=>{
  const f=await setupWorkshopFixture(),material=randomUUID(),warehouse=randomUUID(),gainId=randomUUID(),lossId=randomUUID(),inventoryId=randomUUID(),inactive=randomUUID();
  const query=async(sql,args=[])=>(await f.pg.query(sql,args)).rows;
  const scalar=async(sql,args=[])=>(await query(sql,args))[0];
  const send=async(command,type,id,payload,operationId=randomUUID(),principal=f.adminPrincipal)=>{
    const r=(await f.dispatch(principal,[op(command,type,id,payload,operationId)])).results[0];
    return r.response??r;
  };
  const submit=async(command,type,id,payload)=>{
    const r=await send(command,type,id,payload);
    if(r.status!=='applied') throw new Error(JSON.stringify(r));return r;
  };
  try {
    await f.pg.query("INSERT INTO materials(id,code,name,unit,status,created_at,updated_at) VALUES($1,'R14-M','Synthetic stock','piece','active',NOW(),NOW())",[material]);
    await f.pg.query("INSERT INTO warehouses(id,code,name,kind) VALUES($1,'R14-W','Synthetic warehouse','maintenance_stock')",[warehouse]);
    for(const [acct,key,type,active] of [[inventoryId,'R14-I','asset',true],[gainId,'R14-G','revenue',true],
      [lossId,'R14-L','expense',true],[inactive,'R14-X','expense',false]]) {
      await f.pg.query('INSERT INTO accounts(id,code,name,account_type,active,created_at) VALUES($1,$2,$2,$3,$4,NOW())',[acct,key,type,active]);
    }
    const overview=()=>getV5WorkflowsOverview(f.pg,f.adminPrincipal);
    const map=async(key,accountId)=>assert.equal(await exerciseAccountMappingUi(await overview(),submit,{key,accountId}),'تم حفظ دليل الحسابات.');
    await map('inventory_materials',inventoryId);
    const add=async(id,previous,next)=>f.pg.query(`INSERT INTO stock_valuation_adjustments
      (id,material_id,warehouse_id,source_id,operation_id,quantity,unit_price_piasters,previous_piasters,new_piasters,
       delta_piasters,valued_at,actor_id,posting_status) VALUES($1,$2,$3,$4,$5,2,1000,$6,$7,$8,NOW(),$9,'pending_mapping')`,
      [id,material,warehouse,randomUUID(),randomUUID(),previous,next,next-previous,f.adminPrincipal.userId]);
    const plus=randomUUID(),minus=randomUUID();await add(plus,2000,2800);await add(minus,2800,2400);
    const snapshot=async()=>({
      journals:await query("SELECT id,source_id FROM journal_entries ORDER BY id"),
      lines:await query("SELECT journal_entry_id,account_id,debit_piasters::text AS d,credit_piasters::text AS c FROM journal_lines ORDER BY id"),
      cash:await query("SELECT id,amount_piasters::text AS n FROM treasury_entries ORDER BY id"),
      stock:await query("SELECT id,posting_status,journal_id FROM stock_valuation_adjustments ORDER BY id")
    });
    const before=await snapshot(),failedId=randomUUID();
    let failed;
    const postUi=(id,operationId,expectFailure=false)=>exerciseStockPostUi({id,kind:'stock',postingStatus:'pending_mapping',materialCode:'R14-M',warehouseCode:'R14-W'},
      async(command,type,entity,payload)=>{
        const response=await send(command,type,entity,JSON.parse(JSON.stringify(payload)),operationId);
        if(response.status!=='applied') {failed=response;throw new Error(response.errorCode);}
      },expectFailure);
    await postUi(plus,failedId,true);
    assert.equal(failed.mappingKey,'inventory_revaluation_gain');assert.deepEqual(await snapshot(),before);
    const receipt=await getOperationReceipt(f.pg,f.adminPrincipal,failedId);
    assert.equal(receipt.result.mappingKey,'inventory_revaluation_gain');
    const restrictedReceipt=await getOperationReceipt(f.pg,{...f.adminPrincipal,role:'operations'},failedId);
    assert.equal(restrictedReceipt.result.mappingKey,undefined);assert.equal(restrictedReceipt.result.mappingLabel,undefined);
    for(const wrong of [inventoryId,inactive]) {
      const r=await send('finance.catalog.save','account_catalog',wrong,{kind:'mapping',mappingKey:'inventory_revaluation_loss',
        accountId:wrong,approved:true,reviewed:true,reason:'Synthetic mismatch'});
      assert.equal(r.errorCode,'ACCOUNT_TYPE_MISMATCH');
    }
    const denied=await send('finance.catalog.save','account_catalog',gainId,{kind:'mapping',mappingKey:'inventory_revaluation_gain',
      accountId:gainId,approved:true,reviewed:true,reason:'Unauthorized'},randomUUID(),f.workerPrincipal);
    assert.equal(denied.status,403);
    await map('inventory_revaluation_gain',gainId);
    const retry=randomUUID();
    await postUi(plus,retry);
    assert.equal((await send('inventory.valuation.post','stock_valuation',plus,{},retry)).status,'applied');
    const posted=await snapshot(),oldLines=posted.lines;
    const missing=await send('inventory.valuation.post','stock_valuation',minus,{});
    assert.equal(missing.mappingKey,'inventory_revaluation_loss');assert.deepEqual(await snapshot(),posted);
    await map('inventory_revaluation_loss',lossId);
    const retryMinus=randomUUID();
    await postUi(minus,retryMinus);
    assert.equal((await send('inventory.valuation.post','stock_valuation',minus,{},retryMinus)).status,'applied');
    const after=await snapshot();
    assert.equal(after.journals.filter(j=>j.source_id===plus||j.source_id===minus).length,2);
    assert.ok(oldLines.every(l=>after.lines.some(n=>JSON.stringify(n)===JSON.stringify(l))));
    assert.deepEqual(after.cash,before.cash);
    console.log('R14_STOCK_EFFECTS missing and wrong mappings blocked; gain and loss posted once without changing cash or prior lines');
  } finally {await f.pg.close();}
});
