import { PREVIEW_WORKSHOP_COMMANDS, applyPreviewWorkshop } from './preview-workshop.mjs';
// Browser-local synthetic contracts. No transport, filesystem or real account access.
export function createPreviewContracts({ getState, commit, uuid, now, calculateUnifiedQuote, calculateSheetQuote, mappingPolicy }) {
  const fail = (code, message, status = 409, extra = {}) => { throw Object.assign(new Error(message), { code, status, ...extra }); };
  const unsupported = () => fail('PREVIEW_OPERATION_UNAVAILABLE', 'هذه العملية غير مدعومة في المعاينة المعزولة. لم يتم تنفيذ أي تغيير.', 501);
  const integer = (v, min = 0) => {
    const n = Number(v);
    if (v === null || v === undefined || v === '' || !Number.isSafeInteger(n) || n < min) fail('PREVIEW_AMOUNT_INVALID', 'المبلغ أو الكمية غير صالحين.', 400);
    return n;
  };
  const reason = v => {
    const s = String(v || '').trim();
    if (s.length < 3 || s.length > 500) fail('PREVIEW_REASON_REQUIRED', 'سجل سببًا من 3 إلى 500 حرف.', 400);
    return s;
  };
  const active = row => row && (!row.status || row.status === 'active');
  const find = (rows, id, code) => {
    const row = (rows || []).find(r => r.id === id);
    if (!row) fail(code, 'السجل المطلوب غير موجود.', 404);
    return row;
  };
  const admin = p => { if (p.role !== 'admin') fail('FORBIDDEN', 'هذه العملية متاحة للمالك فقط.', 403); };
  const checkVersion = (row, env) => {
    if (env.baseVersion != null && Number(env.baseVersion) !== Number(row.version || 1)) fail('PREVIEW_VERSION_CONFLICT', 'تغير السجل. أعد فتحه قبل المحاولة.');
  };
  const clientFor = (db, id, branch) => {
    const c = find(db.clients, id, 'CLIENT_NOT_FOUND');
    if (!active(c)) fail('CLIENT_ARCHIVED', 'العميل غير نشط.');
    if (branch && !(c.branches || []).some(b => b.id === branch)) fail('CLIENT_BRANCH_INVALID', 'الفرع لا يتبع العميل.');
    return c;
  };
  const nextNumber = (rows, key, prefix) => {
    let n = 1;
    while (rows.some(r => r[key] === prefix + String(n).padStart(4, '0'))) n++;
    return prefix + String(n).padStart(4, '0');
  };
  const cash = (db, amount, kind, description, links = {}) => {
    const id = uuid();
    db.treasuryEntries.unshift({ id, direction: 'in', kind, amount_piasters: amount, status: 'posted', occurred_at: now(), description, ...links });
    return id;
  };
  const quoteData = (db, p, draft) => {
    const c = p.clientId ? clientFor(db, p.clientId, p.clientBranchId) : null;
    if (!draft && !c) fail('QUOTE_CLIENT_REQUIRED', 'حدد العميل قبل إنشاء أو تقديم العرض.');
    if (!Array.isArray(p.items) || !p.items.length) fail('QUOTE_ITEMS_REQUIRED', 'أضف بنود العرض.');
    const items = p.items.map(i => {
      const quantity = Number(i.quantity);
      if (!String(i.description || '').trim() || !Number.isFinite(quantity) || quantity <= 0) fail('QUOTE_ITEM_INVALID', 'راجع وصف البند والكمية.');
      return { description: String(i.description).trim(), quantity: String(quantity), unit_price_piasters: integer(i.unitPricePiasters, 1) };
    });
    let total, tax = 0, kpi = null, calculation = null;
    const validateMaterials = materials => {
      let estimated = false;
      for (const m of materials) {
        if (m.customerOwned) continue;
        if (!(Number(m.referenceUnitPricePiasters)>0) || (m.actualUnitCostPiasters != null && !(Number(m.actualUnitCostPiasters)>0)))
          fail('MATERIAL_PRICE_MISSING','أدخل سعرًا موجبًا للخامة.',400);
        const row=db.materials.find(x=>x.id===m.materialId && active(x));
        const balance=db.stockBalances.find(x=>x.materialId===m.materialId && Number(x.quantity)>0);
        if (!row && m.materialId) fail('QUOTE_MATERIAL_UNAVAILABLE','الخامة غير نشطة أو غير موجودة.');
        if (!row || !balance) estimated=true;
      }
      if (estimated && !(p.estimatedPriceApproval?.approved===true && String(p.estimatedPriceApproval.reason||'').trim().length>=3))
        fail('MATERIAL_ESTIMATE_APPROVAL_REQUIRED','اعتمد السعر التقديري الموجب مع السبب.');
    };
    const validateMargin = result => {
      if (result?.belowMarginThreshold && !(p.lowMarginApproval?.approved===true && String(p.lowMarginApproval.reason||'').trim().length>=3))
        fail('MARGIN_APPROVAL_REQUIRED','اعتمد هامش الربح المنخفض مع السبب.');
    };
    if (p.unifiedPricing && p.sheetPricing) fail('QUOTE_CALC_MISMATCH', 'اختر طريقة حساب واحدة.');
    if (p.unifiedPricing) {
      validateMaterials(p.unifiedPricing.products.flatMap(x=>x.materials || []));
      for (const product of p.unifiedPricing.products || []) for (const material of product.materials || []) {
        if (!material.customerOwned && material.materialId) {
          const m = find(db.materials, material.materialId, 'MATERIAL_NOT_FOUND');
          if (!active(m)) fail('MATERIAL_ARCHIVED', 'الخامة مؤرشفة.');
        }
      }
      calculation = calculateUnifiedQuote(p.unifiedPricing);
      validateMargin(calculation);
      if (calculation.products.length !== items.length || calculation.products.some((v, i) =>
        Number(v.quantity) !== Number(items[i].quantity) ||
        v.description !== items[i].description ||
        Math.round(Number(v.finalNetSalePiasters) / Number(v.quantity)) !== items[i].unit_price_piasters))
        fail('QUOTE_CALC_MISMATCH', 'بنود العرض لا تطابق الحساب الموحد.');
      for (const key of ['estimatedCostPiasters','netSaleBeforeTaxPiasters','grandTotalWithTaxPiasters','shippingContributionPiasters','workshopSalesKpiPiasters'])
        if (p.expectedTotals?.[key] != null && String(p.expectedTotals[key]) !== String(calculation[key])) fail('QUOTE_CALC_MISMATCH', 'أعد حساب العرض قبل الحفظ.');
      total = integer(calculation.grandTotalWithTaxPiasters, 1);
      tax = integer(calculation.taxPiasters);
      kpi = integer(calculation.workshopSalesKpiPiasters);
    } else if (p.sheetPricing) {
      validateMaterials(p.sheetPricing.materials || []);
      for (const m of p.sheetPricing.materials || []) {
        const material = find(db.materials, m.materialId, 'MATERIAL_NOT_FOUND');
        if (!active(material) || material.unit !== 'sheet') fail('MATERIAL_ARCHIVED', 'اختر خامة ألواح نشطة.');
      }
      calculation = calculateSheetQuote(p.sheetPricing);
      validateMargin(calculation.price);
      if (items.length !== 1 || Number(items[0].quantity) !== Number(p.sheetPricing.quantity) ||
          items[0].unit_price_piasters !== calculation.unitPricePiasters) fail('QUOTE_CALC_MISMATCH', 'راجع حساب اللوح.');
      total = integer(calculation.totalPiasters, 1);
      tax = total - integer(calculation.netPiasters);
      kpi = integer(calculation.netPiasters) - Number(p.sheetPricing.shippingCollectedPiasters || 0);
    } else {
      total = items.reduce((sum, i) => sum + Math.round(Number(i.quantity) * i.unit_price_piasters), 0);
      integer(total, 1); kpi = total;
    }
    items.forEach((item,i) => { item.line_total_piasters = p.unifiedPricing
      ? Number(calculation.products[i].finalNetSalePiasters)
      : p.sheetPricing ? kpi : Math.round(Number(item.quantity)*item.unit_price_piasters); });
    return { client_id: c?.id || null, client_name: c?.name || null, client_branch_id: p.clientBranchId || null,
      items, item_description: items[0].description, quantity: items[0].quantity, items_count: items.length,
      line_total_piasters: kpi ?? total - tax, total_piasters: total, tax_piasters: tax,
      workshop_sales_kpi_piasters: kpi, shipping_piasters: Number(calculation?.shippingCollectedPiasters || p.sheetPricing?.shippingCollectedPiasters || 0),
      unified_calculation: p.unifiedPricing ? calculation : null,
      unified_pricing: p.unifiedPricing || null, sheet_pricing: p.sheetPricing || null,
      sheet_calculation: p.sheetPricing ? calculation : null, valid_until: p.validUntil || null,
      low_margin_approval: p.lowMarginApproval || null };
  };
  const margin = q => {
    if (q.unified_calculation?.belowMarginThreshold && !(q.low_margin_approval?.approved === true &&
        String(q.low_margin_approval.reason || '').trim().length >= 3))
      fail('MARGIN_APPROVAL_REQUIRED', 'اعتمد هامش الربح المنخفض مع السبب قبل تقديم العرض.');
  };
  const commands = new Set([...PREVIEW_WORKSHOP_COMMANDS,'quotation.create','quotation.draft.save','quotation.present','quotation.client.change',
    'quotation.reject','quotation.revise','quotation.clone','quotation.approve','sales.payment.collect',
    'workshop.delivery.confirm','workshop.shipment.finance','finance.catalog.save','finance.catalog.initialize',
    'directory.client.archive','inventory.material.archive','payroll.employee.archive']);
  function execute(db, op, profile) {
    const { command: cmd, envelope: env, payload: p = {} } = op;
    if (!commands.has(cmd)) unsupported();
    if (PREVIEW_WORKSHOP_COMMANDS.has(cmd)) return applyPreviewWorkshop({db,cmd,env,p,profile,uuid,now,fail,reason,checkVersion});
    admin(profile);
    const entityId = env.entityId;
    const quote = () => {
      const q = find(db.quotations, p.quotationId || entityId, 'QUOTE_NOT_FOUND');
      checkVersion(q, env); return q;
    };
    const activeQuoteMaterials = q => {
      const materials = [...(q.unified_pricing?.products || []).flatMap(x=>x.materials || []), ...(q.sheet_pricing?.materials || [])];
      for (const m of materials) if (!m.customerOwned && m.materialId && !db.materials.some(x=>x.id===m.materialId && active(x)))
        fail('QUOTE_MATERIAL_UNAVAILABLE','العرض يحتوي خامة مؤرشفة.');
    };
    if (cmd === 'quotation.create' || cmd === 'quotation.draft.save') {
      const draft = cmd === 'quotation.draft.save';
      const existing = draft && p.quotationId ? find(db.quotations, p.quotationId, 'QUOTE_NOT_FOUND') : null;
      if (existing) {
        checkVersion(existing, { baseVersion: p.expectedVersion ?? env.baseVersion });
        if (existing.status !== 'draft') fail('QUOTE_FROZEN', 'يمكن تعديل المسودة فقط.');
      } else if (db.quotations.some(q => q.id === entityId)) fail('QUOTE_EXISTS', 'رقم السجل مستخدم.');
      const data = quoteData(db, p, draft);
      const number = String(p.displayNumber || '').trim() || existing?.display_number || nextNumber(db.quotations, 'display_number', 'QT-P-');
      if (db.quotations.some(q => q.id !== existing?.id && q.display_number === number)) fail('QUOTE_NUMBER_EXISTS', 'رقم العرض مستخدم.');
      const row = existing || { id: entityId, status: 'draft', version: 0, created_at: now(), versions: [] };
      Object.assign(row, data, { display_number: number, version: row.version + 1 });
      if (!existing) db.quotations.unshift(row);
      return { quotationId: row.id, displayNumber: number, entityVersion: row.version };
    }
    if (cmd === 'quotation.present') {
      const q = quote();
      if (q.status !== 'draft') fail('QUOTE_STATE_INVALID', 'العرض ليس مسودة.');
      activeQuoteMaterials(q);
      clientFor(db, q.client_id, q.client_branch_id);
      if (p.lowMarginApproval) q.low_margin_approval = p.lowMarginApproval;
      margin(q);
      q.status = 'presented'; q.version++;
      const v = { id: uuid(), version: (q.versions || []).length + 1, status: 'presented', presentedAt: now(),
        pricePiasters: q.total_piasters ?? q.line_total_piasters, costPiasters: q.unified_calculation?.estimatedCostPiasters ?? null,
        clientName: q.client_name, snapshot: structuredClone({ ...q, versions: undefined }) };
      q.versions = [v, ...(q.versions || []).map(x => ({ ...x, status: 'superseded' }))];
      return { quotationId: q.id, entityVersion: q.version };
    }
    if (cmd === 'quotation.client.change') {
      const q = quote();
      if (q.status !== 'draft') fail('QUOTE_FROZEN', 'يمكن تعديل عميل المسودة فقط.');
      const c = clientFor(db, p.clientId, p.clientBranchId);
      Object.assign(q, { client_id: c.id, client_name: c.name, client_branch_id: p.clientBranchId || null, version: q.version + 1 });
      return { quotationId: q.id, entityVersion: q.version };
    }
    if (cmd === 'quotation.reject') {
      const q = quote();
      if (!['draft','presented'].includes(q.status)) fail('QUOTE_STATE_INVALID', 'لا يمكن رفض العرض في حالته الحالية.');
      q.rejection_reason = reason(p.reason); q.status = 'rejected'; q.version++;
      return { quotationId: q.id, entityVersion: q.version };
    }
    if (cmd === 'quotation.clone' || cmd === 'quotation.revise') {
      const source = find(db.quotations, p.sourceQuotationId || p.quotationId || entityId, 'QUOTE_NOT_FOUND');
      if (cmd === 'quotation.clone' && !['old','current'].includes(p.priceMode)) unsupported();
      if (cmd === 'quotation.revise' && !['presented','rejected'].includes(source.status)) fail('QUOTE_STATE_INVALID', 'لا يمكن إصدار نسخة من هذه الحالة.');
      if (cmd === 'quotation.revise') {
        if (!(source.versions || []).length) unsupported();
        source.status = 'draft'; source.version++;
        source.versions = source.versions.map(v => ({ ...v, status:'superseded' }));
        source.valid_until = p.validUntil || null;
        return { quotationId: source.id, entityVersion: source.version };
      }
      const id = entityId;
      for (const product of source.unified_pricing?.products || []) for (const m of product.materials || [])
        if (m.materialId && !m.customerOwned && !db.materials.some(x=>x.id===m.materialId && active(x)))
          fail('QUOTE_MATERIAL_UNAVAILABLE','العرض يحتوي خامة مؤرشفة.');
      for (const m of source.sheet_pricing?.materials || [])
        if (!db.materials.some(x=>x.id===m.materialId && active(x))) fail('QUOTE_MATERIAL_UNAVAILABLE','العرض يحتوي خامة مؤرشفة.');
      const number = String(p.displayNumber || '').trim() || nextNumber(db.quotations, 'display_number', 'QT-P-');
      if (db.quotations.some(q => q.id === id || q.display_number === number)) fail('QUOTE_EXISTS', 'رقم النسخة مستخدم.');
      let refreshed = {};
      if (cmd === 'quotation.clone' && p.priceMode === 'current') {
        if (!source.unified_pricing?.products) fail('QUOTE_CURRENT_PRICES_UNAVAILABLE', 'أعد إنشاء العرض لتحديث أسعاره.');
        const pricing = structuredClone(source.unified_pricing);
        for (const product of pricing.products) for (const m of product.materials || []) {
          if (m.customerOwned) continue;
          const material = db.materials.find(x=>x.id===m.materialId && active(x));
          const bal = db.stockBalances.find(x=>x.materialId===m.materialId && Number(x.quantity)>0);
          if (!material || !bal) fail('QUOTE_CURRENT_PRICE_MISSING', 'سعر الخامة الحالي غير متاح.');
          const price = Math.round(Number(bal.valuePiasters)/Number(bal.quantity));
          if (!Number.isSafeInteger(price) || price <= 0) fail('QUOTE_CURRENT_PRICE_MISSING', 'سعر الخامة الحالي غير متاح.');
          m.referenceUnitPricePiasters=price; m.actualUnitCostPiasters=price;
        }
        const calc=calculateUnifiedQuote(pricing);
        if (calc.belowMarginThreshold && !(p.lowMarginApproval?.approved===true && String(p.lowMarginApproval.reason||'').trim().length>=3))
          fail('MARGIN_APPROVAL_REQUIRED','اعتمد هامش الربح المنخفض مع السبب.');
        const items=calc.products.map(x=>({description:x.description,quantity:x.quantity,
          unitPricePiasters:Math.round(Number(x.finalNetSalePiasters)/Number(x.quantity))}));
        refreshed=quoteData(db,{clientId:source.client_id,clientBranchId:source.client_branch_id,
          items,unifiedPricing:pricing,lowMarginApproval:p.lowMarginApproval},true);
      }
      const copy = { ...structuredClone(source), ...refreshed, id, display_number: number, status: 'draft', version: 1,
        versions: [], work_order_id: null, invoice_id: null, work_order_number: null, invoice_number: null,
        valid_until: p.validUntil || null, created_at: now(), source_quotation_id: source.id, cloned_from_id:source.id };
      db.quotations.unshift(copy); return { quotationId: id, entityVersion: 1 };
    }
    if (cmd === 'quotation.approve') {
      const q = quote();
      if ((!['presented','draft','rejected'].includes(q.status) || (q.status !== 'presented' && !p.quoteVersionId)) || q.work_order_id)
        fail('QUOTE_STATE_INVALID', 'العرض غير متاح للتحويل.');
      let source = q;
      if (p.quoteVersionId) {
        const v = (q.versions || []).find(x => x.id === p.quoteVersionId && ['presented','superseded'].includes(x.status));
        if (!v) fail('QUOTE_VERSION_INVALID', 'نسخة العرض غير صالحة.');
        if ((v.id !== q.versions[0].id || q.status !== 'presented') && p.acknowledgePreviousVersion !== true) fail('QUOTE_VERSION_REVIEW_REQUIRED', 'راجع فرق النسخة السابقة واعتمده.');
        source = v.snapshot;
        if (!source) unsupported();
      }
      const c = clientFor(db, source.client_id, source.client_branch_id);
      activeQuoteMaterials(source);
      const total = integer(source.total_piasters ?? source.line_total_piasters, 1);
      const deposit = integer(p.depositAmountPiasters ?? 0);
      if (deposit > total) fail('QUOTE_DEPOSIT_EXCEEDS_TOTAL', 'العربون أكبر من الإجمالي.');
      if (!deposit) reason(p.depositExemptionReason);
      const woId = uuid(), invId = uuid();
      const woNum = nextNumber(db.workshopOrders, 'display_number', 'WO-P-');
      const doc = nextNumber(db.invoices, 'document_number', 'INV-P-');
      const items = structuredClone(source.items || [{ description: source.item_description, quantity: source.quantity,
        unit_price_piasters: Math.round(total / Number(source.quantity || 1)) }]);
      const production = items.map(i => ({ id: uuid(), description: i.description, required: i.quantity, quantity: i.quantity, good:0 }));
      const previewProducts=(source.unified_pricing?.products||[]).map((product,index)=>({
        itemId:production[index]?.id,materials:(product.materials||[]).map((m,mi)=>({ ...structuredClone(m),
          grid:structuredClone(source.unified_calculation?.products?.[index]?.grids?.find(g=>g.materialIndex===mi)?.grid || null) }))
      }));
      db.workshopOrders.unshift({ id: woId, display_number: woNum, status: 'queued', version: 1, employee_id: null,
        invoice_id: invId, quotation_id: q.id, production_items: production, previewProducts,
        previewEstimatedCostPiasters:source.unified_calculation?.estimatedCostPiasters ?? null,
        previewEstimatedMaterialPiasters:(source.unified_calculation?.products||[]).reduce((s,x)=>s+Number(x.materialActualPiasters||0),0),
        accepted_scope: { itemDescription: source.item_description, quantity: items.reduce((s,i) => s + Number(i.quantity), 0), stageNames: ['design','cut','assembly','finishing','packaging'] } });
      db.invoices.unshift({ id: invId, client_id: c.id, client_name: c.name, quotation_id: q.id, work_order_id: woId,
        source: 'workshop_quote', document_number: doc, status: deposit === total ? 'paid' : deposit ? 'partially_paid' : 'issued',
        total_piasters: total, tax_piasters: source.tax_piasters || 0, paid_piasters: deposit, remaining_piasters: total - deposit,
        shipping_piasters: source.shipping_piasters || 0, workshop_sales_kpi_piasters: source.workshop_sales_kpi_piasters,
        items, issued_at: now(), created_at: now(), version: 1 });
      let receipt = null;
      if (deposit) {
        receipt = nextNumber(db.previewPayments || [], 'document_number', 'REC-P-');
        db.previewPayments ||= [];
        const paymentId = uuid();
        const treasuryId = cash(db, deposit, 'sales_payment', 'عربون ' + doc, { payment_id: paymentId, invoice_id: invId });
        db.previewPayments.unshift({ id: paymentId, document_number: receipt, amount_piasters: deposit,
          allocations: [{ invoiceId: invId, amountPiasters: deposit }], treasuryId });
      }
      Object.assign(q, { status: 'converted', version: q.version + 1, work_order_id: woId, work_order_number: woNum, invoice_id: invId, invoice_number: doc });
      return { workOrderId: woId, workOrderNumber: woNum, invoiceId: invId, documentNumber: doc,
        depositAmountPiasters: deposit, depositReceiptNumber: receipt, details: { documentNumber: doc, depositReceiptNumber: receipt }, entityVersion: q.version };
    }
    if (cmd === 'sales.payment.collect') {
      const amount = integer(p.amountPiasters, 1);
      if (!Array.isArray(p.allocations) || !p.allocations.length) fail('SALES_ALLOCATION_REQUIRED', 'اختر الفواتير.');
      const seen = new Set();
      const targets = p.allocations.map(a => {
        if (seen.has(a.invoiceId)) fail('SALES_ALLOCATION_DUPLICATE', 'الفاتورة مكررة.');
        seen.add(a.invoiceId);
        const inv = find(db.invoices, a.invoiceId, 'SALES_INVOICE_NOT_FOUND');
        const value = integer(a.amountPiasters, 1);
        if (!['issued','partially_paid'].includes(inv.status) || value > Number(inv.remaining_piasters)) fail('SALES_OVERPAYMENT_FORBIDDEN', 'المبلغ يتجاوز المتبقي أو الفاتورة غير قابلة للتحصيل.');
        return { inv, value };
      });
      if (targets.reduce((s,t) => s + t.value, 0) !== amount || new Set(targets.map(t => t.inv.client_id)).size !== 1)
        fail('SALES_ALLOCATION_MISMATCH', 'راجع مجموع التخصيصات والعميل.');
      for (const { inv, value } of targets) {
        inv.paid_piasters = Number(inv.paid_piasters) + value;
        inv.remaining_piasters = Number(inv.total_piasters) - inv.paid_piasters;
        inv.status = inv.remaining_piasters ? 'partially_paid' : 'paid'; inv.version = Number(inv.version || 1) + 1;
      }
      db.previewPayments ||= [];
      const id = uuid(), document_number = nextNumber(db.previewPayments, 'document_number', 'REC-P-');
      const treasuryId = cash(db, amount, 'sales_payment', 'سند ' + document_number, { payment_id: id });
      db.previewPayments.unshift({ id, document_number, amount_piasters: amount, allocations: structuredClone(p.allocations), treasuryId });
      return { paymentId: id, documentNumber: document_number, amountPiasters: amount, entityVersion: 1 };
    }
    if (cmd === 'workshop.delivery.confirm') {
      const o = find(db.workshopOrders, entityId, 'WORKSHOP_ORDER_NOT_FOUND');
      checkVersion(o, env);
      if (o.status !== 'ready') fail('DELIVERY_NOT_READY', 'الأمر غير جاهز للتسليم.');
      const photo = (db.previewQualityEvidence || []).find(f => f.id === o.quality_photo_id && f.orderId === o.id && f.accepted === true);
      if (!o.quality_approved || !photo) fail('WORKSHOP_QUALITY_PHOTO_REQUIRED', 'يلزم اعتماد صورة جودة مرتبطة بالأمر. رفع الصور غير متاح في المعاينة.');
      if (p.evidenceFileId && p.evidenceFileId !== photo.id) fail('WORKSHOP_QUALITY_PHOTO_MISMATCH', 'الصورة لا تطابق صورة الجودة المعتمدة.');
      if (typeof p.customerAccepted !== 'boolean') fail('DELIVERY_ACCEPTANCE_REQUIRED', 'حدد حالة الاستلام.');
      const required = o.production_items || [];
      if (required.length) {
        if (!Array.isArray(p.deliveredItems) || p.deliveredItems.length !== required.length ||
            new Set(p.deliveredItems.map(i => i.quoteItemId)).size !== required.length ||
            required.some(i => Number(p.deliveredItems.find(d => d.quoteItemId === i.id)?.quantity) !== Number(i.required)) ||
            p.deliveredItems.reduce((s,i) => s + Math.round(Number(i.quantity)*10000),0) !== Math.round(Number(p.deliveredQuantity)*10000))
          fail('DELIVERY_QUANTITY_MISMATCH', 'يلزم تسليم الكميات المطلوبة كاملة.');
      } else if (Number(p.deliveredQuantity) !== Number(o.accepted_scope?.quantity)) fail('DELIVERY_QUANTITY_MISMATCH', 'راجع كمية التسليم.');
      if (p.shipment && (p.shipment.method !== 'carrier' || !String(p.shipment.carrierName || '').trim())) fail('SHIPMENT_INVALID', 'راجع بيانات الناقل.');
      if (p.shipment) { integer(p.shipment.costPiasters); integer(p.shipment.collectedPiasters); }
      const deliveryId = uuid();
      o.status = 'delivered'; o.version++;
      o.delivery = { id: deliveryId, occurredAt: now(), evidenceFileId: photo.id, ...structuredClone(p) };
      if (p.shipment) {
        db.previewShipments ||= [];
        db.previewShipments.unshift({ delivery_id: deliveryId, workshop_order_id: o.id, invoice_id: o.invoice_id,
          billed: Number(db.invoices.find(i => i.id === o.invoice_id)?.shipping_piasters || 0),
          declared: p.shipment.collectedPiasters, cost: p.shipment.costPiasters, events: [], carrierName: p.shipment.carrierName });
      }
      return { deliveryId, entityVersion: o.version };
    }
    if (cmd === 'workshop.shipment.finance') {
      const s = (db.previewShipments || []).find(x => x.delivery_id === entityId);
      if (!s) fail('SHIPMENT_NOT_FOUND', 'الشحنة غير موجودة.', 404);
      const why = reason(p.reason), events = s.events || [], activeEvents = events.filter(e => e.active);
      const mapping = key => {
        const m = (db.previewMappings || []).find(x => x.mapping_key === key && x.approved);
        const a = (db.previewAccounts || []).find(x => x.id === m?.account_id && x.active && x.account_type === mappingPolicy[key]?.type);
        if (!a) fail('FINANCE_ACCOUNT_MAPPING_REQUIRED', 'اعتمد ربط حساب ' + mappingPolicy[key].label + ' قبل الترحيل.', 409,
          { mappingKey: key, mappingLabel: mappingPolicy[key].label });
        return a.id;
      };
      let n, parent = null, payment = null, invoice = null, caseId = null, lines = [], direction = null;
      const kind = p.kind;
      if (kind === 'reversal') {
        const original = activeEvents.find(e => e.id === p.parentId);
        if (!original || activeEvents.some(e => e.parentId === original.id)) fail('SHIPMENT_DEPENDENTS', 'الحركة غير متاحة للعكس أو لها تسويات تابعة.');
        parent = original.id; n = original.amount; payment = original.paymentId; invoice = original.invoiceId; caseId = original.caseId;
        lines = (original.lines || []).map(l => ({ accountId:l.accountId, debit:l.credit, credit:l.debit }));
        direction = original.direction === 'out' ? 'in' : original.direction === 'in' ? 'out' : null;
        original.active = false;
      } else {
        n = integer(p.amountPiasters, 1);
        if (kind === 'receipt_link') {
          const pay = find(db.previewPayments, p.paymentId, 'SHIPMENT_RECEIPT_REQUIRED');
          const allocation = (pay.allocations || []).find(a => a.invoiceId === s.invoice_id);
          if (p.invoiceId !== s.invoice_id || !allocation) fail('SHIPMENT_RECEIPT_REQUIRED', 'اختر سند قبض موزعًا على فاتورة الطلب.');
          const used = activeEvents.filter(e => e.kind === kind && e.paymentId === pay.id).reduce((v,e) => v+e.amount,0);
          const linked = activeEvents.filter(e => e.kind === kind).reduce((v,e) => v+e.amount,0);
          if (used+n > Number(allocation.amountPiasters) || linked+n > s.billed) fail('SHIPMENT_RECEIPT_EXCEEDS', 'التخصيص يتجاوز السند أو الشحن المفوتر.');
          payment = pay.id; invoice = s.invoice_id;
        } else if (kind === 'cost_approve') {
          if (n !== s.cost || activeEvents.some(e => e.kind === kind)) fail('SHIPMENT_COST_INVALID', 'اعتمد تكلفة الشحن المسجلة مرة واحدة.');
          lines = [{accountId:mapping('carrier_shipping_expense'),debit:n,credit:0},
            {accountId:mapping('carrier_payable'),debit:0,credit:n}];
        } else if (kind === 'carrier_payment' || kind === 'compensation_receive') {
          const source = activeEvents.find(e => e.id === p.parentId && e.kind === (kind === 'carrier_payment' ? 'cost_approve' : 'compensation_approve'));
          if (!source || activeEvents.filter(e => e.parentId === source.id).reduce((v,e) => v+e.amount,0)+n > source.amount)
            fail('SHIPMENT_EXCEEDS_BALANCE', 'راجع أصل التسوية والمبلغ المتبقي.');
          parent = source.id;
          const cashAccount = mapping('treasury_cash');
          if (kind === 'carrier_payment') {
            direction = 'out'; lines = [{accountId:mapping('carrier_payable'),debit:n,credit:0},{accountId:cashAccount,debit:0,credit:n}];
          } else {
            direction = 'in'; lines = [{accountId:cashAccount,debit:n,credit:0},
              {accountId:mapping('carrier_compensation_receivable'),debit:0,credit:n}];
          }
        } else if (kind === 'compensation_approve') {
          const claim = (db.v5?.defectCases || []).find(c => c.id === p.caseId && c.workshop_order_id === s.workshop_order_id &&
            c.case_kind === 'carrier_loss' && c.decision === 'carrier_claim' && c.status === 'decided');
          if (!claim || activeEvents.some(e => e.kind === kind && e.caseId === claim.id)) fail('SHIPMENT_CLAIM_INVALID', 'المطالبة غير معتمدة أو سبق تسويتها.');
          caseId = claim.id;
          lines = [{accountId:mapping('carrier_compensation_receivable'),debit:n,credit:0},
            {accountId:mapping('carrier_compensation_income'),debit:0,credit:n}];
        } else unsupported();
      }
      if (direction === 'out') {
        const balance = db.treasuryEntries.filter(e => e.status === 'posted').reduce((v,e) => v+(e.direction === 'in' ? 1 : -1)*Number(e.amount_piasters),0);
        if (balance < n) fail('TREASURY_INSUFFICIENT', 'رصيد الخزنة لا يكفي.');
      }
      const id = env.operationId;
      if (direction) {
        if (direction === 'in') cash(db,n,'carrier_settlement','تسوية شحن تجريبية',{ shipment_event_id:id });
        else db.treasuryEntries.unshift({ id:uuid(), direction, kind:'carrier_settlement', amount_piasters:n, status:'posted', occurred_at:now(), shipment_event_id:id });
      }
      db.previewJournals ||= [];
      if (lines.length) db.previewJournals.unshift({ id, shipmentId:entityId, lines, reversalOf:kind === 'reversal' ? parent : null });
      s.events ||= [];
      s.events.unshift({ id, kind, amount:n, active:kind !== 'reversal', parentId:parent, paymentId:payment, invoiceId:invoice, caseId, lines, direction, reason:why });
      return { entityVersion:1, eventId:id };
    }
    if (cmd === 'finance.catalog.initialize' || cmd === 'finance.catalog.save') {
      db.previewAccounts ||= []; db.previewMappings ||= [];
      for (const [key, def] of Object.entries(mappingPolicy || {}))
        if (!db.previewMappings.some(m => m.mapping_key === key)) db.previewMappings.push({
          id: key, mapping_key: key, label: def.label, requiredType: def.type, approved: false, account_id: null });
      if (cmd === 'finance.catalog.initialize') {
        for (const type of ['asset','liability','equity','revenue','expense'])
          if (!db.previewAccounts.some(a => a.code === 'P-' + type)) db.previewAccounts.push({
            id: uuid(), code: 'P-' + type, name: 'حساب تجريبي ' + type, account_type: type, active: true });
        return { entityVersion: 1 };
      }
      if (p.kind !== 'mapping') unsupported();
      const m = db.previewMappings.find(x => x.mapping_key === p.mappingKey);
      const a = db.previewAccounts.find(x => x.id === p.accountId && x.active && x.account_type === m?.requiredType);
      if (!m || !a || typeof p.approved !== 'boolean') fail('ACCOUNT_TYPE_MISMATCH', 'اختر حسابًا نشطًا من النوع المطلوب.');
      if ((p.approved || m.approved) && (p.reviewed !== true || !p.reason)) fail('ACCOUNT_MAPPING_REVIEW_REQUIRED', 'راجع الربط وسجل السبب.');
      if (p.approved || m.approved) reason(p.reason);
      Object.assign(m, { account_id: a.id, approved: p.approved, updated_at: now() });
      return { entityVersion: 1 };
    }
    const kind = { 'directory.client.archive': 'clients', 'inventory.material.archive': 'materials', 'payroll.employee.archive': 'employees' }[cmd];
    if (kind) {
      const row = find(db[kind], entityId, 'ARCHIVE_RECORD_NOT_FOUND');
      checkVersion(row, env); const why = reason(p.reason);
      if (!active(row)) fail('ARCHIVE_ALREADY_DONE', 'السجل مؤرشف بالفعل.');
      if (kind === 'materials' && (db.stockBalances.some(b => b.materialId === row.id && Number(b.quantity) !== 0) ||
          db.offcuts.some(b => b.materialId === row.id && ['available','reserved'].includes(b.status))))
        fail('MATERIAL_IN_USE', 'سوّ رصيد الخامة والبواقي قبل الأرشفة.');
      if (kind === 'employees' && !db.previewClosedEmployeeIds?.includes(row.id)) fail('EMPLOYEE_EXIT_REQUIRED', 'يلزم اعتماد إخلاء الطرف أولًا.');
      row.status = 'archived'; row.version = Number(row.version || 1) + 1;
      row.archive_reason = why; row.archived_at = now();
      return { entityVersion: row.version };
    }
    unsupported();
  }
  return {
    supports: command => commands.has(command),
    mergeClients(targetId, p, profile) {
      try {
        admin(profile);
        const why = reason(p.reason);
        if (p.confirmed !== true) fail('CLIENT_MERGE_APPROVAL_REQUIRED', 'أكد موافقتك على دمج العميلين.');
        if (!targetId || targetId === p.sourceClientId) fail('CLIENT_MERGE_SAME', 'اختر عميلين مختلفين.');
        const db = structuredClone(getState());
        const target = clientFor(db,targetId), source = clientFor(db,p.sourceClientId);
        const norm = s => String(s || '').replace(/[^0-9]/g,'').replace(/^0020/,'20').replace(/^01/,'201');
        const phones = c => [...new Set([c.normalizedPhone || norm(c.phone), ...(c.phones || []).map(x=>x.normalized_phone || norm(x.raw_phone))].filter(Boolean).map(norm))];
        const conflicts = [];
        const compare = (rows, field, kind, key) => {
          for (const a of rows.filter(x=>x.clientId===source.id && (!x.status || x.status==='active')))
            for (const b of rows.filter(x=>x.clientId===target.id && (!x.status || x.status==='active')))
              if (key(a) && key(a)===key(b)) conflicts.push({kind,label:String(key(a)),sourceId:a.id,targetId:b.id});
        };
        const lower = v => String(v || '').trim().toLowerCase();
        compare(db.areas || [],'clientId','area',x=>lower(x.name));
        compare((db.clients || []).flatMap(c=>(c.branches || []).filter(b=>b.active!==false).map(b=>({...b,clientId:c.id}))),
          'clientId','branch',x=>lower(x.label));
        compare((db.clients || []).flatMap(c=>(c.branches || []).filter(b=>b.active!==false).map(b=>({...b,clientId:c.id}))),
          'clientId','branch_address',x=>lower(x.address));
        compare(db.machines || [],'clientId','machine',x=>lower(x.code));
        compare(db.maintenanceCycles || [],'clientId','maintenance_cycle',x=>x.month);
        const relevant = new Set([...phones(target),...phones(source)]);
        for (const c of db.clients.filter(c=>c.id!==target.id && c.id!==source.id && active(c)))
          for (const phone of phones(c)) if (relevant.has(phone)) conflicts.push({kind:'phone',label:phone,targetId:c.id});
        if (conflicts.length) fail('CLIENT_MERGE_CONFLICT','الدمج متوقف لحين مراجعة التعارضات. لم تتغير بيانات العميلين.',409,{mergeConflicts:conflicts});
        const seen = new Set((target.phones || []).map(x=>norm(x.normalized_phone || x.raw_phone)));
        target.phones ||= [];
        for (const ph of source.phones || []) {
          const n=norm(ph.normalized_phone || ph.raw_phone);
          if (n && !seen.has(n)) { target.phones.push(ph); seen.add(n); }
        }
        target.branches = [...(target.branches || []), ...(source.branches || [])];
        const transferred = {};
        for (const name of ['quotations','invoices','areas','sites','machines','maintenanceCycles','previewPayments']) {
          transferred[name]=0;
          for (const row of db[name] || []) {
            if (row.clientId===source.id) { row.clientId=target.id; transferred[name]++; }
            else if (row.client_id===source.id) { row.client_id=target.id; transferred[name]++; }
            if (row.clientId===target.id || row.client_id===target.id) {
              if ('clientName' in row) row.clientName=target.name;
              if ('client_name' in row) row.client_name=target.name;
              if ('clientCode' in row) row.clientCode=target.clientCode;
            }
          }
        }
        const entry={sourceClientId:source.id,targetClientId:target.id,reason:why,occurredAt:now(),actorId:profile.userId,transferred};
        target.mergeHistory=[...(target.mergeHistory || []),entry]; target.version=Number(target.version || 1)+1;
        source.status='inactive'; source.merged_into_id=target.id; source.version=Number(source.version || 1)+1;
        source.mergeHistory=[...(source.mergeHistory || []),entry];
        db.auditEvents ||= []; db.auditEvents.unshift({action:'client.merged',entityId:target.id,actorId:profile.userId,occurredAt:now(),after:entry});
        commit(db);
        return {status:'merged',targetClientId:target.id,sourceClientId:source.id,reason:why,transferred};
      } catch(e) { throw e; }
    },
    dispatch(op, profile) {
      try {
        const env = op?.envelope;
        if (!env?.operationId || !env.entityId || !env.entityType || env.schemaVersion !== 1 || !op.command)
          fail('SYNC_ENVELOPE_INVALID', 'بيانات العملية غير مكتملة.', 400);
        const types = { quotation:'quotation', 'sales.payment.collect':'payment', 'workshop.delivery.confirm':'workshop_order',
          'workshop.shipment.finance':'workshop_shipment', 'finance.catalog.save':'account_catalog',
          'finance.catalog.initialize':'account_catalog', 'directory.client.archive':'client',
          'inventory.material.archive':'material', 'payroll.employee.archive':'employee' };
        for (const command of PREVIEW_WORKSHOP_COMMANDS) types[command]=command==='workshop.material-issue.reconcile'?'workshop_material_issue':'workshop_order';
        const expectedType = types[op.command] || (op.command.startsWith('quotation.') ? types.quotation : null);
        if (expectedType && env.entityType !== expectedType) fail('SYNC_ENVELOPE_INVALID', 'نوع السجل لا يطابق العملية.', 400);
        const current = getState();
        const fingerprint = JSON.stringify([op.command, env.entityType, env.entityId, env.baseVersion ?? null, op.payload || {}, profile.userId]);
        const prior = current.previewOperations?.[env.operationId];
        if (prior) {
          if (prior.fingerprint !== fingerprint) fail('SYNC_OPERATION_CONFLICT', 'معرف العملية مستخدم لطلب مختلف.');
          return structuredClone(prior.response);
        }
        const next = structuredClone(current);
        const result = execute(next, op, profile);
        const response = { status: 'applied', operationId: env.operationId, entityType: env.entityType, entityId: env.entityId, ...result };
        next.previewOperations ||= {};
        next.previewOperations[env.operationId] = { fingerprint, response };
        next.auditEvents ||= [];
        next.auditEvents.unshift({ action: op.command, entityType: env.entityType, entityId: env.entityId,
          actorId: profile.userId, occurredAt: now(), result: structuredClone(result) });
        commit(next);
        return response;
      } catch (e) {
        return { status: 'rejected', errorCode: e.code || 'PREVIEW_ERROR', message: e.message || 'تعذر تنفيذ العملية.',
          ...(e.mappingKey ? { mappingKey:e.mappingKey, mappingLabel:e.mappingLabel } : {}),
          error: { code: e.code || 'PREVIEW_ERROR', message: e.message || 'تعذر تنفيذ العملية.' } };
      }
    }
  };
}
