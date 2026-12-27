/**
 * MADAR V3 — Integrated Business Workflows UI Module
 * Strictly Arabic business terminology (zero internal requirement codes, zero raw UUID inputs, zero inline styles).
 * All catalogs (materials, clients, employees, workshop orders) come from authorized server/preview data.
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
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const rnd = () => Math.floor(Math.random() * 16).toString(16);
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function egpToPiasters(egpValue) {
  const n = Number(egpValue);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100);
}

export function parseAttendanceCsv(csvText) {
  const lines = String(csvText ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rows = [];
  for (let i = 0; i < lines.length; i += 1) {
    const parts = lines[i].split(/[,\t;]/).map((p) => p.trim());
    if (i === 0 && /employee|موظف|id/i.test(parts[0] || '')) continue;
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
  const typeLabel = {
    workshop_order: 'أمر ورشة',
    client: 'عميل',
    invoice: 'فاتورة',
    quotation: 'عرض سعر',
    machine: 'ماكينة'
  };
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const q = input.value.trim();
    if (!q) { dropdown.hidden = true; return; }
    try {
      const data = await apiRequest(`/api/v3/search?q=${encodeURIComponent(q)}`);
      const items = data?.results || [];
      dropdown.hidden = false;
      dropdown.innerHTML = items.length
        ? items.map((r) => `<button type="button" class="search-hit" data-entity="${esc(r.entityType)}" data-id="${esc(r.id)}"><strong>${esc(r.label)}</strong> <span class="muted">${esc(typeLabel[r.entityType] || '')}</span></button>`).join('')
        : '<div class="muted">لا توجد نتائج مطابقة لصلاحيات حسابك.</div>';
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

export function renderV5WorkflowsPanel(container, { apiRequest, submitOp, profile, onNotify, initialTab = null, quotationId = null }) {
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
    <section class="panel" id="v5-workflows-root" dir="rtl" aria-label="إدارة التسعير والعمليات المتكاملة">
      <div class="panel-header">
        <div>
          <h2>إدارة التسعير والعمليات المتكاملة</h2>
          <p class="muted">إعداد عروض الأسعار · أوامر التغيير وفروق الإنتاج · إعادة تقييم المخزون والعجز · مستحقات الرد · الحضور وتصحيحات الرواتب · دمج العملاء · تخصيص الجداول</p>
        </div>
        <button type="button" class="button button-quiet" id="v5-refresh-btn">تحديث البيانات</button>
      </div>
      <div class="v5-tabs" role="tablist">
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="pricing">منشئ عروض الأسعار</button>' : ''}
        ${canOps ? '<button type="button" class="button button-quiet" data-v5-tab="changes">أوامر التغيير والفروق</button>' : ''}
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="reval">إعادة تقييم المخزون</button>' : ''}
        ${canOps ? '<button type="button" class="button button-quiet" data-v5-tab="shortages">عجز الخامات</button>' : ''}
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="refunds">مستحقات رد الأموال</button>' : ''}
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="attendance">الحضور وتصحيحات الرواتب</button>' : ''}
        ${canOps ? '<button type="button" class="button button-quiet" data-v5-tab="defects">حالات العيوب وفقد الشحن</button>' : ''}
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="merge">دمج العملاء وسجل الأرقام</button>' : ''}
        <button type="button" class="button button-quiet" data-v5-tab="prefs">تخصيص أعمدة الجداول</button>
      </div>
      <div id="v5-tab-body" class="v5-tab-body"></div>
    </section>
  `;

  const bodyEl = container.querySelector('#v5-tab-body');
  let cachedOverview = {
    revaluations: [], shortages: [], refundObligations: [],
    attendanceRecords: [], attendanceConflicts: [], salaryCorrections: [],
    defectCases: [], changeOrders: [], reassignments: [], variances: [],
    tablePreferences: [], quotationAutosaves: [],
    catalogs: { materials: [], clients: [], employees: [], workshopOrders: [] }
  };
  let activeTab = initialTab || (isAdmin ? 'pricing' : 'changes');
  let autosaveTimer = null;

  const getCatalogs = () => cachedOverview.catalogs || { materials: [], clients: [], employees: [], workshopOrders: [] };

  const materialOptions = (selectedId = '') => {
    const mats = getCatalogs().materials || [];
    if (!mats.length) return '<option value="">لا توجد خامات نشطة في الكتالوج</option>';
    return mats.map((m) => {
      const dims = m.width && m.length ? ` (${Number(m.width)}×${Number(m.length)} مم)` : '';
      return `<option value="${esc(m.id)}" ${m.id === selectedId ? 'selected' : ''}>${esc(m.code)} — ${esc(m.name)}${esc(dims)}</option>`;
    }).join('');
  };

  const clientOptions = (selectedId = '', includeWalkIn = false) => {
    const list = getCatalogs().clients || [];
    const base = includeWalkIn ? '<option value="">عميل نقدي / جديد</option>' : '<option value="">اختر العميل…</option>';
    return base + list.map((c) => `<option value="${esc(c.id)}" ${c.id === selectedId ? 'selected' : ''}>${esc(c.client_code || c.code || '')} — ${esc(c.name)} ${c.phone ? `(${esc(c.phone)})` : ''}</option>`).join('');
  };

  const employeeOptions = (selectedId = '', optionalLabel = '') => {
    const list = getCatalogs().employees || [];
    const base = optionalLabel ? `<option value="">${esc(optionalLabel)}</option>` : '<option value="">اختر الموظف…</option>';
    return base + list.map((e) => `<option value="${esc(e.id)}" ${e.id === selectedId ? 'selected' : ''}>${esc(e.employee_code || e.code || '')} — ${esc(e.full_name || e.name || '')}</option>`).join('');
  };

  const orderOptions = (selectedId = '', optionalLabel = '') => {
    const list = getCatalogs().workshopOrders || [];
    const base = optionalLabel ? `<option value="">${esc(optionalLabel)}</option>` : '<option value="">اختر أمر الورشة…</option>';
    return base + list.map((o) => `<option value="${esc(o.id)}" ${o.id === selectedId ? 'selected' : ''}>${esc(o.display_number)} (${esc(o.status)})</option>`).join('');
  };

  const lookupLabel = (list, id, fmt) => {
    const found = (list || []).find((x) => x.id === id);
    return found ? fmt(found) : (id || '—');
  };

  const findMaterial = (id) => (getCatalogs().materials || []).find((m) => m.id === id) || null;

  function buildMaterialEntryFromCatalog(material = null) {
    const m = material || (getCatalogs().materials || [])[0] || null;
    if (!m) {
      return {
        materialId: '', sheetWidthMm: 0, sheetLengthMm: 0, partWidthMm: 0, partLengthMm: 0,
        partsPerProduct: 1, thicknessMm: 0, referenceUnitPricePiasters: 0, actualUnitCostPiasters: 0
      };
    }
    const refPiasters = Number(m.reference_unit_price_piasters ?? m.referenceUnitPricePiasters ?? 0);
    const actPiasters = Number(m.actual_unit_cost_piasters ?? m.actualUnitCostPiasters ?? refPiasters);
    const w = Number(m.width ?? m.sheetWidthMm ?? 0);
    const l = Number(m.length ?? m.sheetLengthMm ?? 0);
    return {
      materialId: m.id,
      sheetWidthMm: w,
      sheetLengthMm: l,
      thicknessMm: Number(m.thickness ?? 0),
      partWidthMm: w > 0 ? Math.min(400, w) : 0,
      partLengthMm: l > 0 ? Math.min(400, l) : 0,
      partsPerProduct: 1,
      referenceUnitPricePiasters: refPiasters,
      actualUnitCostPiasters: actPiasters > 0 ? actPiasters : refPiasters
    };
  }

  async function loadOverview() {
    try {
      const data = await apiRequest('/api/v3/v5/overview');
      if (data && typeof data === 'object') {
        cachedOverview = {
          ...cachedOverview,
          ...data,
          catalogs: data.catalogs || cachedOverview.catalogs
        };
      }
    } catch {
      // Keep safe empty state
    }
  }

  function renderPricingTab() {
    const draftKey = quotationId ? `quote:${quotationId}` : 'new-quote';
    const existingDraft = (cachedOverview.quotationAutosaves || []).find((d) => d.draft_key === draftKey) || null;
    let draftVersion = existingDraft ? Number(existingDraft.version ?? 1) : null;
    let pendingRetryOpId = null;

    let selectedClientId = '';
    let products = [{
      id: 'p-1',
      description: '',
      quantity: 1,
      materials: [buildMaterialEntryFromCatalog()],
      consumablesRatePercent: '5',
      packagingEgp: '0',
      discountMode: 'pct',
      discountValue: '0'
    }];

    const hasCatalog = (getCatalogs().materials || []).length > 0;

    bodyEl.innerHTML = `
      <form id="v5-unified-quote-form" class="form-grid">
        <div class="toolbar-row v5-quote-header">
          <h3>منشئ عروض الأسعار المتعددة</h3>
          <span id="v5-autosave-status" class="autosave-pill" role="status" aria-live="polite">${existingDraft ? `توجد مسودة محفوظة (إصدار ${draftVersion})` : 'الحفظ التلقائي مفعّل'}</span>
        </div>

        ${existingDraft ? `
          <div class="status-banner" id="v5-draft-banner">
            <span>توجد مسودة سابقة محفوظة لحسابك بتاريخ ${esc(existingDraft.updated_at)}.</span>
            <button type="button" class="button button-quiet" id="v5-restore-draft">استعادة المسودة</button>
          </div>
        ` : ''}

        ${!hasCatalog ? '<div class="status-banner">لا توجد خامات مسجلة في الكتالوج حاليًا؛ أضف خامة من شاشة المخزون لبدء التسعير الدقيق.</div>' : ''}

        <div class="card v5-client-card">
          <div class="toolbar-row">
            <label><span>العميل</span><select name="clientId" id="v5-quote-client" class="input">${clientOptions('', true)}</select></label>
            <button type="button" class="button button-quiet" id="v5-toggle-quick-client">+ عميل سريع</button>
          </div>
          <div id="v5-quick-client-box" hidden class="toolbar-row">
            <input class="input" id="v5-qc-name" placeholder="اسم العميل">
            <input class="input" id="v5-qc-phone" placeholder="رقم الموبايل المصري">
            <button type="button" class="button button-primary" id="v5-qc-save">حفظ العميل</button>
          </div>
        </div>

        <div id="v5-products-list"></div>

        <div class="toolbar-row">
          <button type="button" class="button button-quiet" id="v5-add-product">+ إضافة منتج جديد</button>
          <button type="button" class="button button-quiet" id="v5-autosave-draft">حفظ يدوي للمسودة</button>
          <button type="button" class="button button-quiet" id="v5-print-quote">طباعة العرض</button>
        </div>

        <label><span>نوع خصم العرض الكلي</span><select name="quoteDiscountMode" class="input"><option value="fixed">مبلغ (ج.م)</option><option value="pct">نسبة (%)</option></select></label>
        <label><span>قيمة خصم العرض الكلي</span><input name="quoteDiscountValue" class="input" type="number" min="0" step="0.01" value="0"></label>
        <label><span>تحصيل الشحن من العميل (ج.م — مستقل عن الخصم والهدف)</span><input name="shippingCollectedEgp" class="input" type="number" min="0" step="0.01" value="0"></label>
        <label><span>التكلفة الفعلية للشحن / شركة الشحن (ج.م)</span><input name="shippingActualCostEgp" class="input" type="number" min="0" step="0.01" value="0"></label>
        <label><span>نسبة الضريبة الاختيارية (%)</span><input name="taxRatePercent" class="input" type="number" min="0" max="100" step="0.01" value="0"></label>
        <label><span>سبب اعتماد هامش أقل من 25% (عند اللزوم)</span><input name="lowMarginReason" class="input" type="text" placeholder="مطلوب فقط إذا انخفض الهامش عن 25%"></label>

        <div class="toolbar-row">
          <button type="button" class="button" id="v5-calc-unified">احسب الإجمالي والربحية</button>
          <button type="submit" class="button button-primary" id="v5-save-unified">حفظ عرض السعر</button>
        </div>
        <div id="v5-unified-result" class="muted">أدخل البيانات ثم اضغط احسب الإجمالي والربحية.</div>
      </form>
    `;

    const formEl = bodyEl.querySelector('#v5-unified-quote-form');
    const prodWrap = bodyEl.querySelector('#v5-products-list');
    const resBox = bodyEl.querySelector('#v5-unified-result');
    const statusPill = bodyEl.querySelector('#v5-autosave-status');

    let lastCalc = null;
    let lastCalcSignature = null;

    function buildPayload() {
      const qMode = formEl.quoteDiscountMode.value;
      const qVal = Number(formEl.quoteDiscountValue.value) || 0;
      const shipCollected = egpToPiasters(formEl.shippingCollectedEgp.value);
      const shipActual = egpToPiasters(formEl.shippingActualCostEgp.value);
      return {
        clientId: formEl.clientId.value || null,
        products: products.map((p) => {
          const discVal = Number(p.discountValue) || 0;
          return {
            id: p.id,
            description: p.description || 'منتج تصنيع',
            quantity: Math.max(1, Number(p.quantity) || 1),
            consumablesRatePercent: String(p.consumablesRatePercent ?? '5'),
            packagingPiasters: egpToPiasters(p.packagingEgp),
            materials: p.materials.map((m) => ({
              materialId: m.materialId,
              sheetWidthMm: Number(m.sheetWidthMm) || 0,
              sheetLengthMm: Number(m.sheetLengthMm) || 0,
              partWidthMm: Number(m.partWidthMm) || 0,
              partLengthMm: Number(m.partLengthMm) || 0,
              partsPerProduct: Math.max(1, Number(m.partsPerProduct) || 1),
              referenceUnitPricePiasters: Number(m.referenceUnitPricePiasters) || 0,
              actualUnitCostPiasters: Number(m.actualUnitCostPiasters) || 0
            })),
            ...(discVal > 0 ? {
              discount: p.discountMode === 'fixed'
                ? { fixedPiasters: egpToPiasters(discVal) }
                : { ratePercent: String(discVal) }
            } : {})
          };
        }),
        ...(qVal > 0 ? {
          quoteDiscount: qMode === 'pct'
            ? { ratePercent: String(qVal) }
            : { fixedPiasters: egpToPiasters(qVal) }
        } : {}),
        shippingCollectedPiasters: shipCollected,
        shippingActualCostPiasters: shipActual,
        taxRatePercent: String(formEl.taxRatePercent.value || '0')
      };
    }

    function invalidateCalc() {
      if (lastCalc !== null || lastCalcSignature !== null) {
        lastCalc = null;
        lastCalcSignature = null;
        resBox.innerHTML = '<span class="muted">تم تعديل البيانات — سيتم إعادة الحساب تلقائيًا قبل الحفظ.</span>';
      }
    }

    function setPill(stateText, cls = '') {
      statusPill.textContent = stateText;
      statusPill.className = `autosave-pill${cls ? ' ' + cls : ''}`;
    }

    async function performAutosave() {
      const snapshot = {
        ...buildPayload(),
        quoteDiscountMode: formEl.quoteDiscountMode.value,
        quoteDiscountValue: formEl.quoteDiscountValue.value,
        shippingCollectedEgp: formEl.shippingCollectedEgp.value,
        shippingActualCostEgp: formEl.shippingActualCostEgp.value,
        lowMarginReason: formEl.lowMarginReason.value,
        rawProducts: products
      };
      setPill('جاري الحفظ التلقائي…', 'is-saving');
      const opId = pendingRetryOpId || makeUuid();
      try {
        const res = await submitOp('quotation.draft.autosave', 'quotation', makeUuid(), {
          draftKey,
          payload: snapshot,
          expectedVersion: draftVersion,
          operationId: opId
        });
        pendingRetryOpId = null;
        if (res && res.version !== undefined) draftVersion = Number(res.version);
        else if (draftVersion === null) draftVersion = 1;
        else draftVersion += 1;
        const t = new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
        setPill(`تم الحفظ تلقائيًا (${t})`, 'is-saved');
      } catch (e) {
        if (String(e?.message || '').includes('جلسة أخرى') || e?.code === 'AUTOSAVE_CONFLICT') {
          pendingRetryOpId = null;
          setPill('تعارض مع جلسة أخرى — اضغط تحديث البيانات', 'is-error');
        } else {
          pendingRetryOpId = opId;
          setPill('تعذر الحفظ — سيتم إعادة المحاولة', 'is-error');
        }
      }
    }

    function scheduleAutosave() {
      invalidateCalc();
      setPill('تعديلات غير محفوظة…', 'is-saving');
      if (autosaveTimer) clearTimeout(autosaveTimer);
      autosaveTimer = setTimeout(() => { void performAutosave(); }, 500);
    }

    function drawProducts() {
      prodWrap.innerHTML = products.map((p, pi) => `
        <div class="card v5-product-card" data-pi="${pi}">
          <div class="toolbar-row">
            <strong>منتج #${pi + 1}</strong>
            ${products.length > 1 ? `<button type="button" class="button button-quiet" data-rm-prod="${pi}">حذف المنتج</button>` : ''}
          </div>
          <div class="form-grid">
            <label><span>وصف المنتج</span><input class="input" data-pfield="description" data-pi="${pi}" value="${esc(p.description)}" placeholder="مثال: لافتة أكريليك مضيئة"></label>
            <label><span>الكمية</span><input class="input" type="number" min="1" data-pfield="quantity" data-pi="${pi}" value="${p.quantity}"></label>
            <label><span>نسبة المستهلكات (%)</span><input class="input" type="number" min="0" max="100" step="0.5" data-pfield="consumablesRatePercent" data-pi="${pi}" value="${esc(p.consumablesRatePercent ?? '5')}"></label>
            <label><span>التغليف (ج.م)</span><input class="input" type="number" min="0" step="0.01" data-pfield="packagingEgp" data-pi="${pi}" value="${esc(p.packagingEgp ?? '0')}"></label>
            <label><span>نوع خصم المنتج</span><select class="input" data-pfield="discountMode" data-pi="${pi}"><option value="pct" ${p.discountMode !== 'fixed' ? 'selected' : ''}>نسبة (%)</option><option value="fixed" ${p.discountMode === 'fixed' ? 'selected' : ''}>مبلغ (ج.م)</option></select></label>
            <label><span>قيمة خصم المنتج</span><input class="input" type="number" min="0" step="0.01" data-pfield="discountValue" data-pi="${pi}" value="${esc(p.discountValue ?? '0')}"></label>
          </div>
          <div data-mats-wrap="${pi}">
            ${p.materials.map((m, mi) => `
              <div class="v5-mat-row">
                <span>خامة ${mi + 1}:</span>
                <select class="input" data-mfield="materialId" data-pi="${pi}" data-mi="${mi}" aria-label="اختيار الخامة من الكتالوج">${materialOptions(m.materialId)}</select>
                <input class="input" type="number" data-mfield="sheetWidthMm" data-pi="${pi}" data-mi="${mi}" value="${m.sheetWidthMm}" placeholder="عرض اللوح مم">
                <input class="input" type="number" data-mfield="sheetLengthMm" data-pi="${pi}" data-mi="${mi}" value="${m.sheetLengthMm}" placeholder="طول اللوح مم">
                <input class="input" type="number" data-mfield="partWidthMm" data-pi="${pi}" data-mi="${mi}" value="${m.partWidthMm}" placeholder="عرض القطعة مم">
                <input class="input" type="number" data-mfield="partLengthMm" data-pi="${pi}" data-mi="${mi}" value="${m.partLengthMm}" placeholder="طول القطعة مم">
                <input class="input" type="number" data-mfield="referenceUnitPricePiasters" data-pi="${pi}" data-mi="${mi}" value="${m.referenceUnitPricePiasters}" placeholder="سعر مرجعي (قرش)">
                <input class="input" type="number" data-mfield="actualUnitCostPiasters" data-pi="${pi}" data-mi="${mi}" value="${m.actualUnitCostPiasters}" placeholder="تكلفة فعلية (قرش)">
                ${p.materials.length > 1 ? `<button type="button" class="button button-quiet" data-rm-mat="${pi}:${mi}" aria-label="حذف الخامة">✕</button>` : ''}
              </div>
            `).join('')}
          </div>
          <button type="button" class="button button-quiet" data-add-mat="${pi}">+ إضافة خامة أخرى للمنتج</button>
        </div>
      `).join('');

      prodWrap.querySelectorAll('[data-pfield]').forEach((el) => {
        const evt = el.tagName === 'SELECT' ? 'change' : 'input';
        el.addEventListener(evt, () => {
          const i = Number(el.dataset.pi);
          const f = el.dataset.pfield;
          products[i][f] = f === 'quantity' ? Math.max(1, Number(el.value) || 1) : el.value;
          scheduleAutosave();
        });
      });

      prodWrap.querySelectorAll('[data-mfield]').forEach((el) => {
        const evt = el.tagName === 'SELECT' ? 'change' : 'input';
        el.addEventListener(evt, () => {
          const pi = Number(el.dataset.pi);
          const mi = Number(el.dataset.mi);
          const f = el.dataset.mfield;
          if (f === 'materialId') {
            const cat = findMaterial(el.value);
            products[pi].materials[mi] = buildMaterialEntryFromCatalog(cat);
            drawProducts();
          } else {
            products[pi].materials[mi][f] = Math.max(0, Number(el.value) || 0);
          }
          scheduleAutosave();
        });
      });

      prodWrap.querySelectorAll('[data-add-mat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const pi = Number(btn.dataset.addMat);
          const mats = getCatalogs().materials || [];
          const nextMat = mats[products[pi].materials.length % Math.max(1, mats.length)] || null;
          products[pi].materials.push(buildMaterialEntryFromCatalog(nextMat));
          drawProducts();
          scheduleAutosave();
        });
      });

      prodWrap.querySelectorAll('[data-rm-mat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const [pi, mi] = btn.dataset.rmMat.split(':').map(Number);
          products[pi].materials.splice(mi, 1);
          drawProducts();
          scheduleAutosave();
        });
      });

      prodWrap.querySelectorAll('[data-rm-prod]').forEach((btn) => {
        btn.addEventListener('click', () => {
          products.splice(Number(btn.dataset.rmProd), 1);
          drawProducts();
          scheduleAutosave();
        });
      });
    }
    drawProducts();

    // Wire top-level field changes to invalidate cached calculation + trigger debounced autosave
    ['clientId', 'quoteDiscountMode', 'quoteDiscountValue', 'shippingCollectedEgp', 'shippingActualCostEgp', 'taxRatePercent', 'lowMarginReason'].forEach((name) => {
      const el = formEl.elements[name];
      if (!el) return;
      el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
        if (name === 'clientId') selectedClientId = el.value;
        scheduleAutosave();
      });
    });

    // Quick customer creation
    bodyEl.querySelector('#v5-toggle-quick-client')?.addEventListener('click', () => {
      const box = bodyEl.querySelector('#v5-quick-client-box');
      if (box) box.hidden = !box.hidden;
    });
    bodyEl.querySelector('#v5-qc-save')?.addEventListener('click', async () => {
      const name = bodyEl.querySelector('#v5-qc-name')?.value.trim();
      const phone = bodyEl.querySelector('#v5-qc-phone')?.value.trim();
      if (!name || !phone) { notify('أدخل اسم العميل ورقم الموبايل أولًا.'); return; }
      try {
        const created = await apiRequest('/api/v3/clients/quick', {
          method: 'POST',
          body: JSON.stringify({ name, phone })
        });
        await loadOverview();
        const sel = bodyEl.querySelector('#v5-quote-client');
        if (sel) sel.innerHTML = clientOptions(created.id, true);
        selectedClientId = created.id;
        bodyEl.querySelector('#v5-quick-client-box').hidden = true;
        notify(`تم إضافة العميل "${name}" واختياره في العرض.`);
        scheduleAutosave();
      } catch (e) { notify(`تعذر إضافة العميل: ${e.message}`); }
    });

    bodyEl.querySelector('#v5-add-product').addEventListener('click', () => {
      products.push({
        id: `p-${products.length + 1}`,
        description: '',
        quantity: 1,
        materials: [buildMaterialEntryFromCatalog()],
        consumablesRatePercent: '5',
        packagingEgp: '0',
        discountMode: 'pct',
        discountValue: '0'
      });
      drawProducts();
      scheduleAutosave();
    });

    bodyEl.querySelector('#v5-print-quote')?.addEventListener('click', () => {
      if (typeof globalThis.print === 'function') globalThis.print();
    });

    function showCalcResult(calc) {
      const shipContrib = Number(calc.shippingContributionPiasters ?? (Number(calc.shippingCollectedPiasters) - Number(calc.shippingActualCostPiasters)));
      resBox.innerHTML = `
        <div class="v5-calc-summary">
          <div><strong>صافي قبل الضريبة:</strong> ${fmtEgp(calc.netSaleBeforeTaxPiasters)}</div>
          <div><strong>فرق التقريب التجاري:</strong> ${fmtEgp(calc.roundingAdjustmentPiasters)}</div>
          <div><strong>مبيعات الورشة (دون شحن/ضريبة):</strong> ${fmtEgp(calc.workshopSalesKpiPiasters)}</div>
          <div><strong>مساهمة الشحن (المحصل − الفعلي):</strong> ${fmtEgp(shipContrib)}</div>
          <div><strong>الضريبة الاختيارية:</strong> ${fmtEgp(calc.taxPiasters)}</div>
          <div><strong>الإجمالي النهائي:</strong> ${fmtEgp(calc.grandTotalWithTaxPiasters)}</div>
          <div><strong>التكلفة التقديرية:</strong> ${fmtEgp(calc.estimatedCostPiasters)}</div>
          <div><strong>الربح المتوقع / الهامش:</strong> ${fmtEgp(calc.estimatedProfitPiasters)} (${esc(calc.marginPercent)}%)</div>
        </div>
      `;
    }

    bodyEl.querySelector('#v5-calc-unified').addEventListener('click', async () => {
      try {
        const payload = buildPayload();
        const sig = JSON.stringify(payload);
        lastCalc = await apiRequest('/api/v3/pricing/calculate-unified', { method: 'POST', body: sig });
        lastCalcSignature = sig;
        showCalcResult(lastCalc);
      } catch (e) {
        lastCalc = null;
        lastCalcSignature = null;
        notify(`تعذر الحساب: ${e.message}`);
      }
    });

    bodyEl.querySelector('#v5-autosave-draft').addEventListener('click', async () => {
      if (autosaveTimer) { clearTimeout(autosaveTimer); autosaveTimer = null; }
      await performAutosave();
    });

    bodyEl.querySelector('#v5-restore-draft')?.addEventListener('click', () => {
      const p = existingDraft?.payload_json;
      if (!p || !Array.isArray(p.products) || !p.products.length) {
        notify('لا توجد بيانات مسودة صالحة للاستعادة.');
        return;
      }
      if (Array.isArray(p.rawProducts) && p.rawProducts.length) {
        products = p.rawProducts.map((it) => ({ ...it, materials: (it.materials || []).map((m) => ({ ...m })) }));
      } else {
        products = p.products.map((it, idx) => ({
          id: it.id || `p-${idx + 1}`,
          description: it.description || '',
          quantity: Number(it.quantity) || 1,
          consumablesRatePercent: String(it.consumablesRatePercent ?? '5'),
          packagingEgp: String((Number(it.packagingPiasters ?? 0) / 100) || 0),
          discountMode: it.discount?.fixedPiasters !== undefined ? 'fixed' : 'pct',
          discountValue: it.discount?.fixedPiasters !== undefined
            ? String(Number(it.discount.fixedPiasters) / 100)
            : String(it.discount?.ratePercent ?? '0'),
          materials: Array.isArray(it.materials) && it.materials.length ? it.materials.map((m) => ({ ...m })) : [buildMaterialEntryFromCatalog()]
        }));
      }
      if (p.clientId) {
        selectedClientId = p.clientId;
        formEl.clientId.value = p.clientId;
      }
      formEl.quoteDiscountMode.value = p.quoteDiscountMode || (p.quoteDiscount?.ratePercent ? 'pct' : 'fixed');
      formEl.quoteDiscountValue.value = String(p.quoteDiscountValue ?? (p.quoteDiscount?.fixedPiasters ? Number(p.quoteDiscount.fixedPiasters) / 100 : (p.quoteDiscount?.ratePercent ?? 0)));
      formEl.shippingCollectedEgp.value = String(p.shippingCollectedEgp ?? (Number(p.shippingCollectedPiasters ?? 0) / 100));
      formEl.shippingActualCostEgp.value = String(p.shippingActualCostEgp ?? (Number(p.shippingActualCostPiasters ?? 0) / 100));
      formEl.taxRatePercent.value = String(p.taxRatePercent ?? '0');
      formEl.lowMarginReason.value = String(p.lowMarginReason ?? '');
      invalidateCalc();
      drawProducts();
      bodyEl.querySelector('#v5-draft-banner')?.remove();
      setPill(`تمت استعادة المسودة (إصدار ${draftVersion ?? 1})`, 'is-saved');
      notify('تمت استعادة المسودة المحفوظة بنجاح.');
    });

    formEl.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const payload = buildPayload();
        const sig = JSON.stringify(payload);
        // Always recalculate authoritatively if inputs changed or no fresh calculation exists
        const calc = (lastCalc && lastCalcSignature === sig)
          ? lastCalc
          : await apiRequest('/api/v3/pricing/calculate-unified', { method: 'POST', body: sig });
        lastCalc = calc;
        lastCalcSignature = sig;
        showCalcResult(calc);

        const reason = formEl.lowMarginReason.value.trim();
        await submitOp('quotation.create', 'quotation', makeUuid(), {
          clientId: payload.clientId || selectedClientId || null,
          displayNumber: `QT-${String(Date.now()).slice(-6)}`,
          items: calc.products.map((p) => ({
            description: p.description,
            quantity: p.quantity,
            lineTotalPiasters: Number(p.finalNetSalePiasters)
          })),
          unifiedPricing: payload,
          expectedTotals: {
            netSaleBeforeTaxPiasters: calc.netSaleBeforeTaxPiasters,
            grandTotalWithTaxPiasters: calc.grandTotalWithTaxPiasters,
            shippingContributionPiasters: calc.shippingContributionPiasters,
            workshopSalesKpiPiasters: calc.workshopSalesKpiPiasters
          },
          ...(calc.belowMarginThreshold ? { lowMarginApproval: { approved: Boolean(reason), reason } } : {})
        });
        notify('تم حفظ عرض السعر بعد التحقق من الإجماليات والربحية.');
      } catch (e) {
        notify(`تعذر الحفظ: ${e.message}`);
      }
    });
  }

  function renderChangesTab() {
    const orders = getCatalogs().workshopOrders || [];
    const emps = getCatalogs().employees || [];
    const changeOrders = cachedOverview.changeOrders || [];
    const reassignments = cachedOverview.reassignments || [];
    const variances = cachedOverview.variances || [];
    const varLabel = {
      excess_quantity: 'كمية زائدة',
      shortage_quantity: 'عجز كمية',
      rework: 'إعادة تشغيل',
      manufacturing_loss: 'هالك تصنيع'
    };

    bodyEl.innerHTML = `
      <form id="v5-co-form" class="form-grid">
        <h3>طلب أمر تغيير مرتبط بأمر ورشة</h3>
        <label><span>أمر الورشة</span><select name="workshopOrderId" class="input" required>${orderOptions()}</select></label>
        <label><span>عنوان التغيير</span><input name="title" class="input" required placeholder="مثال: تعديل مقاس أو إضافة إضاءة"></label>
        <label><span>وصف التغيير</span><input name="description" class="input" minlength="3" required></label>
        <label><span>فرق الكمية (اختياري)</span><input name="quantityDelta" class="input" type="number" step="0.0001" value="0"></label>
        ${isAdmin ? '<label><span>فرق سعر البيع (ج.م)</span><input name="priceDeltaEgp" class="input" type="number" step="0.01" value="0"></label><label><span>فرق التكلفة (ج.م)</span><input name="costDeltaEgp" class="input" type="number" step="0.01" value="0"></label>' : ''}
        <button type="submit" class="button button-primary">تسجيل أمر التغيير</button>
      </form>
      <table class="data-table"><thead><tr><th>أمر الورشة</th><th>العنوان</th><th>فرق الكمية</th><th>الحالة</th><th>موافقة العميل</th>${isAdmin ? '<th>فرق السعر</th>' : ''}<th>القرار</th></tr></thead>
      <tbody>${changeOrders.length ? changeOrders.map((c) => {
        const coStatusLabel = { pending: 'قيد الاعتماد', approved: 'معتمد', rejected: 'مرفوض' };
        const custLabel = { pending: 'بانتظار موافقة العميل', approved: 'وافق العميل', rejected: 'رفض العميل' };
        const customerPending = c.status === 'pending' && (c.customer_approval_status || 'pending') === 'pending';
        const canAdminApprove = c.status === 'pending' && c.customer_approval_status === 'approved';
        const actions = c.status !== 'pending' ? 'محسوم' : [
          customerPending ? `<button type="button" class="button button-quiet" data-co-customer="${esc(c.id)}:approved">موافقة العميل</button> <button type="button" class="button button-quiet" data-co-customer="${esc(c.id)}:rejected">رفض العميل</button>` : '',
          isAdmin ? `${canAdminApprove ? `<button type="button" class="button button-quiet" data-co-dec="${esc(c.id)}:approved">اعتماد وتنفيذ</button> ` : ''}<button type="button" class="button button-quiet" data-co-dec="${esc(c.id)}:rejected">رفض</button>` : ''
        ].filter(Boolean).join(' ');
        const qtyDelta = Number(c.quantity_delta || 0);
        return `<tr><td>${esc(lookupLabel(orders, c.workshop_order_id, (o) => o.display_number))}</td><td>${esc(c.title)}</td><td>${qtyDelta ? esc(String(qtyDelta)) : '—'}</td><td>${esc(coStatusLabel[c.status] || c.status)}</td><td>${esc(custLabel[c.customer_approval_status] || '—')}</td>${isAdmin ? `<td>${fmtEgp(c.price_delta_piasters)}</td>` : ''}<td>${actions}</td></tr>`;
      }).join('') : `<tr><td colspan="${isAdmin ? 7 : 6}">لا توجد أوامر تغيير مسجلة.</td></tr>`}</tbody></table>

      <form id="v5-reassign-form" class="form-grid v5-subsection">
        <h3>سجل إعادة إسناد الفنيين</h3>
        <label><span>أمر الورشة</span><select name="workshopOrderId" class="input" required>${orderOptions()}</select></label>
        <label><span>الفني السابق (اختياري)</span><select name="fromEmployeeId" class="input">${employeeOptions('', 'غير معيّن')}</select></label>
        <label><span>الفني الجديد</span><select name="toEmployeeId" class="input" required>${employeeOptions()}</select></label>
        <label><span>سبب إعادة الإسناد</span><input name="reason" class="input" minlength="3" required></label>
        <button type="submit" class="button button-primary">توثيق إعادة الإسناد</button>
      </form>
      <table class="data-table"><thead><tr><th>الأمر</th><th>من</th><th>إلى</th><th>السبب</th><th>التاريخ</th></tr></thead>
      <tbody>${reassignments.length ? reassignments.map((r) => `<tr><td>${esc(lookupLabel(orders, r.workshop_order_id, (o) => o.display_number))}</td><td>${esc(r.from_employee_id ? lookupLabel(emps, r.from_employee_id, (e) => e.full_name) : '—')}</td><td>${esc(lookupLabel(emps, r.to_employee_id, (e) => e.full_name))}</td><td>${esc(r.reason)}</td><td>${esc(r.reassigned_at)}</td></tr>`).join('') : '<tr><td colspan="5">لا توجد سجلات إعادة إسناد بعد.</td></tr>'}</tbody></table>

      <form id="v5-var-form" class="form-grid v5-subsection">
        <h3>تسجيل فروق الإنتاج والهالك وإعادة التشغيل</h3>
        <label><span>أمر الورشة</span><select name="workshopOrderId" class="input" required>${orderOptions()}</select></label>
        <label><span>نوع الفرق</span><select name="varianceKind" class="input"><option value="excess_quantity">كمية زائدة</option><option value="shortage_quantity">عجز كمية</option><option value="rework">إعادة تشغيل</option><option value="manufacturing_loss">هالك تصنيع</option></select></label>
        <label><span>الكمية</span><input name="quantity" class="input" type="number" min="0.01" step="0.01" value="1" required></label>
        <label><span>الوصف</span><input name="description" class="input" minlength="2" required></label>
        ${isAdmin ? '<label><span>التكلفة على الشركة (ج.م)</span><input name="companyCostEgp" class="input" type="number" min="0" step="0.01" value="0"></label>' : ''}
        <button type="submit" class="button button-primary">تسجيل فرق الإنتاج</button>
      </form>
      <table class="data-table"><thead><tr><th>الأمر</th><th>النوع</th><th>الكمية</th><th>الوصف</th>${isAdmin ? '<th>التكلفة</th>' : ''}</tr></thead>
      <tbody>${variances.length ? variances.map((v) => `<tr><td>${esc(lookupLabel(orders, v.workshop_order_id, (o) => o.display_number))}</td><td>${esc(varLabel[v.variance_kind] || v.variance_kind)}</td><td>${esc(v.quantity)}</td><td>${esc(v.description)}</td>${isAdmin ? `<td>${fmtEgp(v.company_cost_piasters)}</td>` : ''}</tr>`).join('') : `<tr><td colspan="${isAdmin ? 5 : 4}">لا توجد فروق إنتاج مسجلة.</td></tr>`}</tbody></table>
    `;

    bodyEl.querySelector('#v5-co-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      try {
        await submitOp('workshop.change-order.create', 'workshop_change_order', makeUuid(), {
          workshopOrderId: f.workshopOrderId.value,
          title: f.title.value.trim(),
          description: f.description.value.trim(),
          quantityDelta: Number(f.quantityDelta?.value || 0),
          ...(isAdmin ? { priceDeltaPiasters: Math.round((Number(f.priceDeltaEgp?.value) || 0) * 100), costDeltaPiasters: Math.round((Number(f.costDeltaEgp?.value) || 0) * 100) } : {})
        });
        notify('تم تسجيل أمر التغيير بانتظار موافقة العميل ثم الاعتماد.');
        await loadOverview(); renderChangesTab();
      } catch (e) { notify(`تعذر التسجيل: ${e.message}`); }
    });
    bodyEl.querySelectorAll('[data-co-customer]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const [changeOrderId, decision] = btn.dataset.coCustomer.split(':');
        try {
          await submitOp('workshop.change-order.customer-decision', 'workshop_change_order', changeOrderId, { changeOrderId, decision });
          notify(decision === 'approved' ? 'تم تسجيل موافقة العميل.' : 'تم تسجيل رفض العميل وإلغاء التعديل.');
          await loadOverview(); renderChangesTab();
        } catch (e) { notify(`خطأ: ${e.message}`); }
      });
    });
    bodyEl.querySelectorAll('[data-co-dec]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const [changeOrderId, decision] = btn.dataset.coDec.split(':');
        try {
          await submitOp('workshop.change-order.decide', 'workshop_change_order', changeOrderId, { changeOrderId, decision });
          notify(decision === 'approved' ? 'تم اعتماد أمر التغيير وتحديث الكمية المطلوبة.' : 'تم رفض أمر التغيير.');
          await loadOverview(); renderChangesTab();
        } catch (e) { notify(`خطأ: ${e.message}`); }
      });
    });
    bodyEl.querySelector('#v5-reassign-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      try {
        await submitOp('workshop.worker.reassign', 'workshop_order', f.workshopOrderId.value, {
          workshopOrderId: f.workshopOrderId.value,
          fromEmployeeId: f.fromEmployeeId.value || null,
          toEmployeeId: f.toEmployeeId.value,
          reason: f.reason.value.trim()
        });
        notify('تم توثيق إعادة إسناد الفني في السجل.');
        await loadOverview(); renderChangesTab();
      } catch (e) { notify(`خطأ: ${e.message}`); }
    });
    bodyEl.querySelector('#v5-var-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      try {
        await submitOp('workshop.variance.record', 'workshop_variance', makeUuid(), {
          workshopOrderId: f.workshopOrderId.value,
          varianceKind: f.varianceKind.value,
          quantity: f.quantity.value,
          description: f.description.value.trim(),
          ...(isAdmin ? { companyCostPiasters: egpToPiasters(f.companyCostEgp?.value) } : {})
        });
        notify('تم تسجيل فرق الإنتاج بنجاح.');
        await loadOverview(); renderChangesTab();
      } catch (e) { notify(`خطأ: ${e.message}`); }
    });
  }

  function renderRevalTab() {
    const rows = cachedOverview.revaluations || [];
    const mats = getCatalogs().materials || [];
    bodyEl.innerHTML = `
      <form id="v5-reval-form" class="form-grid">
        <h3>إعادة تقييم البواقي بآخر سعر شراء</h3>
        <label><span>الخامة</span><select name="materialId" class="input" required>${materialOptions()}</select></label>
        <label><span>آخر سعر شراء للوح (ج.م)</span><input name="newPriceEgp" class="input" type="number" min="0.01" step="0.01" required></label>
        <label><span>التكلفة الأصلية للباقي (ج.م)</span><input name="origCostEgp" class="input" type="number" min="0" step="0.01" value="0"></label>
        <label><span>بسط النسبة (مثال 1 لنصف لوح)</span><input name="fracNum" class="input" type="number" min="1" value="1"></label>
        <label><span>مقام النسبة (مثال 2 لنصف لوح)</span><input name="fracDen" class="input" type="number" min="1" value="2"></label>
        <button type="submit" class="button button-primary">تسجيل إعادة التقييم وحفظ الفرق</button>
      </form>
      <table class="data-table"><thead><tr><th>الخامة</th><th>الأصلية</th><th>بعد التقييم</th><th>الفرق</th><th>التاريخ</th></tr></thead>
      <tbody>${rows.length ? rows.map((r) => `<tr><td>${esc(lookupLabel(mats, r.material_id, (m) => `${m.code} — ${m.name}`))}</td><td>${fmtEgp(r.original_cost_piasters)}</td><td>${fmtEgp(r.revalued_value_piasters)}</td><td>${fmtEgp(r.delta_piasters)}</td><td>${esc(r.revalued_at)}</td></tr>`).join('') : '<tr><td colspan="5">لا توجد سجلات إعادة تقييم بعد.</td></tr>'}</tbody></table>
    `;
    bodyEl.querySelector('#v5-reval-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      try {
        await submitOp('inventory.revaluation.record', 'material', f.materialId.value, {
          materialId: f.materialId.value,
          newLastPurchasePricePiasters: egpToPiasters(f.newPriceEgp.value),
          remainingOffcuts: [{
            offcutId: makeUuid(),
            originalCostPiasters: egpToPiasters(f.origCostEgp.value),
            currentValuePiasters: egpToPiasters(f.origCostEgp.value),
            fractionNumerator: Number(f.fracNum.value),
            fractionDenominator: Number(f.fracDen.value)
          }]
        });
        notify('تم تسجيل إعادة التقييم مع الحفاظ على التكلفة الأصلية.');
        await loadOverview(); renderRevalTab();
      } catch (e) { notify(`خطأ: ${e.message}`); }
    });
  }

  function renderShortagesTab() {
    const rows = cachedOverview.shortages || [];
    const mats = getCatalogs().materials || [];
    const costStatusLabel = { estimated_last_known: 'مقدّرة بآخر تكلفة معلومة', unknown: 'غير محددة بانتظار الشراء' };
    bodyEl.innerHTML = `
      <form id="v5-shortage-form" class="form-grid">
        <h3>تسجيل عجز خامة</h3>
        <label><span>أمر الورشة (اختياري)</span><select name="workshopOrderId" class="input">${orderOptions('', 'بدون أمر محدد')}</select></label>
        <label><span>الخامة</span><select name="materialId" class="input" required>${materialOptions()}</select></label>
        <label><span>كمية العجز</span><input name="shortageQuantity" class="input" type="number" min="0.01" step="0.01" required></label>
        ${isAdmin ? '<label><span>آخر تكلفة معلومة (اختياري — يُترك فارغًا إذا كانت مجهولة)</span><input name="latestKnownEgp" class="input" type="number" min="0" step="0.01"></label>' : ''}
        <button type="submit" class="button button-primary">تسجيل العجز</button>
      </form>
      <table class="data-table"><thead><tr><th>الخامة</th><th>الكمية</th><th>حالة التكلفة</th>${isAdmin ? '<th>التكلفة المقدرة</th>' : ''}<th>الحالة</th></tr></thead>
      <tbody>${rows.length ? rows.map((r) => `<tr><td>${esc(lookupLabel(mats, r.material_id, (m) => `${m.code} — ${m.name}`))}</td><td>${esc(r.shortage_quantity)}</td><td>${esc(costStatusLabel[r.cost_status] || r.cost_status)}</td>${isAdmin ? `<td>${r.estimated_cost_piasters ? fmtEgp(r.estimated_cost_piasters) : 'غير محددة'}</td>` : ''}<td>${esc(r.status === 'open' ? 'مفتوح' : 'تم الحل')}</td></tr>`).join('') : `<tr><td colspan="${isAdmin ? 5 : 4}">لا توجد سجلات عجز مفتوحة.</td></tr>`}</tbody></table>
    `;
    bodyEl.querySelector('#v5-shortage-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      const latestRaw = isAdmin && f.latestKnownEgp?.value !== '' ? egpToPiasters(f.latestKnownEgp.value) : null;
      try {
        await submitOp('workshop.shortage.record', 'material', f.materialId.value, {
          workshopOrderId: f.workshopOrderId.value || null,
          materialId: f.materialId.value,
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
      <h3>مستحقات رد الأموال المعلقة للعملاء</h3>
      <table class="data-table"><thead><tr><th>السبب</th><th>المستحق</th><th>المدفوع</th><th>الحالة</th><th>إجراء</th></tr></thead>
      <tbody>${rows.length ? rows.map((r) => `<tr><td>${esc(r.reason)}</td><td>${fmtEgp(r.amount_piasters)}</td><td>${fmtEgp(r.paid_piasters)}</td><td>${esc(r.status === 'pending' ? 'بانتظار الصرف' : (r.status === 'settled' ? 'تم الصرف' : 'ملغى'))}</td><td>${r.status === 'pending' ? `<button type="button" class="button button-quiet" data-settle-refund="${esc(r.id)}" data-rem="${BigInt(r.amount_piasters) - BigInt(r.paid_piasters)}">صرف من الخزنة</button>` : '—'}</td></tr>`).join('') : '<tr><td colspan="5">لا توجد مستحقات رد أموال معلقة.</td></tr>'}</tbody></table>
    `;
    bodyEl.querySelectorAll('[data-settle-refund]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await submitOp('finance.refund-obligation.settle', 'refund_obligation', btn.dataset.settleRefund, {
            obligationId: btn.dataset.settleRefund,
            amountPiasters: btn.dataset.rem
          });
          notify('تم صرف مستحق رد الأموال من الخزنة.');
          await loadOverview(); renderRefundsTab();
        } catch (e) { notify(`تعذر الصرف: ${e.message}`); }
      });
    });
  }

  function renderAttendanceTab() {
    const conflicts = cachedOverview.attendanceConflicts || [];
    const records = cachedOverview.attendanceRecords || [];
    const corrections = cachedOverview.salaryCorrections || [];
    const emps = getCatalogs().employees || [];
    const dayStatusLabel = {
      present: 'حضور',
      present_with_review: 'حضور يحتاج مراجعة',
      needs_review: 'بانتظار المراجعة',
      absent_proposed: 'غياب مقترح',
      paid_leave: 'إجازة مدفوعة',
      unpaid_leave: 'إجازة بدون راتب',
      rest_or_holiday: 'عطلة رسمية'
    };
    bodyEl.innerHTML = `
      <form id="v5-att-form" class="form-grid">
        <h3>استيراد الحضور وحسم التعارضات</h3>
        <label><span>الموظف</span><select name="employeeId" class="input" required>${employeeOptions()}</select></label>
        <label><span>الراتب الشهري (ج.م)</span><input name="salaryEgp" class="input" type="number" min="1" value="9000" required></label>
        <label><span>ملف الحضور (Excel أو CSV — معالجة محلية)</span><input id="v5-att-xlsx" class="input" type="file" accept=".xlsx,.csv"></label>
        <label><span>بيانات الصفوف للمراجعة قبل الحفظ</span><textarea name="csvText" class="input" rows="4" placeholder="يتم تعبئتها تلقائيًا عند اختيار الملف أو إدخال السجلات يدويًا"></textarea></label>
        <button type="submit" class="button button-primary">استيراد وفحص التكرار والتعارض</button>
      </form>
      <h4>تعارضات قيد المراجعة (${conflicts.filter((c) => c.status === 'pending_review').length})</h4>
      <table class="data-table"><thead><tr><th>الموظف</th><th>التاريخ</th><th>الحالي</th><th>المستورد</th><th>إجراء</th></tr></thead>
      <tbody>${conflicts.length ? conflicts.map((c) => `<tr><td>${esc(lookupLabel(emps, c.employee_id, (e) => e.full_name))}</td><td>${esc(c.work_date)}</td><td>${esc(c.existing_check_in)}–${esc(c.existing_check_out)}</td><td>${esc(c.imported_check_in)}–${esc(c.imported_check_out)}</td><td>${c.status === 'pending_review' ? `<button type="button" class="button button-quiet" data-res-conf="${esc(c.id)}:kept_existing">إبقاء الحالي</button> <button type="button" class="button button-quiet" data-res-conf="${esc(c.id)}:accepted_imported">اعتماد المستورد</button>` : esc(c.status === 'kept_existing' ? 'تم إبقاء الحالي' : 'تم اعتماد المستورد')}</td></tr>`).join('') : '<tr><td colspan="5">لا توجد تعارضات حضور.</td></tr>'}</tbody></table>
      <h4>أحدث سجلات الحضور (${records.length})</h4>
      <table class="data-table"><thead><tr><th>الموظف</th><th>التاريخ</th><th>دخول</th><th>خروج</th><th>الحالة</th><th>خصم تأخير مقترح</th></tr></thead>
      <tbody>${records.slice(0, 20).map((r) => `<tr><td>${esc(lookupLabel(emps, r.employee_id, (e) => e.full_name))}</td><td>${esc(r.work_date)}</td><td>${esc(r.check_in ?? '—')}</td><td>${esc(r.check_out ?? '—')}</td><td>${esc(dayStatusLabel[r.day_status] || r.day_status)}</td><td>${fmtEgp(r.proposed_late_piasters)}</td></tr>`).join('')}</tbody></table>
      <form id="v5-salary-corr-form" class="form-grid v5-subsection">
        <h3>تصحيح راتب بعد الصرف</h3>
        <label><span>الموظف</span><select name="employeeId" class="input" required>${employeeOptions()}</select></label>
        <label><span>نوع التسوية</span><select name="direction" class="input"><option value="credit">مستحق إضافي للموظف</option><option value="debit">خصم تصحيحي</option></select></label>
        <label><span>المبلغ (ج.م)</span><input name="amountEgp" class="input" type="number" min="0.01" step="0.01" required></label>
        <label><span>التاريخ</span><input name="adjustmentDate" class="input" type="date" value="${new Date().toISOString().slice(0, 10)}"></label>
        <label><span>السبب الموثق</span><input name="reason" class="input" minlength="3" required></label>
        <button type="submit" class="button button-primary">تسجيل قيد التصحيح</button>
      </form>
      <h4>أحدث تصحيحات الرواتب (${corrections.length})</h4>
      <table class="data-table"><thead><tr><th>الموظف</th><th>التاريخ</th><th>المبلغ</th><th>السبب</th></tr></thead>
      <tbody>${corrections.length ? corrections.map((r) => `<tr><td>${esc(lookupLabel(emps, r.employee_id, (e) => e.full_name))}</td><td>${esc(r.adjustment_date)}</td><td>${fmtEgp(r.amount_piasters)}</td><td>${esc(r.reason)}</td></tr>`).join('') : '<tr><td colspan="4">لا توجد تصحيحات مسجلة بعد.</td></tr>'}</tbody></table>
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
          notify('تم تحميل ملف البيانات للمراجعة قبل الاستيراد.');
        }
      } catch (e) { notify(`تعذر قراءة الملف: ${e.message}`); }
    });

    bodyEl.querySelector('#v5-att-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      const rows = parseAttendanceCsv(f.csvText.value);
      if (!rows.length) { notify('لا توجد صفوف حضور صالحة للاستيراد.'); return; }
      try {
        await submitOp('payroll.attendance.import', 'attendance', makeUuid(), {
          employeeId: f.employeeId.value,
          monthlySalaryPiasters: egpToPiasters(f.salaryEgp.value),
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
          employeeId: f.employeeId.value,
          direction: f.direction.value,
          amountPiasters: egpToPiasters(f.amountEgp.value),
          adjustmentDate: f.adjustmentDate.value,
          reason: f.reason.value.trim()
        });
        notify('تم تسجيل تصحيح الراتب في سجل التسويات الموثق.');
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
    const orders = getCatalogs().workshopOrders || [];
    const kindLabel = {
      post_delivery_complaint: 'شكوى بعد التسليم',
      manufacturing_defect: 'عيب تصنيع',
      carrier_loss: 'فقد شركة شحن'
    };
    const decLabel = { repair: 'إصلاح', replacement: 'استبدال', refund: 'رد مبلغ', carrier_claim: 'مطالبة شحن' };
    bodyEl.innerHTML = `
      <form id="v5-defect-form" class="form-grid">
        <h3>فتح حالة عيب أو فقد شحن</h3>
        <label><span>أمر الورشة</span><select name="workshopOrderId" class="input" required>${orderOptions()}</select></label>
        <label><span>نوع الحالة</span><select name="caseKind" class="input"><option value="post_delivery_complaint">شكوى بعد التسليم</option><option value="manufacturing_defect">عيب تصنيع</option><option value="carrier_loss">فقد شركة شحن</option></select></label>
        <label><span>المنتج المتأثر</span><input name="productLabel" class="input" required></label>
        <label><span>الكمية المتأثرة</span><input name="affectedQuantity" class="input" type="number" min="0.01" step="0.01" value="1" required></label>
        <label><span>السبب</span><input name="reason" class="input" required></label>
        <button type="submit" class="button button-primary">فتح حالة مراجعة</button>
      </form>
      <table class="data-table"><thead><tr><th>الأمر</th><th>المنتج</th><th>الكمية</th><th>النوع</th><th>القرار</th>${isAdmin ? '<th>التكلفة على الشركة</th><th>اعتماد القرار</th>' : ''}</tr></thead>
      <tbody>${rows.length ? rows.map((r) => `<tr><td>${esc(lookupLabel(orders, r.workshop_order_id, (o) => o.display_number))}</td><td>${esc(r.product_label)}</td><td>${esc(r.affected_quantity)}</td><td>${esc(kindLabel[r.case_kind] || r.case_kind)}</td><td>${esc(r.decision ? (decLabel[r.decision] || r.decision) : 'مفتوحة')}</td>${isAdmin ? `<td>${fmtEgp(r.company_cost_piasters)}</td><td>${r.status === 'open' ? `<div class="toolbar-row"><select class="input" data-def-kind="${esc(r.id)}"><option value="repair">إصلاح</option><option value="replacement">استبدال</option><option value="refund">رد مبلغ</option><option value="carrier_claim">مطالبة شحن</option></select><input class="input" type="number" min="0" step="0.01" value="0" data-def-cost="${esc(r.id)}" placeholder="تكلفة ج.م"><button type="button" class="button button-quiet" data-dec-def="${esc(r.id)}">اعتماد</button></div>` : 'محسومة'}</td>` : ''}</tr>`).join('') : `<tr><td colspan="${isAdmin ? 7 : 5}">لا توجد حالات عيوب مسجلة.</td></tr>`}</tbody></table>
    `;
    bodyEl.querySelector('#v5-defect-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      try {
        await submitOp('workshop.defect-case.create', 'workshop_defect_case', makeUuid(), {
          workshopOrderId: f.workshopOrderId.value,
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
        const companyCostPiasters = egpToPiasters(costInp?.value);
        try {
          await submitOp('workshop.defect-case.decide', 'workshop_defect_case', id, {
            caseId: id, decision, companyCostPiasters
          });
          notify(`تم اعتماد قرار "${decLabel[decision] || decision}" بتكلفة ${fmtEgp(companyCostPiasters)}.`);
          await loadOverview(); renderDefectsTab();
        } catch (e) { notify(`خطأ: ${e.message}`); }
      });
    });
  }

  function renderMergeTab() {
    bodyEl.innerHTML = `
      <form id="v5-merge-form" class="form-grid">
        <h3>دمج عميلين مكررين مع حفظ كل المستندات</h3>
        <label><span>العميل الأساسي (الباقي)</span><select name="targetClientId" class="input" required>${clientOptions()}</select></label>
        <label><span>العميل المكرر (المدمج)</span><select name="sourceClientId" class="input" required>${clientOptions()}</select></label>
        <label><span>سبب الدمج</span><input name="reason" class="input" required minlength="3"></label>
        <div class="toolbar-row">
          <button type="submit" class="button button-primary">تنفيذ الدمج الموثق</button>
          <button type="button" class="button button-quiet" id="v5-scan-dups">فحص الأرقام المكررة</button>
        </div>
      </form>
      <div id="v5-dups-box" class="muted"></div>
      <form id="v5-phone-hist-form" class="form-grid v5-subsection">
        <h3>سجل أرقام العميل وتاريخ الدمج</h3>
        <label><span>العميل</span><select name="clientId" class="input" required>${clientOptions()}</select></label>
        <button type="submit" class="button button-quiet">عرض السجل الكامل</button>
      </form>
      <div id="v5-phone-hist-box"></div>
    `;
    bodyEl.querySelector('#v5-merge-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      try {
        await apiRequest(`/api/v3/clients/${encodeURIComponent(f.targetClientId.value)}/merge`, {
          method: 'POST',
          body: JSON.stringify({ sourceClientId: f.sourceClientId.value, reason: f.reason.value.trim() })
        });
        notify('تم دمج العميلين مع الحفاظ على كامل السجل والمستندات.');
        await loadOverview(); renderMergeTab();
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
      const cid = ev.currentTarget.clientId.value;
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
    const tblLabel = { workshop_orders: 'أوامر الورشة', invoices: 'الفواتير', quotations: 'عروض الأسعار' };
    bodyEl.innerHTML = `
      <form id="v5-prefs-form" class="form-grid">
        <h3>تخصيص أعمدة الجداول وحفظها لكل مستخدم</h3>
        <label><span>الجدول</span><select name="tableKey" class="input"><option value="workshop_orders">أوامر الورشة</option>${isAdmin ? '<option value="invoices">الفواتير</option><option value="quotations">عروض الأسعار</option>' : ''}</select></label>
        <label><span>الأعمدة الظاهرة (مفصولة بفاصلة)</span><input name="columns" class="input" value="displayNumber,description,quantity,employee,status,actions"></label>
        <p class="muted">الفواتير: displayNumber,client,source,status,total,paid,remaining,dueDate,actions · العروض: displayNumber,client,description,quantity,total,validUntil,status,workOrder,document,invoice,actions</p>
        <button type="submit" class="button button-primary">حفظ تفضيلات الأعمدة</button>
      </form>
      <h4>التفضيلات المحفوظة لحسابك (${saved.length})</h4>
      <table class="data-table"><thead><tr><th>الجدول</th><th>الأعمدة</th><th>آخر تحديث</th></tr></thead>
      <tbody>${saved.length ? saved.map((p) => `<tr><td>${esc(tblLabel[p.table_key] || p.table_key)}</td><td>${esc(Array.isArray(p.columns_json) ? p.columns_json.join(', ') : JSON.stringify(p.columns_json))}</td><td>${esc(p.updated_at)}</td></tr>`).join('') : '<tr><td colspan="3">لا توجد تفضيلات محفوظة بعد.</td></tr>'}</tbody></table>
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
    if (autosaveTimer) { clearTimeout(autosaveTimer); autosaveTimer = null; }
    activeTab = tab;
    container.querySelectorAll('[data-v5-tab]').forEach((b) => b.classList.toggle('is-active', b.dataset.v5Tab === tab));
    if (tab === 'pricing' && isAdmin) return renderPricingTab();
    if (tab === 'changes' && canOps) return renderChangesTab();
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
