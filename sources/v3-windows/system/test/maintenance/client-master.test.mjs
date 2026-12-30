import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { applyPendingSqlMigrations } from '../../src/db/sql-migrations.mjs';
import {
  addClientBranch,
  addClientPhone,
  getClientUnifiedProfile,
  normalizeEgyptianPhone,
  quickCreateClient,
  reviewDuplicateLegacyPhones
} from '../../src/maintenance/client-master-service.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql',
  'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql',
  'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];

function wrapPglite(pg) {
  return {
    query: (sql, params) => pg.query(sql, params),
    exec: (sql) => pg.exec(sql),
    async transaction(fn) {
      await pg.exec('BEGIN');
      try {
        const result = await fn(pg);
        await pg.exec('COMMIT');
        return result;
      } catch (error) {
        await pg.exec('ROLLBACK');
        throw error;
      }
    }
  };
}

test('normalizeEgyptianPhone unifies Egyptian mobile, prefixes, punctuation, and Arabic digits', () => {
  assert.equal(normalizeEgyptianPhone('01012345678'), '201012345678');
  assert.equal(normalizeEgyptianPhone('+20 10-1234-5678'), '201012345678');
  assert.equal(normalizeEgyptianPhone('00201012345678'), '201012345678');
  assert.equal(normalizeEgyptianPhone('٠١٠١٢٣٤٥٦٧٨'), '201012345678');
  assert.equal(normalizeEgyptianPhone('1012345678'), '201012345678');
  assert.equal(normalizeEgyptianPhone('0223456789'), '20223456789');
  assert.equal(normalizeEgyptianPhone(''), null);
});

test('client master enforces unique normalized phones, branches, unified profile, and duplicate review', async () => {
  const pg = new PGlite();
  try {
    for (const file of schemaFiles) {
      await pg.exec(await readFile(resolve(root, 'db/design', file), 'utf8'));
    }
    await applyPendingSqlMigrations(pg);
    const db = wrapPglite(pg);
    const deptId = randomUUID();
    const empId = randomUUID();
    const adminId = randomUUID();
    await pg.query(`INSERT INTO departments (id, code, name, created_at, updated_at) VALUES ($1,'OPS','تشغيل',NOW(),NOW())`, [deptId]);
    await pg.query(`INSERT INTO employees (id, department_id, employee_code, full_name, start_date, status, created_at, updated_at) VALUES ($1,$2,'E-1','مالك',CURRENT_DATE,'active',NOW(),NOW())`, [empId, deptId]);
    await pg.query(`INSERT INTO users (id, employee_id, login, login_key, password_hash, status, created_at, updated_at) VALUES ($1,$2,'owner','owner','synthetic','active',NOW(),NOW())`, [adminId, empId]);

    const admin = { userId: adminId, role: 'admin', permissionCodes: ['directory.manage', 'finance.manage', 'users.manage'] };
    const noFinanceAdmin = { userId: adminId, role: 'admin', permissionCodes: ['directory.manage'] };

    // Quick create with only name + phone (Arabic digits)
    const c1 = await quickCreateClient(db, admin, { name: 'شركة النور', phone: '٠١٠١٢٣٤٥٦٧٨' });
    assert.equal(c1.normalizedPhone, '201012345678');

    // Duplicate phone in different format rejected with 409
    await assert.rejects(
      () => quickCreateClient(db, admin, { name: 'شركة النور مكررة', phone: '+20 10-1234-5678' }),
      (err) => err.code === 'CLIENT_PHONE_EXISTS' && err.status === 409
    );

    // Second client with unique phone, then try to add c1's phone as extra phone -> 409
    const c2 = await quickCreateClient(db, admin, { name: 'شركة النور', phone: '01198765432' });
    assert.notEqual(c1.id, c2.id, 'Same client name still gets distinct ID');
    await assert.rejects(
      () => addClientPhone(db, admin, c2.id, { phone: '00201012345678', label: 'فرعي' }),
      (err) => err.code === 'CLIENT_PHONE_EXISTS' && err.status === 409
    );

    // Unlimited text branches separated from maintenance sites
    await addClientBranch(db, admin, c1.id, { label: 'فرع التجمع', address: 'القاهرة الجديدة - شارع التسعين' });
    await addClientBranch(db, admin, c1.id, { label: 'فرع المعادي', address: 'المعادي - كورنيش النيل' });

    // Balance alert without blocking new orders
    await pg.query(`INSERT INTO invoices (id, document_number, kind, client_id, status, currency, subtotal_piasters, discount_piasters, tax_piasters, total_piasters, due_date, issued_at, created_at, version)
      VALUES ($1,'INV-C1','sales',$2,'issued','EGP',750000,0,0,750000,CURRENT_DATE,NOW(),NOW(),1)`, [randomUUID(), c1.id]);

    const profileFull = await getClientUnifiedProfile(db, admin, c1.id);
    assert.equal(profileFull.branches.length, 2);
    assert.equal(profileFull.phones.length, 1);
    assert.equal(profileFull.finance.outstandingPiasters, 750000);
    assert.equal(profileFull.finance.balanceAlert.hasBalance, true);
    assert.equal(profileFull.finance.balanceAlert.blocksNewOrder, false);

    // Without finance permission -> finance section hidden
    const profileNoFin = await getClientUnifiedProfile(db, noFinanceAdmin, c1.id);
    assert.equal(profileNoFin.finance, null);

    // Legacy duplicate review (read-only, never auto-merges)
    await pg.query(`INSERT INTO clients (id, client_code, name, phone, status, created_at, updated_at)
      VALUES ($1,'LEG-1','قديم 1','01200001111','active',NOW(),NOW()),
             ($2,'LEG-2','قديم 2','+20 12 0000 1111','active',NOW(),NOW())`, [randomUUID(), randomUUID()]);
    const dupReport = await reviewDuplicateLegacyPhones(db, admin);
    assert.equal(dupReport.autoMergeAllowed, false);
    assert.equal(dupReport.totalGroups, 1);
    assert.equal(dupReport.duplicates[0].normalizedPhone, '201200001111');
    assert.equal(dupReport.duplicates[0].count, 2);
  } finally {
    await pg.close();
  }
});
