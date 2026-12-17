import { Pool } from 'pg';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const EXPECTED_DATABASE = 'madar_v3_app';
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const connection = Object.freeze({
  host: '127.0.0.1',
  port: 55432,
  user: 'madar_v3_test',
  database: EXPECTED_DATABASE,
  ssl: false,
  connectionTimeoutMillis: 2_000,
  max: 1,
  application_name: 'madar-v3-synthetic-demo-seed'
});

const ids = Object.freeze({
  client: '7e000000-0000-4000-8000-000000000001',
  area: '7e000000-0000-4000-8000-000000000002',
  site: '7e000000-0000-4000-8000-000000000003',
  machine: '7e000000-0000-4000-8000-000000000004',
  cycle: '7e000000-0000-4000-8000-000000000005',
  order: '7e000000-0000-4000-8000-000000000006',
  card: '7e000000-0000-4000-8000-000000000007'
});

const pool = new Pool(connection);
try {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const identity = await client.query(`
      SELECT current_database() AS database, inet_server_addr()::text AS host,
             inet_server_port()::int AS port, current_user AS username
    `);
    const row = identity.rows[0];
    if (row.database !== EXPECTED_DATABASE || !['127.0.0.1', '127.0.0.1/32'].includes(row.host)
        || row.port !== 55432 || row.username !== connection.user) {
      throw new Error('Refusing synthetic seed: local V3 database identity did not match the fixed allowlist.');
    }

    await client.query(`
      INSERT INTO clients (id,client_code,name,name_ar,name_en,notes,status,created_at,updated_at)
      VALUES ($1,'DEMO-V3','MADAR V3 Synthetic Demo','عميل تجريبي MADAR V3','MADAR V3 Demo',
        'Synthetic test data only; not a customer.','active',NOW(),NOW())
      ON CONFLICT (id) DO NOTHING
    `, [ids.client]);
    await client.query(`
      INSERT INTO areas (id,client_id,name,normalized_name,status,created_at,updated_at)
      VALUES ($1,$2,'منطقة العرض التجريبية','منطقة-العرض-التجريبية','active',NOW(),NOW())
      ON CONFLICT (id) DO NOTHING
    `, [ids.area, ids.client]);
    await client.query(`
      INSERT INTO sites (id,area_id,name,address,created_at,updated_at)
      VALUES ($1,$2,'موقع العرض التجريبي','بيانات صناعية محلية فقط',NOW(),NOW())
      ON CONFLICT (id) DO NOTHING
    `, [ids.site, ids.area]);
    await client.query(`
      INSERT INTO machines (id,client_id,site_id,code,name_ar,name_en,maintenance_note,status,created_at,updated_at)
      VALUES ($1,$2,$3,'DEMO-ATM-001','ماكينة تجريبية','Synthetic demo machine',
        'MADAR V3 synthetic data only.','active',NOW(),NOW())
      ON CONFLICT (id) DO NOTHING
    `, [ids.machine, ids.client, ids.site]);
    const month = new Date().toISOString().slice(0, 7);
    await client.query(`
      INSERT INTO maintenance_cycles (id,client_id,month,status,created_at)
      VALUES ($1,$2,$3,'open',NOW())
      ON CONFLICT (id) DO NOTHING
    `, [ids.cycle, ids.client, month]);
    await client.query(`
      INSERT INTO maintenance_orders (id,cycle_id,status,created_at)
      VALUES ($1,$2,'draft',NOW())
      ON CONFLICT (id) DO NOTHING
    `, [ids.order, ids.cycle]);
    await client.query(`
      INSERT INTO order_areas (order_id,area_id,display_position)
      VALUES ($1,$2,0)
      ON CONFLICT (order_id,area_id) DO NOTHING
    `, [ids.order, ids.area]);
    await client.query(`
      INSERT INTO maintenance_cards (id,order_id,machine_id,status,created_at,updated_at)
      VALUES ($1,$2,$3,'pending',NOW(),NOW())
      ON CONFLICT (id) DO NOTHING
    `, [ids.card, ids.order, ids.machine]);

    const verify = await client.query(`
      SELECT c.client_code, a.name AS area, s.name AS site, m.code AS machine_code,
             mc.month, mo.status AS order_status, card.status AS card_status
      FROM clients c
      JOIN areas a ON a.client_id=c.id
      JOIN sites s ON s.area_id=a.id
      JOIN machines m ON m.client_id=c.id AND m.site_id=s.id
      JOIN maintenance_cycles mc ON mc.client_id=c.id
      JOIN maintenance_orders mo ON mo.cycle_id=mc.id
      JOIN order_areas oa ON oa.order_id=mo.id AND oa.area_id=a.id
      JOIN maintenance_cards card ON card.order_id=mo.id AND card.machine_id=m.id
      WHERE c.id=$1 AND a.id=$2 AND s.id=$3 AND m.id=$4 AND mc.id=$5 AND mo.id=$6 AND card.id=$7
        AND c.client_code='DEMO-V3' AND m.code='DEMO-ATM-001'
        AND c.notes='Synthetic test data only; not a customer.'
    `, Object.values(ids));
    if (verify.rows.length !== 1) throw new Error('Synthetic seed verification failed; transaction rolled back.');
    await client.query('COMMIT');
    const evidencePath = resolve(repositoryRoot, '.madar-development/evidence/madar-v3-app-synthetic-seed-2026-12-16.json');
    await mkdir(dirname(evidencePath), { recursive: true });
    await writeFile(evidencePath, JSON.stringify({
      database: EXPECTED_DATABASE,
      target: '127.0.0.1:55432',
      syntheticOnly: true,
      accountOrCredentialCreated: false,
      records: ids,
      verified: verify.rows[0],
      verifiedAt: new Date().toISOString()
    }, null, 2) + '\n', { flag: 'w', mode: 0o600 });
    process.stdout.write('PASS: seeded idempotent synthetic V3 records in madar_v3_app on loopback only.\n');
    process.stdout.write(JSON.stringify(verify.rows[0]) + '\n');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
