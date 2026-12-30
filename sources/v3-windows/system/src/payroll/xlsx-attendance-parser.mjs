import JSZip from 'jszip';
import { DomainError } from '../core/api-errors.mjs';

const MAX_XLSX_BYTES = 5 * 1024 * 1024;
const MAX_XML_CHARS = 8 * 1024 * 1024;

function decodeXml(str) {
  return String(str ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function excelSerialToIsoDate(serial) {
  const n = Number(serial);
  if (!Number.isFinite(n) || n < 1 || n > 100000) return null;
  // Excel epoch 1899-12-30 UTC (accounts for Excel 1900 leap-year bug)
  const ms = Date.UTC(1899, 11, 30) + Math.floor(n) * 86400 * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

function excelFractionToTime(val) {
  const s = String(val ?? '').trim();
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(s)) {
    const [hh, mm] = s.split(':');
    return `${hh.padStart(2, '0')}:${mm}`;
  }
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) return null;
  const frac = n >= 1 ? n - Math.floor(n) : n;
  const totalMin = Math.round(frac * 24 * 60);
  const hh = Math.floor(totalMin / 60) % 24;
  const mm = totalMin % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function colLettersToIndex(ref) {
  const letters = String(ref ?? '').replace(/\d+/g, '').toUpperCase();
  let idx = 0;
  for (const ch of letters) {
    idx = idx * 26 + (ch.charCodeAt(0) - 64);
  }
  return idx > 0 ? idx - 1 : 0;
}

function parseSharedStrings(xml) {
  const out = [];
  if (!xml) return out;
  const siMatches = xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/gi);
  for (const m of siMatches) {
    const texts = [...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi)].map((t) => decodeXml(t[1]));
    out.push(texts.join(''));
  }
  return out;
}

/**
 * Pure offline XLSX attendance workbook parser using the already-installed JSZip dependency.
 * Reads the first worksheet (`xl/worksheets/sheet1.xml`) and shared strings (`xl/sharedStrings.xml`).
 * Columns expected: [employeeId, workDate (YYYY-MM-DD or Excel serial), checkIn (optional), checkOut (optional)].
 */
export async function parseAttendanceXlsxBuffer(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input ?? []);
  if (buffer.length === 0) {
    throw new DomainError('XLSX_EMPTY', 400, 'ملف Excel فارغ.');
  }
  if (buffer.length > MAX_XLSX_BYTES) {
    throw new DomainError('XLSX_TOO_LARGE', 413, 'حجم ملف Excel يتجاوز الحد المسموح (5 ميجابايت).');
  }

  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new DomainError('XLSX_INVALID', 400, 'ملف Excel غير صالح أو تالف.');
  }

  const sheetFile = zip.file('xl/worksheets/sheet1.xml')
    || Object.values(zip.files).find((f) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(f.name));
  if (!sheetFile) {
    throw new DomainError('XLSX_SHEET_MISSING', 400, 'لم يتم العثور على ورقة بيانات داخل ملف Excel.');
  }

  const sheetXml = await sheetFile.async('string');
  if (sheetXml.length > MAX_XML_CHARS) {
    throw new DomainError('XLSX_TOO_LARGE', 413, 'محتوى ورقة Excel يتجاوز الحد الآمن.');
  }
  const sstFile = zip.file('xl/sharedStrings.xml');
  const sharedStrings = sstFile ? parseSharedStrings(await sstFile.async('string')) : [];

  const rows = [];
  const skipped = [];
  const rowMatches = [...sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi)];

  for (let ri = 0; ri < rowMatches.length; ri += 1) {
    const cells = [];
    const cellMatches = rowMatches[ri][1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/gi);
    for (const cm of cellMatches) {
      const attrs = cm[1];
      const inner = cm[2];
      const refMatch = attrs.match(/\br="([A-Z]+\d+)"/i);
      const typeMatch = attrs.match(/\bt="([^"]+)"/i);
      const colIdx = refMatch ? colLettersToIndex(refMatch[1]) : cells.length;
      const cellType = typeMatch ? typeMatch[1] : '';
      let value = '';
      if (cellType === 's') {
        const vm = inner.match(/<v>([^<]*)<\/v>/i);
        const sIdx = vm ? Number(vm[1]) : -1;
        value = sharedStrings[sIdx] ?? '';
      } else if (cellType === 'inlineStr') {
        value = [...inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi)].map((t) => decodeXml(t[1])).join('');
      } else {
        const vm = inner.match(/<v>([^<]*)<\/v>/i);
        value = vm ? decodeXml(vm[1]) : '';
      }
      cells[colIdx] = String(value).trim();
    }

    const empId = cells[0] || '';
    const rawDate = cells[1] || '';
    if (ri === 0 && /employee|موظف|id/i.test(empId)) continue;
    if (!empId && !rawDate) continue;

    const workDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : excelSerialToIsoDate(rawDate);
    if (!empId || !workDate) {
      skipped.push({ rowNumber: ri + 1, reason: 'معرّف الموظف أو التاريخ غير صالح.' });
      continue;
    }

    const checkIn = cells[2] ? excelFractionToTime(cells[2]) : null;
    const checkOut = cells[3] ? excelFractionToTime(cells[3]) : null;
    rows.push({ employeeId: empId, workDate, checkIn, checkOut });
  }

  return Object.freeze({ rows: Object.freeze(rows), skipped: Object.freeze(skipped) });
}
