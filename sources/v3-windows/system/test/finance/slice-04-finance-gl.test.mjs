import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { seedSystemAuthorization } from '../../src/auth/authorization-seed.mjs';
import { createSession, hashPassword, resolveBearerPrincipal } from '../../src/auth/sessions.mjs';
import { createV3OperationDispatcher } from '../../src/sync/v3-operation-dispatcher.mjs';

const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql',
  'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql',
  'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];

test('Slice 04: sales.invoice.issue rejects combining discountPiasters and discountRateBps', async () => {
  const pg = new PGlite();
  try {
    for (const file of schemaFiles) {
      await pg.exec(await readFile(resolve(process.cwd(), 'db/design', file), 'utf8'));
    }
    await seedSystemAuthorization(pg);

    const deptId = '41000000-0000-4000-8000-000000000001';
    const empId = '41000000-0000-4000-8000-000000000002';
    const userId = '41000000-0000-4000-8000-000000000003';
    const deviceId = '41000000-0000-4000-8000-000000000004';
    const clientId = '41000000-0000-4000-8000-000000000005';
    const pwHash = await hashPassword('Slice04Secure!12345');

    await pg.query("INSERT INTO departments (id, code, name, created_at, updated_at) VALUES ($1,'FIN','المالية',NOW(),NOW())", [deptId]);
    await pg.query("INSERT INTO employees (id, department_id, employee_code, full_name, status, created_at, updated_at) VALUES ($1,$2,'FIN-1','محاسب اختبار','active',NOW(),NOW())", [empId, deptId]);
    await pg.query("INSERT INTO users (id, employee_id, login, login_key, password_hash, status, created_at, updated_at) VALUES ($1,$2,'finadmin','finadmin',$3,'active',NOW(),NOW())", [userId, empId, pwHash]);
    await pg.query("INSERT INTO app_access (user_id, app_code, enabled, changed_at) VALUES ($1,'web',TRUE,NOW())", [userId]);
    await pg.query("INSERT INTO user_roles (user_id, role_id, app_code, valid_from) SELECT $1, id, 'web', NOW() - INTERVAL '1 minute' FROM roles WHERE code='admin'", [userId]);
    await pg.query("INSERT INTO devices (id, owner_user_id, app_code, platform, installation_id, status, approved_at, created_at) VALUES ($1,$2,'web','web','slice04-web','approved',NOW(),NOW())", [deviceId, userId]);
    await pg.query("INSERT INTO clients (id, client_code, name, status, created_at, updated_at) VALUES ($1,'CL-41','عميل اختبار','active',NOW(),NOW())", [clientId]);

    const login = await createSession(pg, {
      login: 'finadmin', password: 'Slice04Secure!12345', appCode: 'web',
      installationId: 'slice04-web', platform: 'web'
    });
    const principal = await resolveBearerPrincipal(pg, { headers: { authorization: `Bearer ${login.accessToken}` } });
    const dispatch = createV3OperationDispatcher(pg);

    const invoiceId = '41000000-0000-4000-8000-000000000010';
    const res = await dispatch(principal, [{
      command: 'sales.invoice.quick-issue',
      envelope: {
        operationId: '41000000-0000-4000-8000-000000000011',
        entityType: 'sales_invoice',
        entityId: invoiceId,
        schemaVersion: 1,
        baseVersion: null,
        occurredAt: '2026-12-15T10:00:00.000Z'
      },
      payload: {
        invoiceDate: '2026-12-15',
        clientId,
        items: [{ description: 'بند اختبار', quantity: 1, unitPricePiasters: 100000 }],
        discountPiasters: 5000,
        discountRateBps: 500,
        taxRateBps: 1400
      }
    }]);

    const status = res.results[0].response?.status ?? res.results[0].status;
    const errorCode = res.results[0].response?.errorCode ?? res.results[0].errorCode ?? '';
    assert.equal(status, 'rejected', JSON.stringify(res.results[0]));
    assert.match(errorCode, /DISCOUNT|INVALID|CONFLICT/i);
  } finally {
    await pg.close();
  }
});

test('Slice 04: additive migration for ETA 2026, WHT 1%/3%, and customer credit ledger preserves existing rows', async () => {
  const pg = new PGlite();
  try {
    for (const file of schemaFiles) {
      await pg.exec(await readFile(resolve(process.cwd(), 'db/design', file), 'utf8'));
    }
    const clientId = '42000000-0000-4000-8000-000000000001';
    const materialId = '42000000-0000-4000-8000-000000000002';
    await pg.query("INSERT INTO clients (id, client_code, name, status, created_at, updated_at) VALUES ($1,'CL-42','عميل قائم','active',NOW(),NOW())", [clientId]);
    await pg.query("INSERT INTO materials (id, code, name, unit, status, created_at, updated_at) VALUES ($1,'MAT-42','خامة قائمة','sheet','active',NOW(),NOW())", [materialId]);

    await pg.exec(`
      BEGIN;
      ALTER TABLE clients ADD COLUMN IF NOT EXISTS tax_number TEXT;
      ALTER TABLE materials ADD COLUMN IF NOT EXISTS egs_gs1_code TEXT;
      ALTER TABLE invoices ADD COLUMN IF NOT EXISTS wht_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (wht_rate_bps IN (0, 100, 300));
      ALTER TABLE invoices ADD COLUMN IF NOT EXISTS wht_amount_piasters BIGINT NOT NULL DEFAULT 0 CHECK (wht_amount_piasters >= 0);
      CREATE TABLE IF NOT EXISTS customer_credit_ledger (
        id UUID PRIMARY KEY,
        client_id UUID NOT NULL REFERENCES clients(id),
        entry_kind TEXT NOT NULL CHECK (entry_kind IN ('credit_note', 'overpayment', 'applied_to_invoice', 'cash_refund')),
        amount_piasters BIGINT NOT NULL CHECK (amount_piasters > 0),
        reference_invoice_id UUID REFERENCES invoices(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      COMMIT;
    `);

    const clientRow = (await pg.query('SELECT id, client_code, tax_number FROM clients WHERE id=$1', [clientId])).rows[0];
    const materialRow = (await pg.query('SELECT id, code, egs_gs1_code FROM materials WHERE id=$1', [materialId])).rows[0];
    assert.equal(clientRow.client_code, 'CL-42');
    assert.equal(clientRow.tax_number, null);
    assert.equal(materialRow.code, 'MAT-42');
    assert.equal(materialRow.egs_gs1_code, null);
  } finally {
    await pg.close();
  }
});
