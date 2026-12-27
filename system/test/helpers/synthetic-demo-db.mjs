import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { seedSystemAuthorization } from '../../src/auth/authorization-seed.mjs';

const systemRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql',
  'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql',
  'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];

export async function createSyntheticDemoDatabase() {
  const pg = new PGlite();
  for (const file of schemaFiles) {
    await pg.exec(await readFile(resolve(systemRoot, 'db/design', file), 'utf8'));
  }
  await pg.exec(await readFile(resolve(systemRoot, 'db/migrations/001-command-center.sql'), 'utf8'));
  await pg.exec(await readFile(resolve(systemRoot, 'db/migrations/002-clients-master.sql'), 'utf8'));

  const runTx = async (cb) => {
    await pg.query('BEGIN');
    try {
      const res = await cb(pg);
      await pg.query('COMMIT');
      return res;
    } catch (err) {
      await pg.query('ROLLBACK').catch(() => {});
      throw err;
    }
  };

  await seedSystemAuthorization({ transaction: runTx });

  const deptId = randomUUID();
  const empAdminId = randomUUID();
  const empWorkerId = randomUUID();
  const adminUserId = randomUUID();
  const workerUserId = randomUUID();
  const adminDeviceId = randomUUID();

  await pg.query(`INSERT INTO departments (id, code, name, created_at, updated_at) VALUES ($1,'OPS','تشغيل',NOW(),NOW())`, [deptId]);
  await pg.query(
    `INSERT INTO employees (id, department_id, employee_code, full_name, start_date, status, created_at, updated_at)
     VALUES ($1,$2,'DEMO-ADM','أدمن صناعي',CURRENT_DATE,'active',NOW(),NOW()),
            ($3,$2,'DEMO-WRK','مشرف ورشة صناعي',CURRENT_DATE,'active',NOW(),NOW())`,
    [empAdminId, deptId, empWorkerId]
  );
  await pg.query(
    `INSERT INTO users (id, employee_id, login, login_key, password_hash, status, created_at, updated_at)
     VALUES ($1,$2,'demo.admin1','demo.admin1','synthetic-hash','active',NOW(),NOW()),
            ($3,$4,'demo.worker1','demo.worker1','synthetic-hash','active',NOW(),NOW())`,
    [adminUserId, empAdminId, workerUserId, empWorkerId]
  );
  await pg.query(
    `INSERT INTO user_roles (user_id, role_id, app_code, valid_from)
     SELECT $1, r.id, 'web', NOW() - INTERVAL '1 minute' FROM roles r WHERE r.code='admin'`,
    [adminUserId]
  );
  await pg.query(
    `INSERT INTO app_access (user_id, app_code, enabled, changed_by, changed_at)
     VALUES ($1, 'web', TRUE, $1, NOW())`,
    [adminUserId]
  );
  await pg.query(
    `INSERT INTO devices (id, owner_user_id, app_code, platform, installation_id, status, version, approved_by, approved_at, created_at)
     VALUES ($1,$2,'web','web','synthetic-demo-device-01','approved',1,$2,NOW(),NOW())`,
    [adminDeviceId, adminUserId]
  );

  // Seed compact synthetic business records (3 clients, 1 area, 1 site, 4 machines, 3 invoices, 5 treasury entries, 2 work orders)
  const clientIds = [randomUUID(), randomUUID(), randomUUID()];
  for (let i = 0; i < clientIds.length; i += 1) {
    await pg.query(
      `INSERT INTO clients (id, client_code, name, phone, status, created_at, updated_at)
       VALUES ($1,$2,$3,$4,'active',NOW(),NOW())`,
      [clientIds[i], i === 0 ? 'CIB' : `SYN-${i + 1}`, `عميل صناعي ${i + 1}`, `0100000000${i + 1}`]
    );
  }
  const areaId = randomUUID();
  const siteId = randomUUID();
  await pg.query(
    `INSERT INTO areas (id, client_id, name, normalized_name, status, created_at, updated_at, version)
     VALUES ($1,$2,'القاهرة الجديدة','القاهرة الجديدة','active',NOW(),NOW(),1)`,
    [areaId, clientIds[0]]
  );
  await pg.query(
    `INSERT INTO sites (id, area_id, name, address, created_at, updated_at, version)
     VALUES ($1,$2,'فرع التجمع','التجمع الخامس',NOW(),NOW(),1)`,
    [siteId, areaId]
  );
  for (let i = 0; i < 4; i += 1) {
    await pg.query(
      `INSERT INTO machines (id, client_id, site_id, code, name_ar, status, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,'active',NOW(),NOW())`,
      [randomUUID(), clientIds[0], siteId, `M-SYN-${i + 1}`, `ماكينة ${i + 1}`]
    );
  }

  // Invoices (10,000 EGP invoice with 4,000 EGP paid, 6,000 EGP remaining; plus 2 issued invoices)
  const invIds = [randomUUID(), randomUUID(), randomUUID()];
  const qtId = randomUUID();
  const qvId = randomUUID();
  await pg.query(`INSERT INTO quotations (id, client_id, display_number, status, created_by, created_at, version) VALUES ($1,$2,'QT-SYN-1','converted',$3,NOW(),1)`, [qtId, clientIds[0], adminUserId]);
  await pg.query(`INSERT INTO quote_versions (id, quotation_id, version, status, created_at, created_by) VALUES ($1,$2,1,'approved',NOW(),$3)`, [qvId, qtId, adminUserId]);

  for (let i = 0; i < 3; i += 1) {
    const total = (i + 1) * 1_000_000;
    const status = i === 0 ? 'partially_paid' : 'issued';
    await pg.query(
      `INSERT INTO invoices (id, document_number, kind, client_id, status, currency, subtotal_piasters, discount_piasters, tax_piasters, total_piasters, due_date, created_at, created_by)
       VALUES ($1,$2,'sales',$3,$4,'EGP',$5,0,0,$5,CURRENT_DATE,NOW(),$6)`,
      [invIds[i], `INV-SYN-${i + 1}`, clientIds[i], status, total, adminUserId]
    );
  }
  const paymentId = randomUUID();
  await pg.query(
    `INSERT INTO payments (id, client_id, method, amount_piasters, received_at, received_by, operation_id, status)
     VALUES ($1,$2,'cash',400000,NOW(),$3,$4,'posted')`,
    [paymentId, clientIds[0], adminUserId, randomUUID()]
  );
  await pg.query(
    `INSERT INTO payment_allocations (id, payment_id, invoice_id, amount_piasters, operation_id, created_at)
     VALUES ($1,$2,$3,400000,$4,NOW())`,
    [randomUUID(), paymentId, invIds[0], randomUUID()]
  );

  // Treasury entries (net positive cash)
  for (let i = 0; i < 5; i += 1) {
    const dir = i === 4 ? 'out' : 'in';
    const amt = i === 4 ? 100000 : 250000;
    await pg.query(
      `INSERT INTO treasury_entries (id, direction, kind, amount_piasters, source_type, source_id, operation_id, occurred_at, posted_by, status)
       VALUES ($1,$2,$3,$4,'synthetic_fixture',$5,$6,NOW(),$7,'posted')`,
      [randomUUID(), dir, dir === 'in' ? 'receipt' : 'expense', amt, invIds[0], randomUUID(), adminUserId]
    );
  }

  // Workshop orders (each backed by its own unique approved quote version)
  for (let i = 0; i < 2; i += 1) {
    const orderQtId = i === 0 ? qtId : randomUUID();
    const orderQvId = i === 0 ? qvId : randomUUID();
    if (i > 0) {
      await pg.query(`INSERT INTO quotations (id, client_id, display_number, status, created_by, created_at, version) VALUES ($1,$2,$3,'converted',$4,NOW(),1)`, [orderQtId, clientIds[i], `QT-SYN-${i + 1}`, adminUserId]);
      await pg.query(`INSERT INTO quote_versions (id, quotation_id, version, status, created_at, created_by) VALUES ($1,$2,1,'approved',NOW(),$3)`, [orderQvId, orderQtId, adminUserId]);
    }
    await pg.query(
      `INSERT INTO workshop_orders (id, approved_quote_version_id, display_number, status, accepted_scope, approved_at, created_by, version)
       VALUES ($1,$2,$3,$4,'{"itemDescription":"لوحة أكريليك","quantity":5}'::jsonb,NOW(),$5,1)`,
      [randomUUID(), orderQvId, `WO-SYN-${i + 1}`, i === 0 ? 'queued' : 'in_progress', adminUserId]
    );
  }

  return {
    pg,
    adapter: {
      query: (sql, params) => pg.query(sql, params),
      transaction: runTx,
      end: () => pg.close()
    },
    meta: {
      clients: 3,
      machines: 4,
      invoices: 3,
      treasuryEntries: 5,
      workshopOrders: 2,
      adminUserId,
      adminDeviceId,
      workerUserId
    }
  };
}
