import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { bootstrapLocalV3Database, openLocalV3Database } from '../../src/db/local-runtime-database.mjs';
import { createPostgresTransactionAdapter } from '../../src/db/postgres-transaction-adapter.mjs';
import { createFirstAdmin, getFirstAdminSetupStatus } from '../../src/auth/first-admin-setup.mjs';

const connection = Object.freeze({
  host: '127.0.0.1',
  port: 55432,
  user: 'madar_v3_test',
  ssl: false,
  connectionTimeoutMillis: 2000,
  max: 2,
  application_name: 'madar-v3-bootstrap-test'
});

test('fresh app database bootstraps schema and one-time local admin without touching legacy db', { timeout: 30000 }, async () => {
  const databaseName = `madar_v3_bootstrap_${process.pid}_${randomUUID().replaceAll('-', '').slice(0, 8)}`;
  assert.match(databaseName, /^madar_v3_[a-z0-9_]{1,32}$/);
  const adminPool = new Pool({ ...connection, database: 'postgres', max: 1 });
  let pool;
  let created = false;
  try {
    const endpoint = await adminPool.query(`
      SELECT inet_server_addr()::text AS address, inet_server_port()::int AS port,
             EXISTS(SELECT 1 FROM pg_database WHERE datname='madar_v3_local') AS legacy_exists
    `);
    assert.match(endpoint.rows[0].address, /^127\.0\.0\.1(?:\/32)?$/);
    assert.equal(endpoint.rows[0].port, 55432);
    const beforeLegacy = endpoint.rows[0].legacy_exists;

    const boot = await bootstrapLocalV3Database({ databaseName });
    created = boot.created;
    assert.equal(boot.database, databaseName);
    assert.equal(boot.created, true);
    assert.equal(boot.schema.version, 2);
    assert.deepEqual(boot.authorization, { roles: 3, permissions: 16, admin_grants: 16 });

    pool = await openLocalV3Database({ databaseName });
    const db = createPostgresTransactionAdapter(pool);
    assert.deepEqual(await getFirstAdminSetupStatus(db), { setupRequired: true });
    assert.deepEqual(await createFirstAdmin(db, {
      login: `local-admin-${process.pid}`,
      password: 'Synthetic-Local-Admin-123!',
      passwordConfirmation: 'Synthetic-Local-Admin-123!',
      installationId: `bootstrap-test-${process.pid}`
    }), { status: 'created' });
    assert.deepEqual(await getFirstAdminSetupStatus(db), { setupRequired: false });
    await assert.rejects(createFirstAdmin(db, {
      login: `second-admin-${process.pid}`,
      password: 'Synthetic-Local-Admin-123!',
      passwordConfirmation: 'Synthetic-Local-Admin-123!',
      installationId: `bootstrap-test-second-${process.pid}`
    }), (error) => error?.code === 'FIRST_ADMIN_ALREADY_CONFIGURED');

    const afterLegacy = await adminPool.query(`
      SELECT EXISTS(SELECT 1 FROM pg_database WHERE datname='madar_v3_local') AS exists
    `);
    assert.equal(afterLegacy.rows[0].exists, beforeLegacy);
  } finally {
    await pool?.end();
    if (created) {
      assert.match(databaseName, /^madar_v3_bootstrap_\d+_[a-f0-9]{8}$/);
      await adminPool.query(`DROP DATABASE "${databaseName}" WITH (FORCE)`);
    }
    await adminPool.end();
  }
});
