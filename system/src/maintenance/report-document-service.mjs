import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import sharp from 'sharp';
import { DomainError } from '../core/api-errors.mjs';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const V3_ROOT = resolve(MODULE_DIR, '../..');
const FONT_PATH = resolve(V3_ROOT, 'assets/fonts/NotoNaskhArabic-Regular.ttf');
const BROWSER_PATH = resolve(V3_ROOT, '.tools/playwright-browsers');
const MAX_PHOTOS = 250;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_PHOTO_BYTES = 50 * 1024 * 1024;
const MAX_PIXELS = 20_000_000;
const MAX_PDF_BYTES = 80 * 1024 * 1024;
const MAX_POWERPOINT_CARDS = 1000;
const MAX_POWERPOINT_SLIDES = 1500;

process.env.PLAYWRIGHT_BROWSERS_PATH = BROWSER_PATH;
const { chromium } = await import('playwright');

function fail(code, status, message) {
  throw new DomainError(code, status, message);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function formatReportMonth(value) {
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return 'غير محدد';
  const date = new Date(`${value}-01T00:00:00.000Z`);
  return new Intl.DateTimeFormat('ar-EG', { calendar: 'gregory', numberingSystem: 'latn', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

function formatReportDateTime(value) {
  if (typeof value !== 'string' || !value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'غير محدد';
  return new Intl.DateTimeFormat('ar-EG', {
    calendar: 'gregory', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo'
  }).format(date);
}

function localizedEnum(value, labels) {
  return typeof value === 'string' && Object.hasOwn(labels, value) ? labels[value] : 'غير محدد';
}

const CARD_STATUS_LABELS = Object.freeze({
  pending: 'معلق', assigned: 'مُسند', in_progress: 'قيد التنفيذ', visited: 'تمت الزيارة',
  completed: 'مكتمل', deferred: 'مؤجل', cancelled: 'ملغي'
});
const VISIT_OUTCOME_LABELS = Object.freeze({
  completed: 'مكتملة', deferred: 'مؤجلة', no_access: 'تعذر الدخول', cancelled: 'ملغاة', in_progress: 'قيد التنفيذ'
});
const FOLLOW_UP_STATUS_LABELS = Object.freeze({
  pending_admin: 'بانتظار مراجعة الأدمن', scheduled: 'مجدولة', completed: 'مكتملة', cancelled: 'ملغاة'
});

function photoKey(photo) {
  return `${photo.fileId}:${photo.sourceType}:${photo.sourceId}:${Number(photo.rotationAngle ?? 0)}`;
}

function collectPhotos(snapshot) {
  const photos = [];
  for (const area of snapshot?.areas ?? []) {
    for (const card of area.cards ?? []) photos.push(...(card.photos ?? []));
  }
  if (photos.length > MAX_PHOTOS) fail('REPORT_TOO_LARGE', 413, 'عدد الصور المختارة أكبر من حد التصدير الآمن.');
  return photos;
}

export async function prepareMaintenanceReportPhotos(snapshot, loadPhoto) {
  if (!snapshot || typeof loadPhoto !== 'function') throw new TypeError('report snapshot and photo loader are required');
  const prepared = new Map();
  let totalBytes = 0;
  for (const photo of collectPhotos(snapshot)) {
    const key = photoKey(photo);
    if (prepared.has(key)) continue;
    const source = await loadPhoto(photo);
    if (!Buffer.isBuffer(source) || source.length === 0 || source.length > 50 * 1024 * 1024) {
      fail('REPORT_PHOTO_INVALID', 422, 'في صورة مختارة حجمها أو محتواها غير صالح للتصدير.');
    }
    let normalized;
    try {
      const angle = [0, 90, 180, 270].includes(Number(photo.rotationAngle)) ? Number(photo.rotationAngle) : 0;
      const orientedSource = angle === 0
        ? source
        : await sharp(source, { limitInputPixels: MAX_PIXELS, failOn: 'error' }).rotate().toBuffer();
      const pipeline = angle === 0
        ? sharp(orientedSource, { limitInputPixels: MAX_PIXELS, failOn: 'error' }).rotate()
        : sharp(orientedSource, { limitInputPixels: MAX_PIXELS, failOn: 'error' }).rotate(angle);
      const meta = await pipeline.metadata();
      if (!meta.width || !meta.height || meta.width * meta.height > MAX_PIXELS) {
        fail('REPORT_PHOTO_INVALID', 422, 'أبعاد إحدى الصور المختارة أكبر من حد المعالجة الآمن.');
      }
      const result = await pipeline.resize(800, 800, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' }).jpeg({ quality: 75, mozjpeg: true }).toBuffer({ resolveWithObject: true });
      normalized = result;
    } catch (error) {
      if (error instanceof DomainError) throw error;
      fail('REPORT_PHOTO_INVALID', 422, 'تعذر تجهيز إحدى الصور المختارة للتقرير.');
    }
    if (normalized.data.length > MAX_PHOTO_BYTES || totalBytes + normalized.data.length > MAX_TOTAL_PHOTO_BYTES) {
      fail('REPORT_TOO_LARGE', 413, 'حجم الصور بعد تجهيزها أكبر من حد التصدير الآمن.');
    }
    totalBytes += normalized.data.length;
    prepared.set(key, Object.freeze({
      fileId: photo.fileId,
      mimeType: 'image/jpeg',
      bytes: normalized.data,
      width: normalized.info.width,
      height: normalized.info.height,
      dataUri: `data:image/jpeg;base64,${normalized.data.toString('base64')}`
    }));
  }
  return prepared;
}

export async function renderMaintenanceReportPhotoThumbnail(source) {
  if (!Buffer.isBuffer(source) || source.length === 0 || source.length > 50 * 1024 * 1024) {
    fail('REPORT_PHOTO_INVALID', 422, 'الصورة غير صالحة للمعاينة.');
  }
  try {
    const pipeline = sharp(source, { limitInputPixels: MAX_PIXELS, failOn: 'error' }).rotate();
    const meta = await pipeline.metadata();
    if (!meta.width || !meta.height || meta.width * meta.height > MAX_PIXELS) fail('REPORT_PHOTO_INVALID', 422, 'أبعاد الصورة أكبر من حد المعاينة الآمن.');
    const result = await pipeline.resize(800, 600, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).jpeg({ quality: 64, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    if (result.data.length > 1024 * 1024) fail('REPORT_PHOTO_INVALID', 422, 'حجم معاينة الصورة بعد التجهيز أكبر من الحد المسموح.');
    return Object.freeze({ bytes: result.data, mimeType: 'image/jpeg' });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    fail('REPORT_PHOTO_INVALID', 422, 'تعذر تجهيز معاينة الصورة.');
  }
}

function inlineImage(photo, prepared) {
  const result = prepared.get(photoKey(photo));
  if (!result) fail('REPORT_PHOTO_NOT_READY', 409, 'صورة مختارة مش متاحة حاليًا للتقرير.');
  return result;
}

function formatCounts(snapshot) {
  const counts = snapshot.counts ?? {};
  const photos = (snapshot.areas ?? []).reduce((total, area) => total + (area.cards ?? []).reduce((cardTotal, card) => cardTotal + (card.photos ?? []).length, 0), 0);
  return `${Number(counts.areas ?? snapshot.areaCount ?? 0)} منطقة · ${Number(counts.cards ?? snapshot.cardCount ?? 0)} كارت · ${Number(counts.visits ?? snapshot.visitCount ?? 0)} زيارة · ${Number(counts.photos ?? photos)} صورة`;
}

function publicNoteLines(note) {
  if (typeof note !== 'string') return [];
  return note.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function numberedPublicNote(note) {
  return publicNoteLines(note).map((line, index) => `${index + 1}. ${line}`);
}

function renderVisit(visit) {
  const when = [formatReportDateTime(visit.startedAt), formatReportDateTime(visit.endedAt)].filter(Boolean).join(' إلى ');
  return `<li><time>${escapeHtml(when || 'غير محدد')}</time><strong>${escapeHtml(localizedEnum(visit.outcome, VISIT_OUTCOME_LABELS))}</strong><p>${escapeHtml(visit.publicReason || 'بدون سبب عام')}</p></li>`;
}

function renderCard(card, prepared) {
  const photos = (card.photos ?? []).map((photo) => {
    const source = inlineImage(photo, prepared);
    return `<figure><img src="${source.dataUri}" alt="${escapeHtml(photo.role === 'before' ? 'صورة قبل الصيانة' : 'صورة بعد الصيانة')}"><figcaption>${escapeHtml(photo.role === 'before' ? 'قبل الصيانة' : 'بعد الصيانة')}</figcaption></figure>`;
  }).join('');
  const reasons = (card.publicReasons ?? []).map((item) => `<li>${escapeHtml(item.label)}</li>`).join('');
  const actions = (card.publicActions ?? []).map((item) => `<li>${escapeHtml(item.label)}</li>`).join('');
  const visits = (card.visits ?? []).map(renderVisit).join('');
  const publicNotes = numberedPublicNote(card.publicNote).map((line) => `<li>${escapeHtml(line.replace(/^\d+\.\s*/, ''))}</li>`).join('');
  return `<article class="card">
    <h3><span class="ltr">${escapeHtml(card.machineCode || 'بدون كود')}</span> · ${escapeHtml(card.machineName || 'ماكينة')}</h3>
    <p class="meta">الحالة: ${escapeHtml(localizedEnum(card.status, CARD_STATUS_LABELS))}${card.permitRequired ? ' · تصريح مطلوب' : ''}</p>
    <h4>الزيارات</h4><ul class="visits">${visits || '<li>لا توجد زيارة مسجلة في النسخة.</li>'}</ul>
    ${reasons ? `<h4>الأسباب المختارة</h4><ul>${reasons}</ul>` : ''}
    ${actions ? `<h4>الإجراءات المختارة</h4><ul>${actions}</ul>` : ''}
    ${publicNotes ? `<h4>الملاحظات العامة</h4><ol>${publicNotes}</ol>` : ''}
    ${photos ? `<div class="photos">${photos}</div>` : ''}
  </article>`;
}

function renderArea(area, prepared) {
  const sites = new Map();
  for (const card of area.cards ?? []) {
    const key = card.siteId || card.siteName || 'unknown-site';
    if (!sites.has(key)) sites.set(key, { name: card.siteName || 'موقع بدون اسم', cards: [] });
    sites.get(key).cards.push(card);
  }
  const siteContent = [...sites.values()].map((site) => `<section class="site"><h3 class="site-title">${escapeHtml(site.name)}</h3>${site.cards.map((card) => renderCard(card, prepared)).join('')}</section>`).join('');
  return `<section class="area"><h2>${escapeHtml(area.areaName || 'منطقة بدون اسم')}</h2>${siteContent}</section>`;
}

function buildMaintenanceReportHtml(snapshot, prepared, { includeInternalNotes = false, fontBase64 }) {
  const areas = (snapshot.areas ?? []).map((area) => renderArea(area, prepared)).join('');
  const notes = includeInternalNotes && Array.isArray(snapshot.internalNotes) && snapshot.internalNotes.length
    ? `<section class="internal"><h2>ملاحظات داخلية ومتابعات</h2>${snapshot.internalNotes.map((item) => {
      const followUp = item.followUpId
        ? `<p class="follow-up-meta">شهر النشأة ${escapeHtml(formatReportMonth(item.sourceMonth))} · شهر الاستحقاق ${escapeHtml(formatReportMonth(item.dueMonth))} · الحالة ${escapeHtml(localizedEnum(item.status, FOLLOW_UP_STATUS_LABELS))}${item.completedAt ? ` · تاريخ التنفيذ ${escapeHtml(formatReportDateTime(item.completedAt))}` : ''}</p>`
        : '';
      const location = [item.areaName, item.siteName, item.machineCode].filter(Boolean).join(' · ');
      return `<article><strong>${escapeHtml(location)}</strong><p>${escapeHtml(item.text || item.followUpText || '')}</p>${followUp}</article>`;
    }).join('')}</section>`
    : '';
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'">
    <title>تقرير الصيانة الشهري</title><style>
      @font-face{font-family:MadarNaskh;src:url(data:font/ttf;base64,${fontBase64}) format('truetype');font-weight:400;font-display:block}
      @page{size:A4;margin:14mm}
      *{box-sizing:border-box}html{direction:rtl}body{font-family:MadarNaskh,Arial,sans-serif;color:#17253a;font-size:11pt;line-height:1.55;margin:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}
      h1,h2,h3,h4,p,ul{margin:0 0 7px}h1{font-size:23pt;color:#102642}h2{font-size:16pt;color:#135b58;border-bottom:2px solid #d5e5e2;padding-bottom:5px;margin:0 0 10px}h3{font-size:13pt;color:#17253a}h4{font-size:10pt;color:#135b58;margin-top:8px}
      .cover{border:1px solid #dbe5ed;border-radius:12px;padding:15px;margin:0 0 16px;background:#f4f8fa}.cover p{color:#496077}.ltr{direction:ltr;unicode-bidi:isolate;display:inline-block;text-align:left}.area{break-before:page;page-break-before:always}.area:first-of-type{break-before:auto;page-break-before:auto}.site{margin:0 0 10px}.site-title{font-size:11pt;color:#526b7a;margin:0 0 6px}.card{break-inside:avoid;border:1px solid #dbe5ed;border-radius:10px;padding:11px;margin:0 0 10px}.meta{color:#5b6d82;font-size:9pt}.visits{padding-right:18px}.visits li{display:grid;grid-template-columns:1fr auto;gap:3px 10px;margin-bottom:7px;padding-bottom:5px;border-bottom:1px solid #e5ebef}.visits li>p{grid-column:1/-1;margin:0}.photos{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:9px}.photos figure{margin:0;border:1px solid #e0e7ee;border-radius:7px;padding:5px;break-inside:avoid}.photos img{display:block;max-width:100%;width:auto;height:auto;max-height:230px;margin:auto;object-fit:contain}.photos figcaption{font-size:8pt;color:#53667a;margin-top:4px}.internal{break-before:page;page-break-before:always;background:#fff8e8;padding:12px;border:1px solid #e7d6ad;border-radius:10px}.internal article{break-inside:avoid;border-bottom:1px solid #e7d6ad;padding:7px 0}.internal p{white-space:pre-wrap}.follow-up-meta{font-size:9pt;color:#53667a}
    </style></head><body>
      <header class="cover"><h1>تقرير الصيانة الشهري</h1><p>${escapeHtml(snapshot.client?.name || 'عميل')} · ${escapeHtml(formatReportMonth(snapshot.month))}</p><p>${escapeHtml(formatCounts(snapshot))}</p></header>
      ${areas || '<p>لا توجد مناطق في النسخة.</p>'}${notes}
    </body></html>`;
}

export async function buildMaintenanceReportHtmlForReview(snapshot, preparedPhotos = new Map(), options = {}) {
  const font = await readFile(FONT_PATH);
  return buildMaintenanceReportHtml(snapshot, preparedPhotos, {
    includeInternalNotes: options.includeInternalNotes === true,
    fontBase64: font.toString('base64')
  });
}

export async function renderMaintenanceReportPdf(snapshot, preparedPhotos = new Map()) {
  if (!snapshot || typeof snapshot !== 'object') throw new TypeError('report snapshot is required');
  const font = await readFile(FONT_PATH).catch(() => null);
  if (!font?.length) fail('REPORT_EXPORT_NOT_CONFIGURED', 503, 'خط التقرير العربي مش متاح في بيئة V3 دي.');
  const html = buildMaintenanceReportHtml(snapshot, preparedPhotos, {
    includeInternalNotes: true,
    fontBase64: font.toString('base64')
  });
  let browser;
  try {
    browser = await chromium.launch({ headless: true, args: ['--disable-background-networking', '--disable-extensions', '--disable-sync'] });
    const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: 'block' });
    await context.route('**/*', (route) => {
      const url = route.request().url();
      return url === 'about:blank' || url.startsWith('data:') ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    const bytes = await page.pdf({ format: 'A4', printBackground: true, displayHeaderFooter: false, preferCSSPageSize: true });
    await context.close();
    if (!Buffer.isBuffer(bytes) || bytes.length < 100 || bytes.length > MAX_PDF_BYTES || bytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
      fail('REPORT_EXPORT_FAILED', 500, 'ملف PDF الناتج لم يجتز فحص سلامة الملف.');
    }
    return bytes;
  } catch (error) {
    if (error instanceof DomainError) throw error;
    fail('REPORT_EXPORT_FAILED', 503, 'تعذر توليد PDF محليًا. تأكد من تثبيت محرك Chromium الخاص بـMADAR V3.');
  } finally {
    await browser?.close().catch(() => {});
  }
}

function textOptions(extra = {}) {
  return { fontFace: 'Arial', fontSize: 12, color: '17253A', align: 'right', valign: 'mid', rtlMode: true,
    lang: 'ar-EG', breakLine: false, margin: 0.05, ...extra };
}

function formatReasonPublicLine(item) {
  const parts = [item.label];
  if (item.actionTypeLabel) parts.push(item.actionTypeLabel);
  if (item.partLabel) parts.push(item.partLabel);
  if (item.quantity !== null && item.quantity !== undefined) {
    const unit = item.unitSnapshot === 'set' ? 'طقم' : item.unitSnapshot === 'piece' ? 'قطعة' : (item.unitSnapshot || '');
    parts.push(`${item.quantity}${unit ? ' ' + unit : ''}`);
  }
  return parts.join(' · ');
}

function cardSidebarText(card) {
  const publicNotes = numberedPublicNote(card.publicNote);
  const lines = [
    ...(publicNotes.length ? ['الملاحظات العامة:', ...publicNotes] : []),
    ...((card.publicReasons ?? []).length ? ['الأسباب والأعمال:', ...card.publicReasons.map((item) => `• ${formatReasonPublicLine(item)}`)] : []),
    ...((card.publicActions ?? []).length ? ['الإجراءات:', ...card.publicActions.map((item) => `• ${item.label}`)] : []),
    ...((card.visits ?? []).length ? ['الزيارات:', ...card.visits.map((visit) => `• ${localizedEnum(visit.outcome, VISIT_OUTCOME_LABELS)} · ${visit.publicReason || 'صيانة دورية'}`)] : [])
  ];
  return lines.join('\n') || 'لا توجد تفاصيل إضافية مسجلة.';
}

function reportCardMonth(card, fallbackMonth) {
  const months = (card.visits ?? [])
    .map((visit) => (typeof visit?.startedAt === 'string' ? visit.startedAt.slice(0, 7) : ''))
    .filter((month) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    .sort();
  return months[0] ?? (/^\d{4}-(0[1-9]|1[0-2])$/.test(fallbackMonth ?? '') ? fallbackMonth : 'unassigned');
}

export async function renderMaintenanceReportPowerpoint(snapshot, preparedPhotos = new Map()) {
  if (!snapshot || typeof snapshot !== 'object') throw new TypeError('public report snapshot is required');
  const cards = (snapshot.areas ?? []).flatMap((area) => (area.cards ?? []).map((card) => ({ area, card })));
  if (cards.length > MAX_POWERPOINT_CARDS) fail('REPORT_TOO_LARGE', 413, 'عدد الكروت أكبر من الحد الآمن لملف PowerPoint.');
  const INDEX_ROWS_PER_SLIDE = 14;
  const indexSlideCount = cards.length ? Math.ceil(cards.length / INDEX_ROWS_PER_SLIDE) : 1;
  const cardSlideCounts = cards.map(({ card }) => Math.max(1, Math.ceil((card.photos ?? []).length / 4)));
  const cardMonths = cards.map(({ card }) => reportCardMonth(card, snapshot.month));
  const distinctMonths = [...new Set(cardMonths)];
  const multiMonth = distinctMonths.length > 1;
  const dividerCount = multiMonth ? distinctMonths.length : 0;
  const dividersBefore = [];
  const seenMonths = new Set();
  for (const month of cardMonths) {
    if (multiMonth && !seenMonths.has(month)) seenMonths.add(month);
    dividersBefore.push(seenMonths.size);
  }
  const totalCardSlides = cardSlideCounts.reduce((sum, n) => sum + n, 0);
  const totalSlides = 1 + indexSlideCount + dividerCount + totalCardSlides;
  if (totalSlides > MAX_POWERPOINT_SLIDES) fail('REPORT_TOO_LARGE', 413, 'عدد شرائح PowerPoint أكبر من الحد الآمن.');

  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = 'مدار V3';
  pptx.subject = `تقرير صيانة ${formatReportMonth(snapshot.month)}`;
  pptx.title = 'تقرير الصيانة الشهري - CIB';
  pptx.lang = 'ar-EG';
  pptx.rtlMode = true;
  pptx.theme = { headFontFace: 'Arial', bodyFontFace: 'Arial', lang: 'ar-EG' };

  const cover = pptx.addSlide();
  cover.background = { color: 'F4F8FA' };
  cover.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.333, h: 0.22, fill: { color: '0B3B68' } });
  cover.addText('تقرير الصيانة الشهري', textOptions({ x: 0.8, y: 1.5, w: 11.7, h: 0.75, fontSize: 30, bold: true, color: '0B3B68' }));
  cover.addText(`${snapshot.client?.name || 'CIB'} · ${formatReportMonth(snapshot.month)}`, textOptions({ x: 0.8, y: 2.35, w: 11.7, h: 0.5, fontSize: 20, color: '135B58' }));
  cover.addText(formatCounts(snapshot), textOptions({ x: 0.8, y: 3.0, w: 11.7, h: 0.5, fontSize: 15, color: '496077' }));
  cover.addText(`1 / ${totalSlides}`, textOptions({ x: 0.5, y: 7.12, w: 12.3, h: 0.22, fontSize: 9, color: '6B7785' }));

  let nextCardStartSlide = 1 + indexSlideCount + 1 + (multiMonth ? 1 : 0);
  const indexEntries = cards.map(({ area, card }, idx) => {
    if (idx > 0) nextCardStartSlide += (dividersBefore[idx] - dividersBefore[idx - 1]) + cardSlideCounts[idx - 1];
    const startSlide = nextCardStartSlide;
    return { num: idx + 1, name: card.machineName || 'ماكينة', code: card.machineCode || '—', area: area.areaName || '—', slide: startSlide };
  });

  let pageNumber = 1;
  for (let i = 0; i < indexSlideCount; i += 1) {
    pageNumber += 1;
    const idxSlide = pptx.addSlide();
    idxSlide.background = { color: 'FFFFFF' };
    idxSlide.addText('فهرس الماكينات (Machine Index)', textOptions({ x: 0.6, y: 0.35, w: 12.1, h: 0.45, fontSize: 18, bold: true, color: '0B3B68' }));
    const slice = indexEntries.slice(i * INDEX_ROWS_PER_SLIDE, (i + 1) * INDEX_ROWS_PER_SLIDE);
    const tableRows = [
      [
        { text: 'رقم الشريحة', options: { bold: true, fill: '0B3B68', color: 'FFFFFF', align: 'center' } },
        { text: 'المنطقة', options: { bold: true, fill: '0B3B68', color: 'FFFFFF', align: 'right' } },
        { text: 'الكود', options: { bold: true, fill: '0B3B68', color: 'FFFFFF', align: 'center' } },
        { text: 'اسم الماكينة', options: { bold: true, fill: '0B3B68', color: 'FFFFFF', align: 'right' } },
        { text: '#', options: { bold: true, fill: '0B3B68', color: 'FFFFFF', align: 'center' } }
      ],
      ...slice.map((row) => [
        { text: String(row.slide), options: { align: 'center' } },
        { text: row.area, options: { align: 'right' } },
        { text: row.code, options: { align: 'center' } },
        { text: row.name, options: { align: 'right' } },
        { text: String(row.num), options: { align: 'center' } }
      ])
    ];
    idxSlide.addTable(tableRows, { x: 0.6, y: 0.95, w: 12.1, colW: [1.5, 3.0, 2.2, 4.5, 0.9], fontFace: 'Arial', fontSize: 11, border: { pt: 0.5, color: 'CBD5E1' }, rowH: 0.38 });
    idxSlide.addText(`${pageNumber} / ${totalSlides}`, textOptions({ x: 0.5, y: 7.12, w: 12.3, h: 0.22, fontSize: 9, color: '6B7785' }));
  }

  let emittedMonth = null;
  for (let cardIndex = 0; cardIndex < cards.length; cardIndex += 1) {
    const { area, card } = cards[cardIndex];
    if (multiMonth && cardMonths[cardIndex] !== emittedMonth) {
      emittedMonth = cardMonths[cardIndex];
      pageNumber += 1;
      const divider = pptx.addSlide();
      divider.background = { color: '0B3B68' };
      divider.addText('فاصل الشهر', textOptions({ x: 0.8, y: 2.3, w: 11.7, h: 0.6, fontSize: 20, color: '93C5FD', align: 'center' }));
      divider.addText(formatReportMonth(emittedMonth), textOptions({ x: 0.8, y: 3.0, w: 11.7, h: 0.9, fontSize: 34, bold: true, color: 'FFFFFF', align: 'center' }));
      divider.addText(`${pageNumber} / ${totalSlides}`, textOptions({ x: 0.5, y: 7.12, w: 12.3, h: 0.22, fontSize: 9, color: 'CBD5E1' }));
    }
    const beforePhotos = (card.photos ?? []).filter((p) => p.role === 'before');
    const afterPhotos = (card.photos ?? []).filter((p) => p.role === 'after');
    const orderedPhotos = [...beforePhotos, ...afterPhotos];
    const groups = [];
    for (let offset = 0; offset < orderedPhotos.length; offset += 4) groups.push(orderedPhotos.slice(offset, offset + 4));
    if (!groups.length) groups.push([]);

    for (let groupIndex = 0; groupIndex < groups.length; groupIndex += 1) {
      pageNumber += 1;
      const slide = pptx.addSlide();
      slide.background = { color: 'FFFFFF' };
      slide.addShape(pptx.ShapeType.rect, { x: 10.55, y: 0, w: 2.783, h: 7.5, fill: { color: '0B3B68' } });
      slide.addText('CIB', textOptions({ x: 10.75, y: 0.3, w: 2.35, h: 0.4, fontSize: 20, bold: true, color: 'FFFFFF' }));
      slide.addText(card.machineName || 'ماكينة', textOptions({ x: 10.75, y: 0.85, w: 2.35, h: 0.65, fontSize: 14, bold: true, color: 'FFFFFF', valign: 'top' }));
      slide.addText(`#${card.machineCode || 'بدون كود'}`, textOptions({ x: 10.75, y: 1.5, w: 2.35, h: 0.35, fontSize: 12, color: '93C5FD', rtlMode: false, lang: 'en-US', align: 'right' }));
      slide.addText(`الموقع: ${card.siteName || '—'}\nالحالة: ${localizedEnum(card.status, CARD_STATUS_LABELS)}`, textOptions({ x: 10.75, y: 1.95, w: 2.35, h: 0.75, fontSize: 10, color: 'E2E8F0', valign: 'top' }));
      slide.addText(cardSidebarText(card), textOptions({ x: 10.75, y: 2.8, w: 2.35, h: 4.2, fontSize: 10, color: 'F8FAFC', valign: 'top', fit: 'shrink' }));

      slide.addText((area.areaName || 'منطقة بدون اسم') + (groupIndex > 0 ? ' · صور مختارة إضافية' : ''), textOptions({ x: 0.45, y: 0.25, w: 9.8, h: 0.4, fontSize: 15, bold: true, color: '0B3B68' }));

      const slidePhotos = groups[groupIndex];
      const slideBefore = slidePhotos.filter((p) => p.role === 'before');
      const slideAfter = slidePhotos.filter((p) => p.role === 'after');
      const drawPhotoRow = (list, yTop, labelText) => {
        if (!list.length) return;
        slide.addText(labelText, textOptions({ x: 0.45, y: yTop, w: 9.8, h: 0.28, fontSize: 11, bold: true, color: '135B58' }));
        const cols = Math.max(2, list.length);
        const colW = Math.min(4.6, (9.8 - (cols - 1) * 0.2) / cols);
        const imgH = 2.35;
        list.forEach((photo, idx) => {
          const source = inlineImage(photo, preparedPhotos);
          const x = 0.45 + idx * (colW + 0.2);
          const y = yTop + 0.32;
          const scale = Math.min(colW / source.width, imgH / source.height);
          const w = source.width * scale;
          const h = source.height * scale;
          slide.addImage({ data: source.dataUri, x: x + (colW - w) / 2, y, w, h });
        });
      };
      drawPhotoRow(slideBefore, 0.78, 'قبل الصيانة (Before)');
      drawPhotoRow(slideAfter, slideBefore.length ? 3.85 : 0.78, 'بعد الصيانة (After)');

      slide.addText(`${pageNumber} / ${totalSlides}`, textOptions({ x: 0.45, y: 7.12, w: 9.8, h: 0.22, fontSize: 9, color: '6B7785' }));
    }
  }
  let output;
  try {
    output = await pptx.write({ outputType: 'nodebuffer' });
  } catch {
    fail('REPORT_EXPORT_FAILED', 500, 'تعذر إنشاء ملف PowerPoint من النسخة العامة.');
  }
  const bytes = Buffer.isBuffer(output) ? output : Buffer.from(output);
  if (bytes.length < 100 || bytes.length > MAX_PDF_BYTES || bytes.subarray(0, 4).toString('binary') !== 'PK\x03\x04') {
    fail('REPORT_EXPORT_FAILED', 500, 'ملف PowerPoint الناتج لم يجتز فحص سلامة الملف.');
  }
  return bytes;
}

function docxEscape(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function docxParagraph(text, { bold = false, size = 22, align = 'right', headingColor = null, spacingAfter = 120 } = {}) {
  const color = headingColor ? `<w:color w:val="${headingColor}"/>` : '';
  const run = `<w:r><w:rPr><w:rtl/>${bold ? '<w:b/>' : ''}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>${color}</w:rPr><w:t xml:space="preserve">${docxEscape(text)}</w:t></w:r>`;
  const content = typeof text === 'string' ? run : '';
  return `<w:p><w:pPr><w:bidi/><w:jc w:val="${align}"/><w:spacing w:after="${spacingAfter}" w:line="300" w:lineRule="auto"/></w:pPr>${content}</w:p>`;
}

function docxImageParagraph(relId, docPrId, widthEmu, heightEmu) {
  return `<w:p><w:pPr><w:bidi/><w:jc w:val="center"/><w:spacing w:after="120"/></w:pPr><w:r><w:drawing>
<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${widthEmu}" cy="${heightEmu}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${docPrId}" name="Photo ${docPrId}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>
<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${docPrId}" name="photo-${docPrId}.jpeg"/><pic:cNvPicPr/></pic:nvPicPr>
<pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${widthEmu}" cy="${heightEmu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline>
</w:drawing></w:r></w:p>`;
}

export async function buildMaintenanceDocx(snapshot, preparedPhotos = new Map()) {
  if (!snapshot || typeof snapshot !== 'object') throw new TypeError('report snapshot is required');
  const cards = (snapshot.areas ?? []).flatMap((area) => (area.cards ?? []).map((card) => ({ area, card })));
  const zip = new JSZip();
  const paragraphs = [];
  const media = [];
  let nextDocPr = 1;
  const push = (text, options) => paragraphs.push(docxParagraph(text, options));

  push('MADAR V3', { bold: true, size: 40, align: 'center', headingColor: '0B3B68' });
  push('تقرير الصيانة الشهري', { bold: true, size: 34, align: 'center', headingColor: '135B58' });
  push(`العميل: ${snapshot.client?.name || 'غير محدد'} · الشهر: ${formatReportMonth(snapshot.month)}`, { size: 24 });
  push(formatCounts(snapshot), { size: 20, headingColor: '496077' });

  for (const area of snapshot.areas ?? []) {
    push(`المنطقة: ${area.areaName || 'منطقة بدون اسم'}`, { bold: true, size: 30, headingColor: '0B3B68' });
    const sites = new Map();
    for (const card of area.cards ?? []) {
      const key = card.siteId || card.siteName || 'unknown-site';
      if (!sites.has(key)) sites.set(key, { name: card.siteName || 'موقع بدون اسم', cards: [] });
      sites.get(key).cards.push(card);
    }
    for (const site of sites.values()) {
      push(`الموقع: ${site.name}`, { bold: true, size: 24, headingColor: '135B58' });
      for (const card of site.cards) {
        push(`${card.machineCode || 'بدون كود'} · ${card.machineName || 'ماكينة'} — الحالة: ${localizedEnum(card.status, CARD_STATUS_LABELS)}`, { bold: true, size: 24 });
        push(`تصريح مطلوب: ${card.permitRequired ? 'نعم' : 'لا'}`, { size: 20, headingColor: '5B6D82' });
        const visits = card.visits ?? [];
        if (visits.length) {
          push('الزيارات', { bold: true, size: 22, headingColor: '135B58' });
          for (const visit of visits) {
            const when = [formatReportDateTime(visit.startedAt), formatReportDateTime(visit.endedAt)].filter(Boolean).join(' إلى ');
            push(`• ${localizedEnum(visit.outcome, VISIT_OUTCOME_LABELS)} · ${when || 'غير محدد'} · ${visit.publicReason || 'بدون سبب عام'}`, { size: 20 });
          }
        }
        const reasons = card.publicReasons ?? [];
        if (reasons.length) {
          push('الأسباب والأعمال المختارة', { bold: true, size: 22, headingColor: '135B58' });
          for (const item of reasons) push(`• ${formatReasonPublicLine(item)}`, { size: 20 });
        }
        const actions = card.publicActions ?? [];
        if (actions.length) {
          push('الإجراءات المختارة', { bold: true, size: 22, headingColor: '135B58' });
          for (const item of actions) push(`• ${item.label}`, { size: 20 });
        }
        const publicNotes = numberedPublicNote(card.publicNote);
        if (publicNotes.length) {
          push('الملاحظات العامة', { bold: true, size: 22, headingColor: '135B58' });
          for (const line of publicNotes) push(line, { size: 20 });
        }
        const photos = (card.photos ?? []).filter(() => true);
        if (photos.length) {
          push('الصور', { bold: true, size: 22, headingColor: '135B58' });
          for (const photo of photos) {
            const source = inlineImage(photo, preparedPhotos);
            const index = media.length + 1;
            const relId = `rIdImg${index}`;
            media.push({ index, relId, bytes: source.bytes, width: source.width, height: source.height });
            const widthEmu = 3.2 * 914400;
            const heightEmu = Math.round(widthEmu * (source.height / source.width));
            paragraphs.push(docxImageParagraph(relId, nextDocPr, widthEmu, heightEmu));
            nextDocPr += 1;
            push(`صورة ${index}: ${photo.role === 'before' ? 'قبل الصيانة' : 'بعد الصيانة'}`, { size: 18, align: 'center', headingColor: '5B6D82' });
          }
        }
        push('', { size: 12, spacingAfter: 60 });
      }
    }
  }

  const rels = [
    '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    ...media.map((item) => `<Relationship Id="${item.relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${item.index}.jpeg"/>`)
  ].join('');
  const contentTypeImages = media.length ? '<Default Extension="jpeg" ContentType="image/jpeg"/>' : '';
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${contentTypeImages}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`);
  zip.file('word/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:rtl/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:bidi/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>`);
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${paragraphs.join('')}<w:sectPr><w:bidi/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  for (const item of media) zip.file(`word/media/image${item.index}.jpeg`, item.bytes);
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  if (bytes.length < 100 || bytes.length > MAX_PDF_BYTES || bytes.subarray(0, 4).toString('binary') !== 'PK\x03\x04') {
    fail('REPORT_EXPORT_FAILED', 500, 'ملف Word الناتج لم يجتز فحص سلامة الملف.');
  }
  return bytes;
}

