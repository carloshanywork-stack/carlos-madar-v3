import { randomUUID, createHash } from 'node:crypto';
import { extname } from 'node:path';
import JSZip from 'jszip';
import sharp from 'sharp';
import { DomainError } from '../core/api-errors.mjs';

export const TRIP_PHOTO_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif']);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_ZIP_BYTES = 120 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 20000;
const MAX_ZIP_FILE_BYTES = 50 * 1024 * 1024;
const MAX_ZIP_UNCOMPRESSED_BYTES = 500 * 1024 * 1024;
const COMMON_MACHINE_FOLDER_WORDS = new Set(['atm', 'ماكينه', 'ماكينات', 'فرع']);

function fail(code, status, message) {
  throw new DomainError(code, status, message);
}

export function normalizeMachineFolderName(value, { ignoreCommonWords = true } = {}) {
  const normalized = String(value ?? '')
    .replace(/[٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .normalize('NFKC')
    .toLocaleLowerCase('ar')
    .replace(/[أإآٱ]/gu, 'ا')
    .replace(/[ىئ]/gu, 'ي')
    .replace(/ة/gu, 'ه')
    .replace(/[\u0640\u064B-\u065F\u0670]/gu, '')
    .replace(/([\p{L}])(\p{N})/gu, '$1 $2')
    .replace(/(\p{N})(\p{L})/gu, '$1 $2')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  const tokens = normalized.split(/\s+/u).filter(Boolean);
  return tokens.filter((token) => !ignoreCommonWords || !COMMON_MACHINE_FOLDER_WORDS.has(token)).join('');
}

export function matchMachineFolder(folderName, machines) {
  const raw = String(folderName ?? '').trim();
  if (!raw || !Array.isArray(machines) || !machines.length) return null;
  const splitTokens = (value) => String(value ?? '')
    .replace(/[٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/([\p{L}])(\p{N})/gu, '$1 $2')
    .replace(/(\p{N})(\p{L})/gu, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .map((token) => token.trim())
    .filter(Boolean);
  const normalizeToken = (value) => normalizeMachineFolderName(value);
  const tokens = splitTokens(raw);
  const normalizedTokens = tokens.map(normalizeToken).filter(Boolean);
  const rawNormalizedTokens = tokens.map((token) => normalizeMachineFolderName(token, { ignoreCommonWords: false }));
  const hasTokenSequence = (sequence) => sequence.length > 0
    && sequence.length <= normalizedTokens.length
    && normalizedTokens.some((_, start) => sequence.every((token, offset) => normalizedTokens[start + offset] === normalizeToken(token)));
  const exactTokenMatches = machines.filter((machine) => {
    const code = String(machine.code ?? '').trim();
    if (!code) return false;
    const normalizedCode = normalizeToken(code);
    if (normalizedCode && normalizedTokens.includes(normalizedCode)) return true;
    const codeTokens = splitTokens(code).map(normalizeToken).filter(Boolean);
    if (hasTokenSequence(codeTokens)) return true;
    if (/^\d+$/u.test(code)) {
      const numericCode = Number.parseInt(code, 10);
      return Number.isFinite(numericCode) && tokens.some((token) => /^\d+$/u.test(token) && Number.parseInt(token, 10) === numericCode);
    }
    return false;
  });
  if (exactTokenMatches.length === 1) return exactTokenMatches[0];
  if (exactTokenMatches.length > 1) return null;
  const normalizedFolder = normalizeMachineFolderName(raw);
  if (!normalizedFolder) return null;
  const exactNameMatches = machines.filter((machine) => [machine.name_ar, machine.name_en, machine.nameAr, machine.nameEn]
    .some((name) => normalizeMachineFolderName(name) === normalizedFolder));
  if (exactNameMatches.length === 1) return exactNameMatches[0];
  const containedNameMatches = machines.filter((machine) => [machine.name_ar, machine.name_en, machine.nameAr, machine.nameEn]
    .some((name) => {
      const normalizedName = normalizeMachineFolderName(name);
      return normalizedName.length >= 4 && (normalizedFolder.includes(normalizedName) || normalizedName.includes(normalizedFolder));
    }));
  return containedNameMatches.length === 1 ? containedNameMatches[0] : null;
}

export function matchMachineFolderGroups(folderNames, machines) {
  const firstFolderByMachine = new Map();
  return folderNames.map((folderName) => {
    const machine = matchMachineFolder(folderName, machines);
    if (!machine) return { folderName, machine: null, duplicate: false };
    const original = firstFolderByMachine.get(machine.id);
    if (original) return { folderName, machine: null, duplicate: true, duplicateMachine: machine, duplicateOfFolder: original };
    firstFolderByMachine.set(machine.id, folderName);
    return { folderName, machine, duplicate: false };
  });
}

export function safeZipPath(filename) {
  if (typeof filename !== 'string' || !filename || filename.includes('\\') || filename.includes('\0') || filename.startsWith('/')) {
    fail('TRIP_ZIP_UNSAFE_PATH', 400, 'أرشيف الرحلة يحتوي على مسار ملف غير آمن.');
  }
  const clean = filename.endsWith('/') ? filename.slice(0, -1) : filename;
  const segments = clean.split('/');
  if (!segments.length || segments.some((segment) => !segment || segment === '.' || segment === '..' || segment.includes(':'))) {
    fail('TRIP_ZIP_UNSAFE_PATH', 400, 'أرشيف الرحلة يحتوي على مسار ملف غير آمن.');
  }
  return { clean, segments };
}

function parseExifDate(exif) {
  if (!Buffer.isBuffer(exif) || exif.length < 14) return null;
  const header = exif.indexOf(Buffer.from('Exif\0\0'));
  const base = header >= 0 ? header + 6 : 0;
  const byteOrder = exif.subarray(base, base + 2).toString('ascii');
  if (byteOrder !== 'II' && byteOrder !== 'MM') return null;
  const littleEndian = byteOrder === 'II';
  const read16 = (offset) => offset >= 0 && offset + 2 <= exif.length
    ? (littleEndian ? exif.readUInt16LE(offset) : exif.readUInt16BE(offset)) : null;
  const read32 = (offset) => offset >= 0 && offset + 4 <= exif.length
    ? (littleEndian ? exif.readUInt32LE(offset) : exif.readUInt32BE(offset)) : null;
  if (read16(base + 2) !== 42) return null;
  const ifd0Offset = read32(base + 4);
  if (ifd0Offset === null) return null;
  const entriesAt = (relativeOffset) => {
    const start = base + relativeOffset;
    const count = read16(start);
    if (count === null || count > 4096 || start + 2 + count * 12 > exif.length) return [];
    return Array.from({ length: count }, (_, index) => start + 2 + index * 12);
  };
  const tagValue = (entryOffset) => {
    const tag = read16(entryOffset);
    const type = read16(entryOffset + 2);
    const count = read32(entryOffset + 4);
    if (type !== 2 || !count || count > 128) return null;
    const valueOffset = count <= 4 ? null : read32(entryOffset + 8);
    if (count > 4 && valueOffset === null) return null;
    const dataOffset = count <= 4 ? entryOffset + 8 : base + valueOffset;
    if (!Number.isFinite(dataOffset) || dataOffset < 0 || dataOffset + count > exif.length) return null;
    return { tag, value: exif.subarray(dataOffset, dataOffset + count).toString('ascii').replace(/\0.*$/, '') };
  };
  const ifd0 = entriesAt(ifd0Offset);
  const dateTime = ifd0.map(tagValue).find((item) => item?.tag === 0x0132)?.value;
  const exifPointerEntry = ifd0.find((entryOffset) => read16(entryOffset) === 0x8769);
  const exifOffset = exifPointerEntry ? read32(exifPointerEntry + 8) : null;
  const originalDate = exifOffset === null ? null
    : entriesAt(exifOffset).map(tagValue).find((item) => item?.tag === 0x9003 || item?.tag === 0x9004)?.value;
  return parseExifTimestamp(originalDate || dateTime);
}

function parseExifTimestamp(value) {
  const match = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(value ?? '');
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match.map(Number);
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

export function filenameTimestamp(filename) {
  const patterns = [
    /(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})[T _-](\d{2})[-:.](\d{2})[-:.](\d{2})/,
    /(20\d{2})(\d{2})(\d{2})[-_](\d{2})(\d{2})(\d{2})/,
    /(20\d{2})[-_.](\d{2})[-_.](\d{2})/
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(filename);
    if (!match) continue;
    const parts = match.slice(1).map(Number);
    const [year, month, day, hour = 0, minute = 0, second = 0] = parts;
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) continue;
    const date = Date.UTC(year, month - 1, day, hour, minute, second);
    if (Number.isFinite(date)) return date;
  }
  return null;
}

export async function photoTimestamp({ buffer, name, modifiedAt }) {
  let exifTimestamp = null;
  try {
    const metadata = await sharp(Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer ?? []), { failOn: 'none' }).metadata();
    exifTimestamp = parseExifDate(metadata.exif);
  } catch { /* keep original bytes; fallback to filename or mtime */ }
  return exifTimestamp ?? filenameTimestamp(name) ?? (Number.isFinite(modifiedAt) ? modifiedAt : 0);
}

function phaseFromSegment(segment) {
  const value = normalizeMachineFolderName(segment);
  if (['before', 'قبل', 'قبلالصيانة'].includes(value)) return 'before';
  if (['after', 'بعد', 'بعدالصيانة'].includes(value)) return 'after';
  return null;
}

function phaseFromFilename(filename) {
  const value = normalizeMachineFolderName(filename);
  if (/^(before|قبل)(?:\d|[a-z])/.test(value) || value === 'before' || value.startsWith('قبل')) return 'before';
  if (/^(after|بعد)(?:\d|[a-z])/.test(value) || value === 'after' || value.startsWith('بعد')) return 'after';
  if (/^01/.test(value)) return 'before';
  if (/^02/.test(value)) return 'after';
  return null;
}

export async function classifyMachinePhotos(photos) {
  const before = [];
  const after = [];
  const unspecified = [];
  for (const photo of photos) {
    const segments = String(photo.machineRelativePath ?? photo.relativePath ?? '').split('/').filter(Boolean);
    const nestedPhase = segments.slice(0, -1).map(phaseFromSegment).find(Boolean);
    if (nestedPhase) {
      (nestedPhase === 'before' ? before : after).push(photo);
      continue;
    }
    const filenamePhase = phaseFromFilename(photo.name);
    if (filenamePhase) {
      (filenamePhase === 'before' ? before : after).push(photo);
      continue;
    }
    unspecified.push({ photo, timestamp: await photoTimestamp(photo) });
  }
  unspecified.sort((a, b) => a.timestamp - b.timestamp || String(a.photo.relativePath).localeCompare(String(b.photo.relativePath)));
  let beforeCount = Math.ceil(unspecified.length / 2);
  if (beforeCount > 0 && beforeCount < unspecified.length
      && unspecified[beforeCount - 1].timestamp === unspecified[beforeCount].timestamp) {
    const tiedTimestamp = unspecified[beforeCount].timestamp;
    while (beforeCount < unspecified.length && unspecified[beforeCount].timestamp === tiedTimestamp) beforeCount += 1;
  }
  unspecified.forEach(({ photo }, index) => (index < beforeCount ? before : after).push(photo));
  return { before, after };
}

function mimeTypeFor(name) {
  const ext = extname(name).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.heic') return 'image/heic';
  if (ext === '.heif') return 'image/heif';
  return 'image/jpeg';
}

export async function readTripZip(input) {
  const source = Buffer.isBuffer(input) ? input : Buffer.from(input ?? []);
  if (!source.length) fail('TRIP_ZIP_INVALID', 400, 'ملف أرشيف الرحلة مطلوب وغير صالح.');
  if (source.length > MAX_ZIP_BYTES) fail('TRIP_ZIP_TOO_LARGE', 413, 'حجم أرشيف الرحلة أكبر من الحد الآمن.');
  let zip;
  try {
    zip = await JSZip.loadAsync(source, { checkCRC32: true, createFolders: false });
  } catch {
    fail('TRIP_ZIP_INVALID', 400, 'تعذر فتح أرشيف الرحلة؛ الملف تالف أو غير صالح.');
  }
  const entries = Object.values(zip.files);
  if (entries.length > MAX_ZIP_ENTRIES) fail('TRIP_ZIP_TOO_LARGE', 413, 'أرشيف الرحلة يحتوي على عدد ملفات أكبر من الحد الآمن.');
  const files = [];
  let uncompressedBytes = 0;
  for (const entry of entries) {
    const { clean, segments } = safeZipPath(entry.name);
    const unixMode = ((Number(entry.unixPermissions) & 0xffff) >>> 0);
    if ((unixMode & 0o170000) === 0o120000) fail('TRIP_ZIP_SYMLINK', 400, 'الروابط الرمزية غير مسموحة داخل أرشيف الرحلة.');
    if (entry.dir || entry.name.endsWith('/')) continue;
    if (segments.some((segment) => segment.toLocaleLowerCase('en') === '.incoming')) continue;
    const extension = extname(clean).toLowerCase();
    if (!TRIP_PHOTO_EXTENSIONS.has(extension)) continue;
    const declaredSize = Number(entry._data?.uncompressedSize ?? 0);
    if (declaredSize > MAX_ZIP_FILE_BYTES) fail('TRIP_ZIP_TOO_LARGE', 413, 'إحدى صور أرشيف الرحلة أكبر من الحد الآمن.');
    const buffer = await entry.async('nodebuffer');
    if (buffer.length > MAX_ZIP_FILE_BYTES) fail('TRIP_ZIP_TOO_LARGE', 413, 'إحدى صور أرشيف الرحلة أكبر من الحد الآمن.');
    uncompressedBytes += buffer.length;
    if (uncompressedBytes > MAX_ZIP_UNCOMPRESSED_BYTES) fail('TRIP_ZIP_TOO_LARGE', 413, 'أرشيف الرحلة يتجاوز حد الحجم بعد الفك.');
    const modifiedAt = entry.date instanceof Date && Number.isFinite(entry.date.getTime()) ? entry.date.getTime() : null;
    files.push({ relativePath: clean, name: segments.at(-1), segments, buffer, modifiedAt });
  }
  return Object.freeze({ files: Object.freeze(files), totalUncompressedBytes: uncompressedBytes });
}

export async function ensureMaintenanceV2Schema(db) {
  if (!db || typeof db.query !== 'function') throw new TypeError('database adapter requires query()');
  const statements = [
    'ALTER TABLE maintenance_cards ADD COLUMN IF NOT EXISTS public_note TEXT',
    'ALTER TABLE report_versions DROP CONSTRAINT IF EXISTS report_versions_report_kind_check',
    "ALTER TABLE report_versions ADD CONSTRAINT report_versions_report_kind_check CHECK (report_kind IN ('pdf', 'powerpoint', 'docx'))",
    `CREATE TABLE IF NOT EXISTS maintenance_unmatched_folders (
      id UUID PRIMARY KEY,
      client_id UUID NOT NULL REFERENCES clients(id),
      order_id UUID NOT NULL REFERENCES maintenance_orders(id),
      month TEXT NOT NULL CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
      folder_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      phase TEXT NOT NULL CHECK (phase IN ('before', 'after')),
      photo_count INTEGER NOT NULL DEFAULT 0 CHECK (photo_count >= 0),
      status TEXT NOT NULL CHECK (status IN ('pending', 'linked', 'ignored')),
      linked_card_id UUID REFERENCES maintenance_cards(id),
      linked_by UUID REFERENCES users(id),
      linked_at TIMESTAMPTZ,
      storage_manifest JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(storage_manifest) = 'array'),
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
      UNIQUE (order_id, folder_name)
    )`
  ];
  for (const sql of statements) await db.query(sql);
}

function requireAdmin(principal) {
  if (!principal || principal.role !== 'admin' || !Array.isArray(principal.permissionCodes)
      || !principal.permissionCodes.includes('maintenance.manage')
      || !UUID_RE.test(principal.userId ?? '')) {
    throw new DomainError('MAINTENANCE_FORBIDDEN', 403, 'إدارة مجلدات الصيانة متاحة لأدمن الصيانة فقط.');
  }
}

async function orderContext(tx, orderId) {
  const result = await tx.query(`
    SELECT mo.id AS order_id, mo.cycle_id, mc.client_id, mc.month, c.name AS client_name
    FROM maintenance_orders mo
    JOIN maintenance_cycles mc ON mc.id=mo.cycle_id
    JOIN clients c ON c.id=mc.client_id
    WHERE mo.id=$1 AND mo.deleted_at IS NULL
  `, [orderId]);
  const order = result.rows[0];
  if (!order) fail('MAINTENANCE_ORDER_NOT_FOUND', 404, 'أمر الصيانة غير موجود.');
  const machines = await tx.query(`
    SELECT m.id, m.code, m.name_ar, m.name_en, m.site_id, s.area_id, a.name AS area_name
    FROM machines m
    JOIN sites s ON s.id=m.site_id
    JOIN areas a ON a.id=s.area_id
    JOIN order_areas oa ON oa.area_id=a.id AND oa.order_id=$2
    WHERE m.client_id=$1 AND m.status='active' AND m.deleted_at IS NULL
    ORDER BY a.normalized_name, m.code
  `, [order.client_id, order.order_id]);
  return { order, machines: machines.rows };
}

async function ensureCard(tx, orderId, machineId) {
  const existing = await tx.query(`
    SELECT id FROM maintenance_cards
    WHERE order_id=$1 AND machine_id=$2 AND deleted_at IS NULL
    ORDER BY created_at, id LIMIT 1
  `, [orderId, machineId]);
  if (existing.rows[0]) return existing.rows[0].id;
  const cardId = randomUUID();
  await tx.query(`
    INSERT INTO maintenance_cards (id, order_id, machine_id, status, permit_required, created_at, updated_at)
    VALUES ($1, $2, $3, 'pending', FALSE, NOW(), NOW())
  `, [cardId, orderId, machineId]);
  return cardId;
}

async function storeFileRecord(tx, principal, stored) {
  const existing = await tx.query('SELECT id FROM files WHERE sha256=$1 AND byte_size=$2', [stored.sha256, stored.byteSize]);
  let fileId = existing.rows[0]?.id;
  if (!fileId) {
    fileId = randomUUID();
    await tx.query(`
      INSERT INTO files (id, sha256, byte_size, mime_type, display_name, scan_state, created_by, created_at)
      VALUES ($1, $2, $3, $4, $5, 'accepted', $6, NOW())
    `, [fileId, stored.sha256, stored.byteSize, stored.mimeType, stored.displayName, principal.userId]);
  }
  const location = await tx.query(`
    SELECT id FROM file_locations WHERE storage_target='v3_local_encrypted' AND relative_key=$1
  `, [stored.relativeKey]);
  if (!location.rows[0]) {
    await tx.query(`
      INSERT INTO file_locations (id, file_id, storage_target, relative_key, verified_at, verified_sha256, status)
      VALUES ($1, $2, 'v3_local_encrypted', $3, NOW(), $4, 'verified')
    `, [randomUUID(), fileId, stored.relativeKey, stored.sha256]);
  }
  return fileId;
}

export async function importTripZip(db, fileStore, principal, input) {
  requireAdmin(principal);
  if (!fileStore || typeof fileStore.put !== 'function') fail('TRIP_ZIP_STORE_UNAVAILABLE', 503, 'مخزن الملفات المشفر غير متاح لرفع مجلدات الرحلة.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('TRIP_ZIP_INPUT_INVALID', 400, 'بيانات رفع أرشيف الرحلة غير مكتملة.');
  if (!UUID_RE.test(input.operationId ?? '') || !UUID_RE.test(input.orderId ?? '')) {
    fail('TRIP_ZIP_INPUT_INVALID', 400, 'معرّف عملية أو أمر الصيانة غير صالح.');
  }
  const archiveBytes = Buffer.isBuffer(input.zipBuffer)
    ? input.zipBuffer
    : Buffer.from(String(input.contentBase64 ?? ''), 'base64');
  if (!archiveBytes.length) fail('TRIP_ZIP_INVALID', 400, 'ملف أرشيف الرحلة مطلوب وغير صالح.');
  if (typeof db.transaction !== 'function') throw new TypeError('trip folder import requires transaction(callback)');
  await ensureMaintenanceV2Schema(db);
  const parsed = await readTripZip(archiveBytes);
  if (!parsed.files.length) fail('TRIP_ZIP_EMPTY', 400, 'أرشيف الرحلة لا يحتوي على صور مدعومة.');

  const context = await db.transaction((tx) => orderContext(tx, input.orderId));
  const folderMap = new Map();
  for (const file of parsed.files) {
    if (file.segments.length < 2) continue;
    const folderName = file.segments[0];
    const list = folderMap.get(folderName) ?? [];
    list.push({
      ...file,
      machineRelativePath: file.segments.slice(1).join('/'),
      machineFolderName: folderName
    });
    folderMap.set(folderName, list);
  }
  if (!folderMap.size) fail('TRIP_ZIP_EMPTY', 400, 'أرشيف الرحلة لازم يحتوي على مجلدات ماكينات بداخلها صور.');
  const matches = matchMachineFolderGroups([...folderMap.keys()], context.machines);
  const importedSources = [];
  const unmatched = [];
  let matchedFolderCount = 0;
  for (const match of matches) {
    const photos = folderMap.get(match.folderName) ?? [];
    const classified = await classifyMachinePhotos(photos);
    for (const [phase, list] of [['before', classified.before], ['after', classified.after]]) {
      for (const photo of list) {
        const stored = await fileStore.put(photo.buffer);
        const entry = {
          folderName: match.folderName,
          machine: match.machine,
          phase,
          sha256: stored.sha256,
          byteSize: stored.byteSize,
          relativeKey: stored.relativeKey,
          mimeType: mimeTypeFor(photo.name),
          displayName: photo.name,
          originalPath: photo.relativePath
        };
        if (match.machine) importedSources.push(entry);
        else unmatched.push(entry);
      }
    }
    if (match.machine) matchedFolderCount += 1;
  }
  const unmatchedSummary = await db.transaction(async (tx) => {
    const cardByMachine = new Map();
    const cardPositions = new Map();
    const touchedCards = new Set();
    let importedPhotos = 0;
    for (const entry of importedSources) {
      let cardId = cardByMachine.get(entry.machine.id);
      if (!cardId) {
        cardId = await ensureCard(tx, input.orderId, entry.machine.id);
        cardByMachine.set(entry.machine.id, cardId);
      }
      const fileId = await storeFileRecord(tx, principal, entry);
      const position = cardPositions.get(cardId) ?? { before: 0, after: 0 };
      const displayPosition = position[entry.phase];
      position[entry.phase] += 1;
      cardPositions.set(cardId, position);
      await tx.query(`
        INSERT INTO file_links (id, file_id, entity_type, entity_id, role, display_position, rotation_angle, created_by, created_at)
        VALUES ($1, $2, 'maintenance_card', $3, $4, $5, 0, $6, NOW())
      `, [randomUUID(), fileId, cardId, entry.phase, displayPosition, principal.userId]);
      touchedCards.add(cardId);
      importedPhotos += 1;
    }
    const unmatchedFolders = new Map();
    for (const entry of unmatched) {
      const list = unmatchedFolders.get(entry.folderName) ?? [];
      list.push({
        sha256: entry.sha256,
        byteSize: entry.byteSize,
        relativeKey: entry.relativeKey,
        mimeType: entry.mimeType,
        displayName: entry.displayName,
        originalPath: entry.originalPath,
        phase: entry.phase
      });
      unmatchedFolders.set(entry.folderName, list);
    }
    let unmatchedFolderCount = 0;
    for (const [folderName, manifest] of unmatchedFolders) {
      const phase = manifest[0]?.phase === 'after' ? 'after' : 'before';
      const existing = await tx.query(`
        SELECT id FROM maintenance_unmatched_folders WHERE order_id=$1 AND folder_name=$2
      `, [input.orderId, folderName]);
      if (existing.rows[0]) {
        await tx.query(`
          UPDATE maintenance_unmatched_folders
          SET normalized_name=$2, phase=$3, photo_count=$4, status='pending', linked_card_id=NULL,
              linked_by=NULL, linked_at=NULL, storage_manifest=$5::jsonb, updated_at=NOW(), version=version+1
          WHERE id=$1
        `, [existing.rows[0].id, normalizeMachineFolderName(folderName), phase, manifest.length, JSON.stringify(manifest)]);
      } else {
        await tx.query(`
          INSERT INTO maintenance_unmatched_folders
            (id, client_id, order_id, month, folder_name, normalized_name, phase, photo_count, status, storage_manifest, created_at, updated_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9::jsonb, NOW(), NOW())
        `, [randomUUID(), context.order.client_id, input.orderId, context.order.month, folderName,
          normalizeMachineFolderName(folderName), phase, manifest.length, JSON.stringify(manifest)]);
      }
      unmatchedFolderCount += 1;
    }
    await tx.query(`
      INSERT INTO audit_log (id, actor_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
      VALUES ($1, $2, $3, 'maintenance.trip_folder.imported', 'maintenance_order', $4, NOW(), $5::jsonb)
    `, [randomUUID(), principal.userId, input.operationId, input.orderId, JSON.stringify({
      fileName: typeof input.fileName === 'string' ? input.fileName.slice(0, 200) : null,
      matchedFolders: matchedFolderCount,
      unmatchedFolders: unmatchedFolderCount,
      importedPhotos,
      cardsTouched: touchedCards.size,
      unmatchedPhotoCount: unmatched.length
    })]);
    return { unmatchedFolderCount, importedPhotos, cardsTouched: touchedCards.size };
  });
  return Object.freeze({
    orderId: input.orderId,
    clientId: context.order.client_id,
    month: context.order.month,
    matchedFolders: matchedFolderCount,
    unmatchedFolders: unmatchedSummary.unmatchedFolderCount,
    importedPhotos: unmatchedSummary.importedPhotos,
    unmatchedPhotos: unmatched.length,
    cardsTouched: unmatchedSummary.cardsTouched
  });
}

function folderProjection(row) {
  return Object.freeze({
    id: row.id,
    clientId: row.client_id,
    orderId: row.order_id,
    month: row.month,
    folderName: row.folder_name,
    normalizedName: row.normalized_name,
    phase: row.phase,
    photoCount: Number(row.photo_count),
    status: row.status,
    linkedCardId: row.linked_card_id,
    linkedBy: row.linked_by,
    linkedAt: row.linked_at,
    manifest: Array.isArray(row.storage_manifest) ? row.storage_manifest : [],
    version: Number(row.version)
  });
}

export async function listUnmatchedFolders(db, principal, orderId) {
  requireAdmin(principal);
  if (!UUID_RE.test(orderId ?? '')) fail('MAINTENANCE_ORDER_ID_INVALID', 400, 'معرّف أمر الصيانة غير صالح.');
  await ensureMaintenanceV2Schema(db);
  const result = await db.query(`
    SELECT * FROM maintenance_unmatched_folders WHERE order_id=$1 ORDER BY folder_name, id
  `, [orderId]);
  return Object.freeze(result.rows.map(folderProjection));
}

export async function linkUnmatchedFolder(db, principal, folderId, input) {
  requireAdmin(principal);
  if (!UUID_RE.test(folderId ?? '') || !input || typeof input !== 'object'
      || !UUID_RE.test(input.operationId ?? '') || !UUID_RE.test(input.machineId ?? '')) {
    fail('UNMATCHED_FOLDER_INPUT_INVALID', 400, 'بيانات ربط المجلد غير المطابق غير صالحة.');
  }
  await ensureMaintenanceV2Schema(db);
  return db.transaction(async (tx) => {
    const folderResult = await tx.query('SELECT * FROM maintenance_unmatched_folders WHERE id=$1 FOR UPDATE', [folderId]);
    const folder = folderResult.rows[0];
    if (!folder) fail('UNMATCHED_FOLDER_NOT_FOUND', 404, 'المجلد غير المطابق غير موجود.');
    if (folder.status === 'linked') fail('UNMATCHED_FOLDER_ALREADY_LINKED', 409, 'المجلد ده مربوط بخطوة سابقة بالفعل.');
    const context = await orderContext(tx, folder.order_id);
    const machine = await tx.query(`
      SELECT m.id FROM machines m
      JOIN sites s ON s.id=m.site_id
      JOIN areas a ON a.id=s.area_id
      JOIN order_areas oa ON oa.area_id=a.id AND oa.order_id=$2
      WHERE m.id=$1 AND m.client_id=$3 AND m.status='active' AND m.deleted_at IS NULL
    `, [input.machineId, folder.order_id, context.order.client_id]);
    if (!machine.rows[0]) fail('UNMATCHED_FOLDER_MACHINE_OUT_OF_SCOPE', 409, 'الماكينة المختارة لازم تكون نشطة وتابعة لمناطق أمر الصيانة والعميل نفسه.');
    const cardId = await ensureCard(tx, folder.order_id, input.machineId);
    const manifest = Array.isArray(folder.storage_manifest) ? folder.storage_manifest : [];
    const positions = await tx.query(`
      SELECT role, COALESCE(MAX(display_position), -1)::int AS max_position
      FROM file_links WHERE entity_type='maintenance_card' AND entity_id=$1 AND deleted_at IS NULL
      GROUP BY role
    `, [cardId]);
    const nextPosition = { before: 0, after: 0 };
    for (const row of positions.rows) nextPosition[row.role] = Number(row.max_position) + 1;
    for (const entry of manifest) {
      const phase = entry.phase === 'after' ? 'after' : 'before';
      const relativeKey = entry.relativeKey ?? `${String(entry.sha256).slice(0, 2)}/${entry.sha256}.m3f`;
      const fileId = await storeFileRecord(tx, principal, {
        sha256: entry.sha256,
        byteSize: Number(entry.byteSize),
        mimeType: entry.mimeType ?? 'image/jpeg',
        displayName: entry.displayName ?? 'photo.jpg',
        relativeKey
      });
      const position = nextPosition[phase];
      nextPosition[phase] += 1;
      await tx.query(`
        INSERT INTO file_links (id, file_id, entity_type, entity_id, role, display_position, rotation_angle, created_by, created_at)
        VALUES ($1, $2, 'maintenance_card', $3, $4, $5, 0, $6, NOW())
      `, [randomUUID(), fileId, cardId, phase, position, principal.userId]);
    }
    const updated = await tx.query(`
      UPDATE maintenance_unmatched_folders
      SET status='linked', linked_card_id=$2, linked_by=$3, linked_at=NOW(), updated_at=NOW(), version=version+1
      WHERE id=$1 RETURNING *
    `, [folderId, cardId, principal.userId]);
    await tx.query(`
      INSERT INTO audit_log (id, actor_id, operation_id, action, entity_type, entity_id, occurred_at, before_data, after_data)
      VALUES ($1, $2, $3, 'maintenance.unmatched_folder.linked', 'maintenance_unmatched_folder', $4, NOW(), $5::jsonb, $6::jsonb)
    `, [randomUUID(), principal.userId, input.operationId, folderId,
      JSON.stringify({ status: folder.status, linkedCardId: folder.linked_card_id }),
      JSON.stringify({ status: 'linked', linkedCardId: cardId, machineId: input.machineId, photoCount: manifest.length })]);
    return Object.freeze({ ...folderProjection(updated.rows[0]), linkedPhotoCount: manifest.length });
  });
}

export function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}
