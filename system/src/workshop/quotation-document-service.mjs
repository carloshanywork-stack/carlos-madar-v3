import { DomainError } from '../core/api-errors.mjs';
import {
  escapeHtml, formatArabicDate, loadArabicFont, renderArabicHtmlToPdf, wrapArabicDocumentHtml
} from '../core/document-pdf-service.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requireFinanceAdmin(principal) {
  const permissions = new Set(principal?.permissionCodes ?? principal?.permissions ?? []);
  if (!principal?.userId || principal.role !== 'admin'
      || (!permissions.has('finance.manage') && !permissions.has('users.manage'))) {
    throw new DomainError('FORBIDDEN', 403, 'مستندات عروض الأسعار متاحة للإدارة المالية فقط.');
  }
}

function money(value) {
  let amount;
  try { amount = BigInt(value); } catch {
    throw new DomainError('QUOTE_DOCUMENT_INVALID', 503, 'إجمالي العرض المحفوظ غير صالح.');
  }
  if (amount < 0n) throw new DomainError('QUOTE_DOCUMENT_INVALID', 503, 'إجمالي العرض المحفوظ غير صالح.');
  const pounds = (amount / 100n).toLocaleString('ar-EG');
  const piasters = String(amount % 100n).padStart(2, '0');
  return `${pounds}.${piasters} ج.م`;
}

export async function getQuotationDocument(db, principal, quotationId) {
  requireFinanceAdmin(principal);
  if (!UUID_RE.test(quotationId ?? '')) throw new DomainError('QUOTE_ID_INVALID', 400, 'معرّف عرض السعر غير صالح.');
  const result = await db.query(`
    SELECT q.id, q.display_number, q.status, q.version, q.created_at,
      c.name AS client_name, qv.id AS quote_version_id, qv.version AS quote_version,
      qv.status AS version_status, qv.valid_until,
      qi.description, qi.quantity::text AS quantity,
      qi.selling_price_piasters::text AS line_total_piasters
    FROM quotations q
    LEFT JOIN clients c ON c.id=q.client_id
    JOIN LATERAL (
      SELECT id, version, status, valid_until FROM quote_versions
      WHERE quotation_id=q.id ORDER BY version DESC LIMIT 1
    ) qv ON TRUE
    LEFT JOIN quote_items qi ON qi.quote_version_id=qv.id
    WHERE q.id=$1
    ORDER BY qi.display_position, qi.id
  `, [quotationId]);
  if (!result.rows.length) throw new DomainError('QUOTE_NOT_FOUND', 404, 'عرض السعر غير موجود.');
  const first = result.rows[0];
  if (!['presented', 'approved', 'converted'].includes(first.status)
      && !['presented', 'approved'].includes(first.version_status)) {
    throw new DomainError('QUOTE_NOT_PRESENTED', 409, 'لا يمكن إصدار PDF قبل تقديم العرض.');
  }
  const items = result.rows.filter((row) => row.description !== null).map((row) => ({
    description: row.description, quantity: row.quantity, total: row.line_total_piasters
  }));
  return Object.freeze({
    id: first.id, displayNumber: first.display_number, status: first.status,
    version: Number(first.quote_version), clientName: first.client_name,
    createdAt: first.created_at, validUntil: first.valid_until, items: Object.freeze(items)
  });
}

export async function buildQuotationHtml(quote, options = {}) {
  const font = options.fontBase64 ? { toString: () => options.fontBase64 } : await loadArabicFont();
  const fontBase64 = typeof font === 'string' ? font : font.toString('base64');
  const rows = quote.items.map((item) => `<tr><td>${escapeHtml(item.description)}</td><td>${escapeHtml(item.quantity)}</td><td>${escapeHtml(money(item.total))}</td></tr>`).join('');
  const total = quote.items.reduce((sum, item) => sum + BigInt(item.total), 0n).toString();
  return wrapArabicDocumentHtml({
    title: `عرض سعر ${quote.displayNumber}`,
    fontBase64,
    body: `<header class="doc-header"><div><div class="brand">MADAR V3 · مدار</div>
      <h1>عرض سعر</h1><p>رقم العرض: <span class="ltr">${escapeHtml(quote.displayNumber)}</span></p>
      <p>العميل: ${escapeHtml(quote.clientName || '—')}</p>
      <p>الإصدار: ${escapeHtml(String(quote.version))} · ${escapeHtml(formatArabicDate(quote.createdAt))}</p>
      ${quote.validUntil ? `<p>صالح حتى: ${escapeHtml(formatArabicDate(quote.validUntil))}</p>` : ''}
      </div></header><table><thead><tr><th>البيان</th><th>الكمية</th><th>الإجمالي</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="3">لا توجد بنود.</td></tr>'}</tbody></table>
      <p class="doc-total">الإجمالي: ${escapeHtml(money(total))}</p>
      <p class="footer">عرض سعر للمراجعة والاعتماد؛ لا يُعد فاتورة ولا ينشئ حركة مالية.</p>`
  });
}

export async function renderQuotationPdf(db, principal, quotationId) {
  const quote = await getQuotationDocument(db, principal, quotationId);
  const html = await buildQuotationHtml(quote);
  const bytes = await renderArabicHtmlToPdf(html, { errorCode: 'QUOTATION_PDF_FAILED' });
  return Object.freeze({ bytes, quotationId: quote.id, displayNumber: quote.displayNumber, version: quote.version });
}
