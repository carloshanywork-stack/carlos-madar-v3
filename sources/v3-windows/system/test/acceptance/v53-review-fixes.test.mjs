import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PassThrough } from 'node:stream';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import { getCommandCenterSummary } from '../../src/dashboard/command-center-service.mjs';
import { executeGlobalSearch } from '../../src/dashboard/global-search-service.mjs';
import { mergeClients } from '../../src/maintenance/client-master-service.mjs';
import { recordSalaryCorrection, getV5WorkflowsOverview } from '../../src/finance/v5-persistence-service.mjs';
import { createApiHandler } from '../../apps/api/server.mjs';
import { parseAttendanceCsv } from '../../apps/web/assets/v5-workflows.mjs';

const systemRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

async function invokeInProcess(handler, method, url, { token = null, body = null } = {}) {
  const req = new PassThrough();
  req.method = method;
  req.url = url;
  req.headers = {
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(body !== null ? { 'content-type': 'application/json' } : {})
  };
  let statusCode = 200;
  let resHeaders = {};
  const chunks = [];
  const res = {
    writeHead(code, headers = {}) { statusCode = code; resHeaders = headers; },
    setHeader(k, v) { resHeaders[String(k).toLowerCase()] = v; },
    end(chunk) { if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)); }
  };
  const done = handler(req, res);
  if (body !== null) req.write(JSON.stringify(body));
  req.end();
  await done;
  const text = Buffer.concat(chunks).toString('utf8');
  return { statusCode, headers: resHeaders, text, json: text ? JSON.parse(text) : null };
}

test('V5.3 Review Fixes 1 & 2 (D052 & D018): command center filters Cairo month and reads configurable decision_rules thresholds', async () => {
  const demo = await createSyntheticDemoDatabase();
  const { pg, meta } = demo;
  const { adminUserId, adminDeviceId } = meta;
  const clientIds = (await pg.query('SELECT id FROM clients ORDER BY client_code ASC')).rows.map((r) => r.id);
  await pg.exec(await readFile(resolve(systemRoot, 'db/migrations/004-v5-persistence-tables.sql'), 'utf8'));

  const admin = {
    userId: adminUserId,
    deviceId: adminDeviceId,
    role: 'admin',
    permissionCodes: ['users.manage', 'finance.manage', 'approvals.manage', 'conflicts.manage', 'maintenance.manage']
  };

  // Clear seeded invoices so assertions are exact
  await pg.query('DELETE FROM payment_allocations');
  await pg.query('DELETE FROM payments');
  await pg.query('DELETE FROM invoice_versions');
  await pg.query('DELETE FROM invoices');

  // Seed 2 workshop orders: one delivered 12 days ago (overdue under [10], NOT under [15]), one undelivered (never overdue!)
  const qt1 = randomUUID(), qv1 = randomUUID(), woDelivered = randomUUID();
  const qt2 = randomUUID(), qv2 = randomUUID(), woUndelivered = randomUUID();
  await pg.query(`INSERT INTO quotations (id, client_id, display_number, status, created_by, created_at, version) VALUES ($1,$2,'QT-R1','converted',$3,NOW(),1), ($4,$2,'QT-R2','converted',$3,NOW(),1)`, [qt1, clientIds[0], adminUserId, qt2]);
  await pg.query(`INSERT INTO quote_versions (id, quotation_id, version, status, created_at, created_by) VALUES ($1,$2,1,'approved',NOW(),$3), ($4,$5,1,'approved',NOW(),$3)`, [qv1, qt1, adminUserId, qv2, qt2]);
  await pg.query(`INSERT INTO workshop_orders (id, approved_quote_version_id, display_number, accepted_scope, status, approved_at, created_by, version) VALUES ($1,$2,'WO-R1','{}'::jsonb,'delivered',NOW(),$3,1), ($4,$5,'WO-R2','{}'::jsonb,'in_progress',NOW(),$3,1)`, [woDelivered, qv1, adminUserId, woUndelivered, qv2]);

  // Delivered 12 days ago
  await pg.query(`INSERT INTO deliveries (id, workshop_order_id, delivered_by, delivered_at, delivered_quantity, operation_id) VALUES ($1,$2,$3,NOW() - INTERVAL '12 days',1,$4)`, [randomUUID(), woDelivered, adminUserId, randomUUID()]);

  // Invoice A: 2026-11-30T23:00:00Z = 2026-12-01T01:00:00+02:00 (Cairo December!) -> 100,000 net + 20,000 shipping + 14,000 tax
  const invA = randomUUID();
  await pg.query(`INSERT INTO invoices (id, document_number, kind, client_id, status, currency, subtotal_piasters, discount_piasters, tax_piasters, total_piasters, due_date, created_at, created_by) VALUES ($1,'INV-DEC-CAIRO','sales',$2,'issued','EGP',120000,0,14000,134000,CURRENT_DATE - 30,'2026-11-30T23:00:00Z',$3)`, [invA, clientIds[0], adminUserId]);
  await pg.query(`INSERT INTO invoice_versions (id, invoice_id, version, reason, snapshot, changed_at, changed_by) VALUES ($1,$2,1,'initial',$3::jsonb,'2026-11-30T23:00:00Z',$4)`, [randomUUID(), invA, JSON.stringify({ workOrderId: woDelivered, shippingCollectedPiasters: '20000' }), adminUserId]);

  // Invoice B: Undelivered workshop order with old due_date -> MUST NOT be overdue under D018! Issued 2026-11-15 (Cairo November!)
  const invB = randomUUID();
  await pg.query(`INSERT INTO invoices (id, document_number, kind, client_id, status, currency, subtotal_piasters, discount_piasters, tax_piasters, total_piasters, due_date, created_at, created_by) VALUES ($1,'INV-NOV-UNDELIV','sales',$2,'issued','EGP',50000,0,0,50000,CURRENT_DATE - 60,'2026-11-15T10:00:00Z',$3)`, [invB, clientIds[0], adminUserId]);
  await pg.query(`INSERT INTO invoice_versions (id, invoice_id, version, reason, snapshot, changed_at, changed_by) VALUES ($1,$2,1,'initial',$3::jsonb,'2026-11-15T10:00:00Z',$4)`, [randomUUID(), invB, JSON.stringify({ workOrderId: woUndelivered, shippingCollectedPiasters: '0' }), adminUserId]);

  // Invoice C: issued in November, cancelled in December.
  const invC = randomUUID();
  await pg.query(`INSERT INTO invoices (id, document_number, kind, client_id, status, currency, subtotal_piasters, discount_piasters, tax_piasters, total_piasters, due_date, created_at, created_by) VALUES ($1,'INV-DEC-CANCEL','sales',$2,'cancelled','EGP',25000,0,0,25000,CURRENT_DATE,'2026-11-20T10:00:00Z',$3)`, [invC, clientIds[0], adminUserId]);
  await pg.query(`INSERT INTO invoice_versions (id, invoice_id, version, reason, snapshot, changed_at, changed_by) VALUES ($1,$2,1,'initial',$3::jsonb,'2026-12-05T10:00:00Z',$4)`, [randomUUID(), invC, JSON.stringify({ workOrderId: woUndelivered, shippingCollectedPiasters: '0', cancellation: { cancellationDate: '2026-12-05' } }), adminUserId]);

  // Configure DB decision_rules debt_aging_days = [15, 30] (actual column names: threshold_value, active, scope_level)
  await pg.query(
    `INSERT INTO decision_rules (id, rule_key, scope_level, scope_ref, specificity, priority, label, threshold_value, active, version, created_by, updated_by)
     VALUES ($1,'debt_aging_days','global',NULL,0,10,'أعمار الديون المخصصة','{"days":[15,30]}'::jsonb,TRUE,1,$2,$2)`,
    [randomUUID(), adminUserId]
  );

  // Under DB rule [15, 30], 12-day-delivered invoice is NOT overdue, and undelivered invB is NOT overdue
  const sumDecRule = await getCommandCenterSummary(pg, admin, { month: '2026-12' });
  assert.equal(sumDecRule.sources.finance.status, 'ok', sumDecRule.sources.finance.error ?? '');
  assert.deepEqual(sumDecRule.sources.finance.data.debtAlertThresholds, [15, 30]);
  assert.equal(sumDecRule.sources.finance.data.overdueCount, 0, '12 days delivered must NOT be overdue when DB threshold is [15,30]');
  assert.equal(sumDecRule.sources.finance.data.selectedMonth, '2026-12');
  // December Cairo net workshop sales = 100,000 (invA, excl 20k shipping & 14k tax) - 25,000 (invC cancellation) = 75,000
  assert.equal(sumDecRule.sources.finance.data.workshopTargetKpi.netWorkshopSalesPiasters, '75000');
  assert.equal(sumDecRule.sources.finance.data.workshopTargetKpi.taxExcludedPiasters, '14000');

  // November includes invB and the original issue of invC; invA falls in December in Cairo.
  const sumNov = await getCommandCenterSummary(pg, admin, { month: '2026-11' });
  assert.equal(sumNov.sources.finance.data.workshopTargetKpi.netWorkshopSalesPiasters, '75000');

  // Explicit threshold override [5, 10] makes 12-day-delivered invA overdue (134,000), while undelivered invB stays NOT overdue!
  const sumTight = await getCommandCenterSummary(pg, admin, { month: '2026-12', debtAlertThresholds: [5, 10] });
  assert.deepEqual(sumTight.sources.finance.data.debtAlertThresholds, [5, 10]);
  assert.equal(sumTight.sources.finance.data.overdueCount, 1);
  assert.equal(sumTight.sources.finance.data.overduePiasters, 134000);
  const overdueAlert = sumTight.attention.find((a) => a.id === 'overdue-invoices');
  assert.ok(overdueAlert && overdueAlert.limit.includes('5 / 10'));
});

test('V5.3 Review Fix 3 (D123): rep global search strictly isolates assigned machines across two reps', async () => {
  const demo = await createSyntheticDemoDatabase();
  const { pg, meta } = demo;
  const { adminUserId } = meta;
  const clientIds = (await pg.query('SELECT id FROM clients ORDER BY client_code ASC')).rows.map((r) => r.id);

  const dept = (await pg.query('SELECT id FROM departments LIMIT 1')).rows[0].id;
  const site = (await pg.query('SELECT id FROM sites LIMIT 1')).rows[0].id;
  const empRepA = randomUUID(), empRepB = randomUUID();
  const userRepA = randomUUID(), userRepB = randomUUID();
  await pg.query(
    `INSERT INTO employees (id, department_id, employee_code, full_name, start_date, status, created_at, updated_at)
     VALUES ($1,$3,'REP-A','مندوب أ',CURRENT_DATE,'active',NOW(),NOW()),
            ($2,$3,'REP-B','مندوب ب',CURRENT_DATE,'active',NOW(),NOW())`,
    [empRepA, empRepB, dept]
  );
  await pg.query(
    `INSERT INTO users (id, employee_id, login, login_key, password_hash, status, created_at, updated_at)
     VALUES ($1,$2,'rep.a','rep.a','hash','active',NOW(),NOW()),
            ($3,$4,'rep.b','rep.b','hash','active',NOW(),NOW())`,
    [userRepA, empRepA, userRepB, empRepB]
  );

  // 3 machines sharing prefix "ISO-": M1 assigned to Rep A, M2 assigned to Rep B, M3 unassigned
  const m1 = randomUUID(), m2 = randomUUID(), m3 = randomUUID();
  await pg.query(
    `INSERT INTO machines (id, client_id, site_id, code, name_ar, status, created_at, updated_at)
     VALUES ($1,$4,$5,'ISO-M1','ماكينة مندوب أ','active',NOW(),NOW()),
            ($2,$4,$5,'ISO-M2','ماكينة مندوب ب','active',NOW(),NOW()),
            ($3,$4,$5,'ISO-M3','ماكينة غير مسندة','active',NOW(),NOW())`,
    [m1, m2, m3, clientIds[0], site]
  );

  const cycleId = randomUUID();
  await pg.query(`INSERT INTO maintenance_cycles (id, client_id, month, status, created_by, created_at) VALUES ($1,$2,'2026-12','open',$3,NOW())`, [cycleId, clientIds[0], adminUserId]);
  const ordA = randomUUID(), ordB = randomUUID();
  await pg.query(
    `INSERT INTO maintenance_orders (id, cycle_id, status, created_at, created_by, version)
     VALUES ($1,$3,'assigned',NOW(),$4,1), ($2,$3,'assigned',NOW(),$4,1)`,
    [ordA, ordB, cycleId, adminUserId]
  );
  await pg.query(
    `INSERT INTO maintenance_cards (id, order_id, machine_id, status, created_at, updated_at, version)
     VALUES ($1,$3,$4,'assigned',NOW(),NOW(),1), ($2,$5,$6,'assigned',NOW(),NOW(),1)`,
    [randomUUID(), randomUUID(), ordA, m1, ordB, m2]
  );
  await pg.query(
    `INSERT INTO order_assignments (id, order_id, employee_id, assigned_by, assigned_at, status)
     VALUES ($1,$3,$4,$7,NOW(),'assigned'), ($2,$5,$6,$7,NOW(),'accepted')`,
    [randomUUID(), randomUUID(), ordA, empRepA, ordB, empRepB, adminUserId]
  );

  const repA = { userId: userRepA, employeeId: empRepA, role: 'rep' };
  const repB = { userId: userRepB, employeeId: empRepB, role: 'rep' };
  const ops = { userId: randomUUID(), role: 'operations' };
  const admin = { userId: adminUserId, role: 'admin' };

  const resA = await executeGlobalSearch(pg, repA, 'ISO-');
  assert.deepEqual(resA.results.map((r) => r.id), [m1], 'Rep A must ONLY see M1');

  const resB = await executeGlobalSearch(pg, repB, 'ISO-');
  assert.deepEqual(resB.results.map((r) => r.id), [m2], 'Rep B must ONLY see M2');

  // Rep with no employeeId sees nothing
  const resNoEmp = await executeGlobalSearch(pg, { userId: randomUUID(), role: 'rep' }, 'ISO-');
  assert.equal(resNoEmp.results.length, 0);

  // Rep searching financial entity gets zero results
  const resAInv = await executeGlobalSearch(pg, repA, 'INV-');
  assert.equal(resAInv.results.length, 0);

  // Operations sees zero machines and zero invoices
  const resOps = await executeGlobalSearch(pg, ops, 'ISO-');
  assert.equal(resOps.results.length, 0);

  // Admin sees all 3 machines
  const resAdm = await executeGlobalSearch(pg, admin, 'ISO-');
  assert.equal(resAdm.results.length, 3);
});

test('V5.3 D063/D064 client merge, D006 salary correction, in-process /api/v3/v5/overview, and CSV parser', async () => {
  const demo = await createSyntheticDemoDatabase();
  const { pg, adapter, meta } = demo;
  const { adminUserId, workerUserId } = meta;
  const clientIds = (await pg.query('SELECT id FROM clients ORDER BY client_code ASC')).rows.map((r) => r.id);
  const empWorkerId = (await pg.query('SELECT employee_id FROM users WHERE id=$1', [workerUserId])).rows[0].employee_id;
  await pg.exec(await readFile(resolve(systemRoot, 'db/migrations/004-v5-persistence-tables.sql'), 'utf8'));

  const dbAdapter = adapter;
  const admin = { userId: adminUserId, role: 'admin', login: 'demo.admin1', permissionCodes: ['directory.manage', 'finance.manage', 'payroll.manage'] };
  const ops = { userId: workerUserId, employeeId: empWorkerId, role: 'operations', permissionCodes: ['workshop.production'] };

  // Seed a material, shortage, and defect case with costs to verify operations redaction
  const woId = (await pg.query('SELECT id FROM workshop_orders LIMIT 1')).rows[0].id;
  await pg.query('UPDATE workshop_orders SET responsible_employee_id=$2 WHERE id=$1', [woId, empWorkerId]);
  const matId = randomUUID();
  await pg.query(`INSERT INTO materials (id, code, name, unit, status, created_at, updated_at, version) VALUES ($1,'MAT-REV-1','أكريليك اختبار','sheet','active',NOW(),NOW(),1)`, [matId]);
  await pg.query(`INSERT INTO material_shortages (id, workshop_order_id, material_id, shortage_quantity, cost_status, estimated_cost_piasters, status, recorded_by, recorded_at) VALUES ($1,$2,$3,2,'estimated_last_known',55000,'open',$4,NOW())`, [randomUUID(), woId, matId, adminUserId]);
  await pg.query(`INSERT INTO workshop_defect_cases (id, workshop_order_id, case_kind, product_label, affected_quantity, reason, company_cost_piasters, status, created_by, created_at) VALUES ($1,$2,'manufacturing_defect','لوح تالف',1,'خطأ قص',88000,'open',$3,NOW())`, [randomUUID(), woId, adminUserId]);

  // D006 salary correction
  const corr = await recordSalaryCorrection(pg, { ...admin, operationId: randomUUID() }, {
    employeeId: empWorkerId, direction: 'credit', amountPiasters: 35000, reason: 'فرق ساعات إضافية بعد الصرف'
  });
  assert.equal(corr.status, 'applied');
  await assert.rejects(() => recordSalaryCorrection(pg, ops, { employeeId: empWorkerId, amountPiasters: 1000, reason: 'محاولة غير مصرح بها' }), /403|للأدمن فقط/);
  await assert.rejects(() => recordSalaryCorrection(pg, admin, { employeeId: empWorkerId, amountPiasters: 0, reason: 'قيمة صفرية' }));

  // D063/D064 client merge via service + in-process API
  await assert.rejects(() => mergeClients(dbAdapter, admin, clientIds[0], { sourceClientId: clientIds[0], reason: 'نفس العميل' }));
  await assert.rejects(() => mergeClients(dbAdapter, admin, clientIds[0], { sourceClientId: clientIds[1], reason: 'لا' }));

  const env = { MADAR_V3_MODE: 'local-test', MADAR_V3_HOST: '127.0.0.1', MADAR_V3_API_PORT: '4174', MADAR_V3_WEB_PORT: '4173', MADAR_V3_DATA_ROOT: './.local-data' };
  const handler = createApiHandler(env, {
    resolvePrincipal: async (req) => {
      if (req.headers.authorization === 'Bearer adm') return admin;
      if (req.headers.authorization === 'Bearer ops') return ops;
      return null;
    },
    getV5WorkflowsOverview: (p) => getV5WorkflowsOverview(dbAdapter, p),
    mergeClients: (p, targetId, input) => mergeClients(dbAdapter, p, targetId, input)
  });

  // /api/v3/v5/overview RBAC & redaction
  assert.equal((await invokeInProcess(handler, 'GET', '/api/v3/v5/overview')).statusCode, 401);
  const admOv = await invokeInProcess(handler, 'GET', '/api/v3/v5/overview', { token: 'adm' });
  assert.equal(admOv.statusCode, 200);
  assert.equal(admOv.json.salaryCorrections.length, 1);
  assert.equal(admOv.json.shortages[0].estimated_cost_piasters, '55000');

  const opsOv = await invokeInProcess(handler, 'GET', '/api/v3/v5/overview', { token: 'ops' });
  assert.equal(opsOv.statusCode, 200);
  assert.equal(opsOv.json.revaluations.length, 0);
  assert.equal(opsOv.json.refundObligations.length, 0);
  assert.equal(opsOv.json.attendanceRecords.length, 0);
  assert.equal(opsOv.json.salaryCorrections.length, 0);
  assert.equal(opsOv.json.quotationAutosaves.length, 0);
  assert.equal('estimated_cost_piasters' in opsOv.json.shortages[0], false, 'operations must NOT see shortage cost');
  assert.equal('company_cost_piasters' in opsOv.json.defectCases[0], false, 'operations must NOT see defect cost');

  // POST /api/v3/clients/:id/merge transfers invoices from client 1 -> client 0 & soft-deletes client 1
  const mergeRes = await invokeInProcess(handler, 'POST', `/api/v3/clients/${clientIds[0]}/merge`, {
    token: 'adm',
    body: { sourceClientId: clientIds[1], reason: 'عميل مكرر بنفس النشاط', confirmed:true }
  });
  assert.equal(mergeRes.statusCode, 200);
  assert.equal(mergeRes.json.status, 'merged');
  assert.equal(mergeRes.json.transferred.invoices, 1);
  const srcCheck = (await pg.query('SELECT deleted_at, status FROM clients WHERE id=$1', [clientIds[1]])).rows[0];
  assert.ok(srcCheck.deleted_at, 'source client must be soft-deleted, never hard-deleted');
  assert.equal(srcCheck.status, 'inactive');
  const auditCheck = (await pg.query("SELECT action FROM audit_log WHERE action = 'client.merged'")).rows;
  assert.equal(auditCheck.length, 1);

  // parseAttendanceCsv unit verification
  const parsed = parseAttendanceCsv('employeeId,workDate,checkIn,checkOut\nemp-1,2026-12-01,09:00,17:00\nbad-row\nemp-1,2026-12-02,09:15,17:30');
  assert.equal(parsed.length, 2);
  assert.deepEqual(parsed[0], { employeeId: 'emp-1', workDate: '2026-12-01', checkIn: '09:00', checkOut: '17:00' });
});
