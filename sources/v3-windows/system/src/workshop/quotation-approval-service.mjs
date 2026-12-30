import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { calculateSheetQuote } from './sheet-quote-pricing.mjs';
import { assertConsistentQuoteCalculation, assertLowMarginApproval, calculateUnifiedQuote } from './unified-pricing-engine.mjs';
import { resolveWorkshopOverheadBasis } from './overhead-basis-service.mjs';
import { getPricingPolicy, applyPricingPolicy } from './pricing-policy-service.mjs';
import {
  assertQuotationClientBeforePresent,
  assertQuotationClientChangeAllowed,
  cloneQuotationDraft,
  rejectQuotationKeepingHistory
} from '../core/v54-policy-enforcement.mjs';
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

async function requireEstimatedPriceApproval(tx,actor,materials,approval) {
  const ids=[...new Set(materials.filter(m=>m.customerOwned!==true&&UUID_RE.test(m.materialId??'')).map(m=>m.materialId))];
  const anonymous=materials.filter(m=>m.customerOwned!==true&&!UUID_RE.test(m.materialId??'')).length;
  if(!ids.length&&!anonymous)return null;
  const rows=(await tx.query(`SELECT material_id,price_kind FROM material_prices WHERE material_id=ANY($1::uuid[])
    AND price_kind IN ('reference','actual') AND approved_by IS NOT NULL AND price_piasters>0
    AND effective_from<=NOW() AND (effective_to IS NULL OR effective_to>NOW())`,[ids])).rows;
  const missing=ids.filter(id=>!['reference','actual'].every(kind=>rows.some(r=>r.material_id===id&&r.price_kind===kind)));
  if(!missing.length&&!anonymous)return null;
  const reason=String(approval?.reason??'').trim();
  if(actor.role!=='admin'||approval?.approved!==true||reason.length<3||reason.length>500)
    throw new DomainError('MATERIAL_ESTIMATE_APPROVAL_REQUIRED',409,'خامة بدون سعر معتمد تحتاج سعرًا تقديريًا موجبًا وموافقة المالك مع السبب.');
  return {materialIds:missing,anonymousMaterials:anonymous,approvedBy:actor.userId,reason};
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
  return buildQuotation(tx,actor,request);
}

export async function saveQuotationDraft(tx,actor,request) {
  requireFinanceAdmin(actor);
  const id=request?.quotationId??actor.entityId;
  if(!UUID_RE.test(id??'')) throw new DomainError('QUOTE_ID_INVALID',400,'معرّف العرض غير صالح.');
  const draft=await latestQuotationForUpdate(tx,id);
  if(!draft||draft.status!=='draft'||draft.version_status!=='draft')
    throw new DomainError('QUOTE_REVISION_REQUIRED',409,'عدّل العرض في المسودة فقط أو أصدر نسخة جديدة.');
  if(request.expectedVersion!==Number(draft.version))
    throw new DomainError('QUOTE_VERSION_CONFLICT',409,'العرض اتغير. حدّث البيانات قبل الحفظ.');
  if(draft.selected_cost_snapshot_id&&!request.unifiedPricing&&!request.sheetPricing)
    throw new DomainError('QUOTE_PRICING_REQUIRED',409,'أعد حساب تكلفة العرض قبل حفظ التعديل.');
  return buildQuotation(tx,actor,{...request,displayNumber:draft.display_number},draft);
}

async function buildQuotation(tx, actor, request, draft=null) {
  requireFinanceAdmin(actor);
  if (request?.unifiedPricing !== undefined && request?.sheetPricing !== undefined) {
    throw new DomainError('QUOTE_PRICING_CONFLICT', 400, 'اختار طريقة تسعير واحدة للعرض وأعد الحساب.');
  }
  if (request?.clientId !== undefined && request?.clientId !== null && request?.clientId !== '' && !UUID_RE.test(request.clientId)) {
    throw new DomainError('QUOTE_INVALID', 400, 'معرّف العميل غير صالح.');
  }
  const clientId = request?.clientId || null;
  const clientBranchId=await requireQuoteBranch(tx,clientId,request?.clientBranchId);
  if(clientId) await requireActiveClient(tx,clientId);
  const displayNumber = String(request?.displayNumber ?? '').trim();
  if (!displayNumber || displayNumber.length > 64) {
    throw new DomainError('QUOTE_INVALID', 400, 'رقم عرض السعر مطلوب.');
  }
  const validUntil = request?.validUntil ? validCalendarDate(String(request.validUntil).trim(), 'validUntil') : null;

  const rawItems = Array.isArray(request?.items) && request.items.length > 0
    ? request.items
    : [{ description: request?.description, quantity: request?.quantity, unitPricePiasters: request?.unitPricePiasters, lineTotalPiasters: request?.lineTotalPiasters }];

  let unifiedCalculation = null;
  let unifiedPricing = request?.unifiedPricing;
  let estimatedPriceApproval=null;
  if (request?.unifiedPricing !== undefined) {
    await tx.query("SELECT pg_advisory_xact_lock_shared(hashtext('madar-pricing-policy'))");
    unifiedPricing = await resolveWorkshopOverheadBasis(tx,applyPricingPolicy(unifiedPricing, await getPricingPolicy(tx)));
    unifiedCalculation = calculateUnifiedQuote(unifiedPricing);
    // A selected catalog material must survive into the production scope.
    // Reject stale or malformed IDs instead of silently dropping components.
    const selectedMaterials = unifiedPricing.products.flatMap(p => p.materials ?? [])
      .filter(m => m.materialId != null && m.materialId !== '');
    if (selectedMaterials.some(m => !UUID_RE.test(m.materialId))) {
      throw new DomainError('QUOTE_MATERIAL_UNAVAILABLE', 409, 'معرّف خامة غير صالح؛ اختار الخامة من الكتالوج.');
    }
    const selectedIds = [...new Set(selectedMaterials.map(m => m.materialId))];
    if (selectedIds.length) {
      const active = await tx.query("SELECT id,unit FROM materials WHERE id=ANY($1::uuid[]) AND status='active' FOR SHARE", [selectedIds]);
      if (active.rows.length !== selectedIds.length || selectedMaterials.some(m =>
        m.sheetWidthMm && active.rows.find(r => r.id === m.materialId)?.unit !== 'sheet')) {
        throw new DomainError('QUOTE_MATERIAL_UNAVAILABLE', 409, 'خامة من العرض غير نشطة أو وحدتها غير مناسبة.');
      }
    }
    estimatedPriceApproval=await requireEstimatedPriceApproval(tx,actor,unifiedPricing.products.flatMap(p=>p.materials??[]),request.estimatedPriceApproval);
    // Reject stale or mismatched totals before saving
    assertConsistentQuoteCalculation(unifiedCalculation, request.expectedTotals);
    // D050 / FIX-014: Authoritative server guard for margin < 25%
    assertLowMarginApproval(unifiedCalculation, actor, request.lowMarginApproval);
  }

  // When unifiedPricing is present, use EXACT authoritative finalNetSalePiasters per product (NEVER reconstruct from rounded unit prices!)
  const normalizedItems = unifiedCalculation
    ? unifiedCalculation.products.map((prod) => {
        const lineTotalBig = BigInt(prod.finalNetSalePiasters);
        if (lineTotalBig <= 0n) {
          throw new DomainError('QUOTE_INVALID', 400, 'إجمالي المنتج يجب أن يكون موجبًا.');
        }
        const qty = Number(prod.quantity);
        const unitApprox = Number(lineTotalBig / BigInt(Math.max(1, qty)));
        return {
          description: prod.description,
          quantity: qty,
          unitPricePiasters: Math.max(1, unitApprox),
          lineTotalPiasters: Number(lineTotalBig),
          materials: prod.grids
        };
      })
    : rawItems.map((raw) => {
        const description = String(raw?.description ?? '').trim();
        const quantity = Number(raw?.quantity);
        if (!description || description.length > 500) {
          throw new DomainError('QUOTE_INVALID', 400, 'وصف الصنف مطلوب.');
        }
        if (!Number.isFinite(quantity) || quantity <= 0) {
          throw new DomainError('QUOTE_INVALID', 400, 'الكمية لازم تكون رقمًا موجبًا صالحًا.');
        }
        // Support exact integer lineTotalPiasters without rounding loss (e.g. 1000 EGP / 3 units = 100000 piasters!)
        if (raw?.lineTotalPiasters !== undefined && raw?.lineTotalPiasters !== null) {
          const lineTotal = Number(raw.lineTotalPiasters);
          if (!Number.isSafeInteger(lineTotal) || lineTotal <= 0) {
            throw new DomainError('QUOTE_INVALID', 400, 'إجمالي البند لازم يكون رقم قروش صحيح موجب.');
          }
          const unitApprox = Math.max(1, Math.floor(lineTotal / quantity));
          return { description, quantity, unitPricePiasters: unitApprox, lineTotalPiasters: lineTotal };
        }
        const unitPricePiasters = Number(raw?.unitPricePiasters);
        if (!Number.isSafeInteger(unitPricePiasters) || unitPricePiasters <= 0) {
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

  let sheetCalculation = null;
  if (request?.sheetPricing !== undefined) {
    if(request.sheetPricing?.materials?.some(m=>!(Number(m.referenceUnitPricePiasters)>0)||m.actualUnitCostPiasters!=null&&!(Number(m.actualUnitCostPiasters)>0)))
      throw new DomainError('MATERIAL_PRICE_MISSING',400,'أدخل تكلفة موجبة للخامة.');
    estimatedPriceApproval=await requireEstimatedPriceApproval(tx,actor,request.sheetPricing?.materials??[],request.estimatedPriceApproval);
    sheetCalculation = calculateSheetQuote(request.sheetPricing);
    // D050 / FIX-014: Enforce low-margin approval on sheet quote path too
    assertLowMarginApproval(sheetCalculation.price, actor, request.lowMarginApproval);
    if (normalizedItems.length !== 1 || normalizedItems[0].quantity !== request.sheetPricing.quantity
        || normalizedItems[0].unitPricePiasters !== sheetCalculation.unitPricePiasters
        || request.sheetPricing.materials.some((m) => !UUID_RE.test(m.materialId))) {
      throw new DomainError('QUOTE_SHEET_PRICE_MISMATCH', 400, 'سعر البند أو كميته لا يطابق حساب الخامات. أعد الحساب قبل الحفظ.');
    }
    // The displayed unit price is rounded. Persist the authoritative line total
    // and keep shipping separate so approval and printing retain the quote total.
    const productNet = BigInt(sheetCalculation.netPiasters) - BigInt(sheetCalculation.price.shippingCollectedPiasters);
    if (productNet <= 0n || productNet > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new DomainError('QUOTE_SHEET_PRICE_MISMATCH', 400, 'إجمالي المنتج غير صالح.');
    }
    normalizedItems[0].lineTotalPiasters = Number(productNet);
    const ids = [...new Set(request.sheetPricing.materials.map((m) => m.materialId))];
    const catalog = await tx.query("SELECT id, unit FROM materials WHERE id=ANY($1::uuid[]) AND status='active'", [ids]);
    if (catalog.rows.length !== ids.length || catalog.rows.some((m) => m.unit !== 'sheet')) {
      throw new DomainError('QUOTE_MATERIAL_UNAVAILABLE', 409, 'اختر ألواحًا نشطة من كتالوج الخامات.');
    }
  }

  const quotationId = draft?.id??(UUID_RE.test(actor.entityId ?? '') ? actor.entityId : randomUUID());
  const versionId = draft?.version_id??randomUUID();
  const lineTotalPiasters = normalizedItems.reduce((sum, item) => sum + item.lineTotalPiasters, 0);

  if(draft) {
    await tx.query('UPDATE quote_versions SET selected_cost_snapshot_id=NULL,client_id=$2,client_branch_id=$3,valid_until=$4 WHERE id=$1',
      [versionId,clientId,clientBranchId,validUntil]);
    await tx.query('DELETE FROM item_components WHERE quote_item_id IN (SELECT id FROM quote_items WHERE quote_version_id=$1)',[versionId]);
    await tx.query('DELETE FROM quote_items WHERE quote_version_id=$1',[versionId]);
    await tx.query('UPDATE quotations SET client_id=$2,version=version+1 WHERE id=$1',[quotationId,clientId]);
  } else {
  await tx.query(`
    INSERT INTO quotations (id, client_id, display_number, status, created_by, created_at, version)
    VALUES ($1, $2, $3, 'draft', $4, NOW(), 1)
  `, [quotationId, clientId, displayNumber, actor.userId]);

  await tx.query(`
    INSERT INTO quote_versions (id, quotation_id, version, status, valid_until, created_at, created_by,client_id,client_branch_id)
    VALUES ($1, $2, 1, 'draft', $3, NOW(), $4,$5,$6)
  `, [versionId, quotationId, validUntil, actor.userId,clientId,clientBranchId]);
  }

  let firstItemId;
  for (let i = 0; i < normalizedItems.length; i += 1) {
    const item = normalizedItems[i];
    const itemId = randomUUID();
    if (i === 0) firstItemId = itemId;
    await tx.query(`
      INSERT INTO quote_items (id, quote_version_id, description, quantity, selling_price_piasters, display_position)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [itemId, versionId, item.description, item.quantity, item.lineTotalPiasters, i + 1]);
    // Persist EVERY product's material components for unifiedPricing when valid UUID materialIds exist
    if (unifiedCalculation && !sheetCalculation) {
      const rawMats = Array.isArray(unifiedPricing?.products?.[i]?.materials)
        ? unifiedPricing.products[i].materials
        : [];
      for (let mi = 0; mi < rawMats.length; mi += 1) {
        const mat = rawMats[mi];
        if (!UUID_RE.test(mat?.materialId ?? '')) continue;
        const existsMat = (await tx.query('SELECT 1 FROM materials WHERE id=$1', [mat.materialId])).rows[0];
        if (!existsMat) continue;
        const grid=unifiedCalculation.products[i]?.grids?.find(g=>g.materialIndex===mi)?.grid;
        const pulled = Number(grid?.sharedSheetEquivalent ?? grid?.pulledSheets ?? mat.partsPerProduct ?? 1);
        await tx.query(`
          INSERT INTO item_components (id, quote_item_id, material_id, dimensions, quantity, unit, display_position)
          VALUES ($1,$2,$3,$4::jsonb,$5,'sheet',$6)
        `, [randomUUID(), itemId, mat.materialId, JSON.stringify({
          sheetWidthMm: mat.sheetWidthMm ?? null,
          sheetLengthMm: mat.sheetLengthMm ?? null,
          partWidthMm: mat.partWidthMm ?? null,
          partLengthMm: mat.partLengthMm ?? null,
          partsPerProduct: mat.partsPerProduct ?? 1,
          customerOwned: mat.customerOwned === true,
          thicknessMm: mat.thicknessMm ?? null
        }), Math.max(0.0001, pulled), mi]);
      }
    }
  }
  if (unifiedCalculation && !sheetCalculation) {
    const snapshotId = randomUUID();
    await tx.query(`
      INSERT INTO cost_snapshots (id, quote_version_id, formula_version, input_snapshot, total_cost_piasters, calculated_at, calculated_by)
      VALUES ($1,$2,$3,$4::jsonb,$5,NOW(),$6)
    `, [snapshotId, versionId, unifiedCalculation.policyVersion,
      JSON.stringify({ unifiedPricing, calculation: unifiedCalculation, lowMarginApproval: request.lowMarginApproval ?? null,estimatedPriceApproval }),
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
      JSON.stringify({ sheetPricing: request.sheetPricing, calculation: sheetCalculation,estimatedPriceApproval }),
      sheetCalculation.price.estimatedCostPiasters, actor.userId]);
    await tx.query('UPDATE quote_versions SET selected_cost_snapshot_id=$2 WHERE id=$1', [versionId, snapshotId]);
  }

  await tx.query(`
    INSERT INTO audit_log (id, actor_id, device_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
    VALUES ($1, $2, $3, $4, $7, 'quotation', $5, NOW(), $6::jsonb)
  `, [randomUUID(), actor.userId, actor.deviceId, actor.operationId, quotationId,
    JSON.stringify({
      displayNumber,
      version: 1,
      itemsCount: normalizedItems.length,
      quantity: normalizedItems[0].quantity,
      unitPricePiasters: normalizedItems[0].unitPricePiasters,
      lineTotalPiasters,
      validUntil
    }),draft?'quotation.draft_updated':'quotation.created']);

  return Object.freeze({
    status: 'applied',
    entityVersion: draft?Number(draft.version)+1:1,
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
      || Object.keys(request ?? {}).some((key) => !['quotationId','lowMarginApproval'].includes(key))) {
    throw new DomainError('QUOTE_INVALID', 400, 'بيانات تقديم العرض غير صالحة.');
  }
  const quote = (await tx.query(`
    SELECT q.id, q.client_id, q.status, q.version, qv.id AS version_id, qv.status AS version_status, qv.selected_cost_snapshot_id,qv.client_branch_id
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
  // D069: Presenting requires an identified client; drafts may remain provisional.
  assertQuotationClientBeforePresent({ clientId: quote.client_id });
  await requireActiveClient(tx,quote.client_id);
  await requireQuoteBranch(tx,quote.client_id,quote.client_branch_id);
  if((await tx.query(`SELECT 1 FROM file_links l JOIN files f ON f.id=l.file_id WHERE l.entity_type='quotation_version'
    AND l.entity_id=$1 AND l.deleted_at IS NULL AND (f.scan_state<>'accepted' OR NOT EXISTS(
      SELECT 1 FROM file_locations x WHERE x.file_id=f.id AND x.status='verified' AND x.verified_sha256=f.sha256)) LIMIT 1`,[quote.version_id])).rows.length)
    throw new DomainError('QUOTE_ATTACHMENT_PENDING',409,'راجع سلامة مرفقات العرض قبل تقديمه.');
  const snapshot = quote.selected_cost_snapshot_id
    ? (await tx.query('SELECT input_snapshot FROM cost_snapshots WHERE id=$1',[quote.selected_cost_snapshot_id])).rows[0]?.input_snapshot : null;
  if (snapshot?.calculation?.ownerApprovalRequired) {
    assertLowMarginApproval(snapshot.calculation, actor, request?.lowMarginApproval ?? snapshot.lowMarginApproval);
  }
  await tx.query("UPDATE quotations SET status='presented',version=version+1 WHERE id=$1", [quotationId]);
  await tx.query("UPDATE quote_versions SET status='presented',presented_at=NOW(),client_id=$2 WHERE id=$1", [quote.version_id,quote.client_id]);
  const version = Number(quote.version) + 1;
  await tx.query(`
    INSERT INTO audit_log (id,actor_id,device_id,operation_id,action,entity_type,entity_id,occurred_at,before_data,after_data)
    VALUES ($1,$2,$3,$4,'quotation.presented','quotation',$5,NOW(),$6::jsonb,$7::jsonb)
  `, [randomUUID(), actor.userId, actor.deviceId, actor.operationId, quotationId,
    JSON.stringify({ status: 'draft', version: quote.version }),
    JSON.stringify({ status: 'presented', version, entityVersion: version, lowMarginApproval:request?.lowMarginApproval ?? snapshot?.lowMarginApproval ?? null })]);
  return Object.freeze({ status: 'applied', duplicate: false, quotationId, entityVersion: version });
}

async function latestQuotationForUpdate(tx, quotationId) {
  const result = await tx.query(`
    SELECT q.id, q.client_id, q.display_number, q.status, q.version,
           qv.id AS version_id, qv.version AS version_num, qv.status AS version_status,
           qv.selected_cost_snapshot_id,qv.client_id AS version_client_id,qv.client_branch_id
    FROM quotations q
    JOIN quote_versions qv ON qv.quotation_id = q.id
    WHERE q.id = $1
    ORDER BY qv.version DESC
    LIMIT 1
    FOR UPDATE OF q, qv
  `, [quotationId]);
  return result.rows[0] ?? null;
}

async function requireActiveClient(tx, clientId) {
  const row = (await tx.query(
    "SELECT id FROM clients WHERE id=$1 AND status='active' AND deleted_at IS NULL FOR SHARE",
    [clientId]
  )).rows[0];
  if (!row) throw new DomainError('QUOTE_CLIENT_NOT_FOUND', 404, 'العميل المحدد غير موجود أو غير نشط.');
  return row.id;
}

async function requireActiveVersionMaterials(tx, versionId) {
  const rows = (await tx.query(`SELECT m.id,m.status FROM materials m
    WHERE EXISTS (SELECT 1 FROM item_components c JOIN quote_items i ON i.id=c.quote_item_id
      WHERE c.material_id=m.id AND i.quote_version_id=$1) ORDER BY m.id FOR SHARE`, [versionId])).rows;
  if (rows.some(row => row.status !== 'active'))
    throw new DomainError('QUOTE_MATERIAL_UNAVAILABLE', 409, 'العرض يحتوي على خامة مؤرشفة أو غير نشطة. راجع الخامات قبل إنشاء طلب جديد.');
}

async function requireQuoteBranch(tx,clientId,branchId) {
  if(branchId===undefined||branchId===null||branchId==='')return null;
  if(!UUID_RE.test(clientId??'')||!UUID_RE.test(branchId??'')) throw new DomainError('QUOTE_BRANCH_INVALID',400,'حدد العميل والفرع الصحيحين.');
  const row=(await tx.query('SELECT id FROM client_branches WHERE id=$1 AND client_id=$2 AND active=TRUE FOR SHARE',[branchId,clientId])).rows[0];
  if(!row) throw new DomainError('QUOTE_BRANCH_INVALID',409,'الفرع لا يتبع العميل أو غير نشط.');
  return row.id;
}

async function copyVersionAttachments(tx,sourceId,targetId,actor) {
  await tx.query(`INSERT INTO file_links(id,file_id,entity_type,entity_id,role,display_position,created_by,created_at)
    SELECT gen_random_uuid(),file_id,'quotation_version',$2,role,display_position,$3,NOW() FROM file_links
    WHERE entity_type='quotation_version' AND entity_id=$1 AND deleted_at IS NULL`,[sourceId,targetId,actor.userId]);
}

async function copySnapshotForVersion(tx, sourceSnapshotId, targetVersionId, actor, override = null) {
  if (!sourceSnapshotId && !override) return null;
  const source = sourceSnapshotId
    ? (await tx.query(
      `SELECT formula_version, input_snapshot, total_cost_piasters::text AS total_cost_piasters
       FROM cost_snapshots WHERE id=$1`,
      [sourceSnapshotId]
    )).rows[0]
    : null;
  if (!source && !override) return null;
  const snapshotId = randomUUID();
  const formulaVersion = override?.formulaVersion ?? source?.formula_version ?? 'madar-v3-unified-1';
  const inputSnapshot = override?.inputSnapshot ?? source?.input_snapshot ?? {};
  const totalCost = override?.totalCostPiasters ?? source?.total_cost_piasters ?? 0;
  await tx.query(`
    INSERT INTO cost_snapshots (id, quote_version_id, formula_version, input_snapshot, total_cost_piasters, calculated_at, calculated_by)
    VALUES ($1,$2,$3,$4::jsonb,$5,NOW(),$6)
  `, [snapshotId, targetVersionId, formulaVersion, JSON.stringify(inputSnapshot), totalCost, actor.userId]);
  await tx.query('UPDATE quote_versions SET selected_cost_snapshot_id=$2 WHERE id=$1', [targetVersionId, snapshotId]);
  return snapshotId;
}

async function copyQuoteItemsAndComponents(tx, sourceVersionId, targetVersionId) {
  const items = (await tx.query(`
    SELECT id, description, quantity::text AS quantity, selling_price_piasters, display_position
    FROM quote_items WHERE quote_version_id=$1 ORDER BY display_position ASC
  `, [sourceVersionId])).rows;
  for (const item of items) {
    const newItemId = randomUUID();
    await tx.query(`
      INSERT INTO quote_items (id, quote_version_id, description, quantity, selling_price_piasters, display_position)
      VALUES ($1,$2,$3,$4,$5,$6)
    `, [newItemId, targetVersionId, item.description, item.quantity, item.selling_price_piasters, item.display_position]);
    const comps = (await tx.query(`
      SELECT material_id, dimensions, quantity::text AS quantity, unit, waste_factor, display_position
      FROM item_components WHERE quote_item_id=$1 ORDER BY display_position ASC
    `, [item.id])).rows;
    for (const comp of comps) {
      await tx.query(`
        INSERT INTO item_components (id, quote_item_id, material_id, dimensions, quantity, unit, waste_factor, display_position)
        VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8)
      `, [randomUUID(), newItemId, comp.material_id, JSON.stringify(comp.dimensions), comp.quantity,
        comp.unit, comp.waste_factor, comp.display_position]);
    }
  }
  return items;
}

/** D065: Client may only be changed while the quote is still a draft; sent quotes need a new version. */
export async function updateQuotationClient(tx, actor, request) {
  requireFinanceAdmin(actor);
  const quotationId = request?.quotationId ?? actor.entityId;
  const clientId = request?.clientId;
  if (!request || typeof request !== 'object' || Array.isArray(request)
      || Object.keys(request).some((key) => !['quotationId', 'clientId','clientBranchId'].includes(key))
      || !UUID_RE.test(quotationId ?? '') || !UUID_RE.test(clientId ?? '')) {
    throw new DomainError('QUOTE_INVALID', 400, 'بيانات تعديل عميل عرض السعر غير صالحة.');
  }
  const quote = await latestQuotationForUpdate(tx, quotationId);
  if (!quote) throw new DomainError('QUOTE_NOT_FOUND', 404, 'عرض السعر مش موجود.');
  if (quote.status !== 'draft' || quote.version_status !== 'draft') {
    assertQuotationClientChangeAllowed(quote.status);
    throw new DomainError('QUOTE_STATE_INVALID', 409, 'لا يمكن تعديل عميل هذا الإصدار في حالته الحالية.');
  }
  await requireActiveClient(tx, clientId);
  const branchId=await requireQuoteBranch(tx,clientId,request.clientBranchId);
  if (quote.client_id === clientId && (quote.client_branch_id??null)===branchId) {
    return Object.freeze({ status: 'applied', duplicate: true, quotationId, clientId, entityVersion: Number(quote.version) });
  }
  const updated = await tx.query(
    'UPDATE quotations SET client_id=$2, version=version+1 WHERE id=$1 RETURNING version',
    [quotationId, clientId]
  );
  const version = Number(updated.rows[0].version);
  await tx.query('UPDATE quote_versions SET client_id=$2,client_branch_id=$3 WHERE id=$1',[quote.version_id,clientId,branchId]);
  await tx.query(`
    INSERT INTO audit_log (id,actor_id,device_id,operation_id,action,entity_type,entity_id,occurred_at,before_data,after_data)
    VALUES ($1,$2,$3,$4,'quotation.client_changed','quotation',$5,NOW(),$6::jsonb,$7::jsonb)
  `, [randomUUID(), actor.userId, actor.deviceId, actor.operationId, quotationId,
    JSON.stringify({ clientId: quote.client_id, version: Number(quote.version) }),
    JSON.stringify({ clientId, version })]);
  return Object.freeze({ status: 'applied', duplicate: false, quotationId, clientId, entityVersion: version });
}

/** D068: Record client rejection and reason without deleting the quote or its items. */
export async function rejectQuotation(tx, actor, request) {
  requireFinanceAdmin(actor);
  const quotationId = request?.quotationId ?? actor.entityId;
  if (!request || typeof request !== 'object' || Array.isArray(request)
      || Object.keys(request).some((key) => !['quotationId', 'reason'].includes(key))
      || !UUID_RE.test(quotationId ?? '') || typeof request.reason !== 'string'
      || request.reason.trim().length < 3 || request.reason.length > 500) {
    throw new DomainError('QUOTE_REJECT_INVALID', 400, 'سبب رفض العرض مطلوب (3 أحرف على الأقل).');
  }
  const reason = request.reason.trim();
  const prior = await tx.query(
    "SELECT after_data FROM audit_log WHERE operation_id=$1 AND action='quotation.rejected' LIMIT 1",
    [actor.operationId]
  );
  if (prior.rows[0]) {
    const after = prior.rows[0].after_data ?? {};
    if (after.quotationId !== quotationId || after.reason !== reason) {
      throw new DomainError('QUOTE_OPERATION_REUSED', 409, 'معرّف العملية مستخدم لرفض عرض مختلف.');
    }
    return Object.freeze({ status: 'applied', duplicate: true, quotationId, quotationStatus: 'rejected', rejectionReason: reason, entityVersion: after.entityVersion });
  }
  const quote = await latestQuotationForUpdate(tx, quotationId);
  if (!quote) throw new DomainError('QUOTE_NOT_FOUND', 404, 'عرض السعر مش موجود.');
  if (!['draft', 'presented'].includes(quote.status)) {
    throw new DomainError('QUOTE_STATE_INVALID', 409, 'لا يمكن تسجيل رفض عرض في حالته الحالية.');
  }
  const rejected = rejectQuotationKeepingHistory({ id: quote.id, status: quote.status }, reason);
  const updated = await tx.query(`
    UPDATE quotations
    SET status=$2, rejection_reason=$3, rejected_at=NOW(), version=version+1
    WHERE id=$1 RETURNING version
  `, [quotationId, rejected.status, rejected.rejectionReason]);
  await tx.query("UPDATE quote_versions SET status='rejected' WHERE id=$1", [quote.version_id]);
  const entityVersion = Number(updated.rows[0].version);
  await tx.query(`
    INSERT INTO audit_log (id,actor_id,device_id,operation_id,action,entity_type,entity_id,occurred_at,before_data,after_data)
    VALUES ($1,$2,$3,$4,'quotation.rejected','quotation',$5,NOW(),$6::jsonb,$7::jsonb)
  `, [randomUUID(), actor.userId, actor.deviceId, actor.operationId, quotationId,
    JSON.stringify({ status: quote.status, version: Number(quote.version), versionId: quote.version_id }),
    JSON.stringify({ quotationStatus: rejected.status, rejectionReason: rejected.rejectionReason, deleted: false, version: entityVersion })]);
  return Object.freeze({
    status: 'applied', duplicate: false, quotationId, quotationStatus: rejected.status,
    rejectionReason: rejected.rejectionReason, entityVersion
  });
}

/** D067: Issue a new draft revision for a sent/rejected quote while preserving the original version. */
export async function reviseQuotation(tx, actor, request) {
  requireFinanceAdmin(actor);
  const quotationId = request?.quotationId ?? actor.entityId;
  if (!request || typeof request !== 'object' || Array.isArray(request)
      || Object.keys(request).some((key) => !['quotationId', 'clientId', 'clientBranchId','validUntil'].includes(key))
      || !UUID_RE.test(quotationId ?? '')) {
    throw new DomainError('QUOTE_INVALID', 400, 'بيانات إصدار نسخة جديدة من العرض غير صالحة.');
  }
  const quote = await latestQuotationForUpdate(tx, quotationId);
  if (!quote) throw new DomainError('QUOTE_NOT_FOUND', 404, 'عرض السعر مش موجود.');
  if (!['presented', 'rejected'].includes(quote.status)) {
    throw new DomainError('QUOTE_STATE_INVALID', 409, 'إصدار نسخة جديدة متاح للعروض المرسلة أو المرفوضة فقط.');
  }
  const validUntil = request.validUntil === undefined || request.validUntil === null || request.validUntil === ''
    ? null
    : validCalendarDate(String(request.validUntil).trim(), 'validUntil');
  let clientId = quote.client_id;
  if (request.clientId !== undefined && request.clientId !== null && request.clientId !== '') {
    if (!UUID_RE.test(request.clientId)) throw new DomainError('QUOTE_INVALID', 400, 'معرّف العميل غير صالح.');
    clientId = await requireActiveClient(tx, request.clientId);
  }
  const newVersionNumber = Number(quote.version_num) + 1;
  const newVersionId = randomUUID();
  const branchId=await requireQuoteBranch(tx,clientId,request.clientBranchId===undefined&&clientId===quote.client_id?quote.client_branch_id:request.clientBranchId);
  await tx.query(`
    INSERT INTO quote_versions (id, quotation_id, version, status, valid_until, created_at, created_by,client_id,client_branch_id)
    VALUES ($1,$2,$3,'draft',$4,NOW(),$5,$6,$7)
  `, [newVersionId, quotationId, newVersionNumber, validUntil, actor.userId,clientId,branchId]);
  await copyVersionAttachments(tx,quote.version_id,newVersionId,actor);
  await copyQuoteItemsAndComponents(tx, quote.version_id, newVersionId);
  await copySnapshotForVersion(tx, quote.selected_cost_snapshot_id, newVersionId, actor);
  await tx.query("UPDATE quote_versions SET status='superseded' WHERE id=$1", [quote.version_id]);
  const updated = await tx.query(`
    UPDATE quotations
    SET status='draft', client_id=$2, rejection_reason=NULL, rejected_at=NULL, version=version+1
    WHERE id=$1 RETURNING version
  `, [quotationId, clientId]);
  const entityVersion = Number(updated.rows[0].version);
  await tx.query(`
    INSERT INTO audit_log (id,actor_id,device_id,operation_id,action,entity_type,entity_id,occurred_at,before_data,after_data)
    VALUES ($1,$2,$3,$4,'quotation.revised','quotation',$5,NOW(),$6::jsonb,$7::jsonb)
  `, [randomUUID(), actor.userId, actor.deviceId, actor.operationId, quotationId,
    JSON.stringify({ status: quote.status, versionId: quote.version_id, versionNumber: Number(quote.version_num) }),
    JSON.stringify({ status: 'draft', versionId: newVersionId, versionNumber: newVersionNumber, clientId, entityVersion })]);
  return Object.freeze({
    status: 'applied', duplicate: false, quotationId, quoteVersionId: newVersionId,
    revisionVersion: newVersionNumber, clientId, entityVersion
  });
}

async function currentMaterialPrices(tx, materialIds) {
  const ids = [...new Set(materialIds.filter((id) => UUID_RE.test(id ?? '')))];
  if (!ids.length) return new Map();
  const rows = (await tx.query(`
    SELECT DISTINCT ON (material_id, price_kind)
           material_id, price_kind, price_piasters::text AS price_piasters
    FROM material_prices
    WHERE material_id = ANY($1::uuid[]) AND approved_by IS NOT NULL AND price_piasters>0 AND effective_to IS NULL AND effective_from <= NOW()
    ORDER BY material_id, price_kind, effective_from DESC
  `, [ids])).rows;
  const map = new Map();
  for (const row of rows) {
    map.set(`${row.material_id}:${row.price_kind}`, Number(row.price_piasters));
  }
  return map;
}

/** D066: Clone a quotation into an independent draft using either its historical prices or current prices. */
export async function cloneQuotation(tx, actor, request) {
  requireFinanceAdmin(actor);
  const allowedKeys = ['sourceQuotationId', 'displayNumber', 'priceMode', 'validUntil', 'clientId','clientBranchId', 'lowMarginApproval'];
  if (!request || typeof request !== 'object' || Array.isArray(request)
      || Object.keys(request).some((key) => !allowedKeys.includes(key))
      || !UUID_RE.test(request.sourceQuotationId ?? '')) {
    throw new DomainError('QUOTE_INVALID', 400, 'بيانات نسخ عرض السعر غير صالحة.');
  }
  const displayNumber = String(request.displayNumber ?? '').trim();
  if (!displayNumber || displayNumber.length > 64) {
    throw new DomainError('QUOTE_INVALID', 400, 'رقم عرض السعر الجديد مطلوب.');
  }
  const priceMode = request.priceMode ?? 'old';
  if (!['old', 'current'].includes(priceMode)) {
    throw new DomainError('QUOTE_PRICE_MODE_INVALID', 400, 'اختر الأسعار القديمة أو الحالية عند نسخ العرض.');
  }
  const validUntil = request.validUntil === undefined || request.validUntil === null || request.validUntil === ''
    ? null
    : validCalendarDate(String(request.validUntil).trim(), 'validUntil');
  const taken = await tx.query('SELECT 1 FROM quotations WHERE display_number=$1', [displayNumber]);
  if (taken.rows[0]) throw new DomainError('QUOTE_NUMBER_TAKEN', 409, 'رقم عرض السعر مستخدم بالفعل.');
  const source = await latestQuotationForUpdate(tx, request.sourceQuotationId);
  if (!source) throw new DomainError('QUOTE_NOT_FOUND', 404, 'عرض السعر المصدر مش موجود.');
  await requireActiveVersionMaterials(tx, source.version_id);
  let clientId = source.client_id;
  if (request.clientId !== undefined && request.clientId !== null && request.clientId !== '') {
    if (!UUID_RE.test(request.clientId)) throw new DomainError('QUOTE_INVALID', 400, 'معرّف العميل غير صالح.');
    clientId = await requireActiveClient(tx, request.clientId);
  }
  const sourceItems = (await tx.query(`
    SELECT id, description, quantity::text AS quantity, selling_price_piasters, display_position
    FROM quote_items WHERE quote_version_id=$1 ORDER BY display_position ASC
  `, [source.version_id])).rows;
  if (!sourceItems.length) throw new DomainError('QUOTE_ITEMS_REQUIRED', 409, 'عرض السعر المصدر لا يحتوي على بنود.');
  const sourceSnapshot = source.selected_cost_snapshot_id
    ? (await tx.query(`
      SELECT formula_version, input_snapshot, total_cost_piasters::text AS total_cost_piasters
      FROM cost_snapshots WHERE id=$1
    `, [source.selected_cost_snapshot_id])).rows[0]
    : null;
  const policyCopy = cloneQuotationDraft({
    id: source.id,
    items: sourceItems.map((it) => ({ description: it.description, quantity: Number(it.quantity), lineTotalPiasters: Number(it.selling_price_piasters) }))
  }, { priceMode });

  let normalizedItems;
  let snapshotOverride = null;
  if (priceMode === 'old') {
    normalizedItems = sourceItems.map((it) => ({
      description: it.description,
      quantity: Number(it.quantity),
      lineTotalPiasters: Number(it.selling_price_piasters)
    }));
  } else {
    const basePricing = sourceSnapshot?.input_snapshot?.unifiedPricing;
    if (!basePricing || !Array.isArray(basePricing.products)) {
      throw new DomainError('QUOTE_CURRENT_PRICES_UNAVAILABLE', 409, 'لا يمكن إعادة التسعير بالأسعار الحالية لهذا العرض؛ احسب عرضًا جديدًا من منشئ العروض.');
    }
    const materialIds = [];
    for (const product of basePricing.products) {
      for (const material of product.materials ?? []) {
        if (UUID_RE.test(material?.materialId ?? '') && material.customerOwned !== true) materialIds.push(material.materialId);
      }
    }
    const prices = await currentMaterialPrices(tx, materialIds);
    const missing = [];
    const updatedPricing = JSON.parse(JSON.stringify(basePricing));
    for (const product of updatedPricing.products) {
      for (const material of product.materials ?? []) {
        if (material.customerOwned === true) continue;
        if (!UUID_RE.test(material?.materialId ?? '')) {
          missing.push({anonymous:true});
          continue;
        }
        const reference = prices.get(`${material.materialId}:reference`);
        const actual = prices.get(`${material.materialId}:actual`);
        if (reference === undefined || actual === undefined) {
          missing.push({ materialId: material.materialId, missingReference: reference === undefined, missingActual: actual === undefined });
          continue;
        }
        material.referenceUnitPricePiasters = reference;
        material.actualUnitCostPiasters = actual;
      }
    }
    if (missing.length) {
      throw new DomainError('QUOTE_CURRENT_PRICE_MISSING', 409, 'توجد خامات بدون سعر مرجعي أو فعلي حالي؛ حدّث أسعار الخامات أولًا.');
    }
    const currentPricing=applyPricingPolicy(updatedPricing,await getPricingPolicy(tx));
    const calculation = calculateUnifiedQuote(currentPricing);
    assertLowMarginApproval(calculation, actor, request.lowMarginApproval);
    normalizedItems = calculation.products.map((prod) => ({
      description: prod.description,
      quantity: Number(prod.quantity),
      lineTotalPiasters: Number(prod.finalNetSalePiasters)
    }));
    snapshotOverride = {
      formulaVersion: calculation.policyVersion,
      inputSnapshot: {
        unifiedPricing: currentPricing,
        calculation,
        clonedFromQuotationId: source.id,
        priceMode: 'current'
      },
      totalCostPiasters: calculation.estimatedCostPiasters
    };
  }

  const quotationId = actor.entityId;
  if (!UUID_RE.test(quotationId ?? '') || quotationId === source.id ||
      (await tx.query('SELECT 1 FROM quotations WHERE id=$1',[quotationId])).rows.length)
    throw new DomainError('QUOTE_ID_CONFLICT',409,'معرّف النسخة الجديدة مستخدم بالفعل أو غير صالح.');
  const versionId = randomUUID();
  const branchId=await requireQuoteBranch(tx,clientId,request.clientBranchId===undefined&&clientId===source.client_id?source.client_branch_id:request.clientBranchId);
  await tx.query(`
    INSERT INTO quotations (id, client_id, display_number, status, created_by, created_at, version, cloned_from_id)
    VALUES ($1,$2,$3,'draft',$4,NOW(),1,$5)
  `, [quotationId, clientId, displayNumber, actor.userId, source.id]);
  await tx.query(`
    INSERT INTO quote_versions (id, quotation_id, version, status, valid_until, created_at, created_by,client_id,client_branch_id)
    VALUES ($1,$2,1,'draft',$3,NOW(),$4,$5,$6)
  `, [versionId, quotationId, validUntil, actor.userId,clientId,branchId]);
  await copyVersionAttachments(tx,source.version_id,versionId,actor);
  for (let index = 0; index < normalizedItems.length; index += 1) {
    const item = normalizedItems[index];
    const itemId = randomUUID();
    await tx.query(`
      INSERT INTO quote_items (id, quote_version_id, description, quantity, selling_price_piasters, display_position)
      VALUES ($1,$2,$3,$4,$5,$6)
    `, [itemId, versionId, item.description, item.quantity, item.lineTotalPiasters, index + 1]);
    if (priceMode === 'old') {
      const sourceItem = sourceItems[index];
      const comps = (await tx.query(`
        SELECT material_id, dimensions, quantity::text AS quantity, unit, waste_factor, display_position
        FROM item_components WHERE quote_item_id=$1 ORDER BY display_position ASC
      `, [sourceItem.id])).rows;
      for (const comp of comps) {
        await tx.query(`
          INSERT INTO item_components (id, quote_item_id, material_id, dimensions, quantity, unit, waste_factor, display_position)
          VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8)
        `, [randomUUID(), itemId, comp.material_id, JSON.stringify(comp.dimensions), comp.quantity,
          comp.unit, comp.waste_factor, comp.display_position]);
      }
    } else {
      const rawMats = snapshotOverride.inputSnapshot.unifiedPricing.products[index]?.materials;
      const mats = Array.isArray(rawMats) ? rawMats : [];
      for (let mi = 0; mi < mats.length; mi += 1) {
        const mat = mats[mi];
        if (!UUID_RE.test(mat?.materialId ?? '')) continue;
        const existsMat = (await tx.query('SELECT 1 FROM materials WHERE id=$1', [mat.materialId])).rows[0];
        if (!existsMat) continue;
        const pulled = Number(snapshotOverride.inputSnapshot.calculation.products[index]?.grids?.[mi]?.grid?.pulledSheets ?? mat.partsPerProduct ?? 1);
        await tx.query(`
          INSERT INTO item_components (id, quote_item_id, material_id, dimensions, quantity, unit, display_position)
          VALUES ($1,$2,$3,$4::jsonb,$5,'sheet',$6)
        `, [randomUUID(), itemId, mat.materialId, JSON.stringify({
          sheetWidthMm: mat.sheetWidthMm ?? null,
          sheetLengthMm: mat.sheetLengthMm ?? null,
          partWidthMm: mat.partWidthMm ?? null,
          partLengthMm: mat.partLengthMm ?? null,
          partsPerProduct: mat.partsPerProduct ?? 1,
          thicknessMm: mat.thicknessMm ?? null
        }), Math.max(0.0001, pulled), mi]);
      }
    }
  }
  if (sourceSnapshot) {
    await copySnapshotForVersion(tx, null, versionId, actor, snapshotOverride ?? {
      formulaVersion: sourceSnapshot.formula_version,
      inputSnapshot: sourceSnapshot.input_snapshot,
      totalCostPiasters: sourceSnapshot.total_cost_piasters
    });
  }
  const lineTotalPiasters = normalizedItems.reduce((sum, item) => sum + item.lineTotalPiasters, 0);
  await tx.query(`
    INSERT INTO audit_log (id,actor_id,device_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES ($1,$2,$3,$4,'quotation.cloned','quotation',$5,NOW(),$6::jsonb)
  `, [randomUUID(), actor.userId, actor.deviceId, actor.operationId, quotationId,
    JSON.stringify({
      sourceQuotationId: source.id,
      priceMode: policyCopy.priceMode,
      usesHistoricalPrices: policyCopy.usesHistoricalPrices,
      displayNumber,
      lineTotalPiasters,
      itemsCount: normalizedItems.length
    })]);
  return Object.freeze({
    status: 'applied', duplicate: false, quotationId, quoteVersionId: versionId,
    displayNumber, priceMode: policyCopy.priceMode, usesHistoricalPrices: policyCopy.usesHistoricalPrices,
    lineTotalPiasters, itemsCount: normalizedItems.length, entityVersion:1
  });
}

export async function approveQuotationAndConvert(tx, actor, request) {
  requireFinanceAdmin(actor);
  const quotationId = request?.quotationId ?? actor.entityId;
  if (!UUID_RE.test(quotationId ?? '')) {
    throw new DomainError('QUOTE_ID_INVALID', 400, 'معرّف عرض السعر غير صالح.');
  }
  if(request?.quoteVersionId!=null&&!UUID_RE.test(request.quoteVersionId))
    throw new DomainError('QUOTE_VERSION_INVALID',400,'حدد نسخة عرض صحيحة.');

  const qRes = await tx.query(`
    SELECT q.id, CASE WHEN qv.version=(SELECT MAX(v.version) FROM quote_versions v WHERE v.quotation_id=q.id)
      THEN q.client_id ELSE qv.client_id END AS client_id, q.display_number, q.status, q.version,
           qv.id AS version_id, qv.version AS version_num, qv.status AS version_status,qv.presented_at,qv.client_branch_id,
           (SELECT MAX(v.version) FROM quote_versions v WHERE v.quotation_id=q.id) AS latest_number
    FROM quotations q
    JOIN quote_versions qv ON qv.quotation_id = q.id
    WHERE q.id = $1 AND ($2::uuid IS NULL OR qv.id=$2)
    ORDER BY qv.version DESC
    LIMIT 1
    FOR UPDATE OF q, qv
  `, [quotationId,request?.quoteVersionId??null]);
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
  const previous=Number(quote.version_num)<Number(quote.latest_number);
  if(previous&&request?.acknowledgePreviousVersion!==true)
    throw new DomainError('QUOTE_PREVIOUS_VERSION_CONFIRMATION',409,'أكد اختيار النسخة السابقة بعد مراجعة فرق التكلفة والسعر.');
  if ((previous ? !quote.presented_at||quote.version_status!=='superseded'||!['draft','presented','rejected'].includes(quote.status)
    : quote.status !== 'presented' || quote.version_status !== 'presented')) {
    throw new DomainError('QUOTE_NOT_PRESENTED', 409, 'قدّم العرض أولًا قبل تحويله لأمر ورشة وفاتورة.');
  }
  // D069: Conversion requires a client selected on the quotation before presenting/converting.
  assertQuotationClientBeforePresent({ clientId: quote.client_id });
  await requireActiveClient(tx,quote.client_id);
  await requireActiveVersionMaterials(tx, quote.version_id);
  await requireQuoteBranch(tx,quote.client_id,quote.client_branch_id);
  if((await tx.query(`SELECT 1 FROM workshop_orders w JOIN quote_versions v ON v.id=w.approved_quote_version_id
    WHERE v.quotation_id=$1 LIMIT 1`,[quotationId])).rows.length)
    throw new DomainError('QUOTE_ALREADY_CONVERTED',409,'العرض اتحول بالفعل لأمر تشغيل.');
  let versionComparison=null;
  if(previous) {
    const compare=(await tx.query(`SELECT v.id,v.version,cs.total_cost_piasters::text AS cost,
      COALESCE(cs.input_snapshot->'calculation'->>'grandTotalWithTaxPiasters',
        cs.input_snapshot->'calculation'->>'totalPiasters',
        (SELECT COALESCE(SUM(i.selling_price_piasters),0)::text FROM quote_items i WHERE i.quote_version_id=v.id)) AS price
      FROM quote_versions v LEFT JOIN cost_snapshots cs ON cs.id=v.selected_cost_snapshot_id
      WHERE v.quotation_id=$1 AND (v.id=$2 OR v.version=$3) ORDER BY v.version`,[quotationId,quote.version_id,quote.latest_number])).rows;
    versionComparison={accepted:compare[0],latest:compare.at(-1),
      costDifferencePiasters:compare[0].cost!=null&&compare.at(-1).cost!=null?(BigInt(compare.at(-1).cost)-BigInt(compare[0].cost)).toString():null,
      priceDifferencePiasters:(BigInt(compare.at(-1).price)-BigInt(compare[0].price)).toString()};
  }

  const depositAmountPiasters = request?.depositAmountPiasters == null ? 0 : Number(request.depositAmountPiasters);
  if (!Number.isSafeInteger(depositAmountPiasters) || depositAmountPiasters < 0) {
    throw new DomainError('QUOTE_DEPOSIT_INVALID', 400, 'قيمة العربون لازم تكون رقمًا صحيحًا بالقروش غير سالب.');
  }
  const depositExemptionReason = typeof request?.depositExemptionReason === 'string'
    ? request.depositExemptionReason.trim() : '';
  if (depositExemptionReason.length > 300 || (depositAmountPiasters === 0 && !depositExemptionReason)) {
    throw new DomainError('QUOTE_DEPOSIT_EXEMPTION_REQUIRED', 409, 'التحويل بدون عربون يحتاج موافقة الأدمن وسببًا مسجلًا.');
  }

  const approvalDate = request?.approvalDate ? validCalendarDate(request.approvalDate) : cairoToday();
  const dueDate = request?.dueDate === undefined || request?.dueDate === null ? null : validCalendarDate(request.dueDate, 'dueDate');
  if (dueDate && dueDate < approvalDate) {
    throw new DomainError('QUOTE_DATE_INVALID', 400, 'تاريخ الاستحقاق ما ينفعش يسبق تاريخ الاعتماد.', { fieldNames: ['dueDate'] });
  }
  const itemRes = await tx.query(`
    SELECT id, description, quantity::text AS quantity, selling_price_piasters AS line_total_piasters, display_position
    FROM quote_items
    WHERE quote_version_id = $1
    ORDER BY display_position ASC
  `, [quote.version_id]);
  const items = itemRes.rows;
  if (!items.length) throw new DomainError('QUOTE_ITEMS_REQUIRED', 409, 'عرض السعر لازم يحتوي على بند واحد على الأقل قبل الاعتماد.');
  const firstItem = items[0];
  const compRes = await tx.query(`
    SELECT ic.quote_item_id, ic.material_id, m.code AS material_code, m.name AS material_name,
           ic.dimensions, ic.quantity::text AS quantity, ic.unit, ic.display_position
    FROM item_components ic
    JOIN materials m ON m.id = ic.material_id
    WHERE ic.quote_item_id = ANY($1::uuid[])
    ORDER BY ic.display_position ASC
  `, [items.map((it) => it.id)]);
  const compsByItem = new Map();
  for (const c of compRes.rows) {
    if (!compsByItem.has(c.quote_item_id)) compsByItem.set(c.quote_item_id, []);
    // STRICTLY NO prices, costs, margins, or customer private details
    compsByItem.get(c.quote_item_id).push({
      materialId: c.material_id,
      materialCode: c.material_code,
      materialName: c.material_name,
      dimensions: c.dimensions,
      quantity: Number(c.quantity),
      unit: c.unit
    });
  }

  const snapshot = (await tx.query(`
    SELECT cs.input_snapshot FROM quote_versions qv
    JOIN cost_snapshots cs ON cs.id=qv.selected_cost_snapshot_id
    WHERE qv.id=$1
  `, [quote.version_id])).rows[0]?.input_snapshot;

  const isUnified = Boolean(snapshot?.unifiedPricing && snapshot?.calculation);
  const isSheet = Boolean(snapshot?.sheetPricing && snapshot?.calculation?.price);
  const taxRateBps = isUnified
    ? Math.round(Number(snapshot.calculation.taxRatePercent ?? 0) * 100)
    : (snapshot?.sheetPricing ? Number(snapshot.calculation?.taxRateBps ?? 0) : 0);
  const shippingCollectedPiasters = isUnified ? Number(snapshot.calculation.shippingCollectedPiasters ?? 0)
    : isSheet ? Number(snapshot.calculation.price.shippingCollectedPiasters ?? 0) : 0;
  const shippingActualCostPiasters = isUnified ? Number(snapshot.calculation.shippingActualCostPiasters ?? 0)
    : isSheet ? Number(snapshot.calculation.price.shippingActualCostPiasters ?? 0) : 0;
  // Historical sheet pricing taxes its entire net amount.
  const shippingTaxable = isUnified ? snapshot.calculation.shippingTaxable === true : isSheet;
  const exactTaxPiasters = isUnified ? Number(snapshot.calculation.taxPiasters ?? 0)
    : isSheet ? Number(snapshot.calculation.totalPiasters) - Number(snapshot.calculation.netPiasters) : undefined;
  const taxableBasePiasters = isUnified ? Number(snapshot.calculation.taxableBasePiasters ?? 0)
    : isSheet ? Number(snapshot.calculation.netPiasters) : undefined;
  const workshopSalesKpiPiasters = isUnified ? Number(snapshot.calculation.workshopSalesKpiPiasters ?? 0)
    : isSheet ? Number(snapshot.calculation.netPiasters) - shippingCollectedPiasters : undefined;

  const stages = Array.isArray(request?.stageNames) && request.stageNames.length > 0
    ? request.stageNames.filter((s) => DEFAULT_STAGES.includes(s))
    : [...DEFAULT_STAGES];

  await tx.query(`UPDATE quote_versions SET status = 'approved' WHERE id = $1`, [quote.version_id]);
  await tx.query("UPDATE quote_versions SET status='superseded' WHERE quotation_id=$1 AND id<>$2 AND status IN ('draft','presented','rejected')",[quote.id,quote.version_id]);
  await tx.query(`UPDATE quotations SET status = 'converted', client_id=$2, version = version + 1 WHERE id = $1`, [quote.id,quote.client_id]);

  // Worker accepted_scope transfers ALL products, components, materials, dimensions & quantities — ZERO financial/private data!
  const scopeItems = items.map((it, idx) => ({
    position: idx + 1,
    description: it.description,
    quantity: Number(it.quantity),
    components: compsByItem.get(it.id) || (isUnified
      ? (snapshot.unifiedPricing.products?.[idx]?.materials || []).map((m) => ({
          materialId: m.materialId ?? null,
          dimensions: {
            sheetWidthMm: m.sheetWidthMm ?? null,
            sheetLengthMm: m.sheetLengthMm ?? null,
            partWidthMm: m.partWidthMm ?? null,
            partLengthMm: m.partLengthMm ?? null,
            partsPerProduct: m.partsPerProduct ?? 1,
            thicknessMm: m.thicknessMm ?? null
          },
          quantity: Number(m.partsPerProduct ?? 1),
          unit: 'sheet'
        }))
      : [])
  }));
  const totalQuantity = scopeItems.reduce((s, it) => s + Number(it.quantity || 0), 0);
  const acceptedScope = {
    clientBranchId:quote.client_branch_id??null,
    itemDescription: scopeItems.length > 1 ? `${firstItem.description} (+${scopeItems.length - 1} منتجات أخرى)` : firstItem.description,
    quantity: totalQuantity,
    totalItemsCount: scopeItems.length,
    items: scopeItems,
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

  // Build exact integer-piaster invoice items (preserve exact totals; append shipping line when charged)
  // Older saved sheet quotes may contain a rounded unit-derived line total.
  // Use their frozen calculation when converting without changing the original quote.
  const invoiceScopeItems = isSheet && items.length === 1 ? [{ ...items[0],
    line_total_piasters: Number(snapshot.calculation.netPiasters) - shippingCollectedPiasters
  }] : items;
  const invoiceItems = buildAutoInvoiceItems(invoiceScopeItems);
  if (shippingCollectedPiasters > 0) {
    invoiceItems.push({
      description: 'شحن وتوصيل (مستقل عن خصم المنتجات)',
      quantity: '1.0000',
      unitPricePiasters: shippingCollectedPiasters
    });
  }

  // Customer approval automatically issues the linked sales invoice using an online atomic number.
  const invoiceClientId = quote.client_id;
  const invoice = await issueAutoNumberedSalesInvoice(tx, actor, {
    invoiceDate: approvalDate,
    dueDate,
    clientId: invoiceClientId,
    items: invoiceItems,
    ...(taxRateBps > 0 ? { taxRateBps } : {}),
    ...(isUnified || isSheet ? {
      shippingCollectedPiasters,
      shippingActualCostPiasters,
      shippingTaxable,
      exactTaxPiasters,
      taxableBasePiasters,
      workshopSalesKpiPiasters
    } : {})
  }, {
    source: 'quotation_approval',
    quotationId: quote.id,
    quoteVersionId: quote.version_id,
    workOrderId,
    approvalId
  });

  const expectedInvoiceTotal = isUnified ? snapshot.calculation.grandTotalWithTaxPiasters
    : isSheet ? snapshot.calculation.totalPiasters : null;
  if (expectedInvoiceTotal !== null && String(invoice.totalPiasters) !== String(expectedInvoiceTotal)) {
    throw new DomainError(
      'QUOTE_INVOICE_TOTAL_MISMATCH',
      409,
      'إجمالي الفاتورة الناتجة لا يطابق إجمالي عرض السعر المعتمد.'
    );
  }

  // A positive deposit posts a receipt; an approved exemption creates debt only.
  if (depositAmountPiasters > invoice.totalPiasters) {
    throw new DomainError('QUOTE_DEPOSIT_EXCEEDS_TOTAL', 400, 'قيمة العربون أكبر من إجمالي الفاتورة.');
  }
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
      acceptedPreviousVersion:previous,versionComparison,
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
    depositPaymentId: depositReceipt?.paymentId ?? null,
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
           q.rejection_reason, q.rejected_at, q.cloned_from_id,
           c.id AS client_id, c.name AS client_name,
           qv.id AS latest_version_id, qv.version AS latest_version, qv.valid_until,
           qv.client_branch_id, b.label AS client_branch_label,
           (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',v.id,'version',v.version,'status',v.status,
             'presentedAt',v.presented_at,'clientId',v.client_id,'branchId',v.client_branch_id,
             'clientName',(SELECT name FROM clients WHERE id=v.client_id),
             'branchName',(SELECT label FROM client_branches WHERE id=v.client_branch_id),
             'costPiasters',z.total_cost_piasters::text,'pricePiasters',COALESCE(
               z.input_snapshot->'calculation'->>'grandTotalWithTaxPiasters',
               z.input_snapshot->'calculation'->>'totalPiasters',
               (SELECT COALESCE(SUM(i.selling_price_piasters),0)::text FROM quote_items i WHERE i.quote_version_id=v.id)),
             'attachments',(SELECT COUNT(*)::int FROM file_links l WHERE l.entity_type='quotation_version'
               AND l.entity_id=v.id AND l.deleted_at IS NULL)) ORDER BY v.version DESC),'[]'::jsonb)
             FROM quote_versions v LEFT JOIN cost_snapshots z ON z.id=v.selected_cost_snapshot_id WHERE v.quotation_id=q.id) AS versions,
           qi.item_description, qi.quantity,
           CASE WHEN cs.input_snapshot ? 'sheetPricing' AND qi.items_count=1
             THEN (cs.input_snapshot->'calculation'->>'netPiasters')::bigint - COALESCE((cs.input_snapshot->'calculation'->'price'->>'shippingCollectedPiasters')::bigint,0)
             ELSE qi.line_total_piasters END AS line_total_piasters, qi.items_count,
           CASE WHEN cs.input_snapshot ? 'sheetPricing' AND qi.items_count=1
             THEN jsonb_set(qi.items,'{0,lineTotalPiasters}',to_jsonb((cs.input_snapshot->'calculation'->>'netPiasters')::bigint - COALESCE((cs.input_snapshot->'calculation'->'price'->>'shippingCollectedPiasters')::bigint,0)))
             ELSE qi.items END AS quote_items,
           cs.input_snapshot->'sheetPricing' AS sheet_pricing,
           CASE WHEN cs.input_snapshot ? 'sheetPricing' THEN cs.input_snapshot->'calculation' END AS sheet_calculation,
           cs.input_snapshot->'unifiedPricing' AS unified_pricing,
           cs.input_snapshot->'lowMarginApproval' AS low_margin_approval,
           cs.input_snapshot->'policyChange' AS policy_change,
           cs.input_snapshot->'materialPriceChange' AS material_price_change,
           CASE WHEN cs.input_snapshot ? 'unifiedPricing' THEN cs.input_snapshot->'calculation' END AS unified_calculation,
           wo.id AS work_order_id, wo.display_number AS work_order_number, wo.status AS work_order_status,
           inv.id AS invoice_id, inv.document_number AS invoice_number, inv.status AS invoice_status
    FROM quotations q
    LEFT JOIN clients c ON c.id = q.client_id
    LEFT JOIN LATERAL (
      SELECT id, version, valid_until, selected_cost_snapshot_id,client_branch_id FROM quote_versions WHERE quotation_id = q.id ORDER BY version DESC LIMIT 1
    ) qv ON TRUE
    LEFT JOIN client_branches b ON b.id=qv.client_branch_id
    LEFT JOIN cost_snapshots cs ON cs.id=qv.selected_cost_snapshot_id
    LEFT JOIN LATERAL (
      SELECT MIN(description) FILTER (WHERE display_position = 1) AS item_description,
             MIN(quantity) FILTER (WHERE display_position = 1) AS quantity,
             COALESCE(SUM(selling_price_piasters), 0)::bigint AS line_total_piasters,
             COUNT(*)::int AS items_count,
             COALESCE(jsonb_agg(jsonb_build_object('description',description,'quantity',quantity,
               'lineTotalPiasters',selling_price_piasters) ORDER BY display_position),'[]'::jsonb) AS items
      FROM quote_items WHERE quote_version_id = qv.id
    ) qi ON TRUE
    LEFT JOIN LATERAL (
      SELECT w.* FROM workshop_orders w JOIN quote_versions v ON v.id=w.approved_quote_version_id
      WHERE v.quotation_id=q.id ORDER BY v.version DESC LIMIT 1
    ) wo ON TRUE
    LEFT JOIN LATERAL (
      SELECT i.id, i.document_number, i.status
      FROM invoices i JOIN invoice_versions v ON v.invoice_id=i.id
      WHERE COALESCE(v.snapshot->'linkage'->>'quoteVersionId', v.snapshot->>'quoteVersionId')=COALESCE(wo.approved_quote_version_id,qv.id)::text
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
