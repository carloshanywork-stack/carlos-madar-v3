import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { createApiHandler } from '../../apps/api/server.mjs';
import { createV3ApiIntegrations } from '../../apps/api/integrations.mjs';
import { exerciseMaintenancePhotoUi } from '../helpers/exercise-maintenance-photo-ui.mjs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import JSZip from 'jszip';
import sharp from 'sharp';
import {
  ensureMaintenanceCatalogSchema,
  listMaintenanceCatalog,
  saveCardReasons,
  saveReason
} from '../../src/maintenance/maintenance-catalog-service.mjs';
import { reorderOrderPhotos } from '../../src/dashboard/v2-screens-service.mjs';
import { createMaintenanceReportVersion } from '../../src/maintenance/report-version-service.mjs';
import {
  prepareMaintenanceReportPhotos,
  renderMaintenanceReportPowerpoint
} from '../../src/maintenance/report-document-service.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql',
  'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql',
  'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];

async function createFixture() {
  const db = new PGlite();
  for (const file of schemaFiles) {
    await db.exec(await readFile(resolve(root, 'db/design', file), 'utf8'));
  }
  const deptId = randomUUID();
  const empId = randomUUID();
  const adminId = randomUUID();
  const deviceId = randomUUID();
  const clientId = randomUUID();
  const areaId = randomUUID();
  const siteId = randomUUID();
  const machineId = randomUUID();
  const cycleId = randomUUID();
  const orderId = randomUUID();
  const cardId = randomUUID();
  const visitId = randomUUID();
  const fileId = randomUUID();
  const linkId = randomUUID();

  await db.query("INSERT INTO departments (id,code,name,created_at,updated_at) VALUES ($1,'OPS','التشغيل',NOW(),NOW())", [deptId]);
  await db.query("INSERT INTO employees (id,department_id,employee_code,full_name,status,created_at,updated_at) VALUES ($1,$2,'ADM-M','أدمن الصيانة','active',NOW(),NOW())", [empId, deptId]);
  await db.query("INSERT INTO users (id,employee_id,login,login_key,password_hash,status,created_at,updated_at) VALUES ($1,$2,'m.admin','m.admin','synthetic','active',NOW(),NOW())", [adminId, empId]);
  await db.query("INSERT INTO devices (id,owner_user_id,app_code,platform,installation_id,status,approved_at,created_at) VALUES ($1,$2,'web','web','m-admin-web','approved',NOW(),NOW())", [deviceId, adminId]);
  await db.query("INSERT INTO clients (id,client_code,name,status,created_at,updated_at) VALUES ($1,'CIB','البنك التجاري الدولي','active',NOW(),NOW())", [clientId]);
  await db.query("INSERT INTO areas (id,client_id,name,normalized_name,status,created_at,updated_at) VALUES ($1,$2,'القاهرة الجديدة','القاهرة الجديدة','active',NOW(),NOW())", [areaId, clientId]);
  await db.query("INSERT INTO sites (id,area_id,name,latitude,longitude,created_at,updated_at) VALUES ($1,$2,'فرع التجمع','30.01','31.42',NOW(),NOW())", [siteId, areaId]);
  await db.query("INSERT INTO machines (id,client_id,site_id,code,name_ar,status,created_at,updated_at) VALUES ($1,$2,$3,'CIB-ATM-01','ماكينة التجمع 1','active',NOW(),NOW())", [machineId, clientId, siteId]);
  await db.query("INSERT INTO maintenance_cycles (id,client_id,month,status,created_at) VALUES ($1,$2,'2026-12','open',NOW())", [cycleId, clientId]);
  await db.query("INSERT INTO maintenance_orders (id,cycle_id,status,created_at) VALUES ($1,$2,'assigned',NOW())", [orderId, cycleId]);
  await db.query("INSERT INTO order_areas (order_id,area_id) VALUES ($1,$2)", [orderId, areaId]);
  await db.query("INSERT INTO maintenance_cards (id,order_id,machine_id,status,created_at,updated_at) VALUES ($1,$2,$3,'completed',NOW(),NOW())", [cardId, orderId, machineId]);
  await db.query("INSERT INTO visits (id,card_id,rep_employee_id,started_at,ended_at,outcome,public_reason,private_note,source_operation_id,created_at) VALUES ($1,$2,$3,NOW(),NOW(),'completed','صيانة دورية وإضاءة','PRIVATE_VISIT_SECRET_NOTE',$4,NOW())", [visitId, cardId, empId, randomUUID()]);

  const imgBytes = await sharp({
    create: { width: 1200, height: 800, channels: 3, background: { r: 24, g: 90, b: 150 } }
  }).jpeg({ quality: 90 }).toBuffer();
  const sha256 = createHash('sha256').update(imgBytes).digest('hex');

  await db.query("INSERT INTO files (id,sha256,byte_size,mime_type,display_name,scan_state,created_by,created_at) VALUES ($1,$2,$3,'image/jpeg','before-cib.jpg','accepted',$4,NOW())", [fileId, sha256, imgBytes.length, adminId]);
  await db.query("INSERT INTO file_locations (id,file_id,storage_target,relative_key,status,verified_sha256,verified_at) VALUES ($1,$2,'v3_local_encrypted','aa/test.m3f','verified',$3,NOW())", [randomUUID(), fileId, sha256]);
  await db.query("INSERT INTO file_links (id,file_id,entity_type,entity_id,role,display_position,rotation_angle,created_by,created_at) VALUES ($1,$2,'visit',$3,'before',0,0,$4,NOW())", [linkId, fileId, visitId, adminId]);

  const principal = { role: 'admin', userId: adminId, deviceId, permissionCodes: ['maintenance.manage'] };
  return { db, principal, ids: { clientId, areaId, machineId, orderId, cardId, visitId, fileId, linkId }, imgBytes };
}

test('Maintenance catalog seeds 7 categories / 5 action types, enforces countable quantity + justification, and audits changes', async () => {
  const { db, principal, ids } = await createFixture();
  try {
    await ensureMaintenanceCatalogSchema(db);
    const catalog = await listMaintenanceCatalog(db, principal);
    assert.equal(catalog.categories.length, 7);
    assert.equal(catalog.actionTypes.length, 5);

    const catId = catalog.categories.find((c) => c.code === 'spotlights_transformers').id;
    const actionId = catalog.actionTypes.find((a) => a.code === 'replacement_full').id;

    const reason = await saveReason(db, principal, {
      categoryId: catId,
      code: 'led_transformer_replace',
      label: 'تغيير محول كشاف LED',
      actionMeaning: 'executed_work',
      isCountable: true,
      defaultUnit: 'piece',
      status: 'active'
    });
    assert.equal(reason.currentVersion, 1);

    await assert.rejects(
      saveCardReasons(db, principal, ids.cardId, [{
        reasonVersionId: reason.currentVersionId,
        actionTypeId: actionId,
        partLabel: 'محول 24 فولت',
        detailNote: 'INTERNAL_SECRET_DETAIL_NOTE'
      }]),
      (err) => err.code === 'CARD_REASON_QUANTITY_REQUIRED'
    );

    const saved1 = await saveCardReasons(db, principal, ids.cardId, [{
      reasonVersionId: reason.currentVersionId,
      actionTypeId: actionId,
      partLabel: 'محول 24 فولت',
      quantity: 2,
      unitSnapshot: 'piece',
      detailNote: 'INTERNAL_SECRET_DETAIL_NOTE'
    }]);
    assert.equal(saved1.savedCount, 1);

    await assert.rejects(
      saveCardReasons(db, principal, ids.cardId, [{
        reasonVersionId: reason.currentVersionId,
        actionTypeId: actionId,
        partLabel: 'محول 24 فولت',
        quantity: 3,
        unitSnapshot: 'piece'
      }]),
      (err) => err.code === 'CARD_REASON_JUSTIFICATION_REQUIRED'
    );

    await saveCardReasons(db, principal, ids.cardId, [{
      reasonVersionId: reason.currentVersionId,
      actionTypeId: actionId,
      partLabel: 'محول 24 فولت',
      quantity: 3,
      unitSnapshot: 'piece',
      quantityJustification: 'تلف محول إضافي أثناء الفحص',
      detailNote: 'INTERNAL_SECRET_DETAIL_NOTE'
    }]);

    const audit = await db.query("SELECT action, after_data FROM audit_log WHERE action='maintenance.card_reason.quantity_adjusted'");
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].after_data.quantity, 3);
  } finally {
    await db.close();
  }
});

test('Image rotation persists on file_links, Sharp rotates in memory, and CIB PPTX renders Machine Index without internal notes', async () => {
  const { db, principal, ids, imgBytes } = await createFixture();
  try {
    let actor = principal;
    const handler = createApiHandler({ MADAR_V3_MODE: 'local-test', MADAR_V3_HOST: '127.0.0.1',
      MADAR_V3_API_PORT: '4174', MADAR_V3_WEB_PORT: '4173', MADAR_V3_DATA_ROOT: './.local-data' },
    { ...createV3ApiIntegrations(db), resolvePrincipal: async () => actor });
    const apiRequest = async (url, options) => {
      const req = Readable.from([Buffer.from(options.body)]);
      req.method = options.method; req.url = url;
      req.headers = { authorization: 'Bearer synthetic', 'content-type': 'application/json' };
      const res = { writeHead(status) { this.status = status; }, end(body) { this.body = body; } };
      await handler(req, res);
      const body = JSON.parse(res.body);
      if (res.status >= 400) throw Object.assign(new Error(body.error.message), { code: body.error.code });
      return body;
    };
    const photoUi = await exerciseMaintenancePhotoUi({ linkId: ids.linkId, apiRequest });
    await photoUi.click(false);
    assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM visit_reviews WHERE visit_id=$1', [ids.visitId])).rows[0].n, 0);
    await assert.rejects(() => createMaintenanceReportVersion(db, principal, {
      operationId: randomUUID(), clientId: ids.clientId, month: '2026-12', reportKind: 'powerpoint',
      selectedPhotos: [{ fileId: ids.fileId, sourceType: 'visit', sourceId: ids.visitId, displayPosition: 0 }]
    }), (error) => error.code === 'REPORT_PHOTO_NOT_READY');
    actor = { ...principal, role: 'rep', permissionCodes: [] };
    await assert.rejects(() => apiRequest('/api/v3/supervisor/card-photos/' + ids.linkId + '/review',
      { method: 'POST', body: JSON.stringify({ decision: 'approve' }) }), (error) => error.code === 'SUPERVISOR_FORBIDDEN');
    actor = principal;
    await photoUi.click(true);
    await photoUi.click(true);
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM audit_log WHERE action='maintenance.photo.reviewed' AND entity_id=$1",
      [ids.linkId])).rows[0].n, 2);
    const catalog = await listMaintenanceCatalog(db, principal);
    const catId = catalog.categories[0].id;
    const actionId = catalog.actionTypes[0].id;
    const reason = await saveReason(db, principal, {
      categoryId: catId,
      code: 'cib_light_strip',
      label: 'صيانة إضاءة جانبية',
      actionMeaning: 'executed_work',
      isCountable: true,
      defaultUnit: 'piece',
      status: 'active'
    });
    await saveCardReasons(db, principal, ids.cardId, [{
      reasonVersionId: reason.currentVersionId,
      actionTypeId: actionId,
      partLabel: 'شريط ليد أبيض',
      quantity: 4,
      unitSnapshot: 'piece',
      detailNote: 'INTERNAL_SECRET_DETAIL_NOTE'
    }]);

    await reorderOrderPhotos(db, principal, ids.orderId, [{
      linkId: ids.linkId,
      role: 'before',
      position: 0,
      rotationAngle: 90
    }]);

    const report = await createMaintenanceReportVersion(db, principal, {
      operationId: randomUUID(),
      clientId: ids.clientId,
      month: '2026-12',
      reportKind: 'powerpoint',
      selectedPhotos: [{ fileId: ids.fileId, sourceType: 'visit', sourceId: ids.visitId, displayPosition: 0 }],
      selectedReasons: [{ reasonVersionId: reason.currentVersionId, cardId: ids.cardId, displayPosition: 0 }]
    });

    const ppSnap = report.snapshot.powerpointSnapshot;
    const ppJson = JSON.stringify(ppSnap);
    assert.doesNotMatch(ppJson, /INTERNAL_SECRET_DETAIL_NOTE|PRIVATE_VISIT_SECRET_NOTE|internalNotes/);
    assert.equal(ppSnap.areas[0].cards[0].photos[0].rotationAngle, 90);
    assert.equal(ppSnap.areas[0].cards[0].publicReasons[0].partLabel, 'شريط ليد أبيض');

    const prepared = await prepareMaintenanceReportPhotos(ppSnap, async () => imgBytes);
    const preparedPhoto = [...prepared.values()][0];
    assert.equal(preparedPhoto.width, 533);
    assert.equal(preparedPhoto.height, 800);

    const pptxBytes = await renderMaintenanceReportPowerpoint(ppSnap, prepared);
    assert.equal(pptxBytes.subarray(0, 4).toString('binary'), 'PK\x03\x04');

    const zip = await JSZip.loadAsync(pptxBytes);
    const slideNames = Object.keys(zip.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name));
    const slideXmls = (await Promise.all(slideNames.map((name) => zip.file(name).async('string')))).join('\n');

    assert.match(slideXmls, /Machine Index/);
    assert.match(slideXmls, /CIB-ATM-01/);
    assert.match(slideXmls, /شريط ليد أبيض/);
    assert.doesNotMatch(slideXmls, /INTERNAL_SECRET_DETAIL_NOTE|PRIVATE_VISIT_SECRET_NOTE/);
  } finally {
    await db.close();
  }
});
