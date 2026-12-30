import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { createPostgresTransactionAdapter } from '../src/db/postgres-transaction-adapter.mjs';
import { listMaintenanceDirectory } from '../src/maintenance/directory-query-service.mjs';

const databaseName = 'madar_v3_app';
const pool = new Pool({
  host: '127.0.0.1',
  port: 55432,
  user: 'madar_v3_test',
  database: databaseName,
  ssl: false,
  connectionTimeoutMillis: 2_000,
  max: 2,
  application_name: 'madar-v3-app-demo-readonly-verify'
});
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
try {
  const identity = await pool.query(`
    SELECT current_database() AS database, inet_server_addr()::text AS host,
           inet_server_port()::int AS port, current_user AS username
  `);
  const info = identity.rows[0];
  if (info.database !== databaseName || !['127.0.0.1', '127.0.0.1/32'].includes(info.host)
      || info.port !== 55432 || info.username !== 'madar_v3_test') {
    throw new Error('Refusing read-only demo check outside the fixed local MADAR V3 target.');
  }
  const clients = await listMaintenanceDirectory(createPostgresTransactionAdapter(pool), {
    userId: randomUUID(), role: 'admin', appCode: 'web', permissionCodes: ['directory.manage']
  }, { entity: 'clients', search: 'DEMO-V3', limit: 10 });
  const client = clients.items.find((row) => row.clientCode === 'DEMO-V3');
  if (!client) throw new Error('Synthetic demo client is missing.');
  const areas = await listMaintenanceDirectory(createPostgresTransactionAdapter(pool), {
    userId: randomUUID(), role: 'admin', appCode: 'web', permissionCodes: ['directory.manage']
  }, { entity: 'areas', clientId: client.id, limit: 10 });
  const area = areas.items.find((row) => row.name === 'منطقة العرض التجريبية');
  if (!area) throw new Error('Synthetic demo area is missing.');
  const sites = await listMaintenanceDirectory(createPostgresTransactionAdapter(pool), {
    userId: randomUUID(), role: 'admin', appCode: 'web', permissionCodes: ['directory.manage']
  }, { entity: 'sites', clientId: client.id, areaId: area.id, limit: 10 });
  const machinePage = await listMaintenanceDirectory(createPostgresTransactionAdapter(pool), {
    userId: randomUUID(), role: 'admin', appCode: 'web', permissionCodes: ['directory.manage']
  }, { entity: 'machines', clientId: client.id, areaId: area.id, search: 'DEMO-ATM-001', limit: 10 });
  const machine = machinePage.items.find((row) => row.code === 'DEMO-ATM-001');
  if (sites.items.length !== 1 || !machine || machine.siteId !== sites.items[0].id) {
    throw new Error('Synthetic directory relationships did not pass read-only service verification.');
  }
  const result = Object.freeze({
    database: databaseName,
    target: '127.0.0.1:55432',
    readOnly: true,
    authBypass: 'service-level principal injection only; no API session or user created',
    clientCode: client.clientCode,
    areaId: area.id,
    siteCount: sites.items.length,
    machineCode: machine.code
  });
  const evidencePath = resolve(root, '.madar-development/evidence/madar-v3-app-directory-verify-2026-12-16.json');
  await mkdir(dirname(evidencePath), { recursive: true });
  await writeFile(evidencePath, JSON.stringify({ ...result, verifiedAt: new Date().toISOString() }, null, 2) + '\n', { flag: 'w', mode: 0o600 });
  process.stdout.write('PASS: madar_v3_app synthetic directory records passed read-only service queries.\n');
  process.stdout.write(JSON.stringify(result) + '\n');
} finally {
  await pool.end();
}
