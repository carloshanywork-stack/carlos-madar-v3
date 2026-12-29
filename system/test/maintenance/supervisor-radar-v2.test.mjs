import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import JSZip from 'jszip';
import {
  approveAllSupervisorVisits,
  decideLocationCorrection,
  exportApprovedVisitsExcel,
  getSupervisorQaQueue,
  getSupervisorRadarOverview,
  getSupervisorRepRoute,
  listLocationConfirmations,
  reviewSupervisorVisit
} from '../../src/maintenance/supervisor-radar-service.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql',
  'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql',
  'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];

async function createRadarFixture() {
  const db = new PGlite();
  for (const file of schemaFiles) {
    await db.exec(await readFile(resolve(root, 'db/design', file), 'utf8'));
  }
  const deptId = randomUUID();
  const adminEmpId = randomUUID();
  const repEmpId = randomUUID();
  const adminUserId = randomUUID();
  const repUserId = randomUUID();
  const adminDeviceId = randomUUID();
  const repDeviceId = randomUUID();
  const client1 = randomUUID();
  const client2 = randomUUID();
  const area1 = randomUUID();
  const area2Foreign = randomUUID();
  const site1 = randomUUID();
  const siteBad = randomUUID();
  const machine1 = randomUUID();
  const machineBad = randomUUID();
  const cycleId = randomUUID();
  const orderId = randomUUID();
  const cardId = randomUUID();
  const visit1 = randomUUID();
  const visit2 = randomUUID();
  const dutyId = randomUUID();
  const reqId = randomUUID();

  await db.query("INSERT INTO departments (id,code,name,created_at,updated_at) VALUES ($1,'OPS','تشغيل',NOW(),NOW())", [deptId]);
  await db.query("INSERT INTO employees (id,department_id,employee_code,full_name,status,created_at,updated_at) VALUES ($1,$2,'ADM-1','مشرف الصيانة','active',NOW(),NOW()),($3,$2,'REP-1','مندوب الميدان','active',NOW(),NOW())", [adminEmpId, deptId, repEmpId]);
  await db.query("INSERT INTO users (id,employee_id,login,login_key,password_hash,status,created_at,updated_at) VALUES ($1,$2,'sup.admin','sup.admin','hash','active',NOW(),NOW()),($3,$4,'sup.rep','sup.rep','hash','active',NOW(),NOW())", [adminUserId, adminEmpId, repUserId, repEmpId]);
  await db.query("INSERT INTO devices (id,owner_user_id,app_code,platform,installation_id,status,approved_at,created_at) VALUES ($1,$2,'web','web','sup-admin-web','approved',NOW(),NOW()),($3,$4,'rep-android','android','sup-rep-and','approved',NOW(),NOW())", [adminDeviceId, adminUserId, repDeviceId, repUserId]);

  await db.query("INSERT INTO clients (id,client_code,name,status,created_at,updated_at) VALUES ($1,'CIB','البنك التجاري','active',NOW(),NOW()),($2,'OTHER','عميل آخر','active',NOW(),NOW())", [client1, client2]);
  await db.query("INSERT INTO areas (id,client_id,name,normalized_name,status,created_at,updated_at) VALUES ($1,$2,'المعادي','المعادي','active',NOW(),NOW()),($3,$4,'منطقة أجنبية','منطقة أجنبية','active',NOW(),NOW())", [area1, client1, area2Foreign, client2]);
  await db.query("INSERT INTO sites (id,area_id,name,latitude,longitude,created_at,updated_at) VALUES ($1,$2,'موقع المعادي',30.0000,31.2000,NOW(),NOW()),($3,$4,'موقع متعارض',29.9000,31.1000,NOW(),NOW())", [site1, area1, siteBad, area2Foreign]);
  await db.query("INSERT INTO machines (id,client_id,site_id,code,name_ar,status,created_at,updated_at) VALUES ($1,$2,$3,'CIB-01','ماكينة 1','active',NOW(),NOW()),($4,$2,$5,'CIB-BAD','ماكينة متعارضة','active',NOW(),NOW())", [machine1, client1, site1, machineBad, siteBad]);

  await db.query("INSERT INTO maintenance_cycles (id,client_id,month,status,created_at) VALUES ($1,$2,'2026-12','open',NOW())", [cycleId, client1]);
  await db.query("INSERT INTO maintenance_orders (id,cycle_id,status,created_at) VALUES ($1,$2,'assigned',NOW())", [orderId, cycleId]);
  await db.query("INSERT INTO maintenance_cards (id,order_id,machine_id,status,created_at,updated_at) VALUES ($1,$2,$3,'completed',NOW(),NOW())", [cardId, orderId, machine1]);
  await db.query("INSERT INTO visits (id,card_id,rep_employee_id,started_at,ended_at,outcome,public_reason,source_operation_id,created_at) VALUES ($1,$2,$3,NOW() - INTERVAL '30 minutes',NOW(),'completed','صيانة 1',$4,NOW()),($5,$2,$3,NOW() - INTERVAL '20 minutes',NOW(),'completed','صيانة 2',$6,NOW())", [visit1, cardId, repEmpId, randomUUID(), visit2, randomUUID()]);

  await db.query("INSERT INTO duty_sessions (id,employee_id,device_id,started_at,status,start_event_id) VALUES ($1,$2,$3,NOW() - INTERVAL '12 hours','open',$4)", [dutyId, repEmpId, repDeviceId, randomUUID()]);
  for (let m = 40; m >= 8; m -= 4) {
    const ts = new Date(Date.parse('2026-12-15T10:00:00Z') - m * 60_000).toISOString();
    await db.query(
      "INSERT INTO gps_points (id,duty_session_id,device_id,event_id,observed_at,latitude,longitude,accuracy_meters,source,created_at) VALUES ($1,$2,$3,$4,$5,30.0100,31.2100,10,'gps',NOW())",
      [randomUUID(), dutyId, repDeviceId, randomUUID(), ts]
    );
  }
  const tMove = '2026-12-15T09:56:00.000Z';
  await db.query(
    "INSERT INTO gps_points (id,duty_session_id,device_id,event_id,observed_at,latitude,longitude,accuracy_meters,source,created_at) VALUES ($1,$2,$3,$4,$5,30.0250,31.2250,15,'gps',NOW())",
    [randomUUID(), dutyId, repDeviceId, randomUUID(), tMove]
  );

  await db.query("INSERT INTO machine_change_requests (id,machine_id,requester_id,requested_fields,status,created_at) VALUES ($1,$2,$3,$4::jsonb,'pending',NOW())", [
    reqId, machine1, repUserId, JSON.stringify({ latitude: 30.0555, longitude: 31.2555, accuracyMeters: 8 })
  ]);

  const admin = { role: 'admin', userId: adminUserId, deviceId: adminDeviceId, permissionCodes: ['maintenance.manage'] };
  const ops = { role: 'operations', userId: repUserId, deviceId: repDeviceId, permissionCodes: ['workshop.production'] };
  return { db, admin, ops, ids: { repEmpId, site1, machine1, reqId, visit1, visit2 } };
}

test('Supervisor Radar enforces admin-only access, Card 05 tenant isolation, overdue attendance, and 8-metric route analysis', async () => {
  const { db, admin, ops, ids } = await createRadarFixture();
  try {
    await assert.rejects(getSupervisorRadarOverview(db, ops), (e) => e.code === 'SUPERVISOR_FORBIDDEN');
    const overview = await getSupervisorRadarOverview(db, admin);
    assert.equal(overview.overdueAttendance.length, 1);
    assert.ok(overview.overdueAttendance[0].overdueHours >= 11.9);
    assert.equal(overview.maintenanceLocations.length, 1);
    assert.equal(overview.maintenanceLocations[0].machineCode, 'CIB-01');
    const duty = (await db.query("SELECT id,device_id FROM duty_sessions WHERE employee_id=$1 AND status='open'", [ids.repEmpId])).rows[0];
    await db.query(`INSERT INTO gps_points (id,duty_session_id,device_id,event_id,observed_at,latitude,longitude,accuracy_meters,source,created_at)
      VALUES ($1,$2,$3,$4,NOW(),30.01,31.21,500,'network',NOW())`, [randomUUID(), duty.id, duty.device_id, randomUUID()]);
    const weak = (await getSupervisorRadarOverview(db, admin)).reps.find((rep) => rep.repId === ids.repEmpId);
    assert.equal(weak.signalStatus, 'low_accuracy');
    assert.equal(weak.motionStatus, 'unknown');

    const today = '2026-12-15'; // Fixed GPS fixture date, independent of the current Cairo day.
    const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    const route = await getSupervisorRepRoute(db, admin, ids.repEmpId, { from: yesterday, to: today });
    assert.equal(route.days.length, 2);
    assert.equal(route.days[0].dataStatus, 'no_data');
    assert.equal(route.days[1].dataStatus, 'available');
    assert.ok(route.summary.distanceKm > 1);
    assert.equal(route.summary.stopCount, 1);
    assert.equal(route.days[1].stops[0].longStop, true);
    assert.equal(route.summary.coveragePercent, 50);
  } finally {
    await db.close();
  }
});

test('Location correction updates site atomically, approve-all fails atomically on reshoot (409), and Excel exports valid xlsx', async () => {
  const { db, admin, ids } = await createRadarFixture();
  try {
    const pendingLocs = await listLocationConfirmations(db, admin, { status: 'pending' });
    assert.equal(pendingLocs.length, 1);
    await decideLocationCorrection(db, admin, ids.reqId, { decision: 'approved', reason: 'موقع مطابق' });
    const siteRow = (await db.query('SELECT latitude, longitude FROM sites WHERE id=$1', [ids.site1])).rows[0];
    assert.equal(Number(siteRow.latitude), 30.0555);
    assert.equal(Number(siteRow.longitude), 31.2555);

    const qa = await getSupervisorQaQueue(db, admin);
    assert.equal(qa.length, 2);

    await reviewSupervisorVisit(db, admin, ids.visit1, { decision: 'reshoot', reason: 'صورة غير واضحة' });
    await assert.rejects(
      approveAllSupervisorVisits(db, admin, { visitIds: [ids.visit1, ids.visit2] }),
      (e) => e.status === 409 && e.code === 'SUPERVISOR_APPROVE_ALL_CONFLICT'
    );
    const v2Reviews = await db.query('SELECT 1 FROM visit_reviews WHERE visit_id=$1', [ids.visit2]);
    assert.equal(v2Reviews.rows.length, 0);

    await reviewSupervisorVisit(db, admin, ids.visit1, { decision: 'approve', reason: 'تمت الإعادة' });
    const approved = await approveAllSupervisorVisits(db, admin, { visitIds: [ids.visit1, ids.visit2] });
    assert.equal(approved.approvedCount, 2);

    const xlsxBytes = await exportApprovedVisitsExcel(db, admin, {});
    assert.equal(xlsxBytes.subarray(0, 4).toString('binary'), 'PK\x03\x04');
    const zip = await JSZip.loadAsync(xlsxBytes);
    const sheetXml = await zip.file('xl/worksheets/sheet1.xml').async('string');
    assert.match(sheetXml, /CIB-01/);
  } finally {
    await db.close();
  }
});
