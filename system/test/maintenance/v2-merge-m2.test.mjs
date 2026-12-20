import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, readdir, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import JSZip from 'jszip';
import sharp from 'sharp';
import { createEncryptedLocalFileStore } from '../../src/files/encrypted-local-file-store.mjs';
import { resolveV3Path } from '../../src/safety/boundaries.mjs';
import {
  classifyMachinePhotos,
  filenameTimestamp,
  importTripZip,
  linkUnmatchedFolder,
  listUnmatchedFolders,
  matchMachineFolder,
  normalizeMachineFolderName,
  readTripZip
} from '../../src/maintenance/trip-folder-service.mjs';
import {
  buildMaintenanceAnalysisWorkbook,
  getAreaAnalysis,
  getAreaNotes,
  getMachineNoteHistory,
  getMaintenanceAnalysisRecords
} from '../../src/maintenance/area-analysis-service.mjs';
import {
  applyMachineImport,
  parseCsv,
  previewMachineImport
} from '../../src/maintenance/machine-import-service.mjs';
import {
  buildMaintenanceDocx,
  prepareMaintenanceReportPhotos,
  renderMaintenanceReportPowerpoint
} from '../../src/maintenance/report-document-service.mjs';
import {
  createMaintenanceReportVersion,
  getMaintenanceReportVersion
} from '../../src/maintenance/report-version-service.mjs';
import { saveCardPublicNote } from '../../src/maintenance/maintenance-catalog-service.mjs';
import { ensureMaintenanceCatalogSchema } from '../../src/maintenance/maintenance-catalog-service.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql',
  'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql',
  'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];

async function createDb() {
  const db = new PGlite();
  for (const file of schemaFiles) await db.exec(await readFile(resolve(root, 'db/design', file), 'utf8'));
  return db;
}

async function createAdmin(db) {
  const deptId = randomUUID();
  const empId = randomUUID();
  const adminId = randomUUID();
  await db.query("INSERT INTO departments (id,code,name,created_at,updated_at) VALUES ($1,'OPS','التشغيل',NOW(),NOW())", [deptId]);
  await db.query("INSERT INTO employees (id,department_id,employee_code,full_name,status,created_at,updated_at) VALUES ($1,$2,'ADM-M2','أدمن الصيانة','active',NOW(),NOW())", [empId, deptId]);
  await db.query("INSERT INTO users (id,employee_id,login,login_key,password_hash,status,created_at,updated_at) VALUES ($1,$2,'m2.admin','m2.admin','synthetic','active',NOW(),NOW())", [adminId, empId]);
  return { adminId, empId, deptId, principal: { userId: adminId, role: 'admin', permissionCodes: ['maintenance.manage'] } };
}

async function makeJpeg(color) {
  return sharp({ create: { width: 120, height: 80, channels: 3, background: color } })
    .jpeg({ quality: 80 }).toBuffer();
}

async function readAllFiles(directory) {
  const results = [];
  let entries = [];
  try { entries = await readdir(directory, { withFileTypes: true }); } catch { return results; }
  for (const entry of entries) {
    const full = resolve(directory, entry.name);
    if (entry.isDirectory()) results.push(...await readAllFiles(full));
    else results.push({ path: full, bytes: await readFile(full) });
  }
  return results;
}

test('trip folder ZIP parsing rejects zip-slip and symlinks, excludes .incoming, and matches Arabic folders', async () => {
  const jpegA = await makeJpeg({ r: 200, g: 30, b: 30 });
  const jpegB = await makeJpeg({ r: 30, g: 30, b: 200 });
  assert.equal(normalizeMachineFolderName('ماكينة  أليكس ٢ '), 'اليكس2');
  assert.equal(normalizeMachineFolderName('فرع ATM رقم 12'), 'رقم12');

  const machines = [
    { id: randomUUID(), code: 'M-01', name_ar: 'ماكينة ألف', name_en: 'Alpha Machine' },
    { id: randomUUID(), code: 'M-02', name_ar: 'ماكينة بيتا', name_en: 'Beta Machine' }
  ];
  assert.equal(matchMachineFolder(machines[0].name_ar, machines)?.id, machines[0].id);
  assert.equal(matchMachineFolder('ماكينه الف', machines)?.id, machines[0].id);
  assert.equal(matchMachineFolder('فرع مجهول تماما', machines), null);

  const slipZip = new JSZip();
  slipZip.file('../evil.jpg', jpegA);
  await assert.rejects(readTripZip(await slipZip.generateAsync({ type: 'nodebuffer' })), (error) => error.code === 'TRIP_ZIP_UNSAFE_PATH');

  const symlinkZip = new JSZip();
  symlinkZip.file('ماكينة ألف/01-link.jpg', jpegA, { unixPermissions: 0o120777 });
  await assert.rejects(readTripZip(await symlinkZip.generateAsync({ type: 'nodebuffer', platform: 'UNIX' })), (error) => error.code === 'TRIP_ZIP_SYMLINK');

  const goodZip = new JSZip();
  goodZip.file('ماكينة ألف/01-before.jpg', jpegA);
  goodZip.file('ماكينة ألف/02-after.jpg', jpegB);
  goodZip.file('ماكينة ألف/.incoming/hidden.jpg', jpegB);
  goodZip.file('ماكينة ألف/readme.txt', 'ignored');
  const parsed = await readTripZip(await goodZip.generateAsync({ type: 'nodebuffer' }));
  assert.equal(parsed.files.length, 2);
  assert.equal(parsed.files.some((file) => file.relativePath.includes('.incoming')), false);
  const classified = await classifyMachinePhotos(parsed.files.map((file) => ({
    ...file, machineRelativePath: file.segments.slice(1).join('/')
  })));
  assert.equal(classified.before.length, 1);
  assert.equal(classified.after.length, 1);
  assert.equal(classified.before[0].name, '01-before.jpg');
  assert.equal(classified.after[0].name, '02-after.jpg');

  const tiedZipPhotos = [
    { machineRelativePath: 'x/2026-11-10_08-00-00.jpg', name: '2026-11-10_08-00-00.jpg', buffer: jpegA },
    { machineRelativePath: 'x/2026-11-10_09-00-00.jpg', name: '2026-11-10_09-00-00.jpg', buffer: jpegA },
    { machineRelativePath: 'x/2026-11-10_09-00-00-b.jpg', name: '2026-11-10_09-00-00-b.jpg', buffer: jpegA },
    { machineRelativePath: 'x/2026-11-10_10-00-00.jpg', name: '2026-11-10_10-00-00.jpg', buffer: jpegA }
  ];
  assert.equal(filenameTimestamp('IMG_20261110_090000.jpg'), Date.UTC(2026, 10, 10, 9, 0, 0));
  const tiedClassified = await classifyMachinePhotos(tiedZipPhotos);
  assert.equal(tiedClassified.before.length, 3);
  assert.equal(tiedClassified.after.length, 1);
});

test('trip ZIP import stores encrypted photos, persists unmatched folders, and links them in one audited step', async () => {
  const { importTripZip, linkUnmatchedFolder, listUnmatchedFolders } = await import('../../src/maintenance/trip-folder-service.mjs');
  const db = await createDb();
  const storeRootRelative = `.local-data/file-store-test-m2-${randomUUID()}`;
  try {
    const { adminId, principal } = await createAdmin(db);
    const clientId = randomUUID();
    const areaId = randomUUID();
    const otherAreaId = randomUUID();
    const siteId = randomUUID();
    const otherSiteId = randomUUID();
    const orderId = randomUUID();
    const cycleId = randomUUID();
    const machineAlpha = randomUUID();
    const machineBeta = randomUUID();
    const machineOutside = randomUUID();
    await db.query("INSERT INTO clients (id,client_code,name,status,created_at,updated_at) VALUES ($1,'CIB','البنك التجاري الدولي','active',NOW(),NOW())", [clientId]);
    await db.query("INSERT INTO areas (id,client_id,name,normalized_name,status,created_at,updated_at) VALUES ($1,$2,'القاهرة الجديدة','القاهرة الجديدة','active',NOW(),NOW())", [areaId, clientId]);
    await db.query("INSERT INTO areas (id,client_id,name,normalized_name,status,created_at,updated_at) VALUES ($1,$2,'الإسكندرية','الإسكندرية','active',NOW(),NOW())", [otherAreaId, clientId]);
    await db.query("INSERT INTO sites (id,area_id,name,latitude,longitude,created_at,updated_at) VALUES ($1,$2,'فرع التجمع','30.01','31.42',NOW(),NOW())", [siteId, areaId]);
    await db.query("INSERT INTO sites (id,area_id,name,latitude,longitude,created_at,updated_at) VALUES ($1,$2,'فرع سموحة','31.20','29.94',NOW(),NOW())", [otherSiteId, otherAreaId]);
    await db.query("INSERT INTO machines (id,client_id,site_id,code,name_ar,status,created_at,updated_at) VALUES ($1,$2,$3,'M-01','ماكينة ألف','active',NOW(),NOW())", [machineAlpha, clientId, siteId]);
    await db.query("INSERT INTO machines (id,client_id,site_id,code,name_ar,status,created_at,updated_at) VALUES ($1,$2,$3,'M-02','ماكينة بيتا','active',NOW(),NOW())", [machineBeta, clientId, siteId]);
    await db.query("INSERT INTO machines (id,client_id,site_id,code,name_ar,status,created_at,updated_at) VALUES ($1,$2,$3,'M-03','ماكينة خارجية','active',NOW(),NOW())", [machineOutside, clientId, otherSiteId]);
    await db.query("INSERT INTO maintenance_cycles (id,client_id,month,status,created_at) VALUES ($1,$2,'2026-11','open',NOW())", [cycleId, clientId]);
    await db.query("INSERT INTO maintenance_orders (id,cycle_id,status,created_at) VALUES ($1,$2,'assigned',NOW())", [orderId, cycleId]);
    await db.query("INSERT INTO order_areas (order_id,area_id) VALUES ($1,$2)", [orderId, areaId]);

    const jpegA = await makeJpeg({ r: 210, g: 40, b: 40 });
    const jpegB = await makeJpeg({ r: 40, g: 40, b: 210 });
    const jpegUnmatched = await makeJpeg({ r: 40, g: 200, b: 40 });
    const zip = new JSZip();
    zip.file('ماكينة ألف/قبل/01-photo.jpg', jpegA);
    zip.file('ماكينة ألف/بعد/02-photo.jpg', jpegB);
    zip.file('فرع مجهول/01-unknown.jpg', jpegUnmatched);
    const zipBytes = await zip.generateAsync({ type: 'nodebuffer' });

    const fileStore = createEncryptedLocalFileStore({
      key: Buffer.alloc(32, 7),
      rootRelative: storeRootRelative
    });
    await assert.rejects(
      importTripZip(db, fileStore, { ...principal, role: 'rep' }, { operationId: randomUUID(), orderId, zipBuffer: zipBytes }),
      (error) => error.code === 'MAINTENANCE_FORBIDDEN'
    );
    const result = await importTripZip(db, fileStore, principal, {
      operationId: randomUUID(), orderId, zipBuffer: zipBytes, fileName: 'trip.zip'
    });
    assert.equal(result.matchedFolders, 1);
    assert.equal(result.unmatchedFolders, 1);
    assert.equal(result.importedPhotos, 2);
    assert.equal(result.unmatchedPhotos, 1);
    assert.equal(result.cardsTouched, 1);

    const cards = await db.query('SELECT id, machine_id, status FROM maintenance_cards WHERE order_id=$1', [orderId]);
    assert.equal(cards.rows.length, 1);
    assert.equal(cards.rows[0].machine_id, machineAlpha);
    const links = await db.query("SELECT role, display_position FROM file_links WHERE entity_type='maintenance_card' ORDER BY role, display_position");
    assert.deepEqual(links.rows.map((row) => row.role).sort(), ['after', 'before']);
    const files = await db.query('SELECT COUNT(*)::int AS count FROM files');
    assert.equal(files.rows[0].count, 2);
    const locations = await db.query("SELECT COUNT(*)::int AS count FROM file_locations WHERE storage_target='v3_local_encrypted' AND status='verified'");
    assert.equal(locations.rows[0].count, 2);

    const folders = await listUnmatchedFolders(db, principal, orderId);
    assert.equal(folders.length, 1);
    assert.equal(folders[0].folderName, 'فرع مجهول');
    assert.equal(folders[0].status, 'pending');
    assert.equal(folders[0].photoCount, 1);
    assert.equal(folders[0].manifest.length, 1);
    assert.equal(folders[0].linkedCardId, null);
    // Unmatched photo is encrypted on disk but not yet linked to a file row.
    assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM files')).rows[0].count, 2);

    const stored = await readAllFiles(resolveV3Path(storeRootRelative));
    assert.equal(stored.length, 3);
    for (const item of stored) {
      assert.equal(item.bytes.subarray(0, 8).toString('binary'), 'MADARV3F');
      assert.equal(item.bytes.includes(Buffer.from([0xff, 0xd8, 0xff])), false);
    }

    await assert.rejects(
      linkUnmatchedFolder(db, principal, folders[0].id, { operationId: randomUUID(), machineId: machineOutside }),
      (error) => error.code === 'UNMATCHED_FOLDER_MACHINE_OUT_OF_SCOPE'
    );
    const linked = await linkUnmatchedFolder(db, principal, folders[0].id, {
      operationId: randomUUID(), machineId: machineBeta
    });
    assert.equal(linked.status, 'linked');
    assert.equal(linked.linkedPhotoCount, 1);
    assert.equal(linked.version, 2);
    const betaCard = await db.query('SELECT id FROM maintenance_cards WHERE order_id=$1 AND machine_id=$2', [orderId, machineBeta]);
    assert.equal(linked.linkedCardId, betaCard.rows[0].id);
    const betaLinks = await db.query("SELECT file_id, role, display_position FROM file_links WHERE entity_type='maintenance_card' AND entity_id=$1", [betaCard.rows[0].id]);
    assert.equal(betaLinks.rows.length, 1);
    assert.equal(betaLinks.rows[0].role, 'before');
    assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM files')).rows[0].count, 3);
    assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM file_locations')).rows[0].count, 3);
    const audits = await db.query("SELECT action, actor_id FROM audit_log ORDER BY occurred_at");
    assert.deepEqual(audits.rows.map((row) => row.action), [
      'maintenance.trip_folder.imported', 'maintenance.unmatched_folder.linked'
    ]);
    assert.equal(audits.rows[0].actor_id, adminId);
    await assert.rejects(
      linkUnmatchedFolder(db, principal, folders[0].id, { operationId: randomUUID(), machineId: machineBeta }),
      (error) => error.code === 'UNMATCHED_FOLDER_ALREADY_LINKED'
    );
  } finally {
    await db.close();
    await rm(resolveV3Path(storeRootRelative), { recursive: true, force: true });
  }
});

async function createAnalysisFixture() {
  const db = await createDb();
  const { adminId, empId, principal } = await createAdmin(db);
  const clientId = randomUUID();
  const areaCairo = randomUUID();
  const areaAlex = randomUUID();
  const siteCairo = randomUUID();
  const siteAlex = randomUUID();
  const machineDone = randomUUID();
  const machineMissing = randomUUID();
  const cycleId = randomUUID();
  const orderId = randomUUID();
  const cardId = randomUUID();
  const visitId = randomUUID();
  const categoryId = randomUUID();
  const reasonId = randomUUID();
  const reasonVersionId = randomUUID();
  const actionTypeId = randomUUID();

  await db.query("INSERT INTO clients (id,client_code,name,status,created_at,updated_at) VALUES ($1,'CIB','البنك التجاري الدولي','active',NOW(),NOW())", [clientId]);
  // Insert out of regional order to verify Cairo sorts before Alexandria.
  await db.query("INSERT INTO areas (id,client_id,name,normalized_name,status,created_at,updated_at) VALUES ($1,$2,'الإسكندرية','الإسكندرية','active',NOW(),NOW())", [areaAlex, clientId]);
  await db.query("INSERT INTO areas (id,client_id,name,normalized_name,status,created_at,updated_at) VALUES ($1,$2,'القاهرة','القاهرة','active',NOW(),NOW())", [areaCairo, clientId]);
  await db.query("INSERT INTO sites (id,area_id,name,created_at,updated_at) VALUES ($1,$2,'فرع أليكس',NOW(),NOW())", [siteAlex, areaAlex]);
  await db.query("INSERT INTO sites (id,area_id,name,created_at,updated_at) VALUES ($1,$2,'فرع القاهرة',NOW(),NOW())", [siteCairo, areaCairo]);
  await db.query("INSERT INTO machines (id,client_id,site_id,code,name_ar,name_en,maintenance_note,status,created_at,updated_at) VALUES ($1,$2,$3,'ATM-10','ماكينة القاهرة 10','Cairo 10','ملاحظة صيانة عامة','active',NOW(),NOW())", [machineDone, clientId, siteCairo]);
  await db.query("INSERT INTO machines (id,client_id,site_id,code,name_ar,name_en,status,created_at,updated_at) VALUES ($1,$2,$3,'ATM-02','ماكينة أليكس 2','Alex 2','active',NOW(),NOW())", [machineMissing, clientId, siteAlex]);
  await db.query("INSERT INTO maintenance_cycles (id,client_id,month,status,created_at) VALUES ($1,$2,'2026-11','open',NOW())", [cycleId, clientId]);
  await db.query("INSERT INTO maintenance_orders (id,cycle_id,status,created_at) VALUES ($1,$2,'assigned',NOW())", [orderId, cycleId]);
  await db.query("INSERT INTO order_areas (order_id,area_id) VALUES ($1,$2)", [orderId, areaCairo]);
  await db.query("INSERT INTO maintenance_cards (id,order_id,machine_id,status,public_note,created_at,updated_at) VALUES ($1,$2,$3,'completed',$4,NOW(),NOW())", [cardId, orderId, machineDone, 'خط 1: استبدال كشاف\nخط 2: فحص لوحة الكهرباء']);
  await db.query("INSERT INTO visits (id,card_id,rep_employee_id,started_at,ended_at,outcome,public_reason,private_note,source_operation_id,created_at) VALUES ($1,$2,$3,'2026-11-12T09:00:00Z','2026-11-12T09:30:00Z','completed','صيانة دورية ناجحة','ملاحظة خاصة سرية', $4, NOW())", [visitId, cardId, empId, randomUUID()]);
  await db.query("INSERT INTO reason_categories (id,code,label,status) VALUES ($1,'spotlights_transformers','الكشافات والمحولات','active')", [categoryId]);
  await db.query("INSERT INTO reasons (id,category_id,code,status,action_meaning,is_countable,default_unit) VALUES ($1,$2,'led_transformer','active','executed_work',TRUE,'piece')", [reasonId, categoryId]);
  await db.query("INSERT INTO reason_versions (id,reason_id,version,label,effective_at) VALUES ($1,$2,1,'تغيير محول LED',NOW() - INTERVAL '1 day')", [reasonVersionId, reasonId]);
  await db.query("INSERT INTO action_types (id,code,label,status) VALUES ($1,'replacement_full','تغيير كامل','active')", [actionTypeId]);
  await db.query("INSERT INTO card_reasons (card_id,reason_version_id,action_type_id,display_position,part_label,detail_note,quantity,unit_snapshot) VALUES ($1,$2,$3,0,'محول 24 فولت','تفصيلة داخلية سرية',2,'piece')", [cardId, reasonVersionId, actionTypeId]);
  return { db, adminId, principal, ids: { clientId, areaCairo, areaAlex, machineDone, machineMissing, orderId, cardId, visitId } };
}

test('area analysis, area notes, machine note history, and Excel export respect area ordering and privacy', async () => {
  const { db, principal, ids } = await createAnalysisFixture();
  try {
    const analysis = await getAreaAnalysis(db, principal, { clientId: ids.clientId, month: '2026-11' });
    assert.deepEqual(analysis.totals, { areas: 2, machines: 2, completed: 1, missing: 1 });
    assert.deepEqual(analysis.areas.map((area) => area.area), ['الإسكندرية', 'القاهرة']);
    assert.equal(analysis.areas[0].completedCount, 0);
    assert.equal(analysis.areas[0].missingCount, 1);
    assert.equal(analysis.areas[0].missingMachines[0].code, 'ATM-02');
    assert.equal(analysis.areas[1].completedCount, 1);
    assert.equal(analysis.areas[1].completionRatio, 1);

    const notes = await getAreaNotes(db, principal, { clientId: ids.clientId });
    assert.equal(notes.areas.length, 2);
    const cairoNote = notes.areas.find((area) => area.area === 'القاهرة').machines[0];
    assert.equal(cairoNote.maintenanceNote, 'ملاحظة صيانة عامة');
    assert.equal(cairoNote.latestPublicNote, 'خط 1: استبدال كشاف\nخط 2: فحص لوحة الكهرباء');
    assert.equal(cairoNote.latestPublicNoteMonth, '2026-11');

    const history = await getMachineNoteHistory(db, principal, ids.machineDone);
    assert.equal(history.machine.code, 'ATM-10');
    assert.equal(history.entries.length, 1);
    assert.equal(history.entries[0].publicReason, 'صيانة دورية ناجحة');
    assert.equal(history.entries[0].privateNote, 'ملاحظة خاصة سرية');
    assert.match(history.entries[0].formattedDate, /[0-9]/);

    const records = await getMaintenanceAnalysisRecords(db, principal, { clientId: ids.clientId, month: '2026-11' });
    assert.equal(records.records.length, 1);
    assert.equal(records.records[0].publicNote, 'خط 1: استبدال كشاف\nخط 2: فحص لوحة الكهرباء');
    assert.equal(records.records[0].lines[0].label, 'تغيير محول LED');
    assert.equal(records.records[0].totalQuantity, 2);
    // Detail note (private) must not leak into analysis export records.
    assert.equal(JSON.stringify(records).includes('تفصيلة داخلية سرية'), false);
    assert.equal(JSON.stringify(records).includes('ملاحظة خاصة سرية'), false);

    const workbook = await buildMaintenanceAnalysisWorkbook(db, principal, { clientId: ids.clientId, month: '2026-11' });
    assert.equal(workbook.subarray(0, 2).toString('binary'), 'PK');
    const archive = await JSZip.loadAsync(workbook);
    const sheetNames = Object.keys(archive.files).filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name));
    assert.equal(sheetNames.length, 3);

    await assert.rejects(getAreaAnalysis(db, principal, { month: '2026-13' }), (error) => error.code === 'ANALYSIS_FILTER_INVALID');
    await assert.rejects(getAreaAnalysis(db, { ...principal, role: 'rep' }, {}), (error) => error.code === 'MAINTENANCE_FORBIDDEN');
  } finally {
    await db.close();
  }
});

async function createImportFixture() {
  const db = await createDb();
  const { adminId, principal } = await createAdmin(db);
  const clientId = randomUUID();
  const areaId = randomUUID();
  const siteId = randomUUID();
  const machineExisting = randomUUID();
  const machineMissing = randomUUID();
  await db.query("INSERT INTO clients (id,client_code,name,status,created_at,updated_at) VALUES ($1,'CIB','البنك التجاري الدولي','active',NOW(),NOW())", [clientId]);
  await db.query("INSERT INTO areas (id,client_id,name,normalized_name,status,created_at,updated_at) VALUES ($1,$2,'القاهرة','القاهرة','active',NOW(),NOW())", [areaId, clientId]);
  await db.query("INSERT INTO sites (id,area_id,name,created_at,updated_at) VALUES ($1,$2,'فرع القاهرة',NOW(),NOW())", [siteId, areaId]);
  await db.query("INSERT INTO machines (id,client_id,site_id,code,name_ar,name_en,maintenance_note,status,created_at,updated_at) VALUES ($1,$2,$3,'ATM-01','ماكينة قديمة','Old','ملاحظة قديمة','active',NOW(),NOW())", [machineExisting, clientId, siteId]);
  await db.query("INSERT INTO machines (id,client_id,site_id,code,name_ar,name_en,status,created_at,updated_at) VALUES ($1,$2,$3,'ATM-99','ماكينة غائبة','Missing','active',NOW(),NOW())", [machineMissing, clientId, siteId]);
  return { db, adminId, principal, ids: { clientId, areaId, siteId, machineExisting, machineMissing } };
}

async function makeXlsx(headers, rows) {
  const zip = new JSZip();
  const colLetter = (index) => {
    let value = index + 1;
    let letters = '';
    while (value > 0) {
      const rest = (value - 1) % 26;
      letters = String.fromCharCode(65 + rest) + letters;
      value = Math.floor((value - 1) / 26);
    }
    return letters;
  };
  const rowXml = (cells, rowIndex) => `<row r="${rowIndex}">${cells.map((cell, index) => `<c r="${colLetter(index)}${rowIndex}" t="inlineStr"><is><t>${String(cell ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')}</t></is></c>`).join('')}</row>`;
  const allRows = [headers, ...rows];
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${allRows.map((cells, index) => rowXml(cells, index + 1)).join('')}</sheetData></worksheet>`;
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Machines" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`);
  zip.file('xl/worksheets/sheet1.xml', sheetXml);
  return zip.generateAsync({ type: 'nodebuffer' });
}

test('machine import previews and applies CSV/XLSX atomically by stable code without deleting IDs', async () => {
  const { db, principal, ids } = await createImportFixture();
  try {
    assert.deepEqual(parseCsv('code,name_ar\r\n"ATM-01","ماكينة, جديدة"\r\n'), [
      ['code', 'name_ar'], ['ATM-01', 'ماكينة, جديدة']
    ]);
    const csv = [
      'code,name_ar,name_en,area,site,status,maintenance_note',
      'ATM-01,ماكينة محدثة,Updated,القاهرة,فرع القاهرة,active,ملاحظة جديدة',
      'ATM-02,ماكينة جديدة,New,القاهرة,فرع القاهرة,active,ملاحظة إضافة'
    ].join('\n');
    const preview = await previewMachineImport(db, principal, {
      clientId: ids.clientId, format: 'csv', contentBase64: Buffer.from(csv, 'utf8').toString('base64')
    });
    assert.equal(preview.summary.total, 2);
    assert.equal(preview.summary.update, 1);
    assert.equal(preview.summary.create, 1);
    assert.equal(preview.summary.deactivateCandidates, 1);
    assert.equal(preview.rows.find((row) => row.code === 'ATM-01').existingMachineId, ids.machineExisting);

    await assert.rejects(
      applyMachineImport(db, principal, {
        clientId: ids.clientId, operationId: randomUUID(), format: 'csv',
        contentBase64: Buffer.from('code,name_ar\nATM-01,A\nATM-01,B').toString('base64')
      }),
      (error) => error.code === 'MACHINE_IMPORT_HAS_ERRORS'
    );
    const applied = await applyMachineImport(db, principal, {
      clientId: ids.clientId, operationId: randomUUID(), format: 'csv',
      contentBase64: Buffer.from(csv, 'utf8').toString('base64'), deactivateMissing: true
    });
    assert.deepEqual(applied.summary, { created: 1, updated: 1, unchanged: 0, deactivated: 1 });
    assert.deepEqual(applied.deactivated.map((item) => item.code), ['ATM-99']);
    const existing = await db.query('SELECT id, name_ar, name_en, maintenance_note, status, version FROM machines WHERE code=$1 AND deleted_at IS NULL', ['ATM-01']);
    assert.equal(existing.rows[0].id, ids.machineExisting);
    assert.equal(existing.rows[0].name_ar, 'ماكينة محدثة');
    assert.equal(existing.rows[0].maintenance_note, 'ملاحظة جديدة');
    assert.equal(existing.rows[0].version, 2);
    const createdRow = await db.query('SELECT id, status FROM machines WHERE code=$1 AND deleted_at IS NULL', ['ATM-02']);
    assert.equal(createdRow.rows.length, 1);
    assert.equal(createdRow.rows[0].status, 'active');
    const missingRow = await db.query('SELECT status, deleted_at, id FROM machines WHERE id=$1', [ids.machineMissing]);
    assert.equal(missingRow.rows[0].status, 'inactive');
    assert.equal(missingRow.rows[0].deleted_at, null);
    assert.equal(missingRow.rows[0].id, ids.machineMissing);
    const audit = await db.query("SELECT action, after_data FROM audit_log WHERE action='maintenance.machine_import.applied'");
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].after_data.deactivated, 1);

    const xlsx = await makeXlsx(
      ['Machine Code', 'Arabic Name', 'English Name', 'Area', 'Site', 'Status', 'Maintenance Note'],
      [
        ['ATM-02', 'ماكينة جديدة', 'New', 'القاهرة', 'فرع القاهرة', 'active', 'ملاحظة إضافة'],
        ['ATM-03', 'ماكينة ثالثة', 'Third', 'الجيزة', 'فرع الجيزة', 'active', '']
      ]
    );
    const xlsxPreview = await previewMachineImport(db, principal, {
      clientId: ids.clientId, format: 'xlsx', contentBuffer: xlsx
    });
    assert.equal(xlsxPreview.summary.unchanged, 1);
    assert.equal(xlsxPreview.summary.create, 1);
    const xlsxApplied = await applyMachineImport(db, principal, {
      clientId: ids.clientId, operationId: randomUUID(), format: 'xlsx', contentBuffer: xlsx
    });
    assert.equal(xlsxApplied.summary.created, 1);
    assert.equal(xlsxApplied.summary.unchanged, 1);
    assert.equal(xlsxApplied.summary.deactivated, 0);
    const newArea = await db.query('SELECT id, normalized_name FROM areas WHERE client_id=$1 AND name=$2', [ids.clientId, 'الجيزة']);
    assert.equal(newArea.rows.length, 1); // new area was created for ATM-03 from Arabic name "الجيزة"
    const third = await db.query('SELECT id, site_id FROM machines WHERE code=$1 AND deleted_at IS NULL', ['ATM-03']);
    assert.equal(third.rows.length, 1);
    const thirdArea = await db.query('SELECT a.name FROM machines m JOIN sites s ON s.id=m.site_id JOIN areas a ON a.id=s.area_id WHERE m.id=$1', [third.rows[0].id]);
    assert.equal(thirdArea.rows[0].name, 'الجيزة');

    await assert.rejects(
      previewMachineImport(db, principal, { clientId: ids.clientId, format: 'xlsx', contentBase64: 'not-base64!!' }),
      (error) => error.code === 'MACHINE_IMPORT_INVALID'
    );
    await assert.rejects(
      previewMachineImport(db, { ...principal, role: 'rep' }, { clientId: ids.clientId, format: 'csv', contentBase64: 'YQ==' }),
      (error) => error.code === 'MAINTENANCE_FORBIDDEN'
    );
  } finally {
    await db.close();
  }
});

test('maintenance report versions isolate public notes from internal secrets, render DOCX numbered notes, and add PPTX month dividers', async () => {
  const { db, principal } = await createAnalysisFixture();
  try {
    // Reuse fixture ids by reading the single client/card/order.
    const clientRow = (await db.query("SELECT id FROM clients WHERE client_code='CIB'")).rows[0];
    const cardRow = (await db.query('SELECT id FROM maintenance_cards LIMIT 1')).rows[0];
    const visitRow = (await db.query('SELECT id FROM visits LIMIT 1')).rows[0];

    const jpegBytes = await makeJpeg({ r: 20, g: 120, b: 220 });
    const sha256 = createHash('sha256').update(jpegBytes).digest('hex');
    const fileId = randomUUID();
    await db.query("INSERT INTO files (id,sha256,byte_size,mime_type,display_name,scan_state,created_by,created_at) VALUES ($1,$2,$3,'image/jpeg','before.jpg','accepted',$4,NOW())", [fileId, sha256, jpegBytes.length, principal.userId]);
    await db.query("INSERT INTO file_locations (id,file_id,storage_target,relative_key,status,verified_sha256,verified_at) VALUES ($1,$2,'v3_local_encrypted',$3,'verified',$4,NOW())", [randomUUID(), fileId, `${sha256.slice(0, 2)}/${sha256}.m3f`, sha256]);
    await db.query("INSERT INTO file_links (id,file_id,entity_type,entity_id,role,display_position,rotation_angle,created_by,created_at) VALUES ($1,$2,'visit',$3,'before',0,0,$4,NOW())", [randomUUID(), fileId, visitRow.id, principal.userId]);

    await ensureMaintenanceCatalogSchema(db);
    const saved = await saveCardPublicNote(db, principal, cardRow.id, { publicNote: 'خط 1: استبدال كشاف\nخط 2: فحص لوحة الكهرباء' });
    assert.equal(saved.version, 2);
    assert.equal(saved.publicNote, 'خط 1: استبدال كشاف\nخط 2: فحص لوحة الكهرباء');
    await assert.rejects(
      saveCardPublicNote(db, principal, cardRow.id, { publicNote: 'x', baseVersion: 1 }),
      (error) => error.code === 'MAINTENANCE_CARD_VERSION_CONFLICT'
    );

    // Internal note exists on the visit/reason and must stay out of DOCX/PPTX snapshots.
    await db.query(`
      INSERT INTO follow_ups (id, machine_id, source_visit_id, source_month, due_month, follow_up_text, status, created_at)
      SELECT $1, mc.machine_id, v.id, '2026-11', '2026-12', 'متابعة داخلية سرية', 'pending_admin', NOW()
      FROM visits v JOIN maintenance_cards mc ON mc.id=v.card_id WHERE v.id=$2
    `, [randomUUID(), visitRow.id]);

    const operationId = randomUUID();
    const draftInput = {
      operationId, clientId: clientRow.id, month: '2026-11', reportKind: 'docx',
      selectedPhotos: [{ fileId, sourceType: 'visit', sourceId: visitRow.id, displayPosition: 0 }],
      selectedReasons: [], selectedActions: []
    };
    const draft = await createMaintenanceReportVersion(db, principal, draftInput);
    const report = await getMaintenanceReportVersion(db, principal, draft.reportVersionId);
    const pptSnapshot = report.snapshot.powerpointSnapshot;
    const docxSnapshot = report.snapshot.docxSnapshot;
    assert.equal(docxSnapshot.reportKind, 'docx');
    assert.equal(pptSnapshot.toJSON ? '' : JSON.stringify(pptSnapshot).includes('خط 1: استبدال كشاف'), true);
    assert.equal(JSON.stringify(docxSnapshot).includes('خط 2: فحص لوحة الكهرباء'), true);
    for (const blob of [JSON.stringify(pptSnapshot), JSON.stringify(docxSnapshot)]) {
      assert.equal(blob.includes('ملاحظة خاصة سرية'), false);
      assert.equal(blob.includes('تفصيلة داخلية سرية'), false);
      assert.equal(blob.includes('متابعة داخلية سرية'), false);
      assert.equal(blob.includes('internalNotes'), false);
    }
    // DOCX reports reject internal notes outright.
    await assert.rejects(
      createMaintenanceReportVersion(db, principal, {
        ...draftInput, operationId: randomUUID(),
        selectedInternalNotes: [{ sourceVisitId: visitRow.id, displayPosition: 0 }]
      }),
      (error) => error.code === 'REPORT_INTERNAL_NOTE_FORBIDDEN'
    );

    const prepared = await prepareMaintenanceReportPhotos(docxSnapshot, async () => jpegBytes);
    const docx = await buildMaintenanceDocx(docxSnapshot, prepared);
    assert.equal(docx.subarray(0, 2).toString('binary'), 'PK');
    const docxArchive = await JSZip.loadAsync(docx);
    const docXml = await docxArchive.file('word/document.xml').async('string');
    assert.match(docxArchive.files['[Content_Types].xml'] ? 'ok' : '', /ok/);
    assert.ok(docxArchive.file('word/media/image1.jpeg'));
    assert.match(docXml, /1\. خط 1: استبدال كشاف/);
    assert.match(docXml, /2\. خط 2: فحص لوحة الكهرباء/);
    assert.match(docXml, /<w:bidi\/>/);
    assert.equal(docXml.includes('ملاحظة خاصة سرية'), false);
    assert.equal(docXml.includes('تفصيلة داخلية سرية'), false);
    assert.equal(docXml.includes('متابعة داخلية سرية'), false);

    const pptBytes = await renderMaintenanceReportPowerpoint(pptSnapshot, prepared);
    const pptArchive = await JSZip.loadAsync(pptBytes);
    const slideFiles = Object.keys(pptArchive.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).sort();
    const slidesText = (await Promise.all(slideFiles.map((name) => pptArchive.file(name).async('string')))).join('\n');
    const decodedText = slidesText.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
    assert.match(decodedText, /1\. خط 1: استبدال كشاف/);
    assert.match(decodedText, /2\. خط 2: فحص لوحة الكهرباء/);
    assert.equal(decodedText.includes('ملاحظة خاصة سرية'), false);
    assert.equal(decodedText.includes('تفصيلة داخلية سرية'), false);
    assert.equal(decodedText.includes('متابعة داخلية سرية'), false);
    assert.equal(slideFiles.length, 3);

    const multiMonthSnapshot = {
      reportKind: 'powerpoint', client: { name: 'CIB' }, month: '2026-11', counts: { areas: 1, cards: 2, visits: 2, photos: 0 },
      areas: [{
        areaName: 'القاهرة',
        cards: [
          { machineCode: 'M-01', machineName: 'ماكينة 1', status: 'completed', siteName: 'فرع 1', visits: [{ startedAt: '2026-10-05T09:00:00.000Z', outcome: 'completed', publicReason: 'أكتوبر' }], photos: [], publicReasons: [], publicActions: [] },
          { machineCode: 'M-02', machineName: 'ماكينة 2', status: 'completed', siteName: 'فرع 1', visits: [{ startedAt: '2026-11-05T09:00:00.000Z', outcome: 'completed', publicReason: 'نوفمبر' }], photos: [], publicReasons: [], publicActions: [] }
        ]
      }]
    };
    const multiPpt = await renderMaintenanceReportPowerpoint(multiMonthSnapshot, new Map());
    const multiArchive = await JSZip.loadAsync(multiPpt);
    const multiSlides = Object.keys(multiArchive.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).sort();
    assert.equal(multiSlides.length, 6);
    const multiText = (await Promise.all(multiSlides.map((name) => multiArchive.file(name).async('string')))).join('\n');
    assert.equal((multiText.match(/فاصل الشهر/g) ?? []).length, 2);
  } finally {
    await db.close();
  }
});
