/**
 * MADAR V3 — V5.3 Interactive Enterprise Workflows UI Module
 * Covers:
 *  - Multi-product, multi-material unifiedPricing quotation builder + draft autosave (D002/003/011/012/019/020/027/050/051/052/061)
 *  - Customer merge & phone history (D063/064)
 *  - Inventory revaluation & material shortages (D004/005/021/046/090)
 *  - Refund obligations payout & liability table (D102)
 *  - Attendance Excel/CSV import, conflict resolution & paid salary corrections (D006/030/036/044)
 *  - Workshop defect / carrier loss review cases (D017/028/097)
 *  - User table column preferences (D122)
 *  - Permission-aware global search dropdown (D123)
 *
 * Strictly zero inline styles, Arabic RTL enterprise density, role-gated rendering.
 */

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

function fmtEgp(piasters) {
  const n = Number(piasters ?? 0);
  if (!Number.isFinite(n)) return '0.00 ج.م';
  return `${(n / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م`;
}

function makeUuid() {
  return globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : '00000000-0000-4000-8000-' + String(Date.now()).slice(-12).padStart(12, '0');
}

export function parseAttendanceCsv(csvText) {
  const lines = String(csvText ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rows = [];
  for (let i = 0; i < lines.length; i += 1) {
    const parts = lines[i].split(/[,\t;]/).map((p) => p.trim());
    if (i === 0 && /employee/i.test(parts[0] || '')) continue;
    if (parts.length < 2 || !parts[0] || !/^\d{4}-\d{2}-\d{2}$/.test(parts[1])) continue;
    rows.push({
      employeeId: parts[0],
      workDate: parts[1],
      checkIn: parts[2] || null,
      checkOut: parts[3] || null
    });
  }
  return rows;
}

export function renderV5WorkflowsPanel(container, { apiRequest, submitOp, profile, onNotify }) {
  if (!container) return;
  const isAdmin = profile?.role === 'admin';
  const canOps = isAdmin || profile?.role === 'operations';
  const notify = typeof onNotify === 'function' ? onNotify : (msg) => {
    const toast = document.createElement('div');
    toast.className = 'status-banner';
    toast.textContent = msg;
    container.prepend(toast);
    setTimeout(() => toast.remove(), 4500);
  };

  container.innerHTML = `
    <section class="panel" id="v5-workflows-root" dir="rtl" aria-label="مركز مسارات العمل المتكاملة V5">
      <div class="panel-header">
        <div>
          <h2>مسارات العمل المتكاملة — MADAR V5.3</h2>
          <p class="muted">تسعير موحد متعدد المنتجات · إعادة تقييم المخزون والبواقي · التزامات رد الأموال · الحضور وحسم التعارضات · حالات العيوب · تفضيلات الجداول</p>
        </div>
        <button type="button" class="button button-quiet" id="v5-refresh-btn">تحديث البيانات</button>
      </div>
      <div class="v5-tabs" role="tablist">
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="pricing">تسعير متعدد المنتجات</button>' : ''}
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="reval">إعادة تقييم المخزون</button>' : ''}
        ${canOps ? '<button type="button" class="button button-quiet" data-v5-tab="shortages">عجز الخامات</button>' : ''}
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="refunds">التزامات رد الأموال</button>' : ''}
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="attendance">الحضور وExcel</button>' : ''}
        ${canOps ? '<button type="button" class="button button-quiet" data-v5-tab="defects">حالات العيوب والفقد</button>' : ''}
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="merge">دمج العملاء</button>' : ''}
        <button type="button" class="button button-quiet" data-v5-tab="prefs">تفضيلات الأعمدة</button>
      </div>
      <div id="v5-tab-body" class="v5-tab-body"></div>
    </section>
  `;

  const bodyEl = container.querySelector('#v5-tab-body');
  let cachedOverview = { revaluations: [], shortages: [], refundObligations: [], attendanceRecords: [], attendanceConflicts: [], salaryCorrections: [], defectCases: [], tablePreferences: [], quotationAutosaves: [] };
  let activeTab = isAdmin ? 'pricing' : 'shortages';

  async function loadOverview() {
    try {
      const data = await apiRequest('/api/v3/v5/overview');
      if (data && typeof data === 'object') cachedOverview = data;
    } catch {
      // Keep safe empty state if offline/unavailable
    }
  }

  function renderPricingTab() {
    const products = [
      { id: 'p-1', description: 'لافتة أكريليك أمامية', quantity: 1, materials: [{ materialId: 'mat-acr-5', sheetWidthMm: 2000, sheetLengthMm: 800, partWidthMm: 400, partLengthMm: 400, partsPerProduct: 5, referenceUnitPricePiasters: 100000, actualUnitCostPiasters: 95000 }], serviceCostPiasters: 0, packagingPiasters: 0, discountType: 'pct', discountValue: '0' }
    ];
    bodyEl.innerHTML = `
      <form id="v5-unified-quote-form" class="form-grid">
        <h3>منشئ عرض سعر موحد (متعدد المنتجات والخامات — BigInt)</h3>
        <div id="v5-products-list"></div>
        <div class="toolbar-row">
          <button type="button" class="button button-quiet" id="v5-add-product">+ إضافة منتج</button>
          <button type="button" class="button button-quiet" id="v5-autosave-draft">حفظ تلقائي للمسودة (D061)</button>
          <button type="button" class="button button-quiet" id="v5-restore-draft">استعادة آخر مسودة</button>
        </div>
        <label><span>خصم على إجمالي العرض (ج.م)</span><input name="quoteDiscountEgp" class="input" type="number" min="0" step="0.01" value="0"></label>
        <label><span>شحن محصل من العميل (ج.م — مستقل)</span><input name="shippingCollectedEgp" class="input" type="number" min="0" step="0.01" value="0"></label>
        <label><span>نسبة الضريبة الاختيارية (%)</span><input name="taxRatePercent" class="input" type="number" min="0" max="100" step="0.01" value="0"></label>
        <label><span>سبب اعتماد هامش &lt;25% (إن لزم)</span><input name="lowMarginReason" class="input" type="text" placeholder="مطلوب فقط إذا الهامش أقل من 25%"></label>
        <div class="toolbar-row">
          <button type="button" class="button" id="v5-calc-unified">احسب بالتسعير الموحد</button>
          <button type="submit" class="button button-primary" id="v5-save-unified">حفظ كعرض سعر</button>
        </div>
        <div id="v5-unified-result" class="muted"></div>
      </form>
    `;

    const prodWrap = bodyEl.querySelector('#v5-products-list');
    function drawProducts() {
      prodWrap.innerHTML = products.map((p, pi) => `
        <div class="card v5-product-card" data-pi="${pi}">
          <div class="toolbar-row">
            <strong>منتج #${pi + 1}</strong>
            ${products.length > 1 ? `<button type="button" class="button button-quiet" data-rm-prod="${pi}">حذف</button>` : ''}
          </div>
          <label><span>الوصف</span><input class="input" data-pfield="description" data-pi="${pi}" value="${esc(p.description)}"></label>
          <label><span>الكمية</span><input class="input" type="number" min="1" data-pfield="quantity" data-pi="${pi}" value="${p.quantity}"></label>
          <label><span>خصم المنتج (%)</span><input class="input" type="number" min="0" max="100" step="0.01" data-pfield="discountValue" data-pi="${pi}" value="${esc(p.discountValue)}"></label>
          <div data-mats-wrap="${pi}">
            ${p.materials.map((m, mi) => `
              <div class="v5-mat-row">
                <span>خامة ${mi + 1}:</span>
                <input class="input" data-mfield="materialId" data-pi="${pi}" data-mi="${mi}" value="${esc(m.materialId)}" placeholder="معرّف الخامة">
                <input class="input" type="number" data-mfield="sheetWidthMm" data-pi="${pi}" data-mi="${mi}" value="${m.sheetWidthMm}" placeholder="عرض اللوح مم">
                <input class="input" type="number" data-mfield="sheetLengthMm" data-pi="${pi}" data-mi="${mi}" value="${m.sheetLengthMm}" placeholder="طول اللوح مم">
                <input class="input" type="number" data-mfield="partWidthMm" data-pi="${pi}" data-mi="${mi}" value="${m.partWidthMm}" placeholder="عرض القطعة مم">
                <input class="input" type="number" data-mfield="partLengthMm" data-pi="${pi}" data-mi="${mi}" value="${m.partLengthMm}" placeholder="طول القطعة مم">
                <input class="input" type="number" data-mfield="referenceUnitPricePiasters" data-pi="${pi}" data-mi="${mi}" value="${m.referenceUnitPricePiasters}" placeholder="سعر مرجعي (قرش)">
                <input class="input" type="number" data-mfield="actualUnitCostPiasters" data-pi="${pi}" data-mi="${mi}" value="${m.actualUnitCostPiasters}" placeholder="تكلفة فعلية (قرش)">
                ${p.materials.length > 1 ? `<button type="button" class="button button-quiet" data-rm-mat="${pi}:${mi}">✕</button>` : ''}
              </div>
            `).join('')}
          </div>
          <button type="button" class="button button-quiet" data-add-mat="${pi}">+ إضافة خامة لنفس المنتج</button>
        </div>
      `).join('');

      prodWrap.querySelectorAll('[data-pfield]').forEach((el) => {
        el.addEventListener('input', () => {
          const i = Number(el.dataset.pi);
          const f = el.dataset.pfield;
          products[i][f] = f === 'quantity' ? Math.max(1, Number(el.value) || 1) : el.value;
        });
      });
      prodWrap.querySelectorAll('[data-mfield]').forEach((el) => {
        el.addEventListener('input', () => {
          const pi = Number(el.dataset.pi);
          const mi = Number(el.dataset.mi);
          const f = el.dataset.mfield;
          products[pi].materials[mi][f] = f === 'materialId' ? el.value : Math.max(0, Number(el.value) || 0);
        });
      });
      prodWrap.querySelectorAll('[data-add-mat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const pi = Number(btn.dataset.addMat);
          products[pi].materials.push({ materialId: 'mat-mdf-18', sheetWidthMm: 2440, sheetLengthMm: 1220, partWidthMm: 400, partLengthMm: 400, partsPerProduct: 1, referenceUnitPricePiasters: 80000, actualUnitCostPiasters: 75000 });
          drawProducts();
        });
      });
      prodWrap.querySelectorAll('[data-rm-mat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const [pi, mi] = btn.dataset.rmMat.split(':').map(Number);
          products[pi].materials.splice(mi, 1);
          drawProducts();
        });
      });
      prodWrap.querySelectorAll('[data-rm-prod]').forEach((btn) => {
        btn.addEventListener('click', () => {
          products.splice(Number(btn.dataset.rmProd), 1);
          drawProducts();
        });
      });
    }
    drawProducts();

    bodyEl.querySelector('#v5-add-product').addEventListener('click', () => {
      products.push({ id: `p-${products.length + 1}`, description: `منتج ${products.length + 1}`, quantity: 1, materials: [{ materialId: 'mat-acr-5', sheetWidthMm: 2000, sheetLengthMm: 800, partWidthMm: 400, partLengthMm: 400, partsPerProduct: 1, referenceUnitPricePiasters: 100000, actualUnitCostPiasters: 95000 }], serviceCostPiasters: 0, packagingPiasters: 0, discountType: 'pct', discountValue: '0' });
      drawProducts();
    });

    const buildPayload = () => {
      const form = bodyEl.querySelector('#v5-unified-quote-form');
      const qDisc = Math.round((Number(form.quoteDiscountEgp.value) || 0) * 100);
      const ship = Math.round((Number(form.shippingCollectedEgp.value) || 0) * 100);
      return {
        products: products.map((p) => ({
          id: p.id, description: p.description, quantity: p.quantity,
          materials: p.materials,
          ...(Number(p.discountValue) > 0 ? { discount: { ratePercent: String(p.discountValue) } } : {})
        })),
        ...(qDisc > 0 ? { quoteDiscount: { fixedPiasters: qDisc } } : {}),
        shippingCollectedPiasters: ship,
        shippingActualCostPiasters: ship,
        taxRatePercent: String(form.taxRatePercent.value || '0')
      };
    };

    let lastCalc = null;
    const resBox = bodyEl.querySelector('#v5-unified-result');
    bodyEl.querySelector('#v5-calc-unified').addEventListener('click', async () => {
      try {
        lastCalc = await apiRequest('/api/v3/pricing/calculate-unified', { method: 'POST', body: JSON.stringify(buildPayload()) });
        resBox.innerHTML = `<strong>صافي قبل الضريبة:</strong> ${fmtEgp(lastCalc.netSaleBeforeTaxPiasters)} · <strong>فرق التقريب:</strong> ${fmtEgp(lastCalc.roundingAdjustmentPiasters)} · <strong>مؤشر الورشة (D052):</strong> ${fmtEgp(lastCalc.workshopSalesKpiPiasters)} · <strong>الضريبة:</strong> ${fmtEgp(lastCalc.taxPiasters)} · <strong>الإجمالي:</strong> ${fmtEgp(lastCalc.grandTotalWithTaxPiasters)} · <strong>الهامش:</strong> ${esc(lastCalc.marginPercent)}%`;
      } catch (e) {
        notify(`خطأ حساب: ${e.message}`);
      }
    });

    bodyEl.querySelector('#v5-autosave-draft').addEventListener('click', async () => {
      try {
        await submitOp('quotation.draft.autosave', 'quotation', makeUuid(), { draftKey: 'active-unified-draft', payload: buildPayload() });
        notify('تم حفظ المسودة تلقائيًا ومعزولة لحسابك (D061).');
        await loadOverview();
      } catch (e) {
        notify(`تعذر الحفظ التلقائي: ${e.message}`);
      }
    });

    bodyEl.querySelector('#v5-restore-draft').addEventListener('click', () => {
      const saved = (cachedOverview.quotationAutosaves || []).find((d) => d.draft_key === 'active-unified-draft') || (cachedOverview.quotationAutosaves || [])[0];
      const p = saved?.payload_json;
      if (!p || !Array.isArray(p.products) || !p.products.length) {
        notify('لا توجد مسودة محفوظة للاستعادة.');
        return;
      }
      products.splice(0, products.length, ...p.products.map((it, idx) => ({
        id: it.id || `p-${idx + 1}`,
        description: it.description || `منتج ${idx + 1}`,
        quantity: Number(it.quantity) || 1,
        discountValue: String(it.discount?.ratePercent ?? '0'),
        materials: Array.isArray(it.materials) && it.materials.length ? it.materials.map((m) => ({ ...m })) : [{ materialId: 'mat-acr-5', sheetWidthMm: 2000, sheetLengthMm: 800, partWidthMm: 400, partLengthMm: 400, partsPerProduct: 1, referenceUnitPricePiasters: 100000, actualUnitCostPiasters: 95000 }]
      })));
      const form = bodyEl.querySelector('#v5-unified-quote-form');
      if (form) {
        form.quoteDiscountEgp.value = String((Number(p.quoteDiscount?.fixedPiasters ?? 0) / 100) || 0);
        form.shippingCollectedEgp.value = String((Number(p.shippingCollectedPiasters ?? 0) / 100) || 0);
        form.taxRatePercent.value = String(p.taxRatePercent ?? '0');
      }
      drawProducts();
      notify('تمت استعادة آخر مسودة عرض سعر محفوظة (D061).');
    });

    bodyEl.querySelector('#v5-unified-quote-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const payload = buildPayload();
        const form = ev.currentTarget;
        const calc = lastCalc || await apiRequest('/api/v3/pricing/calculate-unified', { method: 'POST', body: JSON.stringify(payload) });
        const reason = form.lowMarginReason.value.trim();
        await submitOp('quotation.create', 'quotation', makeUuid(), {
          displayNumber: `QT-UNI-${String(Date.now()).slice(-4)}`,
          items: calc.products.map((p) => ({ description: p.description, quantity: p.quantity, unitPricePiasters: Math.max(1, Math.round(Number(p.finalNetSalePiasters) / Math.max(1, p.quantity))) })),
          unifiedPricing: payload,
          ...(calc.belowMarginThreshold ? { lowMarginApproval: { approved: Boolean(reason), reason } } : {})
        });
        notify('تم حفظ عرض السعر متعدد المنتجات بنجاح.');
      } catch (e) {
        notify(`تعذر الحفظ: ${e.message}`);
      }
    });
  }

  function renderRevalTab() {
    const rows = cachedOverview.revaluations || [];
    bodyEl.innerHTML = `
      <form id="v5-reval-form" class="form-grid">
        <h3>إعادة تقييم البواقي بآخر سعر شراء (D004 / D005 / D021)</h3>
        <label><span>معرّف الخامة (UUID)</span><input name="materialId" class="input" required></label>
        <label><span>آخر سعر شراء للوح (ج.م)</span><input name="newPriceEgp" class="input" type="number" min="0.01" step="0.01" required></label>
        <label><span>التكلفة الأصلية للباقي (ج.م)</span><input name="origCostEgp" class="input" type="number" min="0" step="0.01" value="500"></label>
        <label><span>بسط النسبة (مثال 1 لنصف لوح)</span><input name="fracNum" class="input" type="number" min="1" value="1"></label>
        <label><span>مقام النسبة (مثال 2 لنصف لوح)</span><input name="fracDen" class="input" type="number" min="1" value="2"></label>
        <button type="submit" class="button button-primary">تسجيل إعادة التقييم وحفظ الفرق</button>
      </form>
      <table class="data-table"><thead><tr><th>الخامة</th><th>الأصلية</th><th>بعد التقييم</th><th>الفرق</th><th>التاريخ</th></tr></thead>
      <tbody>${rows.length ? rows.map((r) => `<tr><td>${esc(r.material_id)}</td><td>${fmtEgp(r.original_cost_piasters)}</td><td>${fmtEgp(r.revalued_value_piasters)}</td><td>${fmtEgp(r.delta_piasters)}</td><td>${esc(r.revalued_at)}</td></tr>`).join('') : '<tr><td colspan="5">لا توجد سجلات إعادة تقييم بعد.</td></tr>'}</tbody></table>
    `;
    bodyEl.querySelector('#v5-reval-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      try {
        await submitOp('inventory.revaluation.record', 'material', f.materialId.value.trim(), {
          materialId: f.materialId.value.trim(),
          newLastPurchasePricePiasters: Math.round(Number(f.newPriceEgp.value) * 100),
          remainingOffcuts: [{ offcutId: makeUuid(), originalCostPiasters: Math.round(Number(f.origCostEgp.value) * 100), currentValuePiasters: Math.round(Number(f.origCostEgp.value) * 100), fractionNumerator: Number(f.fracNum.value), fractionDenominator: Number(f.fracDen.value) }]
        });
        notify('تم تسجيل إعادة التقييم مع حفظ التكلفة الأصلية.');
        await loadOverview(); renderRevalTab();
      } catch (e) { notify(`خطأ: ${e.message}`); }
    });
  }

  function renderShortagesTab() {
    const rows = cachedOverview.shortages || [];
    bodyEl.innerHTML = `
      <form id="v5-shortage-form" class="form-grid">
        <h3>تسجيل عجز خامة (D046 / D090)</h3>
        <label><span>معرّف الخامة</span><input name="materialId" class="input" required></label>
        <label><span>كمية العجز</span><input name="shortageQuantity" class="input" type="number" min="0.01" step="0.01" required></label>
        ${isAdmin ? '<label><span>آخر تكلفة معلومة (اختياري — يُترك فارغًا لو مجهول)</span><input name="latestKnownEgp" class="input" type="number" min="0" step="0.01"></label>' : ''}
        <button type="submit" class="button button-primary">تسجيل العجز</button>
      </form>
      <table class="data-table"><thead><tr><th>الخامة</th><th>الكمية</th><th>حالة التكلفة</th>${isAdmin ? '<th>التكلفة المقدرة</th>' : ''}<th>الحالة</th></tr></thead>
      <tbody>${rows.length ? rows.map((r) => `<tr><td>${esc(r.material_id)}</td><td>${esc(r.shortage_quantity)}</td><td>${esc(r.cost_status)}</td>${isAdmin ? `<td>${r.estimated_cost_piasters ? fmtEgp(r.estimated_cost_piasters) : 'غير محددة'}</td>` : ''}<td>${esc(r.status)}</td></tr>`).join('') : `<tr><td colspan="${isAdmin ? 5 : 4}">لا توجد سجلات عجز مفتوحة.</td></tr>`}</tbody></table>
    `;
    bodyEl.querySelector('#v5-shortage-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      const latestRaw = isAdmin && f.latestKnownEgp?.value !== '' ? Math.round(Number(f.latestKnownEgp.value) * 100) : null;
      try {
        await submitOp('workshop.shortage.record', 'material', f.materialId.value.trim(), {
          materialId: f.materialId.value.trim(),
          shortageQuantity: f.shortageQuantity.value,
          latestKnownUnitCostPiasters: latestRaw
        });
        notify('تم تسجيل عجز الخامة.');
        await loadOverview(); renderShortagesTab();
      } catch (e) { notify(`خطأ: ${e.message}`); }
    });
  }

  function renderRefundsTab() {
    const rows = cachedOverview.refundObligations || [];
    bodyEl.innerHTML = `
      <h3>التزامات رد الأموال المعلقة (D102)</h3>
      <table class="data-table"><thead><tr><th>السبب</th><th>المستحق</th><th>المدفوع</th><th>الحالة</th><th>إجراء</th></tr></thead>
      <tbody>${rows.length ? rows.map((r) => `<tr><td>${esc(r.reason)}</td><td>${fmtEgp(r.amount_piasters)}</td><td>${fmtEgp(r.paid_piasters)}</td><td>${esc(r.status)}</td><td>${r.status === 'pending' ? `<button type="button" class="button button-quiet" data-settle-refund="${esc(r.id)}" data-rem="${BigInt(r.amount_piasters) - BigInt(r.paid_piasters)}">صرف من الخزنة</button>` : '—'}</td></tr>`).join('') : '<tr><td colspan="5">لا توجد التزامات رد أموال معلقة.</td></tr>'}</tbody></table>
    `;
    bodyEl.querySelectorAll('[data-settle-refund]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await submitOp('finance.refund-obligation.settle', 'refund_obligation', btn.dataset.settleRefund, {
            obligationId: btn.dataset.settleRefund,
            amountPiasters: btn.dataset.rem
          });
          notify('تم صرف التزام رد الأموال من الخزنة.');
          await loadOverview(); renderRefundsTab();
        } catch (e) { notify(`تعذر الصرف: ${e.message}`); }
      });
    });
  }

  function renderAttendanceTab() {
    const conflicts = cachedOverview.attendanceConflicts || [];
    const records = cachedOverview.attendanceRecords || [];
    const corrections = cachedOverview.salaryCorrections || [];
    bodyEl.innerHTML = `
      <form id="v5-att-form" class="form-grid">
        <h3>استيراد الحضور (CSV / Excel) وحسم التعارضات (D030 / D036 / D044)</h3>
        <label><span>معرّف الموظف (UUID)</span><input name="employeeId" class="input" required></label>
        <label><span>الراتب الشهري (ج.م)</span><input name="salaryEgp" class="input" type="number" min="1" value="9000" required></label>
        <label><span>ملف Excel (.xlsx) للحضور — معالجة محلية بدون اتصال</span><input id="v5-att-xlsx" class="input" type="file" accept=".xlsx,.csv"></label>
        <label><span>ملف CSV أو صفوف (employeeId,YYYY-MM-DD,HH:MM,HH:MM)</span><textarea name="csvText" class="input" rows="4" placeholder="emp-uuid,2026-12-01,09:00,17:00"></textarea></label>
        <button type="submit" class="button button-primary">استيراد وفحص التكرار والتعارض</button>
      </form>
      <h4>تعارضات قيد المراجعة (${conflicts.filter((c) => c.status === 'pending_review').length})</h4>
      <table class="data-table"><thead><tr><th>التاريخ</th><th>الحالي</th><th>المستورد</th><th>إجراء</th></tr></thead>
      <tbody>${conflicts.length ? conflicts.map((c) => `<tr><td>${esc(c.work_date)}</td><td>${esc(c.existing_check_in)}–${esc(c.existing_check_out)}</td><td>${esc(c.imported_check_in)}–${esc(c.imported_check_out)}</td><td>${c.status === 'pending_review' ? `<button type="button" class="button button-quiet" data-res-conf="${esc(c.id)}:kept_existing">إبقاء الحالي</button> <button type="button" class="button button-quiet" data-res-conf="${esc(c.id)}:accepted_imported">اعتماد المستورد</button>` : esc(c.status)}</td></tr>`).join('') : '<tr><td colspan="4">لا توجد تعارضات حضور.</td></tr>'}</tbody></table>
      <h4>أحدث السجلات (${records.length})</h4>
      <table class="data-table"><thead><tr><th>التاريخ</th><th>دخول</th><th>خروج</th><th>الحالة</th><th>خصم تأخير مقترح</th></tr></thead>
      <tbody>${records.slice(0, 20).map((r) => `<tr><td>${esc(r.work_date)}</td><td>${esc(r.check_in ?? '—')}</td><td>${esc(r.check_out ?? '—')}</td><td>${esc(r.day_status)}</td><td>${fmtEgp(r.proposed_late_piasters)}</td></tr>`).join('')}</tbody></table>
      <form id="v5-salary-corr-form" class="form-grid v5-subsection">
        <h3>تصحيح راتب بعد الصرف (D006 — قيد تسوية غير قابل للمحو)</h3>
        <label><span>معرّف الموظف (UUID)</span><input name="employeeId" class="input" required></label>
        <label><span>نوع التسوية</span><select name="direction" class="input"><option value="credit">مستحق إضافي للموظف</option><option value="debit">خصم تصحيحي</option></select></label>
        <label><span>المبلغ (ج.م)</span><input name="amountEgp" class="input" type="number" min="0.01" step="0.01" required></label>
        <label><span>التاريخ</span><input name="adjustmentDate" class="input" type="date" value="${new Date().toISOString().slice(0, 10)}"></label>
        <label><span>السبب الموثق</span><input name="reason" class="input" minlength="3" required></label>
        <button type="submit" class="button button-primary">تسجيل قيد التصحيح</button>
      </form>
      <h4>أحدث تصحيحات الرواتب (${corrections.length})</h4>
      <table class="data-table"><thead><tr><th>التاريخ</th><th>المبلغ</th><th>السبب</th></tr></thead>
      <tbody>${corrections.length ? corrections.map((r) => `<tr><td>${esc(r.adjustment_date)}</td><td>${fmtEgp(r.amount_piasters)}</td><td>${esc(r.reason)}</td></tr>`).join('') : '<tr><td colspan="3">لا توجد تصحيحات مسجلة بعد.</td></tr>'}</tbody></table>
    `;
    bodyEl.querySelector('#v5-att-xlsx')?.addEventListener('change', async (ev) => {
      const file = ev.currentTarget.files?.[0];
      if (!file) return;
      const csvBox = bodyEl.querySelector('#v5-att-form textarea[name="csvText"]');
      try {
        if (/\.xlsx$/i.test(file.name)) {
          const buf = new Uint8Array(await file.arrayBuffer());
          let bin = '';
          for (let i = 0; i < buf.length; i += 1) bin += String.fromCharCode(buf[i]);
          const parsed = await apiRequest('/api/v3/payroll/attendance/parse-xlsx', {
            method: 'POST',
            body: JSON.stringify({ base64: btoa(bin) })
          });
          const lines = (parsed.rows || []).map((r) => `${r.employeeId},${r.workDate},${r.checkIn || ''},${r.checkOut || ''}`);
          if (csvBox) csvBox.value = lines.join('\n');
          notify(`تم استخراج ${lines.length} صفًا من ملف Excel (متخطى: ${(parsed.skipped || []).length}). راجعها ثم اضغط استيراد.`);
        } else {
          if (csvBox) csvBox.value = await file.text();
          notify('تم تحميل ملف CSV في صندوق المراجعة.');
        }
      } catch (e) {
        notify(`تعذر قراءة الملف: ${e.message}`);
      }
    });
    bodyEl.querySelector('#v5-att-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      const rows = parseAttendanceCsv(f.csvText.value);
      if (!rows.length) { notify('لا توجد صفوف صالحة بصيغة employeeId,YYYY-MM-DD,HH:MM,HH:MM'); return; }
      try {
        await submitOp('payroll.attendance.import', 'attendance', makeUuid(), {
          employeeId: f.employeeId.value.trim(),
          monthlySalaryPiasters: Math.round(Number(f.salaryEgp.value) * 100),
          rows
        });
        notify(`تم استيراد ${rows.length} صفًا مع فحص التكرار والتعارض.`);
        await loadOverview(); renderAttendanceTab();
      } catch (e) { notify(`خطأ: ${e.message}`); }
    });
    bodyEl.querySelector('#v5-salary-corr-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      try {
        await submitOp('payroll.salary-correction.record', 'payroll_adjustment', makeUuid(), {
          employeeId: f.employeeId.value.trim(),
          direction: f.direction.value,
          amountPiasters: Math.round(Number(f.amountEgp.value) * 100),
          adjustmentDate: f.adjustmentDate.value,
          reason: f.reason.value.trim()
        });
        notify('تم تسجيل تصحيح الراتب في سجل التسويات الموثق (D006).');
        await loadOverview(); renderAttendanceTab();
      } catch (e) { notify(`خطأ: ${e.message}`); }
    });
    bodyEl.querySelectorAll('[data-res-conf]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const [conflictId, resolution] = btn.dataset.resConf.split(':');
        try {
          await submitOp('payroll.attendance.conflict.resolve', 'attendance_conflict', conflictId, { conflictId, resolution });
          notify('تم حسم تعارض الحضور.');
          await loadOverview(); renderAttendanceTab();
        } catch (e) { notify(`خطأ: ${e.message}`); }
      });
    });
  }

  function renderDefectsTab() {
    const rows = cachedOverview.defectCases || [];
    bodyEl.innerHTML = `
      <form id="v5-defect-form" class="form-grid">
        <h3>فتح حالة عيب / فقد شحن (D017 / D028 / D097)</h3>
        <label><span>معرّف أمر الورشة (UUID)</span><input name="workshopOrderId" class="input" required></label>
        <label><span>النوع</span><select name="caseKind" class="input"><option value="post_delivery_complaint">شكوى بعد التسليم</option><option value="manufacturing_defect">عيب تصنيع</option><option value="carrier_loss">فقد شركة شحن</option></select></label>
        <label><span>المنتج المتأثر</span><input name="productLabel" class="input" required></label>
        <label><span>الكمية المتأثرة</span><input name="affectedQuantity" class="input" type="number" min="0.01" step="0.01" value="1" required></label>
        <label><span>السبب</span><input name="reason" class="input" required></label>
        <button type="submit" class="button button-primary">فتح حالة مراجعة</button>
      </form>
      <table class="data-table"><thead><tr><th>المنتج</th><th>الكمية</th><th>النوع</th><th>القرار</th>${isAdmin ? '<th>التكلفة على الشركة</th><th>اعتماد القرار</th>' : ''}</tr></thead>
      <tbody>${rows.length ? rows.map((r) => `<tr><td>${esc(r.product_label)}</td><td>${esc(r.affected_quantity)}</td><td>${esc(r.case_kind)}</td><td>${esc(r.decision ?? 'مفتوحة')}</td>${isAdmin ? `<td>${fmtEgp(r.company_cost_piasters)}</td><td>${r.status === 'open' ? `<div class="toolbar-row"><select class="input" data-def-kind="${esc(r.id)}"><option value="repair">إصلاح</option><option value="replacement">استبدال</option><option value="refund">رد مبلغ</option><option value="carrier_claim">مطالبة شحن</option></select><input class="input" type="number" min="0" step="0.01" value="0" data-def-cost="${esc(r.id)}" placeholder="تكلفة ج.م"><button type="button" class="button button-quiet" data-dec-def="${esc(r.id)}">اعتماد</button></div>` : 'محسومة'}</td>` : ''}</tr>`).join('') : `<tr><td colspan="${isAdmin ? 6 : 4}">لا توجد حالات عيوب مسجلة.</td></tr>`}</tbody></table>
    `;
    bodyEl.querySelector('#v5-defect-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      try {
        await submitOp('workshop.defect-case.create', 'workshop_defect_case', makeUuid(), {
          workshopOrderId: f.workshopOrderId.value.trim(),
          caseKind: f.caseKind.value,
          productLabel: f.productLabel.value.trim(),
          affectedQuantity: f.affectedQuantity.value,
          reason: f.reason.value.trim()
        });
        notify('تم فتح حالة العيب وربطها بالأمر الأصلي.');
        await loadOverview(); renderDefectsTab();
      } catch (e) { notify(`خطأ: ${e.message}`); }
    });
    bodyEl.querySelectorAll('[data-dec-def]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.decDef;
        const kindSel = bodyEl.querySelector(`[data-def-kind="${id}"]`);
        const costInp = bodyEl.querySelector(`[data-def-cost="${id}"]`);
        const decision = kindSel?.value || 'repair';
        const companyCostPiasters = Math.max(0, Math.round((Number(costInp?.value) || 0) * 100));
        try {
          await submitOp('workshop.defect-case.decide', 'workshop_defect_case', id, {
            caseId: id, decision, companyCostPiasters
          });
          notify(`تم اعتماد قرار (${decision}) بتكلفة ${fmtEgp(companyCostPiasters)}.`);
          await loadOverview(); renderDefectsTab();
        } catch (e) { notify(`خطأ: ${e.message}`); }
      });
    });
  }

  function renderMergeTab() {
    bodyEl.innerHTML = `
      <form id="v5-merge-form" class="form-grid">
        <h3>دمج عميلين مكررين مع حفظ كل المستندات (D063 / D064)</h3>
        <label><span>العميل الأساسي (الباقي — UUID)</span><input name="targetClientId" class="input" required></label>
        <label><span>العميل المكرر (المدمج — UUID)</span><input name="sourceClientId" class="input" required></label>
        <label><span>سبب الدمج</span><input name="reason" class="input" required minlength="3"></label>
        <div class="toolbar-row">
          <button type="submit" class="button button-primary">تنفيذ الدمج الموثق</button>
          <button type="button" class="button button-quiet" id="v5-scan-dups">فحص الأرقام المكررة</button>
        </div>
      </form>
      <div id="v5-dups-box" class="muted"></div>
      <form id="v5-phone-hist-form" class="form-grid v5-subsection">
        <h3>سجل أرقام العميل وتاريخ الدمج (D063 / D064)</h3>
        <label><span>معرّف العميل (UUID)</span><input name="clientId" class="input" required></label>
        <button type="submit" class="button button-quiet">عرض السجل الكامل</button>
      </form>
      <div id="v5-phone-hist-box"></div>
    `;
    bodyEl.querySelector('#v5-merge-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      try {
        await apiRequest(`/api/v3/clients/${encodeURIComponent(f.targetClientId.value.trim())}/merge`, {
          method: 'POST',
          body: JSON.stringify({ sourceClientId: f.sourceClientId.value.trim(), reason: f.reason.value.trim() })
        });
        notify('تم دمج العميلين مع الحفاظ على كامل السجل والمستندات.');
      } catch (e) { notify(`تعذر الدمج: ${e.message}`); }
    });
    bodyEl.querySelector('#v5-scan-dups').addEventListener('click', async () => {
      const box = bodyEl.querySelector('#v5-dups-box');
      try {
        const res = await apiRequest('/api/v3/clients/duplicates-review');
        const dups = res?.duplicates || [];
        box.innerHTML = dups.length
          ? dups.map((g) => `<div class="card"><strong>${esc(g.normalizedPhone)}</strong> (${g.count} عملاء): ${g.clients.map((c) => esc(`${c.client_code} — ${c.name}`)).join(' | ')}</div>`).join('')
          : 'لا توجد أرقام هواتف مكررة.';
      } catch (e) { notify(`خطأ فحص المكرر: ${e.message}`); }
    });
    bodyEl.querySelector('#v5-phone-hist-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const box = bodyEl.querySelector('#v5-phone-hist-box');
      const cid = ev.currentTarget.clientId.value.trim();
      try {
        const res = await apiRequest(`/api/v3/clients/${encodeURIComponent(cid)}/phone-history`);
        const phones = res?.phones || [];
        const merges = res?.mergeHistory || [];
        box.innerHTML = `
          <h4>الهواتف المسجلة (${phones.length})</h4>
          <table class="data-table"><thead><tr><th>الرقم</th><th>الموحّد</th><th>الوسم</th><th>التاريخ</th></tr></thead>
          <tbody>${phones.length ? phones.map((p) => `<tr><td>${esc(p.raw_phone)}</td><td>${esc(p.normalized_phone)}</td><td>${esc(p.label ?? (p.is_primary ? 'أساسي' : 'إضافي'))}</td><td>${esc(p.created_at)}</td></tr>`).join('') : '<tr><td colspan="4">لا توجد أرقام إضافية محفوظة.</td></tr>'}</tbody></table>
          <h4>سجل الدمج (${merges.length})</h4>
          <table class="data-table"><thead><tr><th>التاريخ</th><th>العميل المدمج</th><th>السبب</th></tr></thead>
          <tbody>${merges.length ? merges.map((m) => `<tr><td>${esc(m.occurred_at)}</td><td>${esc(m.before_data?.sourceCode ?? m.before_data?.sourceClientId ?? '—')}</td><td>${esc(m.after_data?.reason ?? '—')}</td></tr>`).join('') : '<tr><td colspan="3">لا توجد عمليات دمج سابقة لهذا العميل.</td></tr>'}</tbody></table>
        `;
      } catch (e) { notify(`خطأ قراءة السجل: ${e.message}`); }
    });
  }

  function renderPrefsTab() {
    const saved = cachedOverview.tablePreferences || [];
    bodyEl.innerHTML = `
      <form id="v5-prefs-form" class="form-grid">
        <h3>تخصيص أعمدة الجداول وحفظها لكل مستخدم (D122)</h3>
        <label><span>الجدول</span><select name="tableKey" class="input"><option value="workshop_orders">أوامر الورشة</option>${isAdmin ? '<option value="invoices">الفواتير</option><option value="quotations">عروض الأسعار</option>' : ''}</select></label>
        <label><span>الأعمدة الظاهرة (مفصولة بفاصلة)</span><input name="columns" class="input" value="displayNumber,description,quantity,employee,status,actions"></label>
        <p class="muted">مفاتيح الفواتير: displayNumber,client,source,status,total,paid,remaining,dueDate,actions · العروض: displayNumber,client,description,quantity,total,validUntil,status,workOrder,document,invoice,actions</p>
        <button type="submit" class="button button-primary">حفظ تفضيلات الأعمدة</button>
      </form>
      <h4>التفضيلات المحفوظة لحسابك (${saved.length})</h4>
      <table class="data-table"><thead><tr><th>الجدول</th><th>الأعمدة</th><th>آخر تحديث</th></tr></thead>
      <tbody>${saved.length ? saved.map((p) => `<tr><td>${esc(p.table_key)}</td><td>${esc(Array.isArray(p.columns_json) ? p.columns_json.join(', ') : JSON.stringify(p.columns_json))}</td><td>${esc(p.updated_at)}</td></tr>`).join('') : '<tr><td colspan="3">لا توجد تفضيلات محفوظة بعد.</td></tr>'}</tbody></table>
    `;
    bodyEl.querySelector('#v5-prefs-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      const columns = f.columns.value.split(',').map((c) => c.trim()).filter(Boolean);
      try {
        await submitOp('ui.table-pref.save', 'ui_preference', makeUuid(), { tableKey: f.tableKey.value, columns });
        notify('تم حفظ تفضيلات الأعمدة لحسابك.');
        await loadOverview(); renderPrefsTab();
      } catch (e) { notify(`خطأ: ${e.message}`); }
    });
  }

  function showTab(tab) {
    activeTab = tab;
    container.querySelectorAll('[data-v5-tab]').forEach((b) => b.classList.toggle('is-active', b.dataset.v5Tab === tab));
    if (tab === 'pricing' && isAdmin) return renderPricingTab();
    if (tab === 'reval' && isAdmin) return renderRevalTab();
    if (tab === 'shortages' && canOps) return renderShortagesTab();
    if (tab === 'refunds' && isAdmin) return renderRefundsTab();
    if (tab === 'attendance' && isAdmin) return renderAttendanceTab();
    if (tab === 'defects' && canOps) return renderDefectsTab();
    if (tab === 'merge' && isAdmin) return renderMergeTab();
    return renderPrefsTab();
  }

  container.querySelectorAll('[data-v5-tab]').forEach((btn) => {
    btn.addEventListener('click', () => showTab(btn.dataset.v5Tab));
  });
  container.querySelector('#v5-refresh-btn').addEventListener('click', async () => {
    await loadOverview();
    showTab(activeTab);
  });

  loadOverview().then(() => showTab(activeTab));
}

export function applyTableColumnPreferences(tableEl, visibleColumns) {
  if (!tableEl || !Array.isArray(visibleColumns) || !visibleColumns.length) return;
  const allowed = new Set(visibleColumns.map((c) => String(c).trim()).filter(Boolean));
  tableEl.querySelectorAll('[data-col-key]').forEach((cell) => {
    cell.classList.toggle('is-col-hidden', !allowed.has(cell.dataset.colKey));
  });
}

export function attachGlobalSearchResults(form, input, { apiRequest, onSelectResult }) {
  if (!form || !input) return;
  let dropdown = form.querySelector('.global-search-dropdown');
  if (!dropdown) {
    dropdown = document.createElement('div');
    dropdown.className = 'global-search-dropdown';
    dropdown.hidden = true;
    form.appendChild(dropdown);
  }
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const q = input.value.trim();
    if (!q) { dropdown.hidden = true; return; }
    try {
      const data = await apiRequest(`/api/v3/search?q=${encodeURIComponent(q)}`);
      const items = data?.results || [];
      dropdown.hidden = false;
      dropdown.innerHTML = items.length
        ? items.map((r) => `<button type="button" class="search-hit" data-entity="${esc(r.entityType)}" data-id="${esc(r.id)}"><strong>${esc(r.label)}</strong> <span class="muted">${esc(r.entityType)}</span></button>`).join('')
        : '<div class="muted">لا توجد نتائج مصرح بها.</div>';
      dropdown.querySelectorAll('.search-hit').forEach((btn) => {
        btn.addEventListener('click', () => {
          dropdown.hidden = true;
          if (typeof onSelectResult === 'function') onSelectResult(btn.dataset.entity, btn.dataset.id);
        });
      });
    } catch {
      dropdown.hidden = true;
    }
  });
}
