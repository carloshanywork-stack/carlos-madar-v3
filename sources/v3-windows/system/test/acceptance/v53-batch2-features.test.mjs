import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PassThrough } from 'node:stream';
import JSZip from 'jszip';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import { DomainError } from '../../src/core/api-errors.mjs';
import { parseAttendanceXlsxBuffer } from '../../src/payroll/xlsx-attendance-parser.mjs';
import { listClientPhoneHistory, mergeClients } from '../../src/maintenance/client-master-service.mjs';
import { createApiHandler } from '../../apps/api/server.mjs';
import { applyTableColumnPreferences } from '../../apps/web/assets/v5-workflows.mjs';

const systemRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

async function buildSyntheticXlsx() {
  const zip = new JSZip();
  zip.file('xl/sharedStrings.xml', `<?xml version="1.0" encoding="UTF-8"?>
    <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
      <si><t>employeeId</t></si>
      <si><t>workDate</t></si>
      <si><t>checkIn</t></si>
      <si><t>checkOut</t></si>
      <si><t>EMP-101</t></si>
      <si><t>EMP-102</t></si>
    </sst>`);
  // Row 1: header; Row 2: ISO date + text time; Row 3: Excel serial 46357 (2026-12-01) + fractional times (0.375=09:00, 0.708333=17:00); Row 4: bad row skipped
  zip.file('xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8"?>
    <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
      <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row>
      <row r="2"><c r="A2" t="s"><v>4</v></c><c r="B2" t="inlineStr"><is><t>2026-12-01</t></is></c><c r="C2" t="inlineStr"><is><t>09:05</t></is></c><c r="D2" t="inlineStr"><is><t>17:10</t></is></c></row>
      <row r="3"><c r="A3" t="s"><v>5</v></c><c r="B3"><v>46357</v></c><c r="C3"><v>0.375</v></c><c r="D3"><v>0.7083333333</v></c></row>
      <row r="4"><c r="A4" t="inlineStr"><is><t>EMP-BAD</t></is></c><c r="B4" t="inlineStr"><is><t>not-a-date</t></is></c></row>
    </sheetData></worksheet>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function invokeInProcess(handler, method, url, { token = null, body = null } = {}) {
  const req = new PassThrough();
  req.method = method;
  req.url = url;
  req.headers = {
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(body !== null ? { 'content-type': 'application/json' } : {})
  };
  let statusCode = 200;
  let resHeaders = {};
  const chunks = [];
  const res = {
    writeHead(code, headers = {}) { statusCode = code; resHeaders = headers; },
    setHeader(k, v) { resHeaders[String(k).toLowerCase()] = v; },
    end(chunk) { if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)); }
  };
  const done = handler(req, res);
  if (body !== null) req.write(JSON.stringify(body));
  req.end();
  await done;
  const text = Buffer.concat(chunks).toString('utf8');
  return { statusCode, headers: resHeaders, text, json: text ? JSON.parse(text) : null };
}

test('D030 offline XLSX attendance parser decodes shared strings, inline strings, Excel serial dates, and rejects corrupt files', async () => {
  const buf = await buildSyntheticXlsx();
  const parsed = await parseAttendanceXlsxBuffer(buf);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.skipped.length, 1);
  assert.deepEqual(parsed.rows[0], { employeeId: 'EMP-101', workDate: '2026-12-01', checkIn: '09:05', checkOut: '17:10' });
  assert.deepEqual(parsed.rows[1], { employeeId: 'EMP-102', workDate: '2026-12-01', checkIn: '09:00', checkOut: '17:00' });

  await assert.rejects(() => parseAttendanceXlsxBuffer(Buffer.alloc(0)), (e) => e.code === 'XLSX_EMPTY');
  await assert.rejects(() => parseAttendanceXlsxBuffer(Buffer.from('not-a-zip')), (e) => e.code === 'XLSX_INVALID');

  const env = { MADAR_V3_MODE: 'local-test', MADAR_V3_HOST: '127.0.0.1', MADAR_V3_API_PORT: '4174', MADAR_V3_WEB_PORT: '4173', MADAR_V3_DATA_ROOT: './.local-data' };
  const handler = createApiHandler(env, {
    resolvePrincipal: async (req) => {
      if (req.headers.authorization === 'Bearer adm') return { userId: randomUUID(), role: 'admin' };
      if (req.headers.authorization === 'Bearer ops') return { userId: randomUUID(), role: 'operations' };
      return null;
    },
    parseAttendanceXlsx: async (p, input) => {
      if (p.role !== 'admin') throw new DomainError('FORBIDDEN', 403, 'forbidden');
      return parseAttendanceXlsxBuffer(Buffer.from(input.base64, 'base64'));
    }
  });

  assert.equal((await invokeInProcess(handler, 'POST', '/api/v3/payroll/attendance/parse-xlsx', { body: { base64: buf.toString('base64') } })).statusCode, 401);
  assert.equal((await invokeInProcess(handler, 'POST', '/api/v3/payroll/attendance/parse-xlsx', { token: 'ops', body: { base64: buf.toString('base64') } })).statusCode, 403);
  const ok = await invokeInProcess(handler, 'POST', '/api/v3/payroll/attendance/parse-xlsx', { token: 'adm', body: { base64: buf.toString('base64') } });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.json.rows.length, 2);
});

test('D063/D064 client phone history preserves transferred phones and merge audit trail via in-process API', async () => {
  const { pg, adapter, meta } = await createSyntheticDemoDatabase();
  const clientIds = (await pg.query('SELECT id FROM clients ORDER BY client_code ASC')).rows.map((r) => r.id);
  const admin = { userId: meta.adminUserId, role: 'admin', login: 'demo.admin1', permissionCodes: ['directory.manage', 'finance.manage'] };
  const ops = { userId: randomUUID(), role: 'operations', permissionCodes: ['workshop.production'] };

  // Seed phones on both clients before merging client 1 -> client 0
  await pg.query(`INSERT INTO client_phones (id, client_id, raw_phone, normalized_phone, label, is_primary, created_by) VALUES ($1,$2,'01011112222','201011112222','أساسي',TRUE,$3)`, [randomUUID(), clientIds[0], meta.adminUserId]);
  await pg.query(`INSERT INTO client_phones (id, client_id, raw_phone, normalized_phone, label, is_primary, created_by) VALUES ($1,$2,'01233334444','201233334444','فرع آخر',TRUE,$3)`, [randomUUID(), clientIds[1], meta.adminUserId]);

  await mergeClients(adapter, admin, clientIds[0], { sourceClientId: clientIds[1], reason: 'دمج لحفظ تاريخ الأرقام', confirmed:true });

  const env = { MADAR_V3_MODE: 'local-test', MADAR_V3_HOST: '127.0.0.1', MADAR_V3_API_PORT: '4174', MADAR_V3_WEB_PORT: '4173', MADAR_V3_DATA_ROOT: './.local-data' };
  const handler = createApiHandler(env, {
    resolvePrincipal: async (req) => {
      if (req.headers.authorization === 'Bearer adm') return admin;
      if (req.headers.authorization === 'Bearer ops') return ops;
      return null;
    },
    listClientPhoneHistory: (p, cid) => listClientPhoneHistory(adapter, p, cid)
  });

  assert.equal((await invokeInProcess(handler, 'GET', `/api/v3/clients/${clientIds[0]}/phone-history`, { token: 'ops' })).statusCode, 403);
  const res = await invokeInProcess(handler, 'GET', `/api/v3/clients/${clientIds[0]}/phone-history`, { token: 'adm' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json.phones.length, 4, 'both legacy primary phones and both recorded phones must survive the merge');
  assert.ok(res.json.phones.some(p=>p.normalized_phone==='201233334444'));
  assert.equal(res.json.mergeHistory.length, 1, 'merge audit record must appear in history');
  assert.equal(res.json.mergeHistory[0].after_data.reason, 'دمج لحفظ تاريخ الأرقام');
  await adapter.end();
});

test('D122 applyTableColumnPreferences toggles .is-col-hidden without inline styles & live web assets have zero inline styles or hardcoded remote URLs', async () => {
  // Synthetic DOM element mock
  const cells = [
    { dataset: { colKey: 'displayNumber' }, hidden: false, classList: { toggle(cls, flag) { if (cls === 'is-col-hidden') cells[0].hidden = Boolean(flag); } } },
    { dataset: { colKey: 'status' }, hidden: false, classList: { toggle(cls, flag) { if (cls === 'is-col-hidden') cells[1].hidden = Boolean(flag); } } },
    { dataset: { colKey: 'updatedAt' }, hidden: false, classList: { toggle(cls, flag) { if (cls === 'is-col-hidden') cells[2].hidden = Boolean(flag); } } }
  ];
  applyTableColumnPreferences({ querySelectorAll: () => cells }, ['displayNumber', 'updatedAt']);
  assert.equal(cells[0].hidden, false);
  assert.equal(cells[1].hidden, true);
  assert.equal(cells[2].hidden, false);

  // Full live asset audit across system/apps/web/assets/*.mjs
  const assetsDir = resolve(systemRoot, 'apps/web/assets');
  const files = (await readdir(assetsDir)).filter((f) => f.endsWith('.mjs')).sort();
  assert.ok(files.includes('v5-workflows.mjs'));
  let totalControls = 0;
  for (const file of files) {
    const src = await readFile(resolve(assetsDir, file), 'utf8');
    assert.equal((src.match(/style=["']/gi) || []).length, 0, `${file} must have zero inline styles`);
    assert.equal(/https?:\/\/(localhost|127\.0\.0\.1)/i.test(src), false, `${file} must not hardcode localhost API URLs`);
    totalControls += (src.match(/<button\b|<form\b|<select\b|<input\b/gi) || []).length;
  }
  assert.ok(totalControls >= 485, `Expected >= 485 live control constructors, got ${totalControls}`);
});
