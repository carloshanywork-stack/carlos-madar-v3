import { randomUUID } from 'node:crypto';
import JSZip from 'jszip';
import { DomainError } from '../core/api-errors.mjs';
import { normalizeMachineFolderName } from './trip-folder-service.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_ROWS = 2000;
const CODE_RE = /^[A-Z0-9][A-Z0-9._-]{0,63}$/;
const HEADER_ALIASES = Object.freeze({
  code: ['code', 'machine code', 'machine_code', 'كود', 'الكود', 'كود الماكينة', 'كود الماكينه'],
  nameAr: ['name_ar', 'namear', 'arabic name', 'الاسم بالعربي', 'الاسم العربي', 'اسم الماكينة', 'اسم الماكينه', 'الاسم بالعربية'],
  nameEn: ['name_en', 'nameen', 'english name', 'الاسم بالانجليزي', 'الاسم بالإنجليزي', 'الاسم الانجليزي'],
  area: ['area', 'المنطقة', 'المنطقه'],
  site: ['site', 'branch', 'الموقع', 'الفرع'],
  status: ['status', 'الحالة', 'الحاله'],
  note: ['maintenance_note', 'maintenance note', 'ملاحظة الصيانة', 'ملاحظه الصيانه', 'ملاحظات']
});

function fail(code, status, message) {
  throw new DomainError(code, status, message);
}

function requireAdmin(principal) {
  if (!principal || principal.role !== 'admin' || !Array.isArray(principal.permissionCodes)
      || !principal.permissionCodes.includes('maintenance.manage')
      || !UUID_RE.test(principal.userId ?? '')) {
    fail('MAINTENANCE_FORBIDDEN', 403, 'استيراد الماكينات متاح لأدمن الصيانة فقط.');
  }
}

function normalizeHeader(value) {
  return String(value ?? '').replace(/^\uFEFF/, '').trim().toLocaleLowerCase('en').replace(/[\s_-]+/g, ' ').trim();
}

function decodeInput(input) {
  if (Buffer.isBuffer(input?.contentBuffer)) return input.contentBuffer;
  if (input?.content instanceof Uint8Array) return Buffer.from(input.content);
  if (typeof input?.contentBase64 === 'string') {
    const base64 = input.contentBase64.includes(',') && input.contentBase64.startsWith('data:')
      ? input.contentBase64.slice(input.contentBase64.indexOf(',') + 1)
      : input.contentBase64;
    if (!/^[A-Za-z0-9+/=\s]*$/.test(base64)) fail('MACHINE_IMPORT_INVALID', 400, 'محتوى ملف الاستيراد غير صالح.');
    return Buffer.from(base64, 'base64');
  }
  return Buffer.alloc(0);
}

export function parseCsv(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      if (field.length) fail('MACHINE_IMPORT_INVALID', 400, 'صياغة ملف CSV غير صالحة.');
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      row.push(field);
      if (row.some((value) => String(value).trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (quoted) fail('MACHINE_IMPORT_INVALID', 400, 'ملف CSV غير مكتمل.');
  row.push(field);
  if (row.some((value) => String(value).trim() !== '')) rows.push(row);
  return rows;
}

function decodeXml(value) {
  return String(value ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, number) => String.fromCodePoint(Number.parseInt(number, 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

function columnIndexFromRef(ref) {
  const letters = /^([A-Z]+)/i.exec(String(ref ?? ''))?.[1]?.toUpperCase() ?? '';
  let value = 0;
  for (const letter of letters) value = value * 26 + (letter.charCodeAt(0) - 64);
  return Math.max(0, value - 1);
}

export async function parseXlsxRows(buffer) {
  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    fail('MACHINE_IMPORT_INVALID', 400, 'تعذر فتح ملف XLSX.');
  }
  const entries = Object.values(zip.files).filter((entry) => !entry.dir);
  if (entries.length > 500) fail('MACHINE_IMPORT_INVALID', 400, 'ملف XLSX يحتوي على عدد أجزاء أكبر من الحد الآمن.');
  let uncompressed = 0;
  for (const entry of entries) uncompressed += Number(entry._data?.uncompressedSize ?? 0);
  if (uncompressed > 20 * 1024 * 1024) fail('MACHINE_IMPORT_INVALID', 400, 'ملف XLSX أكبر من الحد الآمن بعد الفك.');
  const read = async (name) => {
    const file = zip.file(name);
    return file ? file.async('string') : null;
  };
  const sharedXml = await read('xl/sharedStrings.xml');
  const shared = [];
  if (sharedXml) {
    for (const match of sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      shared.push([...match[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((part) => decodeXml(part[1])).join(''));
    }
  }
  const workbookXml = (await read('xl/workbook.xml')) ?? '';
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const sheetTag = /<sheet\b[^>]*>/i.exec(workbookXml)?.[0];
  const relId = sheetTag ? /\br:id="([^"]+)"/.exec(sheetTag)?.[1] : null;
  if (relId) {
    const relsXml = (await read('xl/_rels/workbook.xml.rels')) ?? '';
    const rel = [...relsXml.matchAll(/<Relationship\b[^>]*>/g)]
      .map((match) => match[0])
      .find((tag) => tag.includes(`Id="${relId}"`));
    const target = rel ? /\bTarget="([^"]+)"/.exec(rel)?.[1] : null;
    if (target) {
      const cleaned = target.replace(/^\/+/, '');
      sheetPath = cleaned.startsWith('xl/') ? cleaned : `xl/${cleaned}`;
    }
  }
  const sheetXml = await read(sheetPath);
  if (!sheetXml) fail('MACHINE_IMPORT_INVALID', 400, 'ملف XLSX لا يحتوي على ورقة عمل صالحة.');
  const rows = [];
  for (const rowMatch of sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = [];
    for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
      const attrs = cellMatch[1];
      const body = cellMatch[2];
      const ref = /\br="([^"]+)"/.exec(attrs)?.[1];
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1];
      const column = ref ? columnIndexFromRef(ref) : cells.length;
      let value = '';
      if (type === 'inlineStr') {
        value = [...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((part) => decodeXml(part[1])).join('');
      } else {
        const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? '';
        value = type === 's' ? (shared[Number(raw)] ?? '') : decodeXml(raw);
      }
      cells[column] = value;
    }
    const normalized = Array.from({ length: Math.max(cells.length, 1) }, (_, index) => cells[index] ?? '');
    if (normalized.some((value) => String(value).trim() !== '')) rows.push(normalized);
  }
  return rows;
}

function mapHeaderRow(headerRow) {
  const mapping = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    const normalizedAliases = aliases.map(normalizeHeader);
    const index = headerRow.findIndex((cell) => normalizedAliases.includes(normalizeHeader(cell)));
    if (index >= 0) mapping[field] = index;
    else mapping[field] = -1;
  }
  if (mapping.code < 0) fail('MACHINE_IMPORT_HEADERS_INVALID', 400, 'ملف الاستيراد لازم يحتوي على عمود كود الماكينة (code).');
  return mapping;
}

function cleanText(value, max = 200) {
  const text = String(value ?? '').trim().replace(/\s+/gu, ' ');
  if (/[\u0000-\u001f\u007f]/.test(text) || text.length > max) return null;
  return text;
}

function parseStatus(value) {
  const normalized = String(value ?? '').trim().toLocaleLowerCase('en');
  if (!normalized || ['active', 'نشط', 'مفعل', 'يعمل'].includes(normalized)) return 'active';
  if (['inactive', 'غير نشط', 'معطل', 'موقوف', 'متوقف'].includes(normalized)) return 'inactive';
  if (['decommissioned', 'مفكك'].includes(normalized)) return 'decommissioned';
  return null;
}

export async function parseMachineImportRows(input) {
  const format = String(input?.format ?? '').trim().toLocaleLowerCase('en');
  const buffer = decodeInput(input);
  if (!buffer.length) fail('MACHINE_IMPORT_INVALID', 400, 'ملف الاستيراد مطلوب.');
  if (buffer.length > MAX_IMPORT_BYTES) fail('MACHINE_IMPORT_TOO_LARGE', 413, 'حجم ملف الاستيراد أكبر من الحد الآمن.');
  let table;
  if (format === 'xlsx' || (format === '' && buffer.subarray(0, 2).toString('binary') === 'PK')) {
    table = await parseXlsxRows(buffer);
  } else if (format === 'csv' || format === '') {
    table = parseCsv(buffer.toString('utf8'));
  } else {
    fail('MACHINE_IMPORT_FORMAT_INVALID', 400, 'صيغة ملف الاستيراد لازم تكون CSV أو XLSX.');
  }
  if (table.length < 2) fail('MACHINE_IMPORT_EMPTY', 400, 'ملف الاستيراد لا يحتوي على صفوف ماكينات.');
  if (table.length - 1 > MAX_IMPORT_ROWS) fail('MACHINE_IMPORT_TOO_LARGE', 413, 'عدد صفوف الاستيراد أكبر من الحد الآمن.');
  const mapping = mapHeaderRow(table[0]);
  const cells = [];
  const errors = [];
  const seenCodes = new Set();
  for (let rowIndex = 1; rowIndex < table.length; rowIndex += 1) {
    const raw = table[rowIndex];
    const rowNumber = rowIndex + 1;
    const get = (field) => (mapping[field] >= 0 ? raw[mapping[field]] : '');
    const code = String(get('code') ?? '').trim().toUpperCase();
    if (!CODE_RE.test(code)) {
      errors.push({ rowNumber, code, message: 'كود الماكينة غير صالح.' });
      continue;
    }
    if (seenCodes.has(code)) {
      errors.push({ rowNumber, code, message: 'كود الماكينة مكرر داخل الملف.' });
      continue;
    }
    seenCodes.add(code);
    const nameAr = cleanText(get('nameAr'), 200);
    const nameEn = cleanText(get('nameEn'), 200);
    const area = cleanText(get('area'), 120);
    const site = cleanText(get('site'), 120);
    const note = cleanText(get('note'), 500);
    const status = parseStatus(get('status'));
    if (nameAr === null || nameEn === null || area === null || site === null || note === null || status === null) {
      errors.push({ rowNumber, code, message: 'قيم الصف غير صالحة أو أطول من الحد المسموح.' });
      continue;
    }
    cells.push({ rowNumber, code, nameAr: nameAr || null, nameEn: nameEn || null, area: area || null, site: site || null, note: note || null, status });
  }
  if (!cells.length) {
    fail('MACHINE_IMPORT_EMPTY', 422, `لا توجد صفوف صالحة للاستيراد (أخطاء: ${errors.length}).`);
  }
  return Object.freeze({ rows: cells, errors });
}

async function resolveImportPlan(db, clientId, parsed) {
  const [machinesResult, areasResult] = await Promise.all([
    db.query(`
      SELECT id, code, name_ar, name_en, maintenance_note, site_id, status, version
      FROM machines WHERE client_id=$1 AND deleted_at IS NULL
      ORDER BY (status='active') DESC, created_at, id
    `, [clientId]),
    db.query(`
      SELECT a.id, a.name, a.normalized_name, s.id AS site_id, s.name AS site_name
      FROM areas a LEFT JOIN sites s ON s.area_id=a.id
      WHERE a.client_id=$1 AND a.deleted_at IS NULL
    `, [clientId])
  ]);
  const machinesByCode = new Map();
  for (const machine of machinesResult.rows) if (!machinesByCode.has(machine.code.toUpperCase())) machinesByCode.set(machine.code.toUpperCase(), machine);
  const areasByName = new Map();
  const sitesByAreaName = new Map();
  for (const row of areasResult.rows) {
    areasByName.set(normalizeMachineFolderName(row.name), row);
    if (row.site_id) sitesByAreaName.set(`${row.id}:${normalizeMachineFolderName(row.site_name)}`, row.site_id);
  }
  const rows = parsed.rows.map((row) => {
    const existing = machinesByCode.get(row.code) ?? null;
    const areaKey = row.area ? normalizeMachineFolderName(row.area) : null;
    const area = areaKey ? areasByName.get(areaKey) ?? null : null;
    const site = area && row.site ? sitesByAreaName.get(`${area.id}:${normalizeMachineFolderName(row.site)}`) ?? null : null;
    const siteMatches = !row.site
      || (site !== null && site === existing?.site_id);
    const noteMatches = row.note === null || row.note === (existing?.maintenance_note ?? '');
    const unchanged = existing
      && (existing.name_ar ?? null) === row.nameAr
      && (existing.name_en ?? null) === row.nameEn
      && existing.status === row.status
      && siteMatches
      && noteMatches;
    return {
      ...row,
      action: existing ? (unchanged ? 'unchanged' : 'update') : 'create',
      existingMachineId: existing?.id ?? null,
      areaId: area?.id ?? null,
      siteId: site ?? existing?.site_id ?? null
    };
  });
  const importedCodes = new Set(rows.map((row) => row.code));
  const deactivateCandidates = machinesResult.rows
    .filter((machine) => machine.status === 'active' && !importedCodes.has(machine.code.toUpperCase()))
    .map((machine) => ({ id: machine.id, code: machine.code, nameAr: machine.name_ar ?? '' }));
  return { rows, deactivateCandidates, machinesByCode, areasByName, sitesByAreaName };
}

async function clientForImport(db, clientId) {
  const result = await db.query(`
    SELECT id, client_code, name, status FROM clients WHERE id=$1 AND deleted_at IS NULL
  `, [clientId]);
  if (!result.rows[0] || result.rows[0].status !== 'active') fail('MACHINE_IMPORT_CLIENT_INVALID', 409, 'العميل المختار غير نشط أو غير موجود.');
  return result.rows[0];
}

export async function previewMachineImport(db, principal, input) {
  requireAdmin(principal);
  if (!input || typeof input !== 'object' || !UUID_RE.test(input.clientId ?? '')) {
    fail('MACHINE_IMPORT_INPUT_INVALID', 400, 'بيانات معاينة استيراد الماكينات غير مكتملة.');
  }
  const client = await clientForImport(db, input.clientId);
  const parsed = await parseMachineImportRows(input);
  const plan = await resolveImportPlan(db, input.clientId, parsed);
  const summary = {
    total: plan.rows.length, create: 0, update: 0, unchanged: 0,
    errors: parsed.errors.length, deactivateCandidates: plan.deactivateCandidates.length
  };
  for (const row of plan.rows) summary[row.action] += 1;
  return Object.freeze({
    client: Object.freeze({ id: client.id, code: client.client_code, name: client.name }),
    summary: Object.freeze(summary),
    rows: Object.freeze(plan.rows.map((row) => Object.freeze({
      rowNumber: row.rowNumber, code: row.code, nameAr: row.nameAr, nameEn: row.nameEn,
      area: row.area, site: row.site, status: row.status, action: row.action, existingMachineId: row.existingMachineId
    }))),
    errors: Object.freeze(parsed.errors.map((error) => Object.freeze(error))),
    deactivateCandidates: Object.freeze(plan.deactivateCandidates.map((item) => Object.freeze(item)))
  });
}

export async function applyMachineImport(db, principal, input) {
  requireAdmin(principal);
  if (!input || typeof input !== 'object' || !UUID_RE.test(input.clientId ?? '') || !UUID_RE.test(input.operationId ?? '')) {
    fail('MACHINE_IMPORT_INPUT_INVALID', 400, 'بيانات تطبيق استيراد الماكينات غير مكتملة.');
  }
  const deactivateMissing = input.deactivateMissing === true;
  const parsed = await parseMachineImportRows(input);
  if (parsed.errors.length) {
    fail('MACHINE_IMPORT_HAS_ERRORS', 422, `الملف يحتوي على ${parsed.errors.length} صف غير صالح؛ صححه قبل التطبيق.`);
  }
  return db.transaction(async (tx) => {
    const client = await clientForImport(tx, input.clientId);
    await tx.query('SELECT id FROM clients WHERE id=$1 FOR UPDATE', [input.clientId]);
    const plan = await resolveImportPlan(tx, input.clientId, parsed);
    const areasByName = new Map(plan.areasByName);
    const sitesByAreaName = new Map(plan.sitesByAreaName);
    const summary = { created: 0, updated: 0, unchanged: 0, deactivated: 0 };
    const preservedIds = [];
    for (const row of plan.rows) {
      let areaId = row.areaId;
      if (row.area && !areaId) {
        areaId = randomUUID();
        await tx.query(`
          INSERT INTO areas (id, client_id, name, normalized_name, status, created_at, updated_at)
          VALUES ($1, $2, $3, $4, 'active', NOW(), NOW())
        `, [areaId, input.clientId, row.area, row.area.normalize('NFKC').toLowerCase()]);
        areasByName.set(normalizeMachineFolderName(row.area), { id: areaId, name: row.area });
      }
      let siteId = row.siteId;
      if (row.site && areaId) {
        const siteKey = `${areaId}:${normalizeMachineFolderName(row.site)}`;
        siteId = sitesByAreaName.get(siteKey) ?? null;
        if (!siteId) {
          siteId = randomUUID();
          await tx.query(`
            INSERT INTO sites (id, area_id, name, created_at, updated_at)
            VALUES ($1, $2, $3, NOW(), NOW())
          `, [siteId, areaId, row.site]);
          sitesByAreaName.set(siteKey, siteId);
        }
      }
      if (row.action === 'create') {
        await tx.query(`
          INSERT INTO machines (id, client_id, site_id, code, name_ar, name_en, maintenance_note, status, created_at, updated_at)
          VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, ''), $8, NOW(), NOW())
        `, [randomUUID(), input.clientId, siteId, row.code, row.nameAr, row.nameEn, row.note, row.status]);
        summary.created += 1;
      } else if (row.action === 'update') {
        const effectiveSite = row.area ? siteId : row.siteId;
        await tx.query(`
          UPDATE machines
          SET name_ar=$2, name_en=$3, site_id=$4, maintenance_note=COALESCE($5, maintenance_note),
              status=$6, updated_at=NOW(), version=version+1
          WHERE id=$1 AND client_id=$7 AND deleted_at IS NULL
        `, [row.existingMachineId, row.nameAr, row.nameEn, effectiveSite, row.note, row.status, input.clientId]);
        preservedIds.push(row.existingMachineId);
        summary.updated += 1;
      } else {
        preservedIds.push(row.existingMachineId);
        summary.unchanged += 1;
      }
    }
    let deactivated = [];
    if (deactivateMissing) {
      const result = await tx.query(`
        UPDATE machines
        SET status='inactive', updated_at=NOW(), version=version+1
        WHERE client_id=$1 AND status='active' AND deleted_at IS NULL AND NOT (code = ANY($2::text[]))
        RETURNING id, code
      `, [input.clientId, plan.rows.map((row) => row.code)]);
      deactivated = result.rows;
      summary.deactivated = deactivated.length;
    }
    await tx.query(`
      INSERT INTO audit_log (id, actor_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
      VALUES ($1, $2, $3, 'maintenance.machine_import.applied', 'client', $4, NOW(), $5::jsonb)
    `, [randomUUID(), principal.userId, input.operationId, input.clientId, JSON.stringify({
      ...summary, deactivateMissing, codes: plan.rows.map((row) => row.code),
      deactivatedCodes: deactivated.map((item) => item.code)
    })]);
    return Object.freeze({
      client: Object.freeze({ id: client.id, code: client.client_code, name: client.name }),
      summary: Object.freeze(summary),
      preservedIds: Object.freeze(preservedIds),
      deactivated: Object.freeze(deactivated.map((item) => Object.freeze({ id: item.id, code: item.code })))
    });
  });
}
