import { createQuoteDraftRecovery } from './quote-draft-recovery.mjs';
const pendingFinancialActions=new Map();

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

export function renderV5WorkflowsPanel(container, { apiRequest, submitOp, uploadLinkedFile, profile, onNotify, initialTab = null, initialMappingKey = null, quotationId = null }) {
  if (!container) return;
  const isAdmin = profile?.role === 'admin';
  const canOps = isAdmin || profile?.role === 'operations';
  const financialSubmit=async(command,type,entityId,payload)=>{
    const key='madar-financial-pending:'+(profile?.userId||profile?.id||'session')+':'+command;
    let pending=pendingFinancialActions.get(key);
    try { if (!pending && globalThis.sessionStorage) pending=JSON.parse(sessionStorage.getItem(key)||'null'); } catch {}
    const target=type==='refund_obligation'||command==='finance.treasury-count.approve'||command==='workshop.shipment.finance'?entityId:null;
    const fingerprint=JSON.stringify({target,payload});
    if (pending && pending.fingerprint!==fingerprint) throw new Error('فيه تسوية لم يتأكد حفظها. أعد إرسال نفس البيانات أولًا.');
    if (!pending) pending={fingerprint,entityId,operationId:makeUuid(),occurredAt:new Date().toISOString()};
    pendingFinancialActions.set(key,pending);
    try { globalThis.sessionStorage?.setItem(key,JSON.stringify(pending)); } catch {}
    const clear=()=>{pendingFinancialActions.delete(key);try {globalThis.sessionStorage?.removeItem(key);} catch {}};
    try { const result=await submitOp(command,type,pending.entityId,payload,null,pending); clear(); return result; }
    catch (error) { if (error.definitiveRejection) clear(); throw error; }
  };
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
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="pricing-policy">سياسة التسعير</button>' : ''}
        ${canOps ? '<button type="button" class="button button-quiet" data-v5-tab="changes">أوامر التغيير والفروق</button>' : ''}
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="reval">إعادة تقييم المخزون</button>' : ''}
        ${canOps ? '<button type="button" class="button button-quiet" data-v5-tab="shortages">عجز الخامات</button>' : ''}
        ${canOps ? '<button type="button" class="button button-quiet" data-v5-tab="material-quality">مراجعة الخامات والبواقي</button>' : ''}
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="refunds">مستحقات رد الأموال</button>' : ''}
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="settlements">التسويات وجرد الخزنة</button>' : ''}
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="shipment-finance">تسويات شركات الشحن</button>' : ''}
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="recurring">المصروفات المتكررة</button>' : ''}
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="accounts">دليل الحسابات</button>' : ''}
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="attendance">الحضور وتصحيحات الرواتب</button>' : ''}
        ${canOps ? '<button type="button" class="button button-quiet" data-v5-tab="defects">حالات العيوب وفقد الشحن</button>' : ''}
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="merge">دمج العملاء وسجل الأرقام</button>' : ''}
        ${isAdmin ? '<button type="button" class="button button-quiet" data-v5-tab="archive">أرشفة السجلات</button>' : ''}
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
  let selectedMapping=initialMappingKey;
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
    let recovery = null;
    let localDraft = null;
    let recoveryChoicePending = false;
    let savingDraft = false;
    let saveAgain = false;
    let retryTimer = null;
    let retryCount = 0;
    let reviewedServerVersion;
    try {
      recovery = createQuoteDraftRecovery(localStorage, profile?.userId, draftKey, makeUuid);
      localDraft = recovery.read();
      recoveryChoicePending = Boolean(localDraft);
    } catch {
      const memory = new Map();
      recovery = createQuoteDraftRecovery({
        getItem: (key) => memory.get(key) ?? null,
        setItem: (key, value) => memory.set(key, value),
        removeItem: (key) => memory.delete(key)
      }, profile?.userId || 'current-session', draftKey, makeUuid);
    }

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

        ${localDraft ? `
          <div class="status-banner" id="v5-local-draft-banner">
            <span>توجد نسخة محلية لم تكتمل مزامنتها بتاريخ ${esc(localDraft.updatedAt)}.</span>
            <button type="button" class="button button-quiet" id="v5-restore-local-draft">استعادة النسخة المحلية</button>
            <button type="button" class="button button-quiet" id="v5-discard-local-draft">حذف النسخة المحلية</button>
          </div>
        ` : ''}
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
        <label><span>تجميع المنتجات المتوافقة على نفس اللوح دون تدوير</span><input type="checkbox" name="shareCompatibleSheets" checked></label>

        <div class="toolbar-row">
          <button type="button" class="button button-quiet" id="v5-add-product">+ إضافة منتج جديد</button>
          <button type="button" class="button button-quiet" id="v5-autosave-draft">حفظ يدوي للمسودة</button>
          <button type="button" class="button button-quiet" id="v5-resolve-draft-conflict" hidden>مراجعة أحدث مسودة على الخادم</button>
          <button type="button" class="button button-quiet" id="v5-print-quote">طباعة العرض</button>
        </div>

        <div id="v5-draft-conflict-review" class="status-banner" hidden>
          <p>راجع النسخة الموجودة على الخادم قبل اعتماد نسختك المحلية.</p>
          <pre id="v5-draft-conflict-content" dir="auto"></pre>
          <button type="button" class="button button-quiet" id="v5-confirm-draft-rebase">اعتماد النسخة المحلية كإصدار أحدث</button>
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
        shareCompatibleSheets:formEl.shareCompatibleSheets.checked,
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

    function draftSnapshot() {
      return {
        ...buildPayload(),
        quoteDiscountMode: formEl.quoteDiscountMode.value,
        quoteDiscountValue: formEl.quoteDiscountValue.value,
        shippingCollectedEgp: formEl.shippingCollectedEgp.value,
        shippingActualCostEgp: formEl.shippingActualCostEgp.value,
        lowMarginReason: formEl.lowMarginReason.value,
        rawProducts: products
      };
    }

    async function performAutosave() {
      if (recoveryChoicePending || !recovery) return;
      if (savingDraft) { saveAgain = true; return; }
      savingDraft = true;
      setPill('جاري الحفظ التلقائي…', 'is-saving');
      try {
        const pending = recovery.begin();
        if (!pending) return;
        const res = await submitOp('quotation.draft.autosave', 'quotation', pending.entityId, {
          draftKey,
          payload: pending.payload,
          expectedVersion: pending.expectedVersion
        }, null, { operationId: pending.operationId, occurredAt: pending.occurredAt });
        const saved = res?.details ?? res;
        if (!Number.isInteger(Number(saved?.version))) throw new Error('تعذر تأكيد إصدار المسودة.');
        draftVersion = Number(saved.version);
        retryCount = 0;
        if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
        saveAgain = recovery.acknowledge(pending.operationId, draftVersion) || saveAgain;
        const t = new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
        setPill(`تم الحفظ تلقائيًا (${t})`, 'is-saved');
      } catch (e) {
        if (String(e?.message || '').includes('جلسة أخرى') || e?.message === 'AUTOSAVE_CONFLICT' || e?.code === 'AUTOSAVE_CONFLICT') {
          saveAgain = false;
          const resolve = bodyEl.querySelector('#v5-resolve-draft-conflict');
          if (resolve) resolve.hidden = false;
          setPill('تعارض مع جلسة أخرى — اضغط تحديث البيانات', 'is-error');
        } else {
          saveAgain = false;
          setPill('تعذر المزامنة — ستتم إعادة المحاولة ما دامت الشاشة مفتوحة', 'is-error');
          if (!retryTimer) {
            const delay = Math.min(60000, 5000 * (2 ** Math.min(retryCount++, 4)));
            retryTimer = setTimeout(() => {
              retryTimer = null;
              if (formEl.isConnected) void performAutosave();
            }, delay);
          }
        }
      } finally {
        savingDraft = false;
        if (saveAgain) { saveAgain = false; void performAutosave(); }
      }
    }

    function scheduleAutosave() {
      invalidateCalc();
      if (recoveryChoicePending) {
        setPill('استعد النسخة المحلية أو احذفها قبل الحفظ', 'is-error');
        return;
      }
      try { recovery?.edit(draftSnapshot(), draftVersion); }
      catch { setPill('تعذر حفظ النسخة المحلية، راجع مساحة المتصفح', 'is-error'); return; }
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
    ['clientId', 'shareCompatibleSheets', 'quoteDiscountMode', 'quoteDiscountValue', 'shippingCollectedEgp', 'shippingActualCostEgp', 'taxRatePercent', 'lowMarginReason'].forEach((name) => {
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
      const plans = new Map();
      for (const product of calc.products ?? []) for (const item of product.grids ?? []) {
        if (item.grid?.mixedPlan) plans.set(JSON.stringify(item.grid.mixedPlan), item.grid.mixedPlan);
      }
      const remainderSummary = [...plans.values()].flatMap(plan=>plan.map(sheet=>
        sheet.chargedFull ? '<p>اللوح المحاسب بالكامل، الباقي هالك.</p>' :
        '<p>بواقي مستقلة للمراجعة · عدد الألواح '+Number(sheet.sheetCount)+' · '+
        (sheet.remainderCandidates ?? []).map(r=>`${Number(r.widthMm)} × ${Number(r.lengthMm)} مم عند (${Number(r.xMm)}, ${Number(r.yMm)})`).join(' ، ')+'</p>'
      )).join('');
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
        ${(calc.products || []).some(p=>(p.grids || []).some(g=>g.grid?.sharedTotalPieces)) ? '<p class="muted">تم توزيع تكلفة الألواح المشتركة على المنتجات المتوافقة.</p>' : ''}
        ${remainderSummary ? `<div class="muted">${remainderSummary}<p>تسجيل البواقي بالمخزن يتطلب تسوية فعلية.</p></div>` : ''}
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
      if (!recoveryChoicePending) {
        try { recovery?.edit(draftSnapshot(), draftVersion); }
        catch { setPill('تعذر حفظ النسخة المحلية', 'is-error'); return; }
      }
      await performAutosave();
    });
    bodyEl.querySelector('#v5-resolve-draft-conflict')?.addEventListener('click', async () => {
      try {
        const overview = await apiRequest('/api/v3/v5/overview');
        const latest = (overview.quotationAutosaves || []).find((row) => row.draft_key === draftKey);
        reviewedServerVersion = latest ? Number(latest.version) : null;
        bodyEl.querySelector('#v5-draft-conflict-content').textContent = JSON.stringify(latest?.payload_json ?? {}, null, 2);
        bodyEl.querySelector('#v5-draft-conflict-review').hidden = false;
      } catch (error) { notify('تعذر تحديث المسودة: ' + error.message); }
    });
    bodyEl.querySelector('#v5-confirm-draft-rebase')?.addEventListener('click', async () => {
      try {
        if (reviewedServerVersion === undefined) return;
        draftVersion = reviewedServerVersion;
        if (!recovery?.rebase(draftVersion)) return;
        bodyEl.querySelector('#v5-resolve-draft-conflict').hidden = true;
        bodyEl.querySelector('#v5-draft-conflict-review').hidden = true;
        await performAutosave();
      } catch (error) { notify('تعذر تحديث المسودة: ' + error.message); }
    });

    function restoreDraft(p) {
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
      formEl.shareCompatibleSheets.checked=p.shareCompatibleSheets===true;
      formEl.lowMarginReason.value = String(p.lowMarginReason ?? '');
      invalidateCalc();
      drawProducts();
      bodyEl.querySelector('#v5-draft-banner')?.remove();
      setPill(`تمت استعادة المسودة (إصدار ${draftVersion ?? 1})`, 'is-saved');
      if (p.policyChange) {
        const c=p.policyChange;
        notify(`تم تحديث سياسة التسعير. الإجمالي السابق ${c.oldTotalPiasters === null ? 'غير محسوب' : egp(c.oldTotalPiasters)} والجديد ${c.newTotalPiasters === null ? 'يحتاج حساب' : egp(c.newTotalPiasters)}. راجع الحساب.`);
      } else notify('تمت استعادة المسودة المحفوظة بنجاح.');
    }
    bodyEl.querySelector('#v5-restore-draft')?.addEventListener('click', () => restoreDraft(existingDraft?.payload_json));
    bodyEl.querySelector('#v5-restore-local-draft')?.addEventListener('click', () => {
      if (!localDraft?.payload) return;
      draftVersion = localDraft.baseVersion;
      restoreDraft(localDraft.payload);
      recoveryChoicePending = false;
      bodyEl.querySelector('#v5-local-draft-banner')?.remove();
      void performAutosave();
    });
    bodyEl.querySelector('#v5-discard-local-draft')?.addEventListener('click', () => {
      recovery?.clear();
      recoveryChoicePending = false;
      bodyEl.querySelector('#v5-local-draft-banner')?.remove();
      setPill('تم حذف النسخة المحلية', 'is-saved');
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
      ${isAdmin ? `<form id="v5-expense-reassign-form" class="form-grid v5-subsection">
        <h3>تصحيح إسناد مصروف خدمة</h3>
        <label><span>المصروف المرحّل</span><select name="expenseId" class="input" required><option value="">جاري تحميل المصروفات…</option></select></label>
        <label><span>أمر الورشة الجديد</span><select name="workshopOrderId" class="input" required>${orderOptions()}</select></label>
        <label><span>سبب التصحيح</span><input name="reason" class="input" minlength="3" required></label>
        <button type="submit" class="button button-primary">تسجيل التصحيح</button>
      </form>` : ''}
      ${isAdmin ? `<form id="v5-cost-approval-form" class="form-grid v5-subsection">
        <h3>تسوية تكلفة أمر الورشة</h3>
        <label><span>أمر تم تسليمه</span><select name="workshopOrderId" class="input" required>
          <option value="">اختر الأمر…</option>
          ${orders.filter((o) => o.status === 'delivered').map((o) => `<option value="${esc(o.id)}">${esc(o.display_number || o.displayNumber)}</option>`).join('')}
        </select></label>
        <p id="v5-cost-preview" role="status" class="muted">اختر الأمر لمراجعة التكلفة والربح.</p>
        <label><span>مخصص التشغيل المعتمد (ج.م)</span><input name="allocatedOverhead" class="input" type="number" min="0" step=".01"></label>
        <label><span>تكلفة الشحن المعتمدة غير المسجلة ضمن المصروفات (ج.م)</span><input name="shippingCost" class="input" type="number" min="0" step=".01"></label>
        <label><span>الإجراء</span><select name="action" class="input"><option value="finalized">اعتماد التكلفة النهائية</option><option value="reopened">إعادة فتح التسوية</option></select></label>
        <label><span>سبب التسوية</span><input name="reason" class="input" minlength="3" required></label>
        <button type="submit" class="button button-primary">تسجيل قرار التسوية</button>
      </form>` : ''}
      <form id="v5-co-form" class="form-grid">
        <h3>طلب أمر تغيير مرتبط بأمر ورشة</h3>
        <label><span>أمر الورشة</span><select name="workshopOrderId" class="input" required>${orderOptions()}</select></label>
        <label><span>عنوان التغيير</span><input name="title" class="input" required placeholder="مثال: تعديل مقاس أو إضافة إضاءة"></label>
        <label><span>وصف التغيير</span><input name="description" class="input" minlength="3" required></label>
        <label><span>فرق الكمية (اختياري)</span><input name="quantityDelta" class="input" type="number" step="0.0001" value="0"></label>
        <label><span>المنتج الذي يتغير عدده</span><select name="quoteItemId" class="input"><option value="">منتج واحد أو تغيير دون كمية</option></select></label>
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
          customerPending ? `${c.pricing_confirmed ? `<button type="button" class="button button-quiet" data-co-customer="${esc(c.id)}:approved">موافقة العميل</button> ` : 'بانتظار تحديد السعر '}` +
            `<button type="button" class="button button-quiet" data-co-customer="${esc(c.id)}:rejected">رفض العميل</button>` : '',
          isAdmin ? `${canAdminApprove ? `<button type="button" class="button button-quiet" data-co-dec="${esc(c.id)}:approved">اعتماد وتنفيذ</button> ` : ''}<button type="button" class="button button-quiet" data-co-dec="${esc(c.id)}:rejected">رفض</button>` : ''
        ].filter(Boolean).join(' ');
        const qtyDelta = Number(c.quantity_delta || 0);
        return `<tr><td>${esc(lookupLabel(orders, c.workshop_order_id, (o) => o.display_number))}</td><td>${esc(c.title)}</td><td>${qtyDelta ? esc(String(qtyDelta)) : '—'}</td><td>${esc(coStatusLabel[c.status] || c.status)}</td><td>${esc(custLabel[c.customer_approval_status] || '—')}</td>${isAdmin ? `<td>${c.status==='pending' && customerPending ? `<input class="input" type="number" step=".01" data-co-price-value="${esc(c.id)}" value="${Number(c.price_delta_piasters||0)/100}" aria-label="فرق السعر"><input class="input" type="number" step=".01" data-co-cost-value="${esc(c.id)}" value="${Number(c.cost_delta_piasters||0)/100}" aria-label="فرق التكلفة"><button type="button" class="button button-quiet" data-co-price="${esc(c.id)}">تثبيت السعر</button>` : fmtEgp(c.price_delta_piasters)}</td>` : ''}<td>${actions}</td></tr>`;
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

      <p class="muted">سجل الإنتاج والزيادة وإعادة التصنيع من شاشة أمر الورشة. السجلات السابقة ظاهرة أدناه.</p>
      <table class="data-table"><thead><tr><th>الأمر</th><th>النوع</th><th>الكمية</th><th>الوصف</th>${isAdmin ? '<th>التكلفة</th>' : ''}</tr></thead>
      <tbody>${variances.length ? variances.map((v) => `<tr><td>${esc(lookupLabel(orders, v.workshop_order_id, (o) => o.display_number))}</td><td>${esc(varLabel[v.variance_kind] || v.variance_kind)}</td><td>${esc(v.quantity)}</td><td>${esc(v.description)}</td>${isAdmin ? `<td>${fmtEgp(v.company_cost_piasters)}</td>` : ''}</tr>`).join('') : `<tr><td colspan="${isAdmin ? 5 : 4}">لا توجد فروق إنتاج مسجلة.</td></tr>`}</tbody></table>
    `;

    const expenseForm = bodyEl.querySelector('#v5-expense-reassign-form');
    if (expenseForm) {
      apiRequest('/api/v3/erp/finance/workshop-service-expenses').then((data) => {
        const select = expenseForm.expenseId;
        select.replaceChildren(new Option('اختر المصروف…', ''));
        for (const e of data.expenses || []) {
          if (e.status === 'posted') select.add(new Option(
            `${e.vendorName} · ${e.serviceType} · ${e.workOrderNumber || 'غير مسند'} · ${fmtEgp(e.amountPiasters)}`, e.id
          ));
        }
      }).catch((e) => notify(`تعذر تحميل المصروفات: ${e.message}`));
      expenseForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          await submitOp('workshop.expense.reassign', 'workshop_service_expense', expenseForm.expenseId.value, {
            expenseId: expenseForm.expenseId.value, workshopOrderId: expenseForm.workshopOrderId.value, reason: expenseForm.reason.value.trim()
          });
          notify('تم تصحيح إسناد المصروف مع حفظ سجل التغيير.');
          await loadOverview(); renderChangesTab();
        } catch (e) { notify(`تعذر التصحيح: ${e.message}`); }
      });
    }
    const costForm = bodyEl.querySelector('#v5-cost-approval-form');
    if (costForm) {
      let requestVersion = 0;
      costForm.workshopOrderId.addEventListener('change', async () => {
        const version = ++requestVersion;
        const id = costForm.workshopOrderId.value;
        const preview = bodyEl.querySelector('#v5-cost-preview');
        preview.textContent = 'جاري تحميل التكلفة…';
        if (!id) { preview.textContent = 'اختر الأمر لمراجعة التكلفة والربح.'; return; }
        try {
          const data = await apiRequest('/api/v3/erp/workshop/cost-comparison?workshopOrderId=' + encodeURIComponent(id));
          if (version !== requestVersion) return;
          const row = data.orders?.[0];
          if (row) {
            costForm.allocatedOverhead.value=(Number(row.allocatedOverheadPiasters)/100).toFixed(2);
            costForm.shippingCost.value=(Number(row.shippingCostPiasters)/100).toFixed(2);
          }
          preview.textContent = row
            ? `التكلفة المباشرة ${fmtEgp(row.postedDirectCostPiasters)} · التشغيل ${fmtEgp(row.allocatedOverheadPiasters)} · الشحن ${fmtEgp(row.shippingCostPiasters)} · المدفوع للناقل ${fmtEgp(row.carrierPaidPiasters)} · التعويض المعتمد ${fmtEgp(row.approvedCompensationPiasters)} · المحصل منه ${fmtEgp(row.receivedCompensationPiasters)} · الربح ${fmtEgp(row.actualProfitPiasters)} · ${row.profitState === 'final' ? 'نهائي' : 'غير نهائي'}`
            : 'لا توجد بيانات تكلفة.';
        } catch (e) { if (version === requestVersion) preview.textContent = e.message; }
      });
      costForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          await submitOp('workshop.cost.decide', 'workshop_order', costForm.workshopOrderId.value, {
            workshopOrderId: costForm.workshopOrderId.value, action: costForm.action.value, reason: costForm.reason.value.trim(),
            ...(costForm.allocatedOverhead.value!=='' ? {allocatedOverheadPiasters:Math.round(Number(costForm.allocatedOverhead.value)*100)} : {}),
            ...(costForm.shippingCost.value!=='' ? {shippingCostPiasters:Math.round(Number(costForm.shippingCost.value)*100)} : {})
          });
          notify('تم تسجيل قرار تسوية التكلفة.');
          await loadOverview(); renderChangesTab();
        } catch (e) { notify(`تعذر تسجيل التسوية: ${e.message}`); }
      });
    }
    const changeForm = bodyEl.querySelector('#v5-co-form');
    const fillChangeItems = () => {
      const order = orders.find(o => o.id === changeForm.workshopOrderId.value);
      changeForm.quoteItemId.innerHTML = '<option value="">منتج واحد أو تغيير دون كمية</option>' +
        (order?.items || []).map(i => `<option value="${esc(i.id)}">${esc(i.description)}</option>`).join('');
    };
    changeForm.workshopOrderId.addEventListener('change', fillChangeItems);
    fillChangeItems();
    changeForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      try {
        await submitOp('workshop.change-order.create', 'workshop_change_order', makeUuid(), {
          workshopOrderId: f.workshopOrderId.value,
          title: f.title.value.trim(),
          description: f.description.value.trim(),
          quantityDelta: Number(f.quantityDelta?.value || 0),
          quoteItemId: f.quoteItemId.value || null,
          ...(isAdmin ? { priceDeltaPiasters: Math.round((Number(f.priceDeltaEgp?.value) || 0) * 100), costDeltaPiasters: Math.round((Number(f.costDeltaEgp?.value) || 0) * 100) } : {})
        });
        notify('تم تسجيل أمر التغيير بانتظار موافقة العميل ثم الاعتماد.');
        await loadOverview(); renderChangesTab();
      } catch (e) { notify(`تعذر التسجيل: ${e.message}`); }
    });
    bodyEl.querySelectorAll('[data-co-price]').forEach(btn => btn.addEventListener('click', async () => {
      const id=btn.dataset.coPrice;
      try {
        const price=Number(bodyEl.querySelector(`[data-co-price-value="${id}"]`).value);
        const cost=Number(bodyEl.querySelector(`[data-co-cost-value="${id}"]`).value);
        await submitOp('workshop.change-order.price','workshop_change_order',id,{
          changeOrderId:id,priceDeltaPiasters:Math.round(price*100),costDeltaPiasters:Math.round(cost*100)
        });
        notify('تم تثبيت فرق السعر قبل تسجيل موافقة العميل.');
        await loadOverview(); renderChangesTab();
      } catch(e) { notify(`خطأ: ${e.message}`); }
    }));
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
        <label><span>أمر الورشة</span><select name="workshopOrderId" class="input" required>${orderOptions('', 'اختر أمر الورشة')}</select></label>
        <label><span>الخامة</span><select name="materialId" class="input" required>${materialOptions()}</select></label>
        <label><span>كمية العجز</span><input name="shortageQuantity" class="input" type="number" min="0.01" step="0.01" required></label>
        <p class="muted">تُقدّر التكلفة تلقائيًا بآخر سعر شراء معتمد عند توفره.</p>
        <button type="submit" class="button button-primary">تسجيل العجز</button>
      </form>
      <table class="data-table"><thead><tr><th>الخامة</th><th>الكمية</th><th>حالة التكلفة</th>${isAdmin ? '<th>التكلفة المقدرة</th>' : ''}<th>الحالة</th></tr></thead>
      <tbody>${rows.length ? rows.map((r) => `<tr><td>${esc(lookupLabel(mats, r.material_id, (m) => `${m.code} — ${m.name}`))}</td><td>${esc(r.shortage_quantity)}</td><td>${esc(costStatusLabel[r.cost_status] || r.cost_status)}</td>${isAdmin ? `<td>${r.estimated_cost_piasters ? fmtEgp(r.estimated_cost_piasters) : 'غير محددة'}</td>` : ''}<td>${esc(r.status === 'open' ? 'مفتوح' : 'تم الحل')}</td></tr>`).join('') : `<tr><td colspan="${isAdmin ? 5 : 4}">لا توجد سجلات عجز مفتوحة.</td></tr>`}</tbody></table>
    `;
    bodyEl.querySelector('#v5-shortage-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      try {
        await submitOp('workshop.shortage.record', 'material', f.materialId.value, {
          workshopOrderId: f.workshopOrderId.value || null,
          materialId: f.materialId.value,
          shortageQuantity: f.shortageQuantity.value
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
          await financialSubmit('finance.refund-obligation.settle', 'refund_obligation', btn.dataset.settleRefund, {
            obligationId: btn.dataset.settleRefund,
            amountPiasters: btn.dataset.rem
          });
          notify('تم صرف مستحق رد الأموال من الخزنة.');
          await loadOverview(); renderRefundsTab();
        } catch (e) { notify(`تعذر الصرف: ${e.message}`); }
      });
    });
  }

  function renderSettlementsTab() {
    const payments=cachedOverview.settlementPayments||[], invoices=cachedOverview.settlementInvoices||[], counts=cachedOverview.treasuryCounts||[];
    const options=(rows,label)=>'<option value="">اختر</option>'+rows.map(r=>`<option value="${esc(r.id)}">${esc(label(r))}</option>`).join('');
    const invoiceOptions=options(invoices,r=>r.document_number+' · '+fmtEgp(r.total));
    const paymentOptions=options(payments,r=>r.document_number+' · '+fmtEgp(r.amount));
    bodyEl.innerHTML=`<h3>تسويات التحصيل والمرتجعات</h3>
      <form id="settle-form" class="form-grid">
        <label>الإجراء<select name="kind" class="input"><option value="reverse">عكس تحصيل</option><option value="reallocate">نقل تخصيص</option><option value="return">مرتجع فاتورة</option></select></label>
        <label>سند التحصيل<select name="payment" class="input">${paymentOptions}</select></label>
        <label>الفاتورة الأصلية أو مصدر التخصيص<select name="from" class="input">${invoiceOptions}</select></label>
        <label>الفاتورة المستهدفة لنقل التخصيص<select name="to" class="input">${invoiceOptions}</select></label>
        <label>المبلغ المنقول أو صافي المرتجع بالجنيه<input name="value" type="number" min="0" step="0.01" class="input"></label>
        <label>ضريبة المرتجع بالجنيه<input name="tax" type="number" min="0" step="0.01" value="0" class="input"></label>
        <label>السبب<input name="reason" minlength="3" required class="input"></label>
        <button class="button button-primary">اعتماد التسوية</button>
      </form>
      <h3>جرد الخزنة</h3><form id="count-form" class="form-grid">
        <label>الرصيد الفعلي بالجنيه<input name="value" type="number" min="0" step="0.01" required class="input"></label>
        <label>سبب أو ملاحظات الجرد<input name="reason" minlength="3" required class="input"></label>
        <button class="button button-primary">تسجيل الجرد</button></form>
      <table class="data-table"><thead><tr><th>الدفتر</th><th>الفعلي</th><th>الفرق</th><th>الحالة</th><th>التسوية</th></tr></thead><tbody>
      ${counts.map(r=>`<tr><td>${fmtEgp(r.book)}</td><td>${fmtEgp(r.counted)}</td><td>${fmtEgp(r.variance)}</td><td>${esc(r.status)}</td>
        <td>${r.status==='pending'?`<form class="count-approve" data-id="${esc(r.id)}"><input name="reason" minlength="3" required class="input" placeholder="سبب الاعتماد"><button class="button button-quiet">اعتماد الفرق</button></form>`:'—'}</td></tr>`).join('')||'<tr><td colspan="5">لا توجد عمليات جرد</td></tr>'}</tbody></table>`;
    const money=v=>{const n=egpToPiasters(v);if (!Number.isSafeInteger(n)||Number(v)<0) throw new Error('المبلغ غير صالح');return n;};
    const refresh=async()=>{notify('تم حفظ العملية.');await loadOverview();renderSettlementsTab();};
    bodyEl.querySelector('#settle-form').addEventListener('submit',async e=>{
      e.preventDefault();const f=e.currentTarget, reason=f.reason.value.trim(), kind=f.kind.value;
      try {
        if (kind==='reverse') await financialSubmit('finance.settlement.reverse','financial_settlement',makeUuid(),{paymentId:f.payment.value,reason});
        if (kind==='reallocate') await financialSubmit('finance.settlement.reallocate','financial_settlement',makeUuid(),{
          paymentId:f.payment.value,fromInvoiceId:f.from.value,toInvoiceId:f.to.value,amountPiasters:money(f.value.value),reason});
        if (kind==='return') await financialSubmit('finance.settlement.return','financial_settlement',makeUuid(),{
          invoiceId:f.from.value,netPiasters:money(f.value.value),taxPiasters:money(f.tax.value),reason});
        await refresh();
      } catch (error) {notify(error.message);}
    });
    bodyEl.querySelector('#count-form').addEventListener('submit',async e=>{
      e.preventDefault();const f=e.currentTarget;
      try {await financialSubmit('finance.treasury-count.record','treasury_count',makeUuid(),{countedPiasters:money(f.value.value),reason:f.reason.value.trim()});await refresh();}
      catch (error) {notify(error.message);}
    });
    bodyEl.querySelectorAll('.count-approve').forEach(f=>f.addEventListener('submit',async e=>{
      e.preventDefault();
      try {await financialSubmit('finance.treasury-count.approve','treasury_count',f.dataset.id,{reason:f.reason.value.trim()});await refresh();}
      catch (error) {notify(error.message);}
    }));
  }

  function renderAttendanceTab() {
    const conflicts = cachedOverview.attendanceConflicts || [];
    const records = cachedOverview.attendanceRecords || [];
    const corrections = cachedOverview.salaryCorrections || [];
    const policies = cachedOverview.attendancePolicies || [];
    const calendar = cachedOverview.attendanceCalendar || [];
    const emps = getCatalogs().employees || [];
    const dayStatusLabel = {
      present: 'حضور',
      present_with_review: 'حضور يحتاج مراجعة',
      needs_review: 'بانتظار المراجعة',
      absent_proposed: 'غياب مقترح',
      paid_leave: 'إجازة مدفوعة',
      unpaid_leave: 'إجازة بدون راتب',
      rest_or_holiday: 'راحة أو عطلة', holiday_work_needs_review:'عمل في عطلة يحتاج مراجعة'
    };
    bodyEl.innerHTML = `
      <form id="attendance-policy-form" class="form-grid">
        <h3>مواعيد العمل وفترة السماح</h3>
        <label>الموظف<select name="employee" class="input"><option value="">الشركة بالكامل</option>${emps.map(e=>`<option value="${esc(e.id)}">${esc(e.full_name)}</option>`).join('')}</select></label>
        <label>استثناء يوم محدد<input name="date" type="date" class="input"></label>
        <label>بداية العمل<input name="start" type="time" value="09:00" required></label>
        <label>نهاية العمل<input name="end" type="time" value="17:00" required></label>
        <label>السماح بالدقائق<input name="grace" type="number" min="0" max="480" value="10" required></label>
        <label><input name="rest" type="checkbox"> يوم راحة</label><button class="button button-primary">حفظ القاعدة</button>
      </form>
      <table class="data-table"><thead><tr><th>النطاق</th><th>اليوم</th><th>المواعيد</th><th>السماح</th></tr></thead><tbody>
        ${policies.map(p=>`<tr><td>${esc(p.employee_id?lookupLabel(emps,p.employee_id,e=>e.full_name):'الشركة')}</td><td>${esc(p.work_date??'عام')}</td><td>${esc(p.shift_start)} – ${esc(p.shift_end)} ${p.rest_day?'· راحة':''}</td><td>${esc(p.grace_minutes)}</td></tr>`).join('')}
      </tbody></table>
      <form id="attendance-calendar-form" class="form-grid">
        <h3>تقويم الراحة والعطلات</h3>
        <label>النوع<select name="kind"><option value="weekly_rest">راحة أسبوعية</option><option value="official_holiday">عطلة رسمية للشركة</option></select></label>
        <label>الموظف للراحة الأسبوعية<select name="employee"><option value="">الشركة</option>${emps.map(e=>`<option value="${esc(e.id)}">${esc(e.full_name)}</option>`).join('')}</select></label>
        <label>يوم الأسبوع<select name="weekday">${['الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت','الأحد'].map((d,i)=>`<option value="${i+1}">${d}</option>`).join('')}</select></label>
        <label>تاريخ العطلة الرسمية<input name="date" type="date"></label>
        <label><input name="active" type="checkbox" checked> القاعدة فعالة</label>
        <label>السبب<input name="reason" minlength="3" required></label><button class="button button-primary">حفظ التقويم</button>
      </form>
      <ul>${calendar.map(c=>`<li>${esc(c.rule_kind==='weekly_rest'?'راحة أسبوعية '+c.weekday:'عطلة '+c.work_date)} · ${esc(c.employee_id?lookupLabel(emps,c.employee_id,e=>e.full_name):'الشركة')} · ${c.active?'فعالة':'موقوفة'}</li>`).join('')}</ul>
      <form id="attendance-manual-form" class="form-grid">
        <h3>تسجيل يوم حضور يدويًا</h3>
        <label>الموظف<select name="employee" required>${employeeOptions()}</select></label>
        <label>التاريخ<input name="date" type="date" required></label>
        <label>الدخول<input name="checkIn" type="time"></label><label>الخروج<input name="checkOut" type="time"></label>
        <button class="button button-primary">حفظ اليوم للمراجعة</button>
      </form>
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
      <table class="data-table"><thead><tr><th>الموظف</th><th>التاريخ</th><th>دخول</th><th>خروج</th><th>الحالة</th><th>خصم تأخير مقترح</th><th>مراجعة</th></tr></thead>
      <tbody>${records.slice(0, 20).map((r) => `<tr><td>${esc(lookupLabel(emps, r.employee_id, (e) => e.full_name))}</td><td>${esc(r.work_date)}</td><td>${esc(r.check_in ?? '—')}</td><td>${esc(r.check_out ?? '—')}</td><td>${esc(dayStatusLabel[r.day_status] || r.day_status)}</td><td>${fmtEgp(r.proposed_late_piasters)}</td><td>${r.approval_id ? 'معتمد' : `<button type="button" class="button button-quiet" data-att-approve="${esc(r.id)}">مراجعة</button>`}</td></tr>`).join('')}</tbody></table>
      <form id="attendance-approval-form" class="form-grid" hidden>
        <h4>اعتماد أثر الحضور على الراتب</h4><input name="attendanceId" type="hidden">
        <label>القرار<select name="decision" class="input"><option value="present">حضور</option><option value="review_resolved">حسم سجل ناقص بتفسير معتمد</option><option value="unpaid_leave">إجازة بدون أجر</option><option value="paid_leave">إجازة مدفوعة</option><option value="rest_or_holiday">راحة أو عطلة</option><option value="paid_permission">إذن مدفوع</option><option value="unpaid_permission">إذن بدون أجر</option><option value="holiday_work">عمل في عطلة</option></select></label>
        <label>مدة الإذن بالدقائق<input name="permissionMinutes" type="number" min="0" max="1440" value="0" required></label>
        <label>خصم الغياب (ج.م)<input name="absence" type="number" min="0" step="0.01" value="0" required></label>
        <label>خصم التأخير (ج.م)<input name="late" type="number" min="0" step="0.01" value="0" required></label>
        <label>الإضافي المعتمد (ج.م)<input name="overtime" type="number" min="0" step="0.01" value="0" required></label>
        <label>سبب القرار<input name="reason" minlength="3" required></label><button class="button button-primary">اعتماد الأثر</button>
      </form>
      <p class="muted">لتسوية زيادة راتب مصروف، افتح تفاصيل المسير في شاشة الرواتب واختر تسوية زيادة راتب من سطر الموظف.</p>
      <h4>أحدث تصحيحات الرواتب (${corrections.length})</h4>
      <table class="data-table"><thead><tr><th>الموظف</th><th>التاريخ</th><th>المبلغ</th><th>السبب</th></tr></thead>
      <tbody>${corrections.length ? corrections.map((r) => `<tr><td>${esc(lookupLabel(emps, r.employee_id, (e) => e.full_name))}</td><td>${esc(r.adjustment_date)}</td><td>${fmtEgp(r.amount_piasters)}</td><td>${esc(r.reason)}</td></tr>`).join('') : '<tr><td colspan="4">لا توجد تصحيحات مسجلة بعد.</td></tr>'}</tbody></table>
    `;

    bodyEl.querySelector('#attendance-manual-form')?.addEventListener('submit',async ev=>{
      ev.preventDefault(); const f=ev.currentTarget.elements;
      try {
        await submitOp('payroll.attendance.import','attendance',makeUuid(),{employeeId:f.employee.value,monthlySalaryPiasters:0,
          rows:[{employeeId:f.employee.value,workDate:f.date.value,checkIn:f.checkIn.value||null,checkOut:f.checkOut.value||null}]});
        notify('تم تسجيل اليوم للمراجعة.'); await loadOverview(); renderAttendanceTab();
      } catch(error) { notify(`خطأ: ${error.message}`); }
    });
    bodyEl.querySelector('#attendance-calendar-form')?.addEventListener('submit',async ev=>{
      ev.preventDefault(); const f=ev.currentTarget.elements, weekly=f.kind.value==='weekly_rest';
      try {
        await submitOp('payroll.attendance.calendar.save','attendance_calendar',makeUuid(),{
          kind:f.kind.value,employeeId:weekly?(f.employee.value||null):null,weekday:weekly?Number(f.weekday.value):null,
          workDate:weekly?null:f.date.value,active:f.active.checked,reason:f.reason.value.trim()});
        notify('تم حفظ تقويم الحضور.'); await loadOverview(); renderAttendanceTab();
      } catch(error) { notify(`خطأ: ${error.message}`); }
    });
    bodyEl.querySelector('#attendance-policy-form')?.addEventListener('submit',async ev=>{
      ev.preventDefault(); const f=ev.currentTarget.elements;
      try {
        await submitOp('payroll.attendance.policy.save','attendance_policy',makeUuid(),{
          employeeId:f.employee.value||null,workDate:f.date.value||null,shiftStart:f.start.value,shiftEnd:f.end.value,
          graceMinutes:Number(f.grace.value),restDay:f.rest.checked
        });
        notify('تم حفظ قاعدة الحضور.'); await loadOverview(); renderAttendanceTab();
      } catch (error) { notify(`خطأ: ${error.message}`); }
    });
    const approvalForm=bodyEl.querySelector('#attendance-approval-form');
    bodyEl.querySelectorAll('[data-att-approve]').forEach(button => button.addEventListener('click', () => {
      const record=records.find(r=>r.id===button.dataset.attApprove);
      if (!record) return;
      approvalForm.reset(); approvalForm.hidden=false;
      approvalForm.elements.attendanceId.value=record.id;
      approvalForm.elements.decision.value=record.day_status==='needs_review'?'review_resolved':record.day_status==='holiday_work_needs_review'?'holiday_work':'present';
      approvalForm.elements.absence.value=String(Number(record.proposed_absence_piasters)/100);
      approvalForm.elements.late.value=String(Number(record.proposed_late_piasters)/100);
    }));
    approvalForm?.addEventListener('submit',async ev=>{
      ev.preventDefault(); const f=approvalForm.elements;
      try {
        const amounts=[f.absence.value,f.late.value,f.overtime.value].map(egpToPiasters);
        if (!amounts.every(Number.isSafeInteger)) throw new Error('راجع المبالغ.');
        await submitOp('payroll.attendance.approve','attendance_approval',makeUuid(),{
          attendanceId:f.attendanceId.value,decision:f.decision.value,absencePiasters:amounts[0],latePiasters:amounts[1],
          overtimePiasters:amounts[2],permissionMinutes:Number(f.permissionMinutes.value),reason:f.reason.value.trim()
        });
        notify('تم اعتماد أثر الحضور على الراتب.'); await loadOverview(); renderAttendanceTab();
      } catch (error) { notify(`خطأ: ${error.message}`); }
    });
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
        <label><span>المنتج المتأثر</span><select name="quoteItemId" class="input" required><option value="">اختر أمر الورشة أولًا</option></select></label>
        <label><span>الكمية المتأثرة</span><input name="affectedQuantity" class="input" type="number" min="0.01" step="0.01" value="1" required></label>
        <label><span>السبب</span><input name="reason" class="input" required></label>
        <label><span>صور القطع المتأثرة</span><input name="defectPhotos" type="file" accept="image/*" multiple class="input"></label>
        <button type="submit" class="button button-primary">فتح حالة مراجعة</button>
      </form>
      <table class="data-table"><thead><tr><th>الأمر</th><th>المنتج</th><th>الكمية</th><th>النوع</th><th>القرار</th>${isAdmin ? '<th>التكلفة على الشركة</th><th>اعتماد القرار</th>' : ''}</tr></thead>
      <tbody>${rows.length ? rows.map((r) => `<tr><td>${esc(lookupLabel(orders, r.workshop_order_id, (o) => o.display_number))}</td><td>${esc(r.product_label)}</td><td>${esc(r.affected_quantity)}</td><td>${esc(kindLabel[r.case_kind] || r.case_kind)}</td><td>${esc(r.decision ? (decLabel[r.decision] || r.decision) : 'مفتوحة')}</td>${isAdmin ? `<td>${fmtEgp(r.company_cost_piasters)}</td><td>${r.status === 'open' ? `<div class="toolbar-row"><select class="input" data-def-kind="${esc(r.id)}">${r.case_kind === 'carrier_loss' ? '<option value="carrier_claim">مطالبة شحن</option>' : '<option value="repair">إصلاح</option>'}<option value="replacement">استبدال</option><option value="refund">رد مبلغ</option></select><input class="input" type="number" min="0" step="0.01" value="0" data-def-refund="${esc(r.id)}" placeholder="قيمة الرد قبل الضريبة"><input class="input" type="number" min="0" step="0.01" value="0" data-def-cost="${esc(r.id)}" placeholder="تكلفة ج.م"><button type="button" class="button button-quiet" data-dec-def="${esc(r.id)}">اعتماد</button></div>` : 'محسومة'}</td>` : ''}</tr>`).join('') : `<tr><td colspan="${isAdmin ? 7 : 5}">لا توجد حالات عيوب مسجلة.</td></tr>`}</tbody></table>
    `;
    const defectForm = bodyEl.querySelector('#v5-defect-form');
    const fillDefectItems = () => {
      const order = orders.find(o => o.id === defectForm.workshopOrderId.value);
      defectForm.quoteItemId.innerHTML = '<option value="">اختر المنتج</option>' +
        (order?.items || []).map(i => `<option value="${esc(i.id)}">${esc(i.description)} · ${esc(i.quantity)}</option>`).join('');
    };
    defectForm.workshopOrderId.addEventListener('change', fillDefectItems);
    fillDefectItems();
    defectForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      try {
        const evidenceFileIds = [];
        for (const photo of Array.from(f.defectPhotos?.files || [])) {
          if (!uploadLinkedFile || !photo.type.startsWith('image/')) throw new Error('اختار صورًا صالحة للمراجعة.');
          const link = await uploadLinkedFile(photo, 'workshop_order', f.workshopOrderId.value, 'defect_photo');
          evidenceFileIds.push(link.fileId);
        }
        await submitOp('workshop.defect-case.create', 'workshop_defect_case', makeUuid(), {
          workshopOrderId: f.workshopOrderId.value,
          caseKind: f.caseKind.value,
          quoteItemId: f.quoteItemId.value, evidenceFileIds,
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
            caseId: id, decision, companyCostPiasters,
            refundNetPiasters: decision === 'refund' ? egpToPiasters(bodyEl.querySelector(`[data-def-refund="${id}"]`)?.value) : 0
          });
          notify(`تم اعتماد قرار "${decLabel[decision] || decision}" بتكلفة ${fmtEgp(companyCostPiasters)}.`);
          await loadOverview(); renderDefectsTab();
        } catch (e) { notify(`خطأ: ${e.message}`); }
      });
    });
  }

  function renderArchiveTab() {
    const kinds = { client:['العملاء','directory.manage','directory.client.archive'], material:['الخامات','finance.manage','inventory.material.archive'], employee:['الموظفين','payroll.manage','payroll.employee.archive'] };
    const allowed = Object.entries(kinds).filter(([,v]) => profile.permissionCodes?.includes(v[1]));
    bodyEl.innerHTML = `<form id="v5-archive-form" class="form-grid">
      <h3>أرشفة سجل مع حفظ مستنداته</h3>
      <label>نوع السجل<select name="kind" class="input" required>${allowed.map(([k,v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select></label>
      <label>السجل<select name="record" class="input" required></select></label>
      <label>سبب الأرشفة<input name="reason" class="input" minlength="3" maxlength="500" required></label>
      <button class="button button-primary" type="submit">تأكيد الأرشفة</button></form>`;
    const form = bodyEl.querySelector('#v5-archive-form');
    const refresh = () => { form.record.innerHTML = '<option value="">اختر السجل</option>' +
      (cachedOverview.archiveCatalog?.[form.kind.value] ?? []).map(r => `<option value="${esc(r.id)}">${esc(r.label)} · ${esc(r.status)}</option>`).join(''); };
    refresh(); form.kind.addEventListener('change', refresh);
    form.addEventListener('submit', async event => {
      event.preventDefault(); const kind = form.kind.value;
      const record = (cachedOverview.archiveCatalog?.[kind] ?? []).find(r => r.id === form.record.value);
      if (!record || !kinds[kind]) return;
      const button = form.querySelector('button[type="submit"]'); button.disabled = true;
      try { await submitOp(kinds[kind][2], kind, record.id, { reason:form.reason.value.trim() }, Number(record.version));
        notify('تمت الأرشفة مع حفظ التاريخ.'); await loadOverview(); renderArchiveTab();
      } catch (error) { notify(error.message); button.disabled = false; }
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
        if (!window.confirm('تأكد من دمج العميلين ونقل روابط السجلات إلى العميل الأساسي. هل تعتمد الدمج؟')) return;
        await apiRequest(`/api/v3/clients/${encodeURIComponent(f.targetClientId.value)}/merge`, {
          method: 'POST',
          body: JSON.stringify({ sourceClientId: f.sourceClientId.value, reason: f.reason.value.trim(), confirmed:true })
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

  function renderPricingPolicyTab() {
    const p=cachedOverview.pricingPolicy;
    if (!p) { bodyEl.innerHTML='<p>تعذر تحميل سياسة التسعير.</p>'; return; }
    bodyEl.innerHTML=`<form id="pricing-policy-save" class="form-grid">
      <h3>سياسة التسعير · إصدار ${esc(p.version)}</h3>
      <label><span>معامل التسعير الافتراضي</span><input name="multiplier" class="input" type="number" min="0.000001" step="any" value="${esc(p.defaultMultiplier)}" required></label>
      <div class="full"><p class="muted">شرائح التقريب بالجنيه. تبدأ الشريحة الأولى من صفر والأخيرة بلا حد أعلى.</p>
      <div id="policy-tiers"></div><button type="button" class="button button-quiet" id="policy-tier-add">إضافة شريحة</button></div>
      <label><span>سبب التعديل</span><input name="reason" class="input" minlength="3" required></label>
      <button class="button button-primary">تفعيل إصدار جديد وتحديث المسودات</button></form>
      <p class="muted">العروض المرسلة تحتفظ بشروطها. المسودات تُحدّث مع تسجيل فرق السعر.</p>`;
    const tierBox=bodyEl.querySelector('#policy-tiers');
    const tiers=p.roundingTiers.map(t=>({max:t.maxExclusivePiasters===null ? '' : String(Number(t.maxExclusivePiasters)/100),step:String(Number(t.stepPiasters)/100)}));
    const readTiers=()=>[...tierBox.querySelectorAll('.policy-tier')].map(row=>({max:row.querySelector('[name="max"]').value,step:row.querySelector('[name="step"]').value}));
    const drawTiers=()=>{
      tierBox.innerHTML=tiers.map((t,i)=>`<div class="policy-tier v3-toolbar"><span>شريحة ${i+1}</span>
        <label><span>أقل من</span><input class="input" name="max" type="number" min="0.01" step="0.01" value="${esc(t.max)}" ${i===tiers.length-1?'disabled placeholder="بلا حد"':'required'}></label>
        <label><span>خطوة التقريب</span><input class="input" name="step" type="number" min="0.01" step="0.01" value="${esc(t.step)}" required></label>
        ${tiers.length>1 && i<tiers.length-1 ? `<button type="button" class="button button-quiet" data-remove-tier="${i}">حذف</button>` : ''}</div>`).join('');
      tierBox.querySelectorAll('[data-remove-tier]').forEach(b=>b.addEventListener('click',()=>{
        tiers.splice(0,tiers.length,...readTiers()); tiers.splice(Number(b.dataset.removeTier),1); drawTiers();
      }));
    };
    drawTiers();
    bodyEl.querySelector('#policy-tier-add').addEventListener('click',()=>{
      tiers.splice(0,tiers.length,...readTiers());
      const last=tiers.at(-1), prior=Number(tiers.at(-2)?.max || 0);
      tiers.splice(tiers.length-1,0,{max:String(prior+1000),step:last.step}); drawTiers();
    });
    bodyEl.querySelector('#pricing-policy-save').addEventListener('submit',async (event)=>{
      event.preventDefault(); const f=event.currentTarget;
      try {
        let min='0';
        const roundingTiers=readTiers().map((t,i,all)=>{
          const max=i===all.length-1 ? null : String(egpToPiasters(t.max));
          const tier={minPiasters:min,maxExclusivePiasters:max,stepPiasters:String(egpToPiasters(t.step))}; min=max; return tier;
        });
        await submitOp('pricing.policy.save','pricing_policy',makeUuid(),{defaultMultiplier:f.multiplier.value,roundingTiers,reason:f.reason.value});
        notify('تم تفعيل السياسة وتحديث المسودات.'); await loadOverview(); renderPricingPolicyTab();
      } catch(e) { notify('تعذر حفظ السياسة: '+e.message); }
    });
  }

  function renderAccountsTab() {
    const accounts = cachedOverview.accountCatalog || [], categories = cachedOverview.expenseCatalog || [];
    const mappings = cachedOverview.accountMappings || [];
    const accountOptions = (filter = () => true) => '<option value="">اختر الحساب</option>' +
      accounts.filter(filter).map((a) => `<option value="${esc(a.id)}">${esc(a.code)} · ${esc(a.name)}</option>`).join('');
    bodyEl.innerHTML = `<section class="v5-subsection"><h3>دليل الحسابات</h3>
      <p class="muted">ابدأ بالدليل المقترح ثم راجع تعيين الحسابات قبل ترحيل الحركات.</p>
      <button type="button" id="accounts-init" class="button button-quiet">إضافة الحسابات المقترحة</button></section>
      <form id="account-save" class="form-grid"><h3>إضافة أو تعديل حساب</h3>
      <label><span>حساب موجود للتعديل</span><select name="accountId" class="input"><option value="">حساب جديد</option>${accounts.map((a) => `<option value="${esc(a.id)}">${esc(a.code)} · ${esc(a.name)}</option>`).join('')}</select></label>
      <label><span>الكود</span><input name="code" class="input" required></label>
      <label><span>الاسم</span><input name="entryName" class="input" required></label>
      <label><span>النوع</span><select name="accountType" class="input">
      ${[['asset','أصول'],['liability','التزامات'],['equity','حقوق ملكية'],['revenue','إيرادات'],['expense','مصروفات']].map(([v,l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
      <label><span>الحساب الأب</span><select name="parentId" class="input"><option value="">بدون</option>${accounts.map((a) => `<option value="${esc(a.id)}">${esc(a.code)} · ${esc(a.name)}</option>`).join('')}</select></label>
      <label><span>تصنيف حساب المصروف لكل الفترات</span><select name="fixedClass" class="input"><option value="">غير مصنف</option><option value="fixed">ثابت</option><option value="variable">متغير</option></select></label>
      <label><input name="active" type="checkbox" checked> نشط</label><button class="button button-primary">حفظ الحساب</button></form>
      <form id="category-save" class="form-grid"><h3>بنود المصروفات</h3>
      <label><span>بند موجود</span><select name="categoryId" class="input"><option value="">بند جديد</option>${categories.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>
      <label><span>الكود</span><input name="code" class="input" required></label>
      <label><span>الاسم</span><input name="entryName" class="input" required></label>
      <label><span>حساب المصروف</span><select name="accountId" class="input" required>${accountOptions((a) => a.active && a.account_type === 'expense')}</select></label>
      <label><span>تصنيف المصروف لكل الفترات</span><select name="fixedClass" class="input"><option value="">حسب الحساب / غير مصنف</option><option value="fixed">ثابت</option><option value="variable">متغير</option></select></label>
      <label><input name="active" type="checkbox" checked> نشط</label><button class="button button-primary">حفظ البند</button></form>
      <form id="mapping-save" class="form-grid"><h3>اعتماد ربط الحسابات</h3>
      <label><span>نوع الحركة</span><select name="mappingKey" class="input" required><option value="">اختر</option>${mappings.map((m) => `<option value="${esc(m.mapping_key)}">${esc(m.label)} · ${m.approved ? 'معتمد' : 'للمراجعة'}</option>`).join('')}</select></label>
      <p id="mapping-current" class="muted"></p>
      <label><span>الحساب النشط من النوع المطلوب</span><select name="accountId" class="input" required><option value="">اختر الحساب</option></select></label>
      <label><input name="reviewed" type="checkbox"> راجعت الحساب ونوعه والربط الحالي</label>
      <label><input name="approved" type="checkbox"> اعتماد الربط للترحيل</label>
      <label><span>سبب التغيير أو الاعتماد</span><input name="reason" class="input" maxlength="500"></label>
      <button class="button button-primary">حفظ الربط</button></form>`;
    const bind = (selector, handler) => bodyEl.querySelector(selector).addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        const {id, payload} = handler(event.currentTarget);
        await submitOp('finance.catalog.save','account_catalog',id || makeUuid(),payload);
        notify('تم حفظ دليل الحسابات.'); await loadOverview(); renderAccountsTab();
      } catch (e) { notify(e.message); }
    });
    const af = bodyEl.querySelector('#account-save'), cf = bodyEl.querySelector('#category-save'), mf = bodyEl.querySelector('#mapping-save');
    af.accountId.addEventListener('change', () => {
      const a = accounts.find((x) => x.id === af.accountId.value);
      af.code.value = a?.code || ''; af.entryName.value = a?.name || ''; af.accountType.value = a?.account_type || 'asset';
      af.parentId.value = a?.parent_id || ''; af.active.checked = a?.active ?? true;
      af.fixedClass.value = a?.is_fixed_expense == null ? '' : a.is_fixed_expense ? 'fixed' : 'variable';
      af.code.readOnly = Boolean(a); af.accountType.disabled = Boolean(a);
    });
    cf.categoryId.addEventListener('change', () => {
      const c = categories.find((x) => x.id === cf.categoryId.value);
      cf.code.value = c?.code || ''; cf.entryName.value = c?.name || ''; cf.accountId.value = c?.account_id || '';
      cf.active.checked = c?.active ?? true; cf.code.readOnly = Boolean(c);
      cf.fixedClass.value = c?.is_fixed == null ? '' : c.is_fixed ? 'fixed' : 'variable';
    });
    const updateMapping=() => {
      const m = mappings.find((x) => x.mapping_key === mf.mappingKey.value);
      mf.accountId.innerHTML=accountOptions(a=>a.active&&a.account_type===m?.requiredType);
      mf.accountId.value=m?.account_id||'';
      mf.reviewed.checked=false;mf.approved.checked=false;mf.reason.value='';
      const current=accounts.find(a=>a.id===m?.account_id);
      bodyEl.querySelector('#mapping-current').textContent=m?
        `النوع المطلوب: ${m.requiredType==='asset'?'أصول':m.requiredType==='liability'?'التزامات':m.requiredType==='revenue'?'إيرادات':'مصروفات'} · الربط الحالي: ${current?current.code+' · '+current.name:'غير محدد'} · ${m.approved?'معتمد':'غير معتمد'}`:'';
    };
    mf.mappingKey.addEventListener('change',updateMapping);
    mf.accountId.addEventListener('change',()=>{mf.reviewed.checked=false;mf.approved.checked=false;});
    if(selectedMapping && mappings.some(m=>m.mapping_key===selectedMapping)) mf.mappingKey.value=selectedMapping;
    selectedMapping=null;updateMapping();
    bind('#account-save', (f) => ({id:f.accountId.value,payload:{kind:'account',id:f.accountId.value || undefined,
      code:f.code.value,name:f.entryName.value,accountType:f.accountType.value,parentId:f.parentId.value || null,active:f.active.checked,
      isFixedExpense:f.accountType.value!=='expense' || f.fixedClass.value==='' ? null : f.fixedClass.value==='fixed'}}));
    bind('#category-save', (f) => ({id:f.categoryId.value,payload:{kind:'category',id:f.categoryId.value || undefined,
      code:f.code.value,name:f.entryName.value,accountId:f.accountId.value,active:f.active.checked,
      isFixed:f.fixedClass.value === '' ? null : f.fixedClass.value === 'fixed'}}));
    bind('#mapping-save', (f) => ({id:f.accountId.value,payload:{kind:'mapping',mappingKey:f.mappingKey.value,
      accountId:f.accountId.value,approved:f.approved.checked,reviewed:f.reviewed.checked,reason:f.reason.value.trim()}}));
    bodyEl.querySelector('#accounts-init').addEventListener('click', async () => {
      try {
        await submitOp('finance.catalog.initialize','account_catalog',makeUuid(),{});
        notify('تمت إضافة الحسابات المقترحة غير الموجودة.'); await loadOverview(); renderAccountsTab();
      } catch (e) { notify(e.message); }
    });
  }

  function renderMaterialQualityTab() {
    const reviews = cachedOverview.materialQualityReviews || [];
    const purchases = cachedOverview.qualityPurchaseOptions || [];
    const offcuts = cachedOverview.qualityOffcutOptions || [];
    const options = `<option value="">اختر الخامة أو الباقي</option>
      <optgroup label="مشتريات الورشة">${purchases.map((p) => `<option value="purchase:${esc(p.id)}">${esc(p.name)} · ${esc(p.quantity)} · ${esc(p.id.slice(0,8))}</option>`).join('')}</optgroup>
      <optgroup label="البواقي المتاحة">${offcuts.map((o) => `<option value="offcut:${esc(o.id)}">${esc(o.name)} · ${esc(o.width)} × ${esc(o.length)}</option>`).join('')}</optgroup>`;
    bodyEl.innerHTML = `<form id="quality-report" class="form-grid"><h3>عزل خامة أو باقي للمراجعة</h3>
      <label><span>المصدر</span><select name="qualityTarget" class="input" required>${options}</select></label>
      <label><span>كمية الشراء المعزولة</span><input name="quantity" class="input" type="number" min="0.0001" step="0.0001"></label>
      <label><span>عرض الباقي بالمليمتر</span><input name="widthMm" class="input" type="number" min="0.000001" step="any"></label>
      <label><span>طول الباقي بالمليمتر</span><input name="lengthMm" class="input" type="number" min="0.000001" step="any"></label>
      <label><span>الحالة</span><input name="condition" class="input"></label>
      <label><span>سبب العزل</span><input name="reason" class="input" minlength="3" required></label>
      <button class="button button-primary">تسجيل العزل</button></form>
      <table class="data-table"><thead><tr><th>المصدر</th><th>الملاحظات</th><th>الحالة</th><th>القرار</th></tr></thead><tbody>
      ${reviews.map((r) => `<tr><td>${esc(r.purchase_id || r.offcut_id)} ${esc(r.quantity || '')}</td>
      <td>${esc(r.reason)} · ${esc(r.observations?.condition || '')} · ${esc(r.observations?.widthMm || '')} × ${esc(r.observations?.lengthMm || '')}</td>
      <td>${esc(r.status)}</td><td>${isAdmin && r.status === 'pending' ? `<form class="quality-decision" data-id="${esc(r.id)}">
      <input name="reason" class="input" placeholder="سبب القرار" minlength="3" required>
      <select name="cause" class="input"><option value="">سبب تلف باقي الورشة عند اللزوم</option><option value="manufacturing_error">خطأ تصنيع على الشركة</option><option value="other">سبب آخر</option></select>
      <select name="decision" class="input"><option value="released">إفراج</option><option value="scrapped">اعتماد هالك على الشركة</option></select>
      <button class="button button-quiet">اعتماد</button></form>` : esc(r.decision_reason || '')}</td></tr>`).join('') || '<tr><td colspan="4">لا توجد مراجعات</td></tr>'}
      </tbody></table>`;
    bodyEl.querySelector('#quality-report').addEventListener('submit', async (event) => {
      event.preventDefault();
      const f = event.currentTarget;
      const [kind,id] = f.qualityTarget.value.split(':');
      try {
        await submitOp('inventory.quality.report','material_quality_review',makeUuid(),{
          ...(kind === 'purchase' ? { purchaseId:id, quantity:f.quantity.value } : { offcutId:id }),
          widthMm:f.widthMm.value,lengthMm:f.lengthMm.value,condition:f.condition.value,reason:f.reason.value.trim()
        });
        notify('تم تسجيل العزل للمراجعة.'); await loadOverview(); renderMaterialQualityTab();
      } catch (e) { notify(e.message); }
    });
    bodyEl.querySelectorAll('.quality-decision').forEach((f) => f.addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        await submitOp('inventory.quality.decide','material_quality_review',f.dataset.id,{
          reviewId:f.dataset.id,decision:f.decision.value,reason:f.reason.value.trim(),cause:f.cause.value
        });
        notify('تم اعتماد تسوية الخامة.'); await loadOverview(); renderMaterialQualityTab();
      } catch (e) { notify(e.message); }
    }));
  }

  function renderShipmentFinanceTab() {
    const shipments=cachedOverview.shipmentFinance||[], payments=cachedOverview.settlementPayments||[];
    const labels={receipt_link:'تخصيص سند قبض للشحن',cost_approve:'اعتماد تكلفة الناقل',
      carrier_payment:'سداد للناقل',compensation_approve:'اعتماد تعويض الناقل',
      compensation_receive:'تحصيل التعويض',reversal:'عكس حركة'};
    bodyEl.innerHTML=`<form id="shipment-finance-form" class="form-grid">
      <h3>تسويات شركات الشحن</h3>
      <label><span>الشحنة</span><select name="shipment" class="input" required><option value="">اختر الشحنة</option>
      ${shipments.map(s=>`<option value="${esc(s.delivery_id)}">${esc(s.display_number)} · ${esc(s.carrier_name)}</option>`).join('')}</select></label>
      <p id="shipment-finance-summary" class="muted"></p>
      <label><span>الإجراء</span><select name="kind" class="input">${Object.entries(labels).map(([k,l])=>`<option value="${k}">${l}</option>`).join('')}</select></label>
      <label data-shipment-field="payment"><span>سند القبض المخصص للفاتورة</span><select name="payment" class="input"></select></label>
      <label data-shipment-field="parent"><span>الحركة الأصلية</span><select name="parent" class="input"></select></label>
      <label data-shipment-field="claim"><span>مطالبة فقد معتمدة</span><select name="claim" class="input"></select></label>
      <label data-shipment-field="amount"><span>المبلغ بالجنيه</span><input name="amount" class="input" type="number" min="0.01" step="0.01"></label>
      <label><span>سبب التسوية</span><input name="reason" class="input" required minlength="3" maxlength="500"></label>
      <button class="button button-primary" type="submit">تأكيد التسوية</button></form>
      <div id="shipment-finance-history"></div>`;
    const f=bodyEl.querySelector('#shipment-finance-form');
    const update=()=>{
      const s=shipments.find(x=>x.delivery_id===f.shipment.value), k=f.kind.value, events=s?.events||[];
      bodyEl.querySelector('#shipment-finance-summary').textContent=s?
        `الشحن المفوتر ${fmtEgp(s.billed)} · المعلن ${fmtEgp(s.declared)} · تكلفة الناقل ${fmtEgp(s.cost)}`:'';
      const fields={payment:k==='receipt_link',parent:['carrier_payment','compensation_receive','reversal'].includes(k),
        claim:k==='compensation_approve',amount:k!=='reversal'};
      for(const [name,visible] of Object.entries(fields)) {
        bodyEl.querySelector(`[data-shipment-field="${name}"]`).hidden=!visible;
        f[name].required=visible;
      }
      const options=(list,label)=>'<option value="">اختر</option>'+list.map(x=>`<option value="${esc(x.id)}">${esc(label(x))}</option>`).join('');
      f.payment.innerHTML=options(payments.filter(p=>p.allocations.some(a=>a.invoiceId===s?.invoice_id)),p=>p.document_number);
      const parentKind=k==='carrier_payment'?'cost_approve':k==='compensation_receive'?'compensation_approve':null;
      f.parent.innerHTML=options(events.filter(e=>e.active&&(!parentKind||e.kind===parentKind)),e=>`${labels[e.kind]} · ${fmtEgp(e.amount)} · ${e.id.slice(0,8)}`);
      f.claim.innerHTML=options((cachedOverview.defectCases||[]).filter(c=>c.workshop_order_id===s?.workshop_order_id&&c.case_kind==='carrier_loss'&&c.decision==='carrier_claim'&&c.status==='decided'),c=>c.reason);
      if(k==='cost_approve'&&s) f.amount.value=(Number(s.cost)/100).toFixed(2);
      bodyEl.querySelector('#shipment-finance-history').innerHTML=events.length?
        `<table class="data-table"><thead><tr><th>الحركة</th><th>المبلغ</th><th>الحالة</th></tr></thead><tbody>${events.map(e=>
          `<tr><td>${esc(labels[e.kind])}</td><td>${fmtEgp(e.amount)}</td><td>${e.kind==='reversal'?'عكس موثق':e.active?'سارية':'معكوسة'}</td></tr>`).join('')}</tbody></table>`:'';
    };
    f.shipment.addEventListener('change',update);f.kind.addEventListener('change',update);update();
    f.addEventListener('submit',async ev=>{
      ev.preventDefault();
      try {
        const payload={kind:f.kind.value,reason:f.reason.value.trim()};
        if(payload.kind!=='reversal') payload.amountPiasters=egpToPiasters(f.amount.value);
        if(payload.kind==='receipt_link') {
          payload.paymentId=f.payment.value;payload.invoiceId=shipments.find(s=>s.delivery_id===f.shipment.value)?.invoice_id;
        }
        if(['carrier_payment','compensation_receive','reversal'].includes(payload.kind)) payload.parentId=f.parent.value;
        if(payload.kind==='compensation_approve') payload.caseId=f.claim.value;
        await financialSubmit('workshop.shipment.finance','workshop_shipment',f.shipment.value,payload);
        notify('تم حفظ تسوية الشحن.');await loadOverview();renderShipmentFinanceTab();
      } catch(e) {notify(e.message);}
    });
  }

  function renderRecurringTab() {
    const rules = cachedOverview.recurringExpenseRules || [];
    const obligations = cachedOverview.recurringExpenseObligations || [];
    const categories = cachedOverview.recurringExpenseCategories || [];
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en', {
      timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit'
    }).formatToParts(new Date()).map((p) => [p.type, p.value]));
    const month = parts.year + '-' + parts.month;
    bodyEl.innerHTML = `
      <form id="rec-create" class="form-grid"><h3>مصروف شهري متكرر</h3>
        <label><span>الوصف</span><input name="description" class="input" required minlength="3"></label>
        <label><span>البند</span><select name="categoryId" class="input" required><option value="">اختر البند</option>
          ${categories.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>
        <label><span>أول شهر</span><input name="startMonth" type="month" value="${month}" class="input" required></label>
        <label><span>المبلغ الشهري</span><input name="amount" type="number" min="0.01" step="0.01" class="input" required></label>
        <button class="button button-primary">حفظ القاعدة</button>
      </form>
      <form id="rec-rate" class="form-grid"><h3>تعديل المبلغ للأشهر القادمة</h3>
        <label><span>المصروف</span><select name="ruleId" class="input" required><option value="">اختر</option>
        ${rules.map((r) => `<option value="${esc(r.id)}">${esc(r.description)}</option>`).join('')}</select></label>
        <label><span>شهر السريان</span><input name="effectiveMonth" type="month" class="input" required></label>
        <label><span>المبلغ الجديد</span><input name="amount" type="number" min="0.01" step="0.01" class="input" required></label>
        <button class="button button-primary">حفظ القيمة الجديدة</button>
      </form>
      <form id="rec-pay" class="form-grid"><h3>سداد استحقاق من الخزنة</h3>
        <label><span>الاستحقاق</span><select name="obligationId" class="input" required><option value="">اختر</option>
        ${obligations.filter((o) => BigInt(o.amount_piasters) > BigInt(o.paid_piasters)).map((o) =>
          `<option value="${esc(o.id)}">${esc(o.description)} · ${esc(o.due_month)} · متبقي ${fmtEgp(String(BigInt(o.amount_piasters) - BigInt(o.paid_piasters)))}</option>`).join('')}</select></label>
        <label><span>المبلغ المدفوع</span><input name="amount" type="number" min="0.01" step="0.01" class="input" required></label>
        <label><span>تاريخ السداد</span><input name="spentDate" type="date" class="input" required></label>
        <button class="button button-primary">تأكيد السداد</button>
      </form>`;
    const bind = (selector, command, entityType, payload) => {
      bodyEl.querySelector(selector).addEventListener('submit', async (event) => {
        event.preventDefault();
        const f = event.currentTarget;
        try {
          const data = payload(f);
          await submitOp(command, entityType, makeUuid(), data);
          notify('تم حفظ الحركة.');
          await loadOverview(); renderRecurringTab();
        } catch (e) { notify(`تعذر الحفظ: ${e.message}`); }
      });
    };
    bind('#rec-create', 'finance.recurring.create', 'recurring_expense', (f) => ({
      description: f.description.value.trim(), categoryId: f.categoryId.value, startMonth: f.startMonth.value,
      amountPiasters: egpToPiasters(f.amount.value)
    }));
    bind('#rec-rate', 'finance.recurring.rate', 'recurring_expense_rate', (f) => ({
      ruleId: f.ruleId.value, effectiveMonth: f.effectiveMonth.value, amountPiasters: egpToPiasters(f.amount.value)
    }));
    bind('#rec-pay', 'finance.recurring.pay', 'expense', (f) => ({
      obligationId: f.obligationId.value, spentDate: f.spentDate.value, amountPiasters: egpToPiasters(f.amount.value)
    }));
    // Generate due months on opening this workspace. Generation is idempotent.
    const due = rules.filter((r) => r.start_month <= month && (!r.last_due_month || r.last_due_month < month));
    if (due.length) {
      Promise.all(due.map((r) => submitOp('finance.recurring.generate', 'recurring_expense', r.id, { ruleId: r.id, throughMonth: month })))
        .then(async () => { await loadOverview(); if (activeTab === 'recurring') renderRecurringTab(); })
        .catch((e) => notify(`تعذر إنشاء الاستحقاقات: ${e.message}`));
    }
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
    if (tab === 'pricing-policy' && isAdmin) return renderPricingPolicyTab();
    if (tab === 'changes' && canOps) return renderChangesTab();
    if (tab === 'reval' && isAdmin) return renderRevalTab();
    if (tab === 'shortages' && canOps) return renderShortagesTab();
    if (tab === 'material-quality' && canOps) return renderMaterialQualityTab();
    if (tab === 'refunds' && isAdmin) return renderRefundsTab();
    if (tab === 'settlements' && isAdmin) return renderSettlementsTab();
    if (tab === 'shipment-finance' && isAdmin) return renderShipmentFinanceTab();
    if (tab === 'recurring' && isAdmin) return renderRecurringTab();
    if (tab === 'accounts' && isAdmin) return renderAccountsTab();
    if (tab === 'attendance' && isAdmin) return renderAttendanceTab();
    if (tab === 'defects' && canOps) return renderDefectsTab();
    if (tab === 'merge' && isAdmin) return renderMergeTab();
    if (tab === 'archive' && isAdmin) return renderArchiveTab();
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
