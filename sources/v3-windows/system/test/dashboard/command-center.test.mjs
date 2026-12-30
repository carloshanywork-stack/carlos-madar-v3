import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import {
  activateDashboardLayout,
  deleteDashboardLayout,
  duplicateDashboardLayout,
  getCommandCenterSummary,
  listDashboardLayouts,
  listDecisionRules,
  resetDashboardLayouts,
  resolveEffectiveRule,
  saveDashboardLayout,
  saveDecisionRule
} from '../../src/dashboard/command-center-service.mjs';
import { getDashboardOverview } from '../../src/dashboard/overview-query-service.mjs';
import { seedSystemAuthorization } from '../../src/auth/authorization-seed.mjs';
import { applyPendingSqlMigrations } from '../../src/db/sql-migrations.mjs';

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

async function createSeededDb() {
  const pg = new PGlite();
  for (const file of schemaFiles) {
    await pg.exec(await readFile(resolve(root, 'db/design', file), 'utf8'));
  }
  await applyPendingSqlMigrations(pg);
  const db = wrapPglite(pg);
  await seedSystemAuthorization(db);

  const deptId = randomUUID();
  const empA = randomUUID();
  const empB = randomUUID();
  const adminA = randomUUID();
  const adminB = randomUUID();
  await pg.query(`INSERT INTO departments (id, code, name, created_at, updated_at) VALUES ($1,'OPS','تشغيل',NOW(),NOW())`, [deptId]);
  await pg.query(`INSERT INTO employees (id, department_id, employee_code, full_name, start_date, status, created_at, updated_at) VALUES ($1,$2,'E-A','مالك أول',CURRENT_DATE,'active',NOW(),NOW()),($3,$2,'E-B','مالك ثانٍ',CURRENT_DATE,'active',NOW(),NOW())`, [empA, deptId, empB]);
  await pg.query(`INSERT INTO users (id, employee_id, login, login_key, password_hash, status, created_at, updated_at) VALUES ($1,$2,'owner.a','owner.a','synthetic','active',NOW(),NOW()),($3,$4,'owner.b','owner.b','synthetic','active',NOW(),NOW())`, [adminA, empA, adminB, empB]);
  return { pg, db, adminA, adminB };
}

test('resolveEffectiveRule applies most specific scope and rejects equal-priority ties', () => {
  const rules = [
    { id: 'r1', scopeLevel: 'global', scopeRef: null, specificity: 0, priority: 10, active: true, thresholdValue: { pct: 25 } },
    { id: 'r2', scopeLevel: 'client', scopeRef: 'C1', specificity: 3, priority: 1, active: true, thresholdValue: { pct: 18 } },
    { id: 'r3', scopeLevel: 'order', scopeRef: 'O1', specificity: 4, priority: 0, active: true, thresholdValue: { pct: 12 } }
  ];
  assert.equal(resolveEffectiveRule(rules, {}).id, 'r1');
  assert.equal(resolveEffectiveRule(rules, { client: 'C1' }).id, 'r2');
  assert.equal(resolveEffectiveRule(rules, { client: 'C1', order: 'O1' }).id, 'r3');

  const tied = [
    { id: 't1', scopeLevel: 'client', scopeRef: 'C1', specificity: 3, priority: 5, active: true },
    { id: 't2', scopeLevel: 'client', scopeRef: 'C1', specificity: 3, priority: 5, active: true }
  ];
  assert.throws(() => resolveEffectiveRule(tied, { client: 'C1' }), (err) => err.code === 'RULE_PRIORITY_CONFLICT' && err.status === 409);

  // Different priority breaks the tie cleanly
  tied[1].priority = 10;
  assert.equal(resolveEffectiveRule(tied, { client: 'C1' }).id, 't2');
});

test('command center layouts persist per user and device without cross-account leakage', async () => {
  const { pg, db, adminA, adminB } = await createSeededDb();
  try {
    const pA = { userId: adminA, role: 'admin', deviceId: 'dev-1', permissionCodes: ['users.manage', 'finance.manage'] };
    const pB = { userId: adminB, role: 'admin', deviceId: 'dev-1', permissionCodes: ['users.manage', 'finance.manage'] };

    const created = await saveDashboardLayout(db, pA, {
      name: 'واجهة المالك صباحًا',
      deviceScope: 'dev-1',
      layout: {
        widgets: [
          { id: 'attention', order: 0, size: 'md', hidden: false },
          { id: 'summary', order: 1, size: 'lg', hidden: false },
          { id: 'targets', order: 2, size: 'lg', hidden: true }
        ],
        filters: { period: 'week', workshopExpanded: true }
      }
    });
    assert.equal(created.isActive, true);
    assert.equal(created.version, 1);
    assert.equal(created.layout.filters.workshopExpanded, true);

    // Optimistic version conflict rejected
    await assert.rejects(
      saveDashboardLayout(db, pA, { id: created.id, name: 'تعديل متعارض', deviceScope: 'dev-1', expectedVersion: 99, layout: created.layout }),
      (err) => err.code === 'LAYOUT_VERSION_CONFLICT'
    );

    // Duplicate & activate
    const dup = await duplicateDashboardLayout(db, pA, created.id, { deviceScope: 'dev-1', name: 'نسخة مسائية' });
    assert.equal(dup.isActive, true);
    const listA = await listDashboardLayouts(db, pA, { deviceScope: 'dev-1' });
    assert.equal(listA.layouts.length, 2);
    assert.equal(listA.layouts.filter((l) => l.isActive).length, 1);

    // Device isolation: dev-2 sees no layouts
    const listDev2 = await listDashboardLayouts(db, pA, { deviceScope: 'dev-2' });
    assert.equal(listDev2.layouts.length, 0);

    // Account isolation: owner B cannot see, activate or delete owner A's layout
    const listB = await listDashboardLayouts(db, pB, { deviceScope: 'dev-1' });
    assert.equal(listB.layouts.length, 0);
    await assert.rejects(() => activateDashboardLayout(db, pB, created.id, { deviceScope: 'dev-1' }), (err) => err.status === 404);
    await assert.rejects(() => deleteDashboardLayout(db, pB, created.id, { deviceScope: 'dev-1' }), (err) => err.status === 404);

    // Reset deactivates without deleting
    await resetDashboardLayouts(db, pA, { deviceScope: 'dev-1' });
    const afterReset = await listDashboardLayouts(db, pA, { deviceScope: 'dev-1' });
    assert.equal(afterReset.layouts.filter((l) => l.isActive).length, 0);
    assert.equal(afterReset.layouts.length, 2);

    // Decision rules conflict check in DB
    await saveDecisionRule(db, pA, {
      ruleKey: 'discount_min_margin_pct', scopeLevel: 'global', priority: 10, label: 'الهامش العام', thresholdValue: { pct: 25 }
    });
    await assert.rejects(
      saveDecisionRule(db, pA, {
        ruleKey: 'discount_min_margin_pct', scopeLevel: 'global', priority: 10, label: 'قاعدة مكررة متعارضة', thresholdValue: { pct: 20 }
      }),
      (err) => err.code === 'RULE_PRIORITY_CONFLICT' && err.status === 409
    );
    const rules = await listDecisionRules(db, pA, { ruleKey: 'discount_min_margin_pct' });
    assert.equal(rules.rules.length, 1);
  } finally {
    await pg.close();
  }
});

test('non-admin operations role is denied command center and sees only workshop counters in overview', async () => {
  const { pg, db, adminA } = await createSeededDb();
  try {
    const ops = { userId: adminA, role: 'operations', permissionCodes: ['workshop.production'] };
    await assert.rejects(() => getCommandCenterSummary(db, ops), (err) => err.status === 403);
    const ov = await getDashboardOverview(db, ops);
    assert.equal(ov.finance, null);
    assert.equal('clients' in ov.operations, false);
    assert.equal('pending_approvals' in ov.operations, false);
    assert.equal('pending_conflicts' in ov.operations, false);
    assert.ok('wk_queued' in ov.operations);
  } finally {
    await pg.close();
  }
});

test('command center reconciles invoice creation, partial collection, and cancellation', async () => {
  const { pg, db, adminA } = await createSeededDb();
  try {
    const admin = { userId: adminA, role: 'admin', deviceId: 'dev-1', permissionCodes: ['users.manage', 'finance.manage', 'approvals.manage', 'conflicts.manage', 'maintenance.manage'] };
    const clientId = randomUUID();
    const inv1 = randomUUID();
    const inv2 = randomUUID();
    const pay1 = randomUUID();

    await pg.query(`INSERT INTO clients (id, client_code, name, status, created_at, updated_at) VALUES ($1,'REC-1','عميل مطابقة','active',NOW(),NOW())`, [clientId]);
    await pg.query(`INSERT INTO invoices (id, document_number, kind, client_id, status, currency, subtotal_piasters, discount_piasters, tax_piasters, total_piasters, due_date, issued_at, created_at, version)
      VALUES ($1,'INV-1','sales',$3,'issued','EGP',1000000,0,0,1000000,CURRENT_DATE - 2,NOW(),NOW(),1),
             ($2,'INV-2','sales',$3,'issued','EGP',500000,0,0,500000,CURRENT_DATE + 5,NOW(),NOW(),1)`, [inv1, inv2, clientId]);

    // Before collection: cash=0, receivables=15,000 EGP, overdue=1 (10,000 EGP)
    const before = await getCommandCenterSummary(db, admin);
    assert.equal(before.sources.finance.status, 'ok', before.sources.finance.error);
    assert.equal(before.sources.finance.data.invoiceTotalPiasters, 1500000);
    assert.equal(before.sources.finance.data.invoicePaidPiasters, 0);
    assert.equal(before.sources.finance.data.receivablesPiasters, 1500000);
    assert.equal(before.sources.finance.data.treasuryNetPiasters, 0);
    assert.equal(before.sources.finance.data.overdueCount, 1);
    assert.equal(before.sources.finance.data.overduePiasters, 1000000);

    // Partial collection 4,000 EGP on INV-1 + treasury posting
    await pg.query(`INSERT INTO payments (id, client_id, method, amount_piasters, received_at, received_by, operation_id, status)
      VALUES ($1,$2,'cash',400000,NOW(),$3,$4,'posted')`, [pay1, clientId, adminA, randomUUID()]);
    await pg.query(`INSERT INTO payment_allocations (id, payment_id, invoice_id, amount_piasters, operation_id, created_at)
      VALUES ($1,$2,$3,400000,$4,NOW())`, [randomUUID(), pay1, inv1, randomUUID()]);
    await pg.query(`INSERT INTO treasury_entries (id, direction, kind, amount_piasters, source_type, source_id, operation_id, occurred_at, posted_by, status)
      VALUES ($1,'in','receipt',400000,'payment',$2,$3,NOW(),$4,'posted')`, [randomUUID(), pay1, randomUUID(), adminA]);
    await pg.query(`UPDATE invoices SET status='partially_paid' WHERE id=$1`, [inv1]);

    // Cancel INV-2
    await pg.query(`UPDATE invoices SET status='cancelled' WHERE id=$1`, [inv2]);

    const after = await getCommandCenterSummary(db, admin);
    assert.equal(after.sources.finance.data.invoiceCount, 1);
    assert.equal(after.sources.finance.data.cancelledCount, 1);
    assert.equal(after.sources.finance.data.invoiceTotalPiasters, 1000000);
    assert.equal(after.sources.finance.data.invoicePaidPiasters, 400000);
    assert.equal(after.sources.finance.data.receivablesPiasters, 600000);
    assert.equal(after.sources.finance.data.treasuryNetPiasters, 400000);
    assert.equal(after.sources.finance.data.overduePiasters, 600000);
  } finally {
    await pg.close();
  }
});
