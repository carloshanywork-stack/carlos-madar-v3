import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import sharp from 'sharp';
import { createApiServer } from '../apps/api/server.mjs';
import { createV3ApiIntegrations } from '../apps/api/integrations.mjs';
import { seedSystemAuthorization } from '../src/auth/authorization-seed.mjs';
import { createPostgresTransactionAdapter } from '../src/db/postgres-transaction-adapter.mjs';
import { createEncryptedLocalFileStore } from '../src/files/encrypted-local-file-store.mjs';
import { indexEncryptedLocalFile } from '../src/files/file-metadata-service.mjs';
import { createWindowsDefenderAmsiScanner } from '../src/files/windows-defender-amsi-scanner.mjs';
import { resolveV3Path } from '../src/safety/boundaries.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repositoryRoot = resolve(root, '..');
const evidenceRoot = resolve(repositoryRoot, '.madar-development', 'evidence');
const dateTag = new Date().toISOString().slice(0, 10);
const runTag = randomUUID().replaceAll('-', '').slice(0, 8);
const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql',
  'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql',
  'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];
const localConnection = Object.freeze({
  host: '127.0.0.1',
  port: 55432,
  user: 'madar_v3_test',
  ssl: false,
  connectionTimeoutMillis: 2_000,
  application_name: 'madar-v3-web-ui-rehearsal'
});
const localEnv = Object.freeze({
  MADAR_V3_MODE: 'local-test',
  MADAR_V3_HOST: '127.0.0.1',
  MADAR_V3_API_PORT: '4174',
  MADAR_V3_WEB_PORT: '4173',
  MADAR_V3_DATA_ROOT: './.local-data'
});
const databaseName = `madar_v3_ui_${process.pid}_${randomUUID().replaceAll('-', '').slice(0, 8)}`;
const adminPool = new Pool({ ...localConnection, database: 'postgres', max: 1 });
let databaseCreated = false;
let testPool;
let server;
let browser;
let fileStore;
let reviewFileRoot;

function listen(serverInstance, port, host) {
  return new Promise((resolveListen, rejectListen) => {
    serverInstance.once('error', rejectListen);
    serverInstance.listen(port, host, resolveListen);
  });
}

async function capture(page, name) {
  const screenshot = `${dateTag}-web-ui-${runTag}-${name}.png`;
  await page.screenshot({ path: join(evidenceRoot, screenshot), fullPage: true });
  const metrics = await page.evaluate(() => ({
    title: document.title,
    direction: document.documentElement.dir,
    language: document.documentElement.lang,
    viewportWidth: window.innerWidth,
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    bodyHeight: document.body.scrollHeight,
    pageHeading: document.querySelector('#page-title, .table-title, .login-card h2, .hero-copy h1')?.textContent?.trim() ?? null,
    geometry: ['#sidebar', '.workspace', '.workspace-main', '.content', '.admin-tabs', '.table-scroll'].map((selector) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return { selector, left: rect.left, right: rect.right, width: rect.width, position: getComputedStyle(element).position, transform: getComputedStyle(element).transform };
    }).filter(Boolean),
    overflowers: [...document.querySelectorAll('body *')]
      .filter((element) => element.scrollWidth > element.clientWidth + 1)
      .slice(0, 12)
      .map((element) => ({ tag: element.tagName, id: element.id, className: typeof element.className === 'string' ? element.className : '', clientWidth: element.clientWidth, scrollWidth: element.scrollWidth }))
  }));
  assert.equal(metrics.direction, 'rtl', `${name} must keep the Arabic RTL direction`);
  assert.ok(metrics.scrollWidth <= metrics.clientWidth, `${name} must not overflow horizontally: ${JSON.stringify(metrics)}`);
  return Object.freeze({ screenshot, ...metrics });
}

function collectBrowserErrors(page, errors) {
  page.on('console', (message) => { if (message.type() === 'error') errors.console.push(message.text()); });
  page.on('pageerror', (error) => errors.page.push(error.message));
  page.on('response', (item) => {
    if (item.status() >= 400 && !item.url().endsWith('/favicon.ico')) {
      errors.responses.push({ status: item.status(), url: item.url() });
    }
  });
  page.on('requestfailed', (request) => errors.requests.push({ url: request.url(), error: request.failure()?.errorText }));
}

async function clickNavigation(page, label) {
  const button = page.locator('#directory-nav .nav-button').filter({ hasText: label }).first();
  await button.waitFor({ state: 'visible', timeout: 10_000 });
  await button.click();
}

async function main() {
  await mkdir(evidenceRoot, { recursive: true });
  const endpoint = await adminPool.query(`
    SELECT inet_server_addr()::text AS address, inet_server_port()::int AS port
  `);
  assert.match(endpoint.rows[0]?.address ?? '', /^127\.0\.0\.1(?:\/32)?$/);
  assert.equal(endpoint.rows[0]?.port, 55432);
  await adminPool.query(`CREATE DATABASE "${databaseName}"`);
  databaseCreated = true;

  testPool = new Pool({ ...localConnection, database: databaseName, max: 5 });
  const schemaClient = await testPool.connect();
  try {
    await schemaClient.query('BEGIN');
    for (const file of schemaFiles) {
      await schemaClient.query(await readFile(resolve(root, 'db/design', file), 'utf8'));
    }
    await schemaClient.query('COMMIT');
  } catch (error) {
    await schemaClient.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    schemaClient.release();
  }

  const database = createPostgresTransactionAdapter(testPool);
  await seedSystemAuthorization(database);
  reviewFileRoot = `.local-data/ui-content-review-${process.pid}-${randomUUID()}`;
  const reviewFileKey = randomBytes(32);
  try {
    fileStore = createEncryptedLocalFileStore({ key: reviewFileKey, rootRelative: reviewFileRoot });
  } finally {
    reviewFileKey.fill(0);
  }
  server = createApiServer(localEnv, createV3ApiIntegrations(database, {
    fileStore,
    contentScanner: createWindowsDefenderAmsiScanner()
  }));
  await listen(server, 4174, '127.0.0.1');
  const response = await fetch('http://127.0.0.1:4174/');
  assert.equal(response.status, 200);

  process.env.PLAYWRIGHT_BROWSERS_PATH = resolve(root, '.tools', 'playwright-browsers');
  const { chromium } = await import('playwright');
  browser = await chromium.launch({ headless: true });
  const desktopContext = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1, locale: 'ar-EG' });
  const page = await desktopContext.newPage();
  const errors = { console: [], page: [], responses: [], requests: [] };
  collectBrowserErrors(page, errors);

  await page.goto('http://127.0.0.1:4174/', { waitUntil: 'networkidle', timeout: 20_000 });
  await page.locator('#first-admin-form').waitFor({ state: 'visible' });
  const screenshots = [];
  let contentReviewEvidence = null;
  let cycleManagementEvidence = null;
  let reportGenerationEvidence = null;
  screenshots.push({ view: 'first-admin-setup', ...(await capture(page, 'setup-desktop')) });

  const login = 'synthetic-owner';
  const password = `${randomBytes(24).toString('base64url')}A!9`;
  await page.locator('#first-login').fill(login);
  await page.locator('#first-password').fill(password);
  await page.locator('#password-confirmation').fill(password);
  await page.getByRole('button', { name: 'إنشاء حساب الأدمن' }).click();
  await page.locator('#login-form').waitFor({ state: 'visible' });
  assert.match(await page.locator('#login-error').textContent(), /تم إعداد أول أدمن/);
  screenshots.push({ view: 'first-admin-created-login', ...(await capture(page, 'created-login-desktop')) });

  await page.locator('#login').fill(login);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: /دخول إلى مدار/ }).click();
  await page.locator('.workspace').waitFor({ state: 'visible', timeout: 20_000 });
  await page.locator('#results .empty-state').waitFor({ state: 'visible' });
  screenshots.push({ view: 'maintenance-directory', ...(await capture(page, 'directory-desktop')) });

  const cairoServiceDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  const gpsOwner = await testPool.query('SELECT id FROM users WHERE login_key=$1', [login]);
  assert.equal(gpsOwner.rows.length, 1, 'the isolated admin should exist before seeding the synthetic GPS session');
  const gpsDeviceId = randomUUID();
  await testPool.query(`INSERT INTO devices (id, owner_user_id, app_code, platform, installation_id, status, created_at)
    VALUES ($1,$2,'windows','win32','synthetic-gps-rehearsal-device','approved',NOW())`, [gpsDeviceId, gpsOwner.rows[0].id]);
  const gpsEmployeeId = randomUUID();
  await testPool.query(`INSERT INTO employees (id, employee_code, full_name, start_date, status, created_at, updated_at)
    VALUES ($1,'SYN-GPS-001','مندوب بروفة صناعية','2026-01-01','active',NOW(),NOW())`, [gpsEmployeeId]);
  const gpsSessionId = randomUUID();
  await testPool.query(`INSERT INTO duty_sessions (id, employee_id, device_id, started_at, ended_at, status, start_event_id, end_event_id)
    VALUES ($1,$2,$3,($4::date + TIME '10:00') AT TIME ZONE 'Africa/Cairo',($4::date + TIME '12:00') AT TIME ZONE 'Africa/Cairo','closed',$5,$6)`,
  [gpsSessionId, gpsEmployeeId, gpsDeviceId, cairoServiceDate, randomUUID(), randomUUID()]);
  const gpsSeedPoints = [
    [0, 30.00000, 31.00000], [4, 30.00002, 31.00001], [8, 29.99999, 31.00000],
    [12, 30.00001, 30.99999], [16, 30.00000, 31.00002], [20, 30.00001, 31.00000],
    [30, 30.00030, 31.00000], [34, 30.00031, 31.00001], [38, 30.00029, 31.00000],
    [480, 30.00060, 31.00000], [490, 30.00090, 31.00000]
  ];
  for (const [secondsOffset, latitude, longitude] of gpsSeedPoints) {
    await testPool.query(`INSERT INTO gps_points (id, duty_session_id, device_id, event_id, observed_at, latitude, longitude, accuracy_meters, source, created_at)
      VALUES ($1,$2,$3,$4,(($5::date + TIME '10:00') AT TIME ZONE 'Africa/Cairo') + ($6::text || ' seconds')::interval,$7,$8,8,'gps',NOW())`,
    [randomUUID(), gpsSessionId, gpsDeviceId, randomUUID(), cairoServiceDate, String(secondsOffset), latitude, longitude]);
  }
  let gpsTrackEvidence = null;
  let releaseManagementEvidence = null;

  await page.keyboard.press('Control+k');
  assert.equal(await page.locator('#directory-search').evaluate((element) => document.activeElement === element), true,
    'Ctrl+K should focus the directory search');
  await page.locator('#theme-toggle').click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  screenshots.push({ view: 'dark-theme', ...(await capture(page, 'directory-dark-desktop')) });
  await page.locator('#theme-toggle').click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');

  const sections = [
    ['لوحة القيادة', 'لوحة القيادة', 'overview'],
    ['عروض الأسعار', 'عروض الأسعار', 'quotations'],
    ['المبيعات والفواتير', 'المبيعات والفواتير', 'invoices'],
    ['الرواتب والسُلف', 'مسير الرواتب', 'payroll'],
    ['الخزنة والمالية', 'الخزنة والمالية', 'treasury'],
    ['أوامر الورشة', 'أوامر الورشة', 'workshop'],
    ['صحة النظام', 'مركز صحة النظام', 'health-center'],
    ['تقارير الصيانة', 'تقارير الصيانة الشهرية', 'maintenance-reports'],
    ['GPS والمسارات', 'GPS والمسارات', 'gps-routes'],
    ['المخزون والعُهد', 'المخزون والعُهد', 'inventory'],
    ['الحسابات والأجهزة', 'حسابات V3', 'admin-users']
  ];
  for (const [label, heading, view] of sections) {
    await clickNavigation(page, label);
    if (view === 'admin-users') {
      await page.locator('.table-title').getByText(heading, { exact: true }).waitFor({ state: 'visible', timeout: 10_000 });
    } else {
      await page.getByRole('heading', { name: new RegExp(heading) }).first().waitFor({ state: 'visible', timeout: 10_000 });
    }
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(350);
    if (view === 'maintenance-reports') {
      const month = page.locator('#report-month');
      assert.equal(await month.getAttribute('type'), 'text');
      assert.match(await month.getAttribute('placeholder'), /مثال/);
      await month.fill('٢٠٢٦-١٢');
      assert.equal(await month.inputValue(), '2026-12', 'Arabic-Indic month digits should normalize to the fixed numeric month format');
      await month.dispatchEvent('change');
    }
    if (view === 'gps-routes') {
      const serviceDate = page.locator('#gps-date');
      assert.equal(await serviceDate.getAttribute('type'), 'text');
      assert.match(await serviceDate.getAttribute('placeholder'), /مثال/);
      await serviceDate.fill('٢٠٢٦-١٢-١٤');
      assert.equal(await serviceDate.inputValue(), '2026-12-14', 'Arabic-Indic date digits should normalize to ISO order');
      const sessionRow = page.locator('#gps-results .gps-session').first();
      await sessionRow.waitFor({ state: 'visible' });
      assert.match(await sessionRow.innerText(), /11 نقطة/, 'the session must still report all raw GPS points');
      const trackPaths = await page.locator('.gps-track-line').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('d') ?? ''));
      assert.equal(trackPaths.length, 2, 'the signal gap must split the displayed GPS track into two segments');
      const displayedVertices = trackPaths.reduce((total, path) => total + (path.match(/[ML]/g)?.length ?? 0), 0);
      assert.equal(displayedVertices, 4, 'stationary jitter below 12m must collapse for display only');
      assert.equal(await page.locator('.gps-track-start').count(), 1);
      assert.equal(await page.locator('.gps-track-end').count(), 1);
      gpsTrackEvidence = {
        serviceDate: cairoServiceDate,
        rawPointsReported: gpsSeedPoints.length,
        displayedSegments: trackPaths.length,
        displayedVertices,
        renderedTrackPaths: trackPaths
      };
    }
    screenshots.push({ view, ...(await capture(page, `${view}-desktop`)) });
    if (view === 'health-center') {
      const owner = await testPool.query('SELECT id FROM users WHERE login_key=$1', [login]);
      assert.equal(owner.rows.length, 1, 'the isolated admin should exist before adding synthetic file metadata');
      const demoCycleIds = {
        client: randomUUID(), area: randomUUID(), site: randomUUID(), machine: randomUUID(),
        repDepartment: randomUUID(), repEmployee: randomUUID(), repUser: randomUUID()
      };
      await testPool.query(`
        INSERT INTO clients (id,client_code,name,status,created_at,updated_at)
        VALUES ($1,'CIB','CIB Synthetic UI Demo','active',NOW(),NOW())
      `, [demoCycleIds.client]);
      await testPool.query(`
        INSERT INTO areas (id,client_id,name,normalized_name,status,created_at,updated_at)
        VALUES ($1,$2,'منطقة CIB التجريبية','منطقة-cib-التجريبية','active',NOW(),NOW())
      `, [demoCycleIds.area, demoCycleIds.client]);
      await testPool.query(`
        INSERT INTO sites (id,area_id,name,created_at,updated_at) VALUES ($1,$2,'موقع CIB التجريبي',NOW(),NOW())
      `, [demoCycleIds.site, demoCycleIds.area]);
      await testPool.query(`
        INSERT INTO machines (id,client_id,site_id,code,name_ar,status,created_at,updated_at)
        VALUES ($1,$2,$3,'CIB-DEMO-001','ماكينة CIB تجريبية','active',NOW(),NOW())
      `, [demoCycleIds.machine, demoCycleIds.client, demoCycleIds.site]);
      const adminDepartment = await testPool.query('SELECT department_id FROM employees WHERE id=(SELECT employee_id FROM users WHERE id=$1)', [owner.rows[0].id]);
      demoCycleIds.repDepartment = adminDepartment.rows[0]?.department_id ?? null;
      if (!demoCycleIds.repDepartment) {
        await testPool.query(`
          INSERT INTO departments (id,code,name,created_at,updated_at)
          VALUES ($1,$2,'قسم مندوبين تجريبي',NOW(),NOW())
        `, [demoCycleIds.repDepartment = randomUUID(), `UI-REP-${demoCycleIds.repDepartment?.slice(0, 6) ?? 'TEST'}`]);
      }
      await testPool.query(`
        INSERT INTO employees (id,department_id,employee_code,full_name,start_date,status,created_at,updated_at)
        VALUES ($1,$2,$3,'مندوب واجهة تجريبي',CURRENT_DATE,'active',NOW(),NOW())
      `, [demoCycleIds.repEmployee, demoCycleIds.repDepartment, `UI-REP-${demoCycleIds.repEmployee.slice(0, 8)}`]);
      await testPool.query(`
        INSERT INTO users (id,employee_id,login,login_key,password_hash,status,created_at,updated_at)
        VALUES ($1,$2,$3,$3,'synthetic-only','active',NOW(),NOW())
      `, [demoCycleIds.repUser, demoCycleIds.repEmployee, `ui.rep.${demoCycleIds.repUser.slice(0, 8)}`]);
      const repRole = await testPool.query("SELECT id FROM roles WHERE code='rep'");
      await testPool.query(`
        INSERT INTO user_roles (user_id,role_id,app_code,valid_from,granted_by)
        VALUES ($1,$2,'rep-android',NOW() - INTERVAL '1 minute',$3)
      `, [demoCycleIds.repUser, repRole.rows[0].id, owner.rows[0].id]);
      await testPool.query(`
        INSERT INTO app_access (user_id,app_code,enabled,changed_by,changed_at)
        VALUES ($1,'rep-android',TRUE,$2,NOW())
      `, [demoCycleIds.repUser, owner.rows[0].id]);
      await page.getByRole('button', { name: 'دورات الصيانة' }).click();
      await page.getByRole('heading', { name: 'دورات الصيانة الشهرية' }).waitFor({ state: 'visible' });
      const demoMonth = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }).slice(0, 7);
      const createCycleResponse = page.waitForResponse((response) => response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/v3/admin/maintenance/cycles');
      await page.locator('#cycle-month').fill(demoMonth);
      await page.getByRole('button', { name: 'إنشاء الدورة' }).click();
      const createdCycleResponse = await createCycleResponse;
      assert.equal(createdCycleResponse.status(), 201);
      const createdCycle = await createdCycleResponse.json();
      const publishButton = page.locator(`[data-cycle-publish="${createdCycle.cycleId}"]`);
      await publishButton.waitFor({ state: 'visible' });
      const publishResponse = page.waitForResponse((response) => response.request().method() === 'POST'
        && new URL(response.url()).pathname === `/api/v3/admin/maintenance/cycles/${createdCycle.cycleId}/areas`);
      await publishButton.click();
      const publishedCycle = await publishResponse;
      assert.equal(publishedCycle.status(), 201);
      const publishedPayload = await publishedCycle.json();
      assert.equal(publishedPayload.createdCount, 1);
      const cardCount = await testPool.query('SELECT COUNT(*)::int AS count FROM maintenance_cards WHERE order_id=$1', [publishedPayload.orderId]);
      assert.equal(cardCount.rows[0].count, 1);
      assert.equal((await testPool.query("SELECT COUNT(*)::int AS count FROM audit_log WHERE action='maintenance.cycle.created' AND entity_id=$1", [createdCycle.cycleId])).rows[0].count, 1);
      assert.equal((await testPool.query("SELECT COUNT(*)::int AS count FROM audit_log WHERE action='maintenance.area.published' AND entity_id=$1", [publishedPayload.orderId])).rows[0].count, 1);
      cycleManagementEvidence = {
        clientCode: 'CIB',
        month: demoMonth,
        cycleId: createdCycle.cycleId,
        orderId: publishedPayload.orderId,
        machineCardsCreated: cardCount.rows[0].count,
        auditEvents: 2
      };
      screenshots.push({ view: 'maintenance-cycle-create-and-publish', ...(await capture(page, 'maintenance-cycle-create-publish-desktop')) });
      const reportFixture = {
        visitId: randomUUID(),
        reasonCategoryId: randomUUID(),
        reasonId: randomUUID(),
        reasonVersionId: randomUUID(),
        actionTypeId: randomUUID(),
        fileId: randomUUID(),
        fileLinkId: randomUUID()
      };
      const visitStart = `${demoMonth}-10T08:00:00Z`;
      await testPool.query(`
        INSERT INTO visits (id,card_id,rep_employee_id,started_at,ended_at,outcome,public_reason,private_note,source_operation_id,created_at)
        SELECT $1,mc.id,$2,$3::timestamptz,$3::timestamptz + INTERVAL '25 minutes','completed',
          'تم استبدال وحدة الإضاءة','ملاحظة داخلية صناعية للبروفة',$4,NOW()
        FROM maintenance_cards mc WHERE mc.order_id=$5
      `, [reportFixture.visitId, demoCycleIds.repEmployee, visitStart, randomUUID(), publishedPayload.orderId]);
      await testPool.query(`INSERT INTO reason_categories (id,code,label,status) VALUES ($1,$2,'أعطال تجريبية','active')`,
        [reportFixture.reasonCategoryId, `UI-${runTag}`]);
      await testPool.query(`INSERT INTO reasons (id,category_id,code,status) VALUES ($1,$2,$3,'active')`,
        [reportFixture.reasonId, reportFixture.reasonCategoryId, `UI-${runTag}`]);
      await testPool.query(`INSERT INTO reason_versions (id,reason_id,version,label,effective_at) VALUES ($1,$2,1,'استبدال وحدة إضاءة',NOW())`,
        [reportFixture.reasonVersionId, reportFixture.reasonId]);
      await testPool.query(`INSERT INTO action_types (id,code,label,status) VALUES ($1,$2,'استبدال قطعة','active')`,
        [reportFixture.actionTypeId, `UI-${runTag}`]);
      await testPool.query(`INSERT INTO visit_reasons (visit_id,reason_version_id,action_type_id,display_position) VALUES ($1,$2,$3,0)`,
        [reportFixture.visitId, reportFixture.reasonVersionId, reportFixture.actionTypeId]);
      const reportImage = await sharp({ create: { width: 640, height: 360, channels: 3, background: '#c7dce8' } }).jpeg().toBuffer();
      const storedReportImage = await fileStore.put(reportImage);
      await testPool.query(`
        INSERT INTO files (id,sha256,byte_size,mime_type,display_name,scan_state,created_by,created_at)
        VALUES ($1,$2,$3,'image/jpeg','synthetic-maintenance-before.jpg','accepted',$4,NOW())
      `, [reportFixture.fileId, storedReportImage.sha256, storedReportImage.byteSize, owner.rows[0].id]);
      await testPool.query(`
        INSERT INTO file_locations (id,file_id,storage_target,relative_key,verified_at,verified_sha256,status)
        VALUES ($1,$2,'v3_local_encrypted',$3,NOW(),$4,'verified')
      `, [randomUUID(), reportFixture.fileId, storedReportImage.relativeKey, storedReportImage.sha256]);
      await testPool.query(`
        INSERT INTO file_links (id,file_id,entity_type,entity_id,role,display_position,created_by,created_at)
        VALUES ($1,$2,'visit',$3,'before',0,$4,NOW())
      `, [reportFixture.fileLinkId, reportFixture.fileId, reportFixture.visitId, owner.rows[0].id]);
      await page.getByRole('button', { name: 'تقارير الصيانة' }).click();
      await page.getByRole('heading', { name: 'تقارير الصيانة الشهرية' }).waitFor({ state: 'visible' });
      const reportMonth = page.locator('#report-month');
      await reportMonth.fill(demoMonth);
      await reportMonth.dispatchEvent('change');
      const reportPhoto = page.locator('#report-editor input[data-kind="photo"]').first();
      await reportPhoto.waitFor({ state: 'visible' });
      await page.waitForFunction(() => {
        const checkbox = document.querySelector('#report-editor input[data-kind="photo"]');
        return checkbox && !checkbox.disabled;
      });
      await reportPhoto.check();
      await page.locator('#report-editor input[data-kind="reason"]').first().check();
      await page.locator('#report-editor input[data-kind="action"]').first().check();
      const createReportResponse = page.waitForResponse((response) => response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/v3/maintenance/reports');
      await page.getByRole('button', { name: 'إنشاء مسودة' }).click();
      const reportCreated = await createReportResponse;
      assert.equal(reportCreated.status(), 201);
      const reportPayload = await reportCreated.json();
      assert.equal(reportPayload.snapshot.counts.photos, 1);
      assert.equal(reportPayload.snapshot.pdfSnapshot.areas[0].cards[0].publicActions[0].label, 'استبدال قطعة');
      await page.locator('#report-preview').getByText('1 صورة مقبولة مختارة', { exact: false }).waitFor({ state: 'visible' });
      const exportResponse = page.waitForResponse((response) => new URL(response.url()).pathname
        === `/api/v3/maintenance/reports/${reportPayload.reportVersionId}/export`
        && new URL(response.url()).searchParams.get('format') === 'pdf');
      await page.locator('#report-preview').getByRole('button', { name: 'تنزيل PDF' }).click();
      const exportedPdf = await exportResponse;
      assert.equal(exportedPdf.status(), 200);
      assert.equal(exportedPdf.headers()['content-type'], 'application/pdf');
      const pdfBytes = await exportedPdf.body();
      assert.ok(pdfBytes.length > 1000);
      assert.equal(pdfBytes.subarray(0, 5).toString(), '%PDF-');
      reportGenerationEvidence = {
        reportVersionId: reportPayload.reportVersionId,
        format: 'pdf',
        selectedPhotos: reportPayload.snapshot.counts.photos,
        selectedActions: reportPayload.snapshot.pdfSnapshot.areas[0].cards[0].publicActions.length,
        exportedBytes: pdfBytes.length,
        signature: pdfBytes.subarray(0, 5).toString()
      };
      screenshots.push({ view: 'maintenance-report-created-and-exported', ...(await capture(page, 'maintenance-report-export-desktop')) });
      await page.locator('#report-kind').selectOption('powerpoint');
      const pptPhoto = page.locator('#report-editor input[data-kind="photo"]').first();
      await pptPhoto.waitFor({ state: 'visible' });
      await page.waitForFunction(() => {
        const checkbox = document.querySelector('#report-editor input[data-kind="photo"]');
        return checkbox && !checkbox.disabled;
      });
      await pptPhoto.check();
      await page.locator('#report-editor input[data-kind="reason"]').first().check();
      await page.locator('#report-editor input[data-kind="action"]').first().check();
      const createPptxResponse = page.waitForResponse((response) => response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/v3/maintenance/reports');
      await page.getByRole('button', { name: 'إنشاء مسودة' }).click();
      const pptxCreated = await createPptxResponse;
      assert.equal(pptxCreated.status(), 201);
      const pptxReport = await pptxCreated.json();
      assert.doesNotMatch(JSON.stringify(pptxReport.snapshot.powerpointSnapshot), /ملاحظة داخلية صناعية للبروفة/);
      const pptxExportResponse = page.waitForResponse((response) => new URL(response.url()).pathname
        === `/api/v3/maintenance/reports/${pptxReport.reportVersionId}/export`
        && new URL(response.url()).searchParams.get('format') === 'powerpoint');
      await page.locator('#report-preview').getByRole('button', { name: 'تنزيل PowerPoint' }).click();
      const exportedPptx = await pptxExportResponse;
      assert.equal(exportedPptx.status(), 200);
      assert.equal(exportedPptx.headers()['content-type'], 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
      const pptxBytes = await exportedPptx.body();
      assert.ok(pptxBytes.length > 1000);
      assert.equal(pptxBytes.subarray(0, 2).toString(), 'PK');
      reportGenerationEvidence.powerpoint = {
        reportVersionId: pptxReport.reportVersionId,
        selectedPhotos: pptxReport.snapshot.counts.photos,
        exportedBytes: pptxBytes.length,
        zipSignature: pptxBytes.subarray(0, 2).toString(),
        internalNoteExcluded: true
      };
      screenshots.push({ view: 'maintenance-report-powerpoint-export', ...(await capture(page, 'maintenance-report-powerpoint-desktop')) });
      await page.getByRole('button', { name: 'صحة النظام' }).click();
      await page.getByRole('heading', { name: /مركز صحة النظام/ }).waitFor({ state: 'visible' });
      const ownerPrincipal = { userId: owner.rows[0].id, role: 'admin', permissionCodes: ['file.upload'] };
      const syntheticBytes = Buffer.from('MADAR V3 isolated synthetic content; no customer or operational data.');
      const indexed = await indexEncryptedLocalFile(database, ownerPrincipal, fileStore, {
        operationId: randomUUID(), bytes: syntheticBytes, displayName: 'synthetic-unlinked-preview.txt'
      });
      const previewResponsePromise = page.waitForResponse((response) => response.request().method() === 'GET'
        && new URL(response.url()).pathname === '/api/v3/admin/files/unlinked');
      await page.getByRole('button', { name: 'معاينة السجلات' }).click();
      const previewResponse = await previewResponsePromise;
      assert.equal(previewResponse.status(), 200);
      const previewPayload = await previewResponse.json();
      assert.equal(previewPayload.files.length, 1, `the isolated preview should return one candidate: ${JSON.stringify(previewPayload)}`);
      assert.equal(previewPayload.files[0].fileId, indexed.fileId);
      await page.locator('#unlinked-files-results').getByText('synthetic-unlinked-preview.txt', { exact: false }).waitFor({ state: 'visible' });
      await page.getByText(/فحص التخزين: غير منفذ · الحذف: غير متاح/).waitFor({ state: 'visible' });
      screenshots.push({ view: 'unlinked-file-preview', ...(await capture(page, 'unlinked-file-preview-desktop')) });

      const pendingScan = page.waitForResponse((response) => response.request().method() === 'GET'
        && new URL(response.url()).pathname === '/api/v3/admin/files/pending-scan');
      await page.locator('#file-review-refresh').click();
      assert.equal((await pendingScan).status(), 200);
      await page.locator('#file-review-results').getByText('synthetic-unlinked-preview.txt', { exact: false }).waitFor({ state: 'visible' });
      const scanResponsePromise = page.waitForResponse((response) => response.request().method() === 'POST'
        && new URL(response.url()).pathname === `/api/v3/admin/files/${indexed.fileId}/scan`);
      await page.getByRole('button', { name: 'فحص الآن' }).click();
      const scanResponse = await scanResponsePromise;
      assert.equal(scanResponse.status(), 200);
      const scanPayload = await scanResponse.json();
      assert.equal(scanPayload.scanState, 'accepted', JSON.stringify(scanPayload));
      assert.equal(scanPayload.engine, 'Microsoft Defender AMSI');
      assert.ok(scanPayload.signatureVersion);
      const reviewAudit = await testPool.query(`
        SELECT action,after_data FROM audit_log
        WHERE entity_type='file' AND entity_id=$1
        ORDER BY occurred_at DESC LIMIT 1
      `, [indexed.fileId]);
      assert.equal(reviewAudit.rows.length, 1);
      assert.equal(reviewAudit.rows[0].action, 'file.content_scan.accepted');
      assert.equal(reviewAudit.rows[0].after_data.engine, 'Microsoft Defender AMSI');
      assert.equal(reviewAudit.rows[0].after_data.sha256, indexed.sha256);
      const orphanBytes = Buffer.from('MADAR V3 isolated orphan blob; synthetic bytes only.');
      const orphanBlob = await fileStore.put(orphanBytes);
      const orphanPreviewResponse = page.waitForResponse((response) => response.request().method() === 'GET'
        && new URL(response.url()).pathname === '/api/v3/admin/files/blobs/orphans');
      await page.getByRole('button', { name: 'جرد الملفات' }).click();
      const orphanPreview = await orphanPreviewResponse;
      assert.equal(orphanPreview.status(), 200);
      const orphanPayload = await orphanPreview.json();
      assert.equal(orphanPayload.blobs.some((item) => item.sha256 === orphanBlob.sha256 && item.quarantineEligible), true);
      await page.locator(`#orphan-blobs-results [data-orphan-quarantine="${orphanBlob.sha256}"]`).waitFor({ state: 'visible' });
      page.once('dialog', (dialog) => dialog.accept());
      const quarantineResponse = page.waitForResponse((response) => response.request().method() === 'POST'
        && new URL(response.url()).pathname === `/api/v3/admin/files/blobs/${orphanBlob.sha256}/quarantine`);
      await page.locator(`#orphan-blobs-results [data-orphan-quarantine="${orphanBlob.sha256}"]`).click();
      const quarantineResult = await quarantineResponse;
      assert.equal(quarantineResult.status(), 200);
      const quarantinePayload = await quarantineResult.json();
      const quarantineAudit = await testPool.query(`SELECT action,actor_id FROM audit_log WHERE operation_id=$1`, [quarantinePayload.quarantineId]);
      assert.equal(quarantineAudit.rows[0]?.action, 'file_blob_quarantined');
      assert.equal(quarantineAudit.rows[0]?.actor_id, owner.rows[0].id);
      const restoreButton = page.locator(`#quarantine-blobs-results [data-orphan-restore="${quarantinePayload.quarantineId}"]`);
      await restoreButton.waitFor({ state: 'visible' });
      page.once('dialog', (dialog) => dialog.accept());
      const restoreResponse = page.waitForResponse((response) => response.request().method() === 'POST'
        && new URL(response.url()).pathname === `/api/v3/admin/files/quarantine/${quarantinePayload.quarantineId}/restore`);
      await restoreButton.click();
      assert.equal((await restoreResponse).status(), 200);
      const restoreAudit = await testPool.query(`SELECT action,actor_id FROM audit_log WHERE action='file_blob_restored' AND before_data->>'quarantineId'=$1`, [quarantinePayload.quarantineId]);
      assert.equal(restoreAudit.rows[0]?.action, 'file_blob_restored');
      screenshots.push({ view: 'orphan-blob-quarantine-and-restore', ...(await capture(page, 'orphan-blob-quarantine-restore-desktop')) });
      contentReviewEvidence = {
        fileId: indexed.fileId,
        sha256: indexed.sha256,
        scanState: scanPayload.scanState,
        engine: scanPayload.engine,
        signatureVersion: scanPayload.signatureVersion,
        signatureUpdatedAt: scanPayload.signatureUpdatedAt,
        amsiResult: scanPayload.amsiResult,
        auditAction: reviewAudit.rows[0].action,
        auditDigestMatchesIndexedFile: reviewAudit.rows[0].after_data.sha256 === indexed.sha256,
        downloadableAfterCleanAcceptance: scanPayload.downloadable === true,
        orphanBlobSha256: orphanBlob.sha256,
        orphanBlobQuarantinedAndRestored: true,
        quarantineAuditRecorded: quarantineAudit.rows.length === 1,
        restoreAuditRecorded: restoreAudit.rows.length === 1
      };
      await page.getByText(/نتيجة نظيفة؛ تم قبول الملف وتسجيل المراجعة/).waitFor({ state: 'visible' });
      await page.locator('#file-review-results .empty-state').waitFor({ state: 'visible' });
      const refreshedPreviewPromise = page.waitForResponse((response) => response.request().method() === 'GET'
        && new URL(response.url()).pathname === '/api/v3/admin/files/unlinked');
      await page.getByRole('button', { name: 'معاينة السجلات' }).click();
      const refreshedPreview = await refreshedPreviewPromise;
      assert.equal(refreshedPreview.status(), 200);
      assert.equal((await refreshedPreview.json()).files[0].scanState, 'accepted');
      screenshots.push({ view: 'defender-file-review-accepted', ...(await capture(page, 'defender-file-review-accepted-desktop')) });
    }
  }

  await page.getByRole('tab', { name: 'تقارير التشخيص' }).click();
  await page.locator('#admin-diagnostic-status').waitFor({ state: 'visible' });
  await page.waitForTimeout(150);
  screenshots.push({ view: 'admin-diagnostics-empty', ...(await capture(page, 'admin-diagnostics-empty-desktop')) });
  await page.locator('#admin-diagnostic-status').selectOption('all');
  await page.waitForLoadState('networkidle');
  await page.locator('#results .empty-state').waitFor({ state: 'visible' });
  const syntheticReport = {
    schema: 'madar-v3-diagnostic-v1',
    reportId: randomUUID(),
    generatedAt: '2026-12-15T10:00:00.000Z',
    application: { code: 'windows', version: '3.0.0-rc.0', electronVersion: '45.7.0', nodeVersion: '24.0.0' },
    device: { platform: 'win32', architecture: 'x64' },
    services: [{ name: 'v3_local_api', state: 'unreachable' }],
    resources: { diskFreePercent: 45 },
    sync: { connection: 'offline', pendingOperations: 1, appliedOperations: 0, localDrafts: 0 },
    checks: [{ code: 'encrypted_local_queue', state: 'available' }, { code: 'external_connections', state: 'disabled' }],
    recentSteps: [{ code: 'app_started', occurredAt: '2026-12-15T09:59:00.000Z' }],
    incident: {
      screen: 'windows_queue', errorCode: 'SYNC_FAILED', descriptionCategory: 'sync',
      description: 'تعذر إرسال العملية؛ token=synthetic_secret_1234', descriptionReviewed: true
    },
    attachmentsIncluded: false,
    manuallyExported: true
  };
  await page.locator('#admin-diagnostic-import-file').setInputFiles({
    name: 'MADAR-V3-synthetic-diagnostic.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(syntheticReport))
  });
  const importButton = page.getByRole('button', { name: 'استيراد إلى سجل V3' });
  await importButton.waitFor({ state: 'visible' });
  assert.equal(await importButton.isEnabled(), true, 'a selected JSON report should enable manual import');
  const importResponsePromise = page.waitForResponse((response) => response.request().method() === 'POST'
    && new URL(response.url()).pathname === '/api/v3/admin/diagnostics/import');
  const refreshResponsePromise = page.waitForResponse((response) => response.request().method() === 'GET'
    && new URL(response.url()).pathname === '/api/v3/admin/diagnostics');
  page.once('dialog', (dialog) => dialog.accept());
  await importButton.click();
  const importResponse = await importResponsePromise;
  assert.equal(importResponse.status(), 201);
  const diagnosticListResponse = await refreshResponsePromise;
  assert.equal(diagnosticListResponse.status(), 200);
  await page.waitForLoadState('networkidle');
  await page.locator('.conflict-card h3').getByText('windows · SYNC_FAILED', { exact: true }).waitFor({ state: 'visible' });
  const diagnosticStatus = page.locator('.conflict-card select[aria-label="الحالة الجديدة"]');
  await diagnosticStatus.waitFor({ state: 'visible' });
  await diagnosticStatus.selectOption('reviewing');
  await page.locator('.conflict-card').getByRole('button', { name: 'حفظ الحالة' }).click();
  await page.locator('.conflict-state').getByText('قيد المراجعة', { exact: true }).waitFor({ state: 'visible' });
  const updatedStatus = page.locator('.conflict-card select[aria-label="الحالة الجديدة"]');
  await updatedStatus.selectOption('resolved');
  await page.locator('.conflict-card textarea[aria-label="ملاحظة المراجعة"]').fill('اتحل العطل في البروفة الصناعية؛ token=synthetic_secret_1234');
  await page.locator('.conflict-card').getByRole('button', { name: 'حفظ الحالة' }).click();
  await page.locator('.conflict-state').getByText('تم الحل', { exact: true }).waitFor({ state: 'visible' });
  screenshots.push({ view: 'admin-diagnostics-resolved', ...(await capture(page, 'admin-diagnostics-resolved-desktop')) });
  await page.getByRole('button', { name: 'عرض سجل التغييرات' }).click();
  await page.locator('.audit-card').first().waitFor({ state: 'visible' });
  assert.equal(await page.locator('.audit-card').count(), 3, 'the report should have an import event and two audited status changes');
  const historyText = await page.locator('.audit-list').innerText();
  assert.doesNotMatch(historyText, /synthetic_secret_1234/, 'audit history should not expose credentials from the resolution note');
  screenshots.push({ view: 'admin-diagnostic-history', ...(await capture(page, 'admin-diagnostic-history-desktop')) });

  await page.getByRole('tab', { name: 'الإصدارات' }).click();
  await page.locator('#admin-release-status').waitFor({ state: 'visible' });
  await page.locator('#results .empty-state').waitFor({ state: 'visible' });
  screenshots.push({ view: 'admin-releases-empty', ...(await capture(page, 'admin-releases-empty-desktop')) });
  await page.locator('#create-button').click();
  await page.locator('#field-appCode').waitFor({ state: 'visible' });
  await page.locator('#field-appCode').selectOption('windows');
  await page.locator('#field-sourceTreeDirty').selectOption('false');
  await page.locator('#field-versionCode').fill('30100');
  await page.locator('#field-versionName').fill('3.1.0');
  await page.locator('#field-sourceRevision').fill('30f171145cd2');
  await page.locator('#field-artifactSha256').fill('a'.repeat(64));
  await page.locator('#field-signerCertificateSha256').fill('b'.repeat(64));
  await page.locator('#field-targetPlatform').selectOption('windows-x64');
  await page.locator('#field-schemaVersion').fill('12');
  await page.locator('#field-optionalUpdate').check();
  const createReleaseResponsePromise = page.waitForResponse((response) => response.request().method() === 'POST'
    && new URL(response.url()).pathname === '/api/v3/admin/releases');
  const createRefreshPromise = page.waitForResponse((response) => response.request().method() === 'GET'
    && new URL(response.url()).pathname === '/api/v3/admin/releases');
  await page.locator('#submit-record').click();
  const createReleaseResponse = await createReleaseResponsePromise;
  assert.equal(createReleaseResponse.status(), 201);
  const createdRelease = await createReleaseResponse.json();
  assert.equal(createdRelease.status, 'draft');
  assert.equal(createdRelease.versionCode, 30100);
  assert.equal(await (await createRefreshPromise).status(), 200);
  await page.waitForLoadState('networkidle');
  await page.locator('.conflict-card h3').getByText('Windows · 3.1.0 (#30100)', { exact: true }).waitFor({ state: 'visible' });
  await page.locator('.conflict-state').getByText('مسودة', { exact: true }).waitFor({ state: 'visible' });
  assert.match(await page.locator('.conflict-card').innerText(), /windows-x64 · مخطط 12 · تحديث اختياري/);
  screenshots.push({ view: 'admin-release-draft', ...(await capture(page, 'admin-release-draft-desktop')) });

  await page.locator('.conflict-card').getByRole('button', { name: 'إتاحة للاختبار' }).click();
  await page.locator('#field-reason').waitFor({ state: 'visible' });
  await page.locator('#field-reason').fill('اكتمل الفحص المحلي في البروفة الصناعية');
  const releaseStatusResponsePromise = page.waitForResponse((response) => response.request().method() === 'PATCH'
    && new URL(response.url()).pathname === `/api/v3/admin/releases/${createdRelease.id}/status`);
  const statusRefreshPromise = page.waitForResponse((response) => response.request().method() === 'GET'
    && new URL(response.url()).pathname === '/api/v3/admin/releases');
  await page.locator('#submit-record').click();
  const releaseStatusResponse = await releaseStatusResponsePromise;
  assert.equal(releaseStatusResponse.status(), 200);
  const updatedRelease = await releaseStatusResponse.json();
  assert.equal(updatedRelease.status, 'test_available');
  assert.equal(await (await statusRefreshPromise).status(), 200);
  await page.waitForLoadState('networkidle');
  await page.locator('.conflict-state').getByText('متاح للاختبار', { exact: true }).waitFor({ state: 'visible' });

  const statusFilterPromise = page.waitForResponse((response) => response.request().method() === 'GET'
    && new URL(response.url()).pathname === '/api/v3/admin/releases'
    && new URL(response.url()).searchParams.get('status') === 'test_available');
  await page.locator('#admin-release-status').selectOption('test_available');
  assert.equal(await (await statusFilterPromise).status(), 200);
  await page.locator('#results .conflict-card').getByText('Windows · 3.1.0 (#30100)', { exact: true }).waitFor({ state: 'visible' });
  const appFilterPromise = page.waitForResponse((response) => response.request().method() === 'GET'
    && new URL(response.url()).pathname === '/api/v3/admin/releases'
    && new URL(response.url()).searchParams.get('status') === 'test_available'
    && new URL(response.url()).searchParams.get('appCode') === 'windows');
  await page.locator('#admin-release-app').selectOption('windows');
  assert.equal(await (await appFilterPromise).status(), 200);
  screenshots.push({ view: 'admin-release-available', ...(await capture(page, 'admin-release-available-desktop')) });
  const resetFilterPromise = page.waitForResponse((response) => response.request().method() === 'GET'
    && new URL(response.url()).pathname === '/api/v3/admin/releases'
    && !new URL(response.url()).searchParams.has('status')
    && !new URL(response.url()).searchParams.has('appCode'));
  await page.locator('#admin-release-status').selectOption('all');
  await page.locator('#admin-release-app').selectOption('all');
  assert.equal(await (await resetFilterPromise).status(), 200);

  const releaseAuditPromise = page.waitForResponse((response) => response.request().method() === 'GET'
    && new URL(response.url()).pathname === '/api/v3/admin/audit'
    && new URL(response.url()).searchParams.get('entityType') === 'release');
  await page.locator('.conflict-card').getByRole('button', { name: 'عرض سجل التغييرات' }).click();
  assert.equal(await (await releaseAuditPromise).status(), 200);
  await page.locator('.audit-card').first().waitFor({ state: 'visible' });
  assert.equal(await page.locator('.audit-card').count(), 2, 'a release draft and its test availability must both be audited');
  const releaseAuditText = await page.locator('.audit-list').innerText();
  assert.match(releaseAuditText, /release\.status_changed/);
  assert.match(releaseAuditText, /release\.created/);
  assert.match(releaseAuditText, /إصدار/);
  screenshots.push({ view: 'admin-release-history', ...(await capture(page, 'admin-release-history-desktop')) });
  const releaseRows = await testPool.query('SELECT id, app_code, version_code, version_name, status FROM releases WHERE id=$1', [createdRelease.id]);
  const releaseTargets = await testPool.query('SELECT platform, schema_version, optional_update FROM release_targets WHERE release_id=$1', [createdRelease.id]);
  const releaseAuditActions = await testPool.query(`
    SELECT action FROM audit_log WHERE entity_type='release' AND entity_id=$1 ORDER BY occurred_at ASC
  `, [createdRelease.id]);
  releaseManagementEvidence = {
    releaseId: createdRelease.id,
    appCode: releaseRows.rows[0]?.app_code,
    versionCode: Number(releaseRows.rows[0]?.version_code),
    versionName: releaseRows.rows[0]?.version_name,
    finalStatus: releaseRows.rows[0]?.status,
    target: releaseTargets.rows[0] ?? null,
    auditActions: releaseAuditActions.rows.map((row) => row.action),
    filtersExercised: ['status=test_available', 'status=test_available&appCode=windows', 'reset'],
    transitionReason: 'اكتمل الفحص المحلي في البروفة الصناعية'
  };

  const installationId = await page.evaluate(() => localStorage.getItem('madar-v3-web-installation'));
  assert.ok(installationId, 'the synthetic admin should retain its isolated web device id');
  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, locale: 'ar-EG' });
  const mobilePage = await mobileContext.newPage();
  collectBrowserErrors(mobilePage, errors);
  await mobilePage.addInitScript((id) => localStorage.setItem('madar-v3-web-installation', id), installationId);
  await mobilePage.goto('http://127.0.0.1:4174/', { waitUntil: 'networkidle', timeout: 20_000 });
  await mobilePage.locator('#login-form').waitFor({ state: 'visible' });
  await mobilePage.locator('#login').fill(login);
  await mobilePage.locator('#password').fill(password);
  await mobilePage.getByRole('button', { name: /دخول إلى مدار/ }).click();
  await mobilePage.locator('.workspace').waitFor({ state: 'visible', timeout: 20_000 });
  await mobilePage.locator('#results').getByText('CIB Synthetic UI Demo', { exact: false }).waitFor({ state: 'visible' });
  screenshots.push({ view: 'mobile-directory', ...(await capture(mobilePage, 'directory-mobile')) });
  await mobilePage.locator('#mobile-menu').click();
  assert.equal(await mobilePage.locator('#sidebar').evaluate((element) => element.classList.contains('is-open')), true);
  await mobilePage.waitForTimeout(300);
  screenshots.push({ view: 'mobile-navigation-open', ...(await capture(mobilePage, 'navigation-mobile-open')) });
  await clickNavigation(mobilePage, 'المخزون والعُهد');
  await mobilePage.getByRole('heading', { name: 'المخزون والعُهد', exact: true }).waitFor({ state: 'visible' });
  await mobilePage.waitForTimeout(300);
  screenshots.push({ view: 'mobile-inventory', ...(await capture(mobilePage, 'inventory-mobile')) });
  await mobilePage.close();

  assert.deepEqual(errors, { console: [], page: [], responses: [], requests: [] }, 'the UI rehearsal must complete without browser or HTTP errors');
  const report = {
    capturedAt: new Date().toISOString(),
    status: 'passed',
    environment: 'temporary synthetic V3 PostgreSQL database; API bound to 127.0.0.1:4174; no external services',
    checks: ['first-admin setup', 'login', 'empty maintenance directory', 'Ctrl+K search focus', 'dark theme', 'maintenance cycle create and CIB area publish through authenticated API', 'maintenance report photo selection, snapshot draft, and PDF export through authenticated UI/API', 'reports screen', 'GPS screen with presentation-only jitter collapse and signal gap split', 'inventory screen', 'admin users screen', 'manual diagnostic import', 'diagnostic resolution and audit history', 'release management draft creation, test availability, filters, and audit history', 'isolated encrypted file indexing', 'real local Defender AMSI scan and accepted state', 'mobile navigation', 'Arabic RTL and no horizontal overflow'],
    contentReviewEvidence,
    cycleManagementEvidence,
    reportGenerationEvidence,
    gpsTrackEvidence,
    releaseManagementEvidence,
    screenshots,
    browserErrors: errors
  };
  await writeFile(join(evidenceRoot, `web-ui-visual-review-${dateTag}-${runTag}.json`), JSON.stringify(report, null, 2) + '\n');
  process.stdout.write(`MADAR V3 web UI rehearsal passed: ${screenshots.length} screenshots across desktop/mobile views; browser errors=0.\n`);
  for (const item of screenshots) process.stdout.write(`${item.view}: ${item.screenshot} (${item.clientWidth}px, scrollWidth=${item.scrollWidth}px)\n`);
}

try {
  await main();
} finally {
  await browser?.close();
  if (server?.listening) await new Promise((resolveClose) => server.close(resolveClose));
  fileStore?.close();
  if (reviewFileRoot) await rm(resolveV3Path(reviewFileRoot), { recursive: true, force: true });
  await testPool?.end();
  if (databaseCreated) await adminPool.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
  await adminPool.end();
}
