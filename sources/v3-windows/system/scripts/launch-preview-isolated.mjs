import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { createApiServer } from '../apps/api/server.mjs';
import { createV3ApiIntegrations } from '../apps/api/integrations.mjs';
import { seedSystemAuthorization } from '../src/auth/authorization-seed.mjs';
import { hashPassword } from '../src/auth/sessions.mjs';
import { createPostgresTransactionAdapter } from '../src/db/postgres-transaction-adapter.mjs';
import { quickCreateClient, addClientBranch } from '../src/maintenance/client-master-service.mjs';
import { ensureCommandCenterSchema, saveDecisionRule } from '../src/dashboard/command-center-service.mjs';

const systemRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql',
  'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql',
  'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];
const localConnection = Object.freeze({ host: '127.0.0.1', port: 55432, user: 'madar_v3_test', ssl: false, connectionTimeoutMillis: 2_000, application_name: 'madar-v3-preview' });
const dbName = 'madar_v3_preview';
const port = 4174;
const localEnv = Object.freeze({
  MADAR_V3_MODE: 'local-test',
  MADAR_V3_HOST: '127.0.0.1',
  MADAR_V3_API_PORT: String(port),
  MADAR_V3_WEB_PORT: '4173',
  MADAR_V3_DATA_ROOT: './.local-data'
});

const adminPool = new Pool({ ...localConnection, database: 'postgres', max: 1 });
const exists = await adminPool.query(`SELECT 1 FROM pg_database WHERE datname=$1`, [dbName]);
if (exists.rows.length > 0) {
  await adminPool.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid <> pg_backend_pid()`, [dbName]);
  await adminPool.query(`DROP DATABASE "${dbName}"`);
}
await adminPool.query(`CREATE DATABASE "${dbName}"`);
await adminPool.end();

const pool = new Pool({ ...localConnection, database: dbName, max: 10 });
const client = await pool.connect();
try {
  await client.query('BEGIN');
  for (const f of schemaFiles) await client.query(await readFile(resolve(systemRoot, 'db/design', f), 'utf8'));
  await client.query('COMMIT');
} finally { client.release(); }

const db = createPostgresTransactionAdapter(pool);
await seedSystemAuthorization(db);
await ensureCommandCenterSchema(db);

// Seed safe local-only preview credentials (generated randomly each run or passed via env)
const ownerPass = process.env.MADAR_PREVIEW_OWNER_PASSWORD || `Madar!${randomBytes(6).toString('base64url')}9`;
const opsPass = process.env.MADAR_PREVIEW_OPS_PASSWORD || `Work!${randomBytes(6).toString('base64url')}9`;
const deptId = randomUUID();
const empOwner = randomUUID();
const empOps = randomUUID();
const empRep = randomUUID();
const ownerId = randomUUID();
const opsId = randomUUID();
const repId = randomUUID();

await pool.query(`INSERT INTO departments (id, code, name, created_at, updated_at) VALUES ($1,'MAIN','الإدارة والتشغيل',NOW(),NOW())`, [deptId]);
await pool.query(`INSERT INTO employees (id, department_id, employee_code, full_name, start_date, status, created_at, updated_at)
  VALUES ($1,$4,'EMP-001','مالك الشركة (تجريبي)',CURRENT_DATE,'active',NOW(),NOW()),
         ($2,$4,'EMP-002','مسؤول الورشة (تجريبي)',CURRENT_DATE,'active',NOW(),NOW()),
         ($3,$4,'EMP-003','مندوب ميداني (تجريبي)',CURRENT_DATE,'active',NOW(),NOW())`, [empOwner, empOps, empRep, deptId]);
await pool.query(`INSERT INTO users (id, employee_id, login, login_key, password_hash, status, created_at, updated_at)
  VALUES ($1,$2,'preview-owner','preview-owner',$3,'active',NOW(),NOW()),
         ($4,$5,'preview-workshop','preview-workshop',$6,'active',NOW(),NOW())`,
  [ownerId, empOwner, await hashPassword(ownerPass), opsId, empOps, await hashPassword(opsPass)]);

const adminRole = (await pool.query(`SELECT id FROM roles WHERE code='admin'`)).rows[0].id;
const opsRole = (await pool.query(`SELECT id FROM roles WHERE code='operations'`)).rows[0].id;
await pool.query(`INSERT INTO user_roles (user_id, role_id, app_code, valid_from, granted_by) VALUES ($1,$2,'web',NOW()-INTERVAL '1 min',$1),($3,$4,'web',NOW()-INTERVAL '1 min',$1)`, [ownerId, adminRole, opsId, opsRole]);
await pool.query(`INSERT INTO app_access (user_id, app_code, enabled, changed_by, changed_at) VALUES ($1,'web',TRUE,$1,NOW()),($2,'web',TRUE,$1,NOW())`, [ownerId, opsId]);

// Rich interconnected synthetic dataset
const ownerPrincipal = { userId: ownerId, role: 'admin', appCode: 'web', permissionCodes: ['users.manage', 'finance.manage', 'directory.manage', 'maintenance.manage', 'payroll.manage', 'workshop.production', 'approvals.manage', 'conflicts.manage'] };
const c1 = await quickCreateClient(db, ownerPrincipal, { name: 'شركة النيل المصرفية (تجريبي)', phone: '01011223344', clientCode: 'NILE-DEMO' });
const c2 = await quickCreateClient(db, ownerPrincipal, { name: 'مجموعة الأهرام التجارية (تجريبي)', phone: '01122334455', clientCode: 'AHRAM-DEMO' });
await addClientBranch(db, ownerPrincipal, c1.id, { label: 'فرع التجمع الخامس', address: 'القاهرة الجديدة - محور التسعين' });
await addClientBranch(db, ownerPrincipal, c1.id, { label: 'فرع المعادي', address: 'المعادي - كورنيش النيل' });

// Maintenance area, site, machine, cycle
const areaId = randomUUID();
const siteId = randomUUID();
const machineId = randomUUID();
const cycleId = randomUUID();
const orderId = randomUUID();
const cardId = randomUUID();
await pool.query(`INSERT INTO areas (id, client_id, name, normalized_name, status, created_at, updated_at) VALUES ($1,$2,'شرق القاهرة','شرق-القاهرة','active',NOW(),NOW())`, [areaId, c1.id]);
await pool.query(`INSERT INTO sites (id, area_id, name, address, latitude, longitude, created_at, updated_at) VALUES ($1,$2,'مول كايرو فيستيفال','التجمع الخامس',30.0298,31.4075,NOW(),NOW())`, [siteId, areaId]);
await pool.query(`INSERT INTO machines (id, client_id, site_id, code, name_ar, status, created_at, updated_at) VALUES ($1,$2,$3,'ATM-DEMO-001','ماكينة صراف آلي تجريبية','active',NOW(),NOW())`, [machineId, c1.id, siteId]);
await pool.query(`INSERT INTO maintenance_cycles (id, client_id, month, status, created_at) VALUES ($1,$2,'2026-12','in_progress',NOW())`, [cycleId, c1.id]);
await pool.query(`INSERT INTO maintenance_orders (id, cycle_id, status, created_at) VALUES ($1,$2,'assigned',NOW())`, [orderId, cycleId]);
await pool.query(`INSERT INTO maintenance_cards (id, order_id, machine_id, status, created_at, updated_at) VALUES ($1,$2,$3,'in_progress',NOW(),NOW())`, [cardId, orderId, machineId]);

// Sales invoices, partial collection, treasury entry (exact reconciliation)
const inv1 = randomUUID();
const inv2 = randomUUID();
const pay1 = randomUUID();
await pool.query(`INSERT INTO invoices (id, document_number, kind, client_id, status, currency, subtotal_piasters, discount_piasters, tax_piasters, total_piasters, due_date, issued_at, created_at, version)
  VALUES ($1,'INV-PREV-001','sales',$3,'partially_paid','EGP',1000000,0,0,1000000,CURRENT_DATE - 3,NOW(),NOW(),1),
         ($2,'INV-PREV-002','sales',$4,'issued','EGP',500000,0,0,500000,CURRENT_DATE + 10,NOW(),NOW(),1)`, [inv1, inv2, c1.id, c2.id]);
await pool.query(`INSERT INTO payments (id, client_id, method, amount_piasters, received_at, received_by, operation_id, status)
  VALUES ($1,$2,'cash',400000,NOW(),$3,$4,'posted')`, [pay1, c1.id, ownerId, randomUUID()]);
await pool.query(`INSERT INTO payment_allocations (id, payment_id, invoice_id, amount_piasters, operation_id, created_at)
  VALUES ($1,$2,$3,400000,$4,NOW())`, [randomUUID(), pay1, inv1, randomUUID()]);
await pool.query(`INSERT INTO treasury_entries (id, direction, kind, amount_piasters, source_type, source_id, operation_id, occurred_at, posted_by, status)
  VALUES ($1,'in','receipt',400000,'payment',$2,$3,NOW(),$4,'posted')`, [randomUUID(), pay1, randomUUID(), ownerId]);

// Workshop orders + quote
const qt1 = randomUUID();
const qv1 = randomUUID();
const qt2 = randomUUID();
const qv2 = randomUUID();
await pool.query(`INSERT INTO quotations (id, client_id, display_number, status, created_by, created_at, version)
  VALUES ($1,$2,'QT-PREV-001','converted',$3,NOW(),1),($4,$5,'QT-PREV-002','presented',$3,NOW(),1)`, [qt1, c1.id, ownerId, qt2, c2.id]);
await pool.query(`INSERT INTO quote_versions (id, quotation_id, version, status, created_at, created_by)
  VALUES ($1,$2,1,'approved',NOW(),$3),($4,$5,1,'presented',NOW(),$3)`, [qv1, qt1, ownerId, qv2, qt2]);
await pool.query(`INSERT INTO workshop_orders (id, approved_quote_version_id, display_number, status, accepted_scope, approved_at, created_by, version)
  VALUES ($1,$2,'WO-PREV-001','queued','{"itemDescription":"واجهة صراف أكريليك 4 مم","quantity":5}'::jsonb,NOW(),$3,1)`, [randomUUID(), qv1, ownerId]);

// Default owner decision rules
await saveDecisionRule(db, ownerPrincipal, { ruleKey: 'discount_min_margin_pct', scopeLevel: 'global', priority: 10, label: 'الحد الأدنى العام لهامش الربح', thresholdValue: { pct: 25 } });
await saveDecisionRule(db, ownerPrincipal, { ruleKey: 'sheet_full_charge_threshold_pct', scopeLevel: 'global', priority: 10, label: 'حد تحميل كامل اللوح شاملًا', thresholdValue: { pct: 85, inclusive: true } });

// Pre-approved pending device code flow is enabled via auto-approving only via UI approval code env var? Better: print clear instruction or pre-insert no device?
// For seamless local preview without hardcoding browser installation ID, set a fixed approval code on the local preview server only.
const approvalCode = String(100000 + (randomBytes(3).readUIntBE(0, 3) % 900000));
const serverEnv = { ...localEnv, MADAR_V3_DEVICE_APPROVAL_CODE: approvalCode };

const server = createApiServer(serverEnv, createV3ApiIntegrations(db));
server.listen(port, '127.0.0.1', () => {
  console.log('=== MADAR V3 ISOLATED PREVIEW READY ===');
  console.log(`URL: http://127.0.0.1:${port}/`);
  console.log(`Database: ${dbName} (isolated on 127.0.0.1:55432; madar_v3_app/local untouched)`);
  console.log(`Owner login: preview-owner | password: ${ownerPass}`);
  console.log(`Workshop login: preview-workshop | password: ${opsPass}`);
  console.log(`Device Approval PIN (first browser login only): ${approvalCode}`);
  console.log('=======================================');
});
