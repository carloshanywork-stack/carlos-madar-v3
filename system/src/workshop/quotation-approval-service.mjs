import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { calculateSheetQuote } from './sheet-quote-pricing.mjs';
import { assertConsistentQuoteCalculation, assertLowMarginApproval, calculateUnifiedQuote } from './unified-pricing-engine.mjs';
import { collectSalesPayment, issueAutoNumberedSalesInvoice, ensureWalkInClient } from '../finance/sales-invoice-service.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DEFAULT_STAGES = Object.freeze(['design', 'cut', 'assembly', 'finishing', 'packaging']);

function validCalendarDate(value, field = 'approvalDate') {
  if (typeof value !== 'string' || !DATE_RE.test(value)) {
    throw new DomainError('QUOTE_DATE_INVALID', 400, 'تاريخ الاعتماد لازم يكون بصيغة YYYY-MM-DD.', { fieldNames: [field] });
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new DomainError('QUOTE_DATE_INVALID', 400, 'تاريخ الاعتماد مش صالح.', { fieldNames: [field] });
  }
  return value;
}

function cairoToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}

export { ensureWalkInClient };

function buildAutoInvoiceItems(rows) {
  return rows.map((item) => {
    const lineTotal = Number(item.line_total_piasters);
    const qty = Number(item.quantity);
    const unit = lineTotal / qty;
    if (Number.isSafeInteger(unit) && unit > 0) {
      const rawQty = String(item.quantity);
      const quantity = /^\d{1,10}(?:\.\d{1,4})?$/.test(rawQty) ? rawQty : qty.toFixed(4);
      return { description: item.description, quantity, unitPricePiasters: unit };
    }
    const qtyLabel = Number.isInteger(qty) ? String(qty) : String(Number(qty.toFixed(4)));
    return { description: `${item.description} (الكمية: ${qtyLabel})`, quantity: '1.0000', unitPricePiasters: Math.max(1, lineTotal) };
  });
}

function requireFinanceAdmin(actor) {
  if (!actor || actor.role !== 'admin' || !['web', 'windows', 'admin-android'].includes(actor.appCode)
      || !UUID_RE.test(actor.userId ?? '') || !UUID_RE.test(actor.deviceId ?? '')) {
    throw new DomainError('FORBIDDEN', 403, 'إدارة واعتماد عروض الأسعار متاحة للأدمن المعتمد فقط.');
  }
  const perms = new Set(actor.permissionCodes ?? []);
  if (actor.requiredPermission !== 'finance.manage' && !perms.has('finance.manage')) {
    throw new DomainError('FORBIDDEN', 403, 'إدارة عروض الأسعار محتاجة صلاحية finance.manage.');
  }
}

export async function createQuickQuotation(tx, actor, request) {
  requireFinanceAdmin(actor);
  if (request?.clientId !== undefined && request?.clientId !== null && request?.clientId !== '' && !UUID_RE.test(request.clientId)) {
    throw new DomainError('QUOTE_INVALID', 400, 'معرّف العميل غير صالح.');
  }
  const clientId = request?.clientId || null;
  const displayNumber = String(request?.displayNumber ?? '').trim();
  if (!displayNumber || displayNumber.length > 64) {
    throw new DomainError('QUOTE_INVALID', 400, 'رقم عرض السعر مطلوب.');
  }
  const validUntil = request?.validUntil ? validCalendarDate(String(request.validUntil).trim(), 'validUntil') : null;

  const rawItems = Array.isArray(request?.items) && request.items.length > 0
    ? request.items
    : [{ description: request?.description, quantity: request?.quantity, unitPricePiasters: request?.unitPricePiasters }];
  const normalizedItems = rawItems.map((raw) => {
    const description = String(raw?.description ?? '').trim();
    const quantity = Number(raw?.quantity);
    const unitPricePiasters = Number(raw?.unitPricePiasters);
    if (!description || description.length > 500) {
      throw new DomainError('QUOTE_INVALID', 400, 'وصف الصنف مطلوب.');
    }
    if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isSafeInteger(unitPricePiasters) || unitPricePiasters <= 0) {
      throw new DomainError('QUOTE_INVALID', 400, 'الكمية وسعر الوحدة لازم يكونوا أرقام موجبة صالحة.');
    }
    // Exact integer arithmetic when quantity is integer; scaled 4-decimal BigInt otherwise
    const qtyText = String(raw?.quantity);
    let lineTotalPiasters;
    if (/^\d{1,12}$/.test(qtyText)) {
      lineTotalPiasters = Number(BigInt(qtyText) * BigInt(unitPricePiasters));
    } else {
      const [w, f = ''] = qtyText.split('.');
      const scaled = BigInt(w) * 10_000n + BigInt(f.slice(0, 4).padEnd(4, '0'));
      lineTotalPiasters = Number((scaled * BigInt(unitPricePiasters) + 5_000n) / 10_000n);
    }
    return { description, quantity, unitPricePiasters, lineTotalPiasters };
  });

  let unifiedCalculation = null;
  if (request?.unifiedPricing !== undefined) {
    unifiedCalculation = calculateUnifiedQuote(request.unifiedPricing);
    // Reject stale or mismatched totals before saving
    assertConsistentQuoteCalculation(unifiedCalculation, request.expectedTotals);
    // D050 / FIX-014: Authoritative server guard for margin < 25%
    assertLowMarginApproval(unifiedCalculation, actor, request.lowMarginApproval);
  }

  let sheetCalculation = null;
  if (request?.sheetPricing !== undefined) {
    sheetCalculation = calculateSheetQuote(request.sheetPricing);
    // D050 / FIX-014: Enforce low-margin approval on sheet quote path too
    assertLowMarginApproval(sheetCalculation.price, actor, request.lowMarginApproval);
    if (normalizedItems.length !== 1 || normalizedItems[0].quantity !== request.sheetPricing.quantity
        || normalizedItems[0].unitPricePiasters !== sheetCalculation.unitPricePiasters
        || request.sheetPricing.materials.some((m) => !UUID_RE.test(m.materialId))) {
      throw new DomainError('QUOTE_SHEET_PRICE_MISMATCH', 400, 'سعر البند أو كميته لا يطابق حساب الخامات. أعد الحساب قبل الحفظ.');
    }
    const ids = [...new Set(request.sheetPricing.materials.map((m) => m.materialId))];
    const catalog = await tx.query("SELECT id, unit FROM materials WHERE id=ANY($1::uuid[]) AND status='active'", [ids]);
    if (catalog.rows.length !== ids.length || catalog.rows.some((m) => m.unit !== 'sheet')) {
      throw new DomainError('QUOTE_MATERIAL_UNAVAILABLE', 409, 'اختر ألواحًا نشطة من كتالوج الخامات.');
    }
  }

  const quotationId = UUID_RE.test(actor.entityId ?? '') ? actor.entityId : randomUUID();
  const versionId = randomUUID();
  const lineTotalPiasters = normalizedItems.reduce((sum, item) => sum + item.lineTotalPiasters, 0);

  await tx.query(`
    INSERT INTO quotations (id, client_id, display_number, status, created_by, created_at, version)
    VALUES ($1, $2, $3, 'draft', $4, NOW(), 1)
  `, [quotationId, clientId, displayNumber, actor.userId]);

  await tx.query(`
    INSERT INTO quote_versions (id, quotation_id, version, status, valid_until, created_at, created_by)
    VALUES ($1, $2, 1, 'draft', $3, NOW(), $4)
  `, [versionId, quotationId, validUntil, actor.userId]);

  let firstItemId;
  for (let i = 0; i < normalizedItems.length; i += 1) {
    const item = normalizedItems[i];
    const itemId = randomUUID();
    if (i === 0) firstItemId = itemId;
    await tx.query(`
      INSERT INTO quote_items (id, quote_version_id, description, quantity, selling_price_piasters, display_position)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [itemId, versionId, item.description, item.quantity, item.lineTotalPiasters, i + 1]);
  }
  if (unifiedCalculation && !sheetCalculation) {
    const snapshotId = randomUUID();
    await tx.query(`
      INSERT INTO cost_snapshots (id, quote_version_id, formula_version, input_snapshot, total_cost_piasters, calculated_at, calculated_by)
      VALUES ($1,$2,$3,$4::jsonb,$5,NOW(),$6)
    `, [snapshotId, versionId, unifiedCalculation.policyVersion,
      JSON.stringify({ unifiedPricing: request.unifiedPricing, calculation: unifiedCalculation, lowMarginApproval: request.lowMarginApproval ?? null }),
      unifiedCalculation.estimatedCostPiasters, actor.userId]);
    await tx.query('UPDATE quote_versions SET selected_cost_snapshot_id=$2 WHERE id=$1', [versionId, snapshotId]);
  }
  if (sheetCalculation) {
    const snapshotId = randomUUID();
    for (const [index, material] of request.sheetPricing.materials.entries()) {
      await tx.query(`
        INSERT INTO item_components (id, quote_item_id, material_id, dimensions, quantity, unit, display_position)
        VALUES ($1,$2,$3,$4::jsonb,$5,'sheet',$6)
      `, [randomUUID(), firstItemId, material.materialId, JSON.stringify({
        sheetWidthMm: material.sheetWidthMm, sheetLengthMm: material.sheetLengthMm,
        partWidthMm: material.partWidthMm, partLengthMm: material.partLengthMm,
        partsPerProduct: material.partsPerProduct ?? 1
      }), sheetCalculation.grids[index].pulledSheets, index]);
    }
    await tx.query(`
      INSERT INTO cost_snapshots (id, quote_version_id, formula_version, input_snapshot, total_cost_piasters, calculated_at, calculated_by)
      VALUES ($1,$2,$3,$4::jsonb,$5,NOW(),$6)
    `, [snapshotId, versionId, sheetCalculation.price.formulaVersion,
      JSON.stringify({ sheetPricing: request.sheetPricing, calculation: sheetCalculation }),
      sheetCalculation.price.estimatedCostPiasters, actor.userId]);
    await tx.query('UPDATE quote_versions SET selected_cost_snapshot_id=$2 WHERE id=$1', [versionId, snapshotId]);
  }

  await tx.query(`
    INSERT INTO audit_log (id, actor_id, device_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
    VALUES ($1, $2, $3, $4, 'quotation.created', 'quotation', $5, NOW(), $6::jsonb)
  `, [randomUUID(), actor.userId, actor.deviceId, actor.operationId, quotationId,
    JSON.stringify({
      displayNumber,
      version: 1,
      itemsCount: normalizedItems.length,
      quantity: normalizedItems[0].quantity,
      unitPricePiasters: normalizedItems[0].unitPricePiasters,
      lineTotalPiasters,
      validUntil
    })]);

  return Object.freeze({
    status: 'applied',
    entityVersion: 1,
    quotationId,
    quoteVersionId: versionId,
    displayNumber,
    lineTotalPiasters,
    itemsCount: normalizedItems.length
  });
}

export async function presentQuotation(tx, actor, request) {
  requireFinanceAdmin(actor);
  const quotationId = request?.quotationId ?? actor.entityId;
  if (!UUID_RE.test(quotationId ?? '') || quotationId !== actor.entityId
      || Object.keys(request ?? {}).some((key) => key !== 'quotationId')) {
    throw new DomainError('QUOTE_INVALID', 400, 'بيانات تقديم العرض غير صالحة.');
  }
  const quote = (await tx.query(`
    SELECT q.id, q.status, q.version, qv.id AS version_id, qv.status AS version_status
    FROM quotations q JOIN quote_versions qv ON qv.quotation_id=q.id
    WHERE q.id=$1 ORDER BY qv.version DESC LIMIT 1 FOR UPDATE OF q,qv
  `, [quotationId])).rows[0];
  if (!quote) throw new DomainError('QUOTE_NOT_FOUND', 404, 'عرض السعر غير موجود.');
  const prior = await tx.query("SELECT after_data FROM audit_log WHERE operation_id=$1 AND action='quotation.presented' LIMIT 1", [actor.operationId]);
  if (prior.rows[0]) {
    const after = prior.rows[0].after_data ?? {};
    if (after.quotationId !== quotationId) throw new DomainError('QUOTE_OPERATION_REUSED', 409, 'معرّف العملية مستخدم لعرض مختلف.');
    return Object.freeze({ status: 'applied', duplicate: true, quotationId, entityVersion: after.entityVersion });
  }
  if (quote.status === 'presented' && quote.version_status === 'presented') {
    return Object.freeze({ status: 'applied', duplicate: false, quotationId, entityVersion: quote.version });
  }
  if (quote.status !== 'draft' || quote.version_status !== 'draft') {
    throw new DomainError('QUOTE_STATE_INVALID', 409, 'لا يمكن تقديم هذا الإصدار من العرض في حالته الحالية.');
  }
  await tx.query("UPDATE quotations SET status='presented',version=version+1 WHERE id=$1", [quotationId]);
  await tx.query("UPDATE quote_versions SET status='presented' WHERE id=$1", [quote.version_id]);
  const version = Number(quote.version) + 1;
  await tx.query(`
    INSERT INTO audit_log (id,actor_id,device_id,operation_id,action,entity_type,entity_id,occurred_at,before_data,after_data)
    VALUES ($1,$2,$3,$4,'quotation.presented','quotation',$5,NOW(),$6::jsonb,$7::jsonb)
  `, [randomUUID(), actor.userId, actor.deviceId, actor.operationId, quotationId,
    JSON.stringify({ status: 'draft', version: quote.version }),
    JSON.stringify({ status: 'presented', version, entityVersion: version })]);
  return Object.freeze({ status: 'applied', duplicate: false, quotationId, entityVersion: version });
}

export async function approveQuotationAndConvert(tx, actor, request) {
  requireFinanceAdmin(actor);
  const quotationId = request?.quotationId ?? actor.entityId;
  if (!UUID_RE.test(quotationId ?? '')) {
    throw new DomainError('QUOTE_ID_INVALID', 400, 'معرّف عرض السعر غير صالح.');
  }

  const qRes = await tx.query(`
    SELECT q.id, q.client_id, q.display_number, q.status, q.version,
           qv.id AS version_id, qv.version AS version_num, qv.status AS version_status
    FROM quotations q
    JOIN quote_versions qv ON qv.quotation_id = q.id
    WHERE q.id = $1
    ORDER BY qv.version DESC
    LIMIT 1
    FOR UPDATE OF q, qv
  `, [quotationId]);
  const quote = qRes.rows[0];
  if (!quote) {
    throw new DomainError('QUOTE_NOT_FOUND', 404, 'عرض السعر مش موجود.');
  }

  // Idempotent guard: never create a second work order or invoice for an already-approved quote version!
  const existingOrderRes = await tx.query(
    'SELECT id, display_number, status FROM workshop_orders WHERE approved_quote_version_id = $1 LIMIT 1',
    [quote.version_id]
  );
  if (existingOrderRes.rows[0]) {
    const existingOrder = existingOrderRes.rows[0];
    const existingInvoiceRes = await tx.query(`
      SELECT i.id, i.document_number, i.status, v.snapshot
      FROM invoices i JOIN invoice_versions v ON v.invoice_id=i.id
      WHERE COALESCE(v.snapshot->'linkage'->>'quoteVersionId', v.snapshot->>'quoteVersionId')=$1::text
        AND COALESCE(v.snapshot->'linkage'->>'extraCostId', v.snapshot->>'extraCostId','')=''
        AND i.deleted_at IS NULL
      ORDER BY v.version DESC LIMIT 1
    `, [quote.version_id]);
    const existingInvoice = existingInvoiceRes.rows[0] ?? null;
    const approvalRes = await tx.query(`
      SELECT after_data FROM audit_log
      WHERE action='quotation.approved_and_converted' AND entity_type='quotation' AND entity_id=$1
      ORDER BY occurred_at DESC LIMIT 1
    `, [quote.id]);
    const approvalId = approvalRes.rows[0]?.after_data?.approvalId ?? null;
    const details = {
      status: 'applied',
      duplicate: true,
      entityVersion: Number(quote.version) || 1,
      quotationId: quote.id,
      quoteVersionId: quote.version_id,
      approvalId,
      workOrderId: existingOrder.id,
      workOrderNumber: existingOrder.display_number,
      workOrderStatus: existingOrder.status,
      invoiceId: existingInvoice?.id ?? null,
      documentNumber: existingInvoice?.document_number ?? null,
      invoiceStatus: existingInvoice?.status ?? null,
      invoicePdfPath: existingInvoice ? `/api/v3/sales/invoices/${existingInvoice.id}/pdf` : null
    };
    return Object.freeze({ ...details, details });
  }
  if (quote.status !== 'presented' || quote.version_status !== 'presented') {
    throw new DomainError('QUOTE_NOT_PRESENTED', 409, 'قدّم العرض أولًا قبل تحويله لأمر ورشة وفاتورة.');
  }

  const approvalDate = request?.approvalDate ? validCalendarDate(request.approvalDate) : cairoToday();
  const dueDate = request?.dueDate === undefined || request?.dueDate === null ? null : validCalendarDate(request.dueDate, 'dueDate');
  if (dueDate && dueDate < approvalDate) {
    throw new DomainError('QUOTE_DATE_INVALID', 400, 'تاريخ الاستحقاق ما ينفعش يسبق تاريخ الاعتماد.', { fieldNames: ['dueDate'] });
  }
  const itemRes = await tx.query(`
    SELECT description, quantity::text AS quantity, selling_price_piasters AS line_total_piasters
    FROM quote_items
    WHERE quote_version_id = $1
    ORDER BY display_position ASC
  `, [quote.version_id]);
  const items = itemRes.rows;
  if (!items.length) throw new DomainError('QUOTE_ITEMS_REQUIRED', 409, 'عرض السعر لازم يحتوي على بند واحد على الأقل قبل الاعتماد.');
  const firstItem = items[0];
  const snapshot = (await tx.query(`
    SELECT cs.input_snapshot FROM quote_versions qv
    JOIN cost_snapshots cs ON cs.id=qv.selected_cost_snapshot_id
    WHERE qv.id=$1
  `, [quote.version_id])).rows[0]?.input_snapshot;
  const taxRateBps = snapshot?.sheetPricing ? Number(snapshot.calculation?.taxRateBps ?? 0) : 0;

  const stages = Array.isArray(request?.stageNames) && request.stageNames.length > 0
    ? request.stageNames.filter((s) => DEFAULT_STAGES.includes(s))
    : [...DEFAULT_STAGES];

  await tx.query(`UPDATE quote_versions SET status = 'approved' WHERE id = $1`, [quote.version_id]);
  await tx.query(`UPDATE quotations SET status = 'converted', version = version + 1 WHERE id = $1`, [quote.id]);

  // Worker accepted_scope MUST NOT contain prices, margins, or customer private details
  const acceptedScope = {
    itemDescription: firstItem.description,
    quantity: Number(firstItem.quantity),
    stageNames: stages.length > 0 ? stages : [...DEFAULT_STAGES]
  };
  const workOrderId = randomUUID();
  const workOrderNumber = `WO-${String(quote.display_number).replace(/[^A-Za-z0-9_-]/g, '')}-${quote.version_num}`;

  await tx.query(`
    INSERT INTO workshop_orders (id, approved_quote_version_id, display_number, status, accepted_scope, approved_at, created_by, version)
    VALUES ($1, $2, $3, 'queued', $4::jsonb, NOW(), $5, 1)
  `, [workOrderId, quote.version_id, workOrderNumber, JSON.stringify(acceptedScope), actor.userId]);

  // Linked customer approval record for this exact quote version (idempotent by operation id)
  const approvalId = randomUUID();
  await tx.query(`
    INSERT INTO approval_requests (id, operation_id, required_permission, expected_version, state, reviewer_id, reason, decided_at)
    VALUES ($1,$2,'finance.manage',$3,'approved',$4,$5,NOW())
    ON CONFLICT (operation_id) DO UPDATE SET
      state='approved', reviewer_id=EXCLUDED.reviewer_id, reason=EXCLUDED.reason, decided_at=NOW()
  `, [approvalId, actor.operationId, Number(quote.version_num) || 1, actor.userId,
    `customer_approval:${quote.display_number}`]);

  // Customer approval automatically issues the linked sales invoice using an online atomic number.
  const invoiceClientId = quote.client_id ?? await ensureWalkInClient(tx);
  if (!quote.client_id) {
    await tx.query('UPDATE quotations SET client_id=$2 WHERE id=$1', [quote.id, invoiceClientId]);
  }
  const invoice = await issueAutoNumberedSalesInvoice(tx, actor, {
    invoiceDate: approvalDate,
    dueDate,
    clientId: invoiceClientId,
    items: buildAutoInvoiceItems(items),
    ...(taxRateBps > 0 ? { taxRateBps } : {})
  }, {
    source: 'quotation_approval',
    quotationId: quote.id,
    quoteVersionId: quote.version_id,
    workOrderId,
    approvalId
  });

  // Optional Stage 08 atomic deposit receipt or explicit owner exemption in the same transaction
  const depositAmountPiasters = request?.depositAmountPiasters === undefined || request?.depositAmountPiasters === null
    ? 0
    : Number(request.depositAmountPiasters);
  if (!Number.isSafeInteger(depositAmountPiasters) || depositAmountPiasters < 0) {
    throw new DomainError('QUOTE_DEPOSIT_INVALID', 400, 'قيمة العربون لازم تكون رقمًا صحيحًا بالقروش غير سالب.');
  }
  if (depositAmountPiasters > invoice.totalPiasters) {
    throw new DomainError('QUOTE_DEPOSIT_EXCEEDS_TOTAL', 400, 'قيمة العربون أكبر من إجمالي الفاتورة.');
  }
  const depositExemptionReason = typeof request?.depositExemptionReason === 'string'
    ? request.depositExemptionReason.trim().slice(0, 300)
    : '';
  let depositReceipt = null;
  if (depositAmountPiasters > 0) {
    const paymentId = randomUUID();
    depositReceipt = await collectSalesPayment(tx, {
      ...actor,
      requiredPermission: 'finance.manage',
      entityType: 'payment',
      entityId: paymentId,
      operationId: randomUUID()
    }, {
      clientId: invoiceClientId,
      receivedDate: approvalDate,
      amountPiasters: depositAmountPiasters,
      allocations: [{ invoiceId: invoice.invoiceId, amountPiasters: depositAmountPiasters }]
    });
  }

  await tx.query(`
    INSERT INTO audit_log (id, actor_id, device_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
    VALUES ($1, $2, $3, $4, 'quotation.approved_and_converted', 'quotation', $5, NOW(), $6::jsonb)
  `, [randomUUID(), actor.userId, actor.deviceId, actor.operationId, quote.id,
    JSON.stringify({
      quoteVersionId: quote.version_id, workOrderId, workOrderNumber, approvalId,
      invoiceId: invoice.invoiceId, documentNumber: invoice.documentNumber,
      approvalDate, dueDate,
      depositAmountPiasters,
      depositReceiptNumber: depositReceipt?.receiptNumber ?? null,
      depositExemptionReason: depositAmountPiasters === 0 && depositExemptionReason ? depositExemptionReason : null
    })]);

  const details = {
    status: 'applied',
    duplicate: invoice.duplicate === true,
    entityVersion: (Number(quote.version) || 1) + 1,
    quotationId: quote.id,
    quoteVersionId: quote.version_id,
    approvalId,
    workOrderId,
    workOrderNumber,
    workOrderStatus: 'queued',
    invoiceId: invoice.invoiceId,
    documentNumber: invoice.documentNumber,
    invoiceStatus: depositAmountPiasters === 0 ? 'issued' : (depositAmountPiasters >= invoice.totalPiasters ? 'paid' : 'partially_paid'),
    invoiceTotalPiasters: invoice.totalPiasters,
    depositAmountPiasters,
    depositReceiptId: depositReceipt?.receiptId ?? null,
    depositReceiptNumber: depositReceipt?.receiptNumber ?? null,
    depositExemptionReason: depositAmountPiasters === 0 && depositExemptionReason ? depositExemptionReason : null,
    invoicePdfPath: `/api/v3/sales/invoices/${invoice.invoiceId}/pdf`,
    approvalDate
  };
  return Object.freeze({ ...details, details });
}

export async function listQuotationsOverview(db, principal, { status = '', limit = 50 } = {}) {
  if (!principal?.userId) throw new DomainError('UNAUTHENTICATED', 401, 'سجّل الدخول الأول.');
  const perms = new Set(principal.permissionCodes ?? principal.permissions ?? []);
  if (!perms.has('finance.manage') && !perms.has('users.manage')) {
    throw new DomainError('FORBIDDEN', 403, 'عروض الأسعار متاحة للإدارة المالية فقط.');
  }
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 50));
  const allowed = new Set(['draft', 'presented', 'approved', 'rejected', 'expired', 'cancelled', 'converted']);
  const params = [];
  let where = '1=1';
  if (status && allowed.has(status)) {
    params.push(status);
    where += ` AND q.status = $${params.length}`;
  }
  params.push(safeLimit);
  const res = await db.query(`
    SELECT q.id, q.display_number, q.status, q.version, q.created_at,
           c.id AS client_id, c.name AS client_name,
           qv.id AS latest_version_id, qv.version AS latest_version, qv.valid_until,
           qi.item_description, qi.quantity, qi.line_total_piasters, qi.items_count,
           cs.input_snapshot->'sheetPricing' AS sheet_pricing,
           CASE WHEN cs.input_snapshot ? 'sheetPricing' THEN cs.input_snapshot->'calculation' END AS sheet_calculation,
           wo.id AS work_order_id, wo.display_number AS work_order_number, wo.status AS work_order_status,
           inv.id AS invoice_id, inv.document_number AS invoice_number, inv.status AS invoice_status
    FROM quotations q
    LEFT JOIN clients c ON c.id = q.client_id
    LEFT JOIN LATERAL (
      SELECT id, version, valid_until, selected_cost_snapshot_id FROM quote_versions WHERE quotation_id = q.id ORDER BY version DESC LIMIT 1
    ) qv ON TRUE
    LEFT JOIN cost_snapshots cs ON cs.id=qv.selected_cost_snapshot_id
    LEFT JOIN LATERAL (
      SELECT MIN(description) FILTER (WHERE display_position = 1) AS item_description,
             MIN(quantity) FILTER (WHERE display_position = 1) AS quantity,
             COALESCE(SUM(selling_price_piasters), 0)::bigint AS line_total_piasters,
             COUNT(*)::int AS items_count
      FROM quote_items WHERE quote_version_id = qv.id
    ) qi ON TRUE
    LEFT JOIN workshop_orders wo ON wo.approved_quote_version_id = qv.id
    LEFT JOIN LATERAL (
      SELECT i.id, i.document_number, i.status
      FROM invoices i JOIN invoice_versions v ON v.invoice_id=i.id
      WHERE COALESCE(v.snapshot->'linkage'->>'quoteVersionId', v.snapshot->>'quoteVersionId')=qv.id::text
        AND COALESCE(v.snapshot->'linkage'->>'extraCostId', v.snapshot->>'extraCostId','')=''
        AND i.deleted_at IS NULL
      ORDER BY v.version DESC LIMIT 1
    ) inv ON TRUE
    WHERE ${where}
    ORDER BY q.created_at DESC, q.display_number DESC
    LIMIT $${params.length}
  `, params);
  return Object.freeze({ quotations: res.rows });
}
