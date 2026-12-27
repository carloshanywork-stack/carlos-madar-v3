// M3 ERP Parity Panels — CSP-safe (no inline scripts/styles), Vanilla JS, Western digits (0-9).

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fmtNum(value, decimals = 0) {
  return Number(value ?? 0).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

function fmtMoney(piasters, ctx) {
  if (typeof ctx?.fmtEgp === 'function') return ctx.fmtEgp(piasters);
  return `${fmtNum(Number(piasters ?? 0) / 100, 2)} ج.م`;
}

function ensureHost(parent, id) {
  let host = parent.querySelector(`#${id}`);
  if (!host) {
    host = document.createElement('section');
    host.id = id;
    host.className = 'panel v3-section-gap';
    parent.append(host);
  }
  return host;
}

export async function appendTargetsPanel(content, ctx) {
  if (!ctx?.isAdmin) return;
  const host = ensureHost(content, 'erp-targets-panel');
  host.innerHTML = `<div class="panel-head"><div><p class="eyebrow">الأهداف الشهرية</p><h3>متابعة الإيراد والتحصيل مقابل الهدف</h3></div></div><p class="muted">جاري تحميل الأهداف…</p>`;
  try {
    const data = await ctx.apiRequest('/api/v3/erp/finance/targets');
    const a = data?.achievement ?? {};
    const targets = data?.targets ?? [];
    host.innerHTML = `
      <div class="panel-head">
        <div><p class="eyebrow">الأهداف الشهرية</p><h3>أهداف شهر <span dir="ltr">${esc(a.month || '—')}</span></h3></div>
        <div class="v2-toolbar">
          <button type="button" class="button button-primary" id="erp-target-edit">تحديد هدف الشهر</button>
          <button type="button" class="button button-quiet" id="erp-target-refresh">تحديث</button>
        </div>
      </div>
      <div class="v3-kpi-grid">
        <article class="v3-kpi-card"><span class="v3-kpi-label">هدف المبيعات</span><strong class="v3-kpi-value">${esc(fmtMoney(a.salesTargetPiasters, ctx))}</strong></article>
        <article class="v3-kpi-card"><span class="v3-kpi-label">الفواتير المصدرة</span><strong class="v3-kpi-value">${esc(fmtMoney(a.billedSalesPiasters, ctx))} <span dir="ltr">(${esc(fmtNum(a.salesAchievementPercent, 1))}%)</span></strong></article>
        <article class="v3-kpi-card"><span class="v3-kpi-label">التحصيل الفعلي</span><strong class="v3-kpi-value">${esc(fmtMoney(a.collectedCashPiasters, ctx))} <span dir="ltr">(${esc(fmtNum(a.collectionAchievementPercent, 1))}%)</span></strong></article>
        <article class="v3-kpi-card"><span class="v3-kpi-label">ميزانية المصروفات الثابتة</span><strong class="v3-kpi-value">${esc(fmtMoney(a.fixedExpenseBudgetPiasters, ctx))} <span dir="ltr">(${esc(fmtNum(a.expenseUsagePercent, 1))}%)</span></strong></article>
      </div>
      ${targets.length ? `<div class="table-wrap v3-section-gap"><table class="data-table"><thead><tr><th>الشهر</th><th>هدف المبيعات</th><th>ميزانية المصروفات</th><th>ملاحظات</th></tr></thead><tbody>${targets.slice(0, 6).map((t) => `<tr><td dir="ltr">${esc(t.effectiveMonth)}</td><td>${esc(fmtMoney(t.salesTargetPiasters, ctx))}</td><td>${esc(fmtMoney(t.fixedExpenseBudgetPiasters, ctx))}</td><td>${esc(t.notes || '—')}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
    host.querySelector('#erp-target-refresh')?.addEventListener('click', () => appendTargetsPanel(content, ctx));
    host.querySelector('#erp-target-edit')?.addEventListener('click', () => {
      ctx.openSimpleActionDialog({
        title: 'تحديد الهدف الشهري',
        submitLabel: 'حفظ الهدف',
        fields: [
          { name: 'effectiveMonth', label: 'الشهر (YYYY-MM)', type: 'text', value: a.month || '2026-12' },
          { name: 'salesTargetEgp', label: 'هدف المبيعات (ج.م)', type: 'number', value: String(Math.round(Number(a.salesTargetPiasters || 0) / 100)) },
          { name: 'fixedBudgetEgp', label: 'ميزانية المصروفات الثابتة (ج.م)', type: 'number', value: String(Math.round(Number(a.fixedExpenseBudgetPiasters || 0) / 100)) },
          { name: 'notes', label: 'ملاحظات', type: 'text', value: a.notes || '' }
        ],
        onSubmit: async (vals) => {
          await ctx.apiRequest('/api/v3/erp/finance/targets', {
            method: 'POST',
            body: JSON.stringify({
              effectiveMonth: String(vals.effectiveMonth || '').trim(),
              salesTargetPiasters: String(Math.round(Number(vals.salesTargetEgp || 0) * 100)),
              fixedExpenseBudgetPiasters: String(Math.round(Number(vals.fixedBudgetEgp || 0) * 100)),
              notes: String(vals.notes || '').trim()
            })
          });
          ctx.showToast?.('تم حفظ الهدف الشهري بنجاح.');
          await appendTargetsPanel(content, ctx);
        }
      });
    });
  } catch (err) {
    host.innerHTML = `<div class="panel-head"><h3>الأهداف الشهرية</h3></div><p class="inline-error">${esc(err.message)}</p>`;
  }
}

export async function appendWorkshopErpPanels(content, ctx) {
  const host = ensureHost(content, 'erp-workshop-panel');
  const showFinancials = Boolean(ctx?.isAdmin);
  host.innerHTML = `
    <div class="panel-head">
      <div><p class="eyebrow">أدوات الورشة المتقدمة</p><h3>تخطيط القص الطولي 1D · قوالب الشغل${showFinancials ? ' · مقارنة التكلفة' : ''}</h3></div>
      <div class="v2-toolbar">
        <button type="button" class="button button-primary" id="erp-cut1d-open">حاسبة قص البروفيلات 1D</button>
        <button type="button" class="button button-quiet" id="erp-tpl-new">حفظ قالب شغل</button>
      </div>
    </div>
    <div id="erp-cut1d-result" class="v3-section-gap"></div>
    <div id="erp-templates-box" class="v3-section-gap"><p class="muted">جاري تحميل قوالب الشغل…</p></div>
    ${showFinancials ? '<div id="erp-cost-compare-box" class="v3-section-gap"><p class="muted">جاري تحميل مقارنة التكلفة…</p></div>' : ''}`;

  host.querySelector('#erp-cut1d-open')?.addEventListener('click', () => {
    ctx.openSimpleActionDialog({
      title: 'حاسبة تخطيط القص الطولي 1D (ألمنيوم / قطاعات)',
      submitLabel: 'احسب الخطة',
      fields: [
        { name: 'barLengthMm', label: 'طول العود القياسي (مم)', type: 'number', value: '6000' },
        { name: 'kerfMm', label: 'فاقد القص Kerf (مم)', type: 'number', value: '3' },
        { name: 'partsSpec', label: 'القطع المطلوبة (الطول×العدد مفصولة بفاصلة)', type: 'text', value: '1800x4,1200x2,900x2' },
        { name: 'remnantsSpec', label: 'الفضلات المتاحة (مم مفصولة بفاصلة)', type: 'text', value: '2000' }
      ],
      onSubmit: async (vals) => {
        const parts = String(vals.partsSpec || '').split(',').map((chunk, i) => {
          const [len, qty = '1'] = chunk.trim().toLowerCase().split(/[x×*]/);
          return { label: `P${i + 1}`, lengthMm: Number(len), quantity: Number(qty) };
        }).filter((p) => p.lengthMm > 0 && p.quantity > 0);
        const remnants = String(vals.remnantsSpec || '').split(',').map((s) => Number(s.trim())).filter((n) => n > 0).map((lengthMm, i) => ({ id: `REM-${i + 1}`, lengthMm }));
        const plan = await ctx.apiRequest('/api/v3/erp/workshop/profile-cut-plan', {
          method: 'POST',
          body: JSON.stringify({ barLengthMm: Number(vals.barLengthMm || 6000), kerfMm: Number(vals.kerfMm || 3), parts, remnants })
        });
        const box = host.querySelector('#erp-cut1d-result');
        if (box) {
          const s = plan.summary ?? {};
          box.innerHTML = `<div class="v3-kpi-grid">
            <article class="v3-kpi-card"><span class="v3-kpi-label">الأعواد المستخدمة</span><strong class="v3-kpi-value">${esc(fmtNum(s.barsUsed))} (${esc(fmtNum(s.remnantsUsed))} فضلة + ${esc(fmtNum(s.newBarsUsed))} جديد)</strong></article>
            <article class="v3-kpi-card"><span class="v3-kpi-label">القطع الموزعة</span><strong class="v3-kpi-value" dir="ltr">${esc(fmtNum(s.totalPartsPlaced))}</strong></article>
            <article class="v3-kpi-card"><span class="v3-kpi-label">فاقد القص الكلي</span><strong class="v3-kpi-value" dir="ltr">${esc(fmtNum(s.totalKerfMm))} mm</strong></article>
            <article class="v3-kpi-card"><span class="v3-kpi-label">نسبة الهالك</span><strong class="v3-kpi-value" dir="ltr">${esc(fmtNum(s.wastePercent, 1))}%</strong></article>
          </div>`;
        }
      }
    });
  });

  host.querySelector('#erp-tpl-new')?.addEventListener('click', () => {
    ctx.openSimpleActionDialog({
      title: 'حفظ قالب شغل قياسي',
      submitLabel: 'حفظ القالب',
      fields: [
        { name: 'code', label: 'كود القالب (لاتيني)', type: 'text', placeholder: 'ATM-CAB-STD' },
        { name: 'name', label: 'اسم القالب', type: 'text', placeholder: 'كابينة ATM قياسية' },
        { name: 'category', label: 'التصنيف', type: 'text', value: 'atm_cabin' },
        { name: 'defaultComplexity', label: 'درجة التعقيد', type: 'select', options: [{ value: 'standard', label: 'قياسي' }, { value: 'large_or_difficult', label: 'كبير / صعب' }] }
      ],
      onSubmit: async (vals) => {
        await ctx.apiRequest('/api/v3/erp/workshop/job-templates', {
          method: 'POST',
          body: JSON.stringify({ code: String(vals.code || '').trim(), name: String(vals.name || '').trim(), category: String(vals.category || 'general').trim(), defaultComplexity: vals.defaultComplexity || 'standard', spec: {} })
        });
        ctx.showToast?.('تم حفظ قالب الشغل بنجاح.');
        await appendWorkshopErpPanels(content, ctx);
      }
    });
  });

  try {
    const tplData = await ctx.apiRequest('/api/v3/erp/workshop/job-templates');
    const tpls = tplData?.templates ?? [];
    const box = host.querySelector('#erp-templates-box');
    if (box) {
      box.innerHTML = `<h4>قوالب الشغل (${esc(fmtNum(tpls.length))})</h4>
        <div class="table-wrap"><table class="data-table"><thead><tr><th>الكود</th><th>الاسم</th><th>التصنيف</th><th>التعقيد</th></tr></thead><tbody>
        ${tpls.length ? tpls.map((t) => `<tr><td dir="ltr">${esc(t.code)}</td><td>${esc(t.name)}</td><td>${esc(t.category)}</td><td>${t.defaultComplexity === 'large_or_difficult' ? 'كبير / صعب' : 'قياسي'}</td></tr>`).join('') : '<tr><td colspan="4">لا توجد قوالب شغل محفوظة بعد.</td></tr>'}
        </tbody></table></div>`;
    }
  } catch (err) {
    const box = host.querySelector('#erp-templates-box');
    if (box) box.innerHTML = `<p class="muted">${esc(err.message)}</p>`;
  }

  if (showFinancials) {
    try {
      const cmp = await ctx.apiRequest('/api/v3/erp/workshop/cost-comparison');
      const orders = cmp?.orders ?? [];
      const box = host.querySelector('#erp-cost-compare-box');
      if (box) {
        box.innerHTML = `<h4>مقارنة التكلفة المتوقعة بالفعلية</h4>
          <div class="table-wrap"><table class="data-table"><thead><tr><th>أمر الشغل</th><th>التكلفة المتوقعة</th><th>الفعلي (خامات + خدمات + إضافي)</th><th>فرق التكلفة</th><th>الربح المتوقع</th><th>الربح حسب التكلفة المسجلة</th><th>فرق الربح</th><th>حالة التسوية</th></tr></thead><tbody>
          ${orders.length ? orders.map((o) => `<tr><td dir="ltr">${esc(o.displayNumber)}</td><td>${esc(fmtMoney(o.expectedCostPiasters, ctx))}</td><td>${esc(fmtMoney(o.actualTotalCostPiasters, ctx))}</td><td>${esc(fmtMoney(o.variancePiasters, ctx))} <span dir="ltr">(${esc(fmtNum(o.variancePercent, 1))}%)</span></td><td>${esc(fmtMoney(o.estimatedProfitPiasters, ctx))}</td><td>${esc(fmtMoney(o.actualProfitPiasters, ctx))}</td><td>${esc(fmtMoney(o.profitVariancePiasters, ctx))}</td><td>${o.profitState === 'final' ? 'نهائي' : 'تقديري لحين اعتماد التكلفة'}</td></tr>`).join('') : '<tr><td colspan="8">لا توجد أوامر شغل للمقارنة حالياً.</td></tr>'}
          </tbody></table></div>`;
      }
    } catch (err) {
      const box = host.querySelector('#erp-cost-compare-box');
      if (box) box.innerHTML = `<p class="inline-error">${esc(err.message)}</p>`;
    }
  }
}

export async function appendInventoryErpPanels(content, ctx) {
  if (!ctx?.isAdmin) return;
  const host = ensureHost(content, 'erp-inventory-panel');
  host.innerHTML = `
    <div class="panel-head">
      <div><p class="eyebrow">الجرد والباركود والعُهد</p><h3>باركود البواقي · جلسات الجرد والتسوية · أرصدة العُهد</h3></div>
      <div class="v2-toolbar">
        <button type="button" class="button button-primary" id="erp-stock-count-new">جلسة جرد جديدة</button>
        <button type="button" class="button button-quiet" id="erp-inventory-erp-refresh">تحديث</button>
      </div>
    </div>
    <div id="erp-stock-counts-box" class="v3-section-gap"><p class="muted">جاري تحميل جلسات الجرد…</p></div>
    <div id="erp-offcut-barcodes-box" class="v3-section-gap"></div>
    <div id="erp-custody-box" class="v3-section-gap"><p class="muted">جاري تحميل أرصدة عهد المندوبين…</p></div>`;

  host.querySelector('#erp-inventory-erp-refresh')?.addEventListener('click', () => appendInventoryErpPanels(content, ctx));
  host.querySelector('#erp-stock-count-new')?.addEventListener('click', () => {
    const warehouses = ctx?.inventoryOverview?.references?.warehouses ?? [];
    const materials = ctx?.inventoryOverview?.references?.materials ?? [];
    if (!warehouses.length || !materials.length) {
      ctx.showToast?.('أضف مخزناً وخامة واحدة على الأقل قبل بدء الجرد.', true);
      return;
    }
    ctx.openSimpleActionDialog({
      title: 'إنشاء جلسة جرد فعلي',
      submitLabel: 'حفظ الجرد',
      fields: [
        { name: 'warehouseId', label: 'المخزن', type: 'select', options: warehouses.map((w) => ({ value: w.id, label: `${w.name} (${w.code})` })) },
        { name: 'materialId', label: 'الخامة', type: 'select', options: materials.map((m) => ({ value: m.id, label: `${m.name} (${m.code})` })) },
        { name: 'observedQuantity', label: 'الكمية الفعلية المرصودة', type: 'number', value: '0' },
        { name: 'reason', label: 'سبب الفرق (إن وجد)', type: 'text', placeholder: 'جرد شهري دوري' }
      ],
      onSubmit: async (vals) => {
        await ctx.apiRequest('/api/v3/erp/inventory/stock-counts', {
          method: 'POST',
          body: JSON.stringify({
            warehouseId: vals.warehouseId,
            lines: [{ materialId: vals.materialId, observedQuantity: Number(vals.observedQuantity), reason: String(vals.reason || '').trim() }]
          })
        });
        ctx.showToast?.('تم تسجيل جلسة الجرد الفعلي.');
        await appendInventoryErpPanels(content, ctx);
      }
    });
  });

  try {
    const [countsData, custodyData] = await Promise.all([
      ctx.apiRequest('/api/v3/erp/inventory/stock-counts'),
      ctx.apiRequest('/api/v3/erp/inventory/custody')
    ]);
    const counts = countsData?.counts ?? [];
    const scBox = host.querySelector('#erp-stock-counts-box');
    if (scBox) {
      scBox.innerHTML = `<h4>جلسات الجرد (${esc(fmtNum(counts.length))})</h4>
        <div class="table-wrap"><table class="data-table"><thead><tr><th>المخزن</th><th>التاريخ</th><th>السطور</th><th>الحالة</th><th>إجراء</th></tr></thead><tbody>
        ${counts.length ? counts.map((c) => `<tr><td>${esc(c.warehouse_name)}</td><td dir="ltr">${esc(String(c.counted_at || '').slice(0, 10))}</td><td dir="ltr">${esc(fmtNum(c.line_count))}</td><td><span class="badge">${esc(c.status)}</span></td><td>${c.status === 'counted' ? `<button type="button" class="button button-quiet" data-approve-sc="${esc(c.id)}">اعتماد التسوية</button>` : '—'}</td></tr>`).join('') : '<tr><td colspan="5">لا توجد جلسات جرد مسجلة.</td></tr>'}
        </tbody></table></div>`;
      scBox.querySelectorAll('[data-approve-sc]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await ctx.apiRequest(`/api/v3/erp/inventory/stock-counts/${btn.dataset.approveSc}/approve`, {
              method: 'POST',
              body: JSON.stringify({ reason: 'اعتماد تسوية الجرد من الواجهة' })
            });
            ctx.showToast?.('تم اعتماد تسوية الجرد بنجاح.');
            await appendInventoryErpPanels(content, ctx);
          } catch (err) {
            ctx.showToast?.(err.message, true);
          }
        });
      });
    }

    const offcuts = ctx?.inventoryOverview?.offcuts ?? [];
    const offBox = host.querySelector('#erp-offcut-barcodes-box');
    if (offBox) {
      offBox.innerHTML = offcuts.length
        ? `<h4>باركود البواقي المتاحة (${esc(fmtNum(offcuts.length))})</h4><div class="v2-toolbar">${offcuts.slice(0, 8).map((o) => `<button type="button" class="button button-quiet" data-barcode-offcut="${esc(o.id)}">ملصق ${esc(o.materialCode || o.material_code || 'باقي')} (${esc(fmtNum(o.width))}×${esc(fmtNum(o.length))} mm)</button>`).join('')}</div><div id="erp-barcode-preview" class="v3-section-gap"></div>`
        : '<p class="muted">لا توجد بواقي مسجلة لتوليد ملصق باركود حالياً.</p>';
      offBox.querySelectorAll('[data-barcode-offcut]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const b = await ctx.apiRequest(`/api/v3/erp/inventory/offcuts/${btn.dataset.barcodeOffcut}/barcode`);
            const pv = offBox.querySelector('#erp-barcode-preview');
            if (pv) pv.innerHTML = `<article class="v3-kpi-card"><strong>${esc(b.displayLabel)}</strong> · <span dir="ltr">${esc(b.bookValueEgp)}</span><div>${b.svg}</div></article>`;
          } catch (err) {
            ctx.showToast?.(err.message, true);
          }
        });
      });
    }

    const accounts = custodyData?.accounts ?? [];
    const cuBox = host.querySelector('#erp-custody-box');
    if (cuBox) {
      cuBox.innerHTML = `<h4>أرصدة عهد المندوبين (${esc(fmtNum(accounts.length))})</h4>
        <div class="table-wrap"><table class="data-table"><thead><tr><th>المندوب</th><th>النوع</th><th>الرصيد النقدي</th><th>رصيد الخامات</th><th>الحركات</th><th>الحالة</th></tr></thead><tbody>
        ${accounts.length ? accounts.map((a) => `<tr><td>${esc(a.employeeName)} (<span dir="ltr">${esc(a.employeeCode)}</span>)</td><td>${esc(a.kind)}</td><td>${esc(fmtMoney(a.cashBalancePiasters, ctx))}</td><td dir="ltr">${esc(fmtNum(a.materialBalanceQty, 2))}</td><td dir="ltr">${esc(fmtNum(a.movementCount))}</td><td><span class="badge">${esc(a.status)}</span></td></tr>`).join('') : '<tr><td colspan="6">لا توجد عهد مفتوحة حالياً.</td></tr>'}
        </tbody></table></div>`;
    }
  } catch (err) {
    const scBox = host.querySelector('#erp-stock-counts-box');
    if (scBox) scBox.innerHTML = `<p class="inline-error">${esc(err.message)}</p>`;
  }
}

export async function appendServiceExpensesPanel(content, ctx) {
  if (!ctx?.isAdmin) return;
  const host = ensureHost(content, 'erp-service-expenses-panel');
  host.innerHTML = `<div class="panel-head"><div><p class="eyebrow">مصروفات مقاولي الباطن</p><h3>مصروفات خدمات الورشة</h3></div></div><p class="muted">جاري التحميل…</p>`;
  try {
    const data = await ctx.apiRequest('/api/v3/erp/finance/workshop-service-expenses');
    const items = data?.expenses ?? [];
    host.innerHTML = `
      <div class="panel-head">
        <div><p class="eyebrow">مصروفات مقاولي الباطن</p><h3>مصروفات خدمات الورشة</h3></div>
        <div class="v2-toolbar">
          <button type="button" class="button button-primary" id="erp-wse-new">تسجيل مصروف خدمة</button>
          <button type="button" class="button button-quiet" id="erp-wse-refresh">تحديث</button>
        </div>
      </div>
      <p class="muted">الإجمالي المرحّل: <strong>${esc(fmtMoney(data?.totalPostedPiasters ?? 0, ctx))}</strong></p>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>المورد / المقاول</th><th>نوع الخدمة</th><th>أمر الشغل</th><th>المبلغ</th><th>التاريخ</th></tr></thead><tbody>
      ${items.length ? items.map((e) => `<tr><td>${esc(e.vendorName)}</td><td>${esc(e.serviceType)}</td><td dir="ltr">${esc(e.workOrderNumber || '—')}</td><td>${esc(fmtMoney(e.amountPiasters, ctx))}</td><td dir="ltr">${esc(String(e.occurredAt || '').slice(0, 10))}</td></tr>`).join('') : '<tr><td colspan="5">لا توجد مصروفات خدمات مسجلة.</td></tr>'}
      </tbody></table></div>`;
    host.querySelector('#erp-wse-refresh')?.addEventListener('click', () => appendServiceExpensesPanel(content, ctx));
    host.querySelector('#erp-wse-new')?.addEventListener('click', () => {
      ctx.openSimpleActionDialog({
        title: 'تسجيل مصروف خدمة ورشة',
        submitLabel: 'تسجيل المصروف',
        fields: [
          { name: 'vendorName', label: 'اسم المورد / المقاول', type: 'text', placeholder: 'ورشة الدهان الإلكتروستاتيك' },
          { name: 'serviceType', label: 'نوع الخدمة', type: 'text', placeholder: 'دهان / تقطيع ليزر / تركيب' },
          { name: 'amountEgp', label: 'المبلغ (ج.م)', type: 'number', placeholder: '500' },
          { name: 'notes', label: 'ملاحظات', type: 'text', placeholder: '' }
        ],
        onSubmit: async (vals) => {
          await ctx.apiRequest('/api/v3/erp/finance/workshop-service-expenses', {
            method: 'POST',
            body: JSON.stringify({
              vendorName: String(vals.vendorName || '').trim(),
              serviceType: String(vals.serviceType || '').trim(),
              amountPiasters: String(Math.round(Number(vals.amountEgp || 0) * 100)),
              notes: String(vals.notes || '').trim()
            })
          });
          ctx.showToast?.('تم تسجيل مصروف خدمة الورشة.');
          await appendServiceExpensesPanel(content, ctx);
        }
      });
    });
  } catch (err) {
    host.innerHTML = `<div class="panel-head"><h3>مصروفات خدمات الورشة</h3></div><p class="inline-error">${esc(err.message)}</p>`;
  }
}

export async function appendOpsErpPanels(content, ctx) {
  if (!ctx?.isAdmin) return;
  const host = ensureHost(content, 'erp-ops-panel');
  host.innerHTML = `<div class="panel-head"><div><p class="eyebrow">التكامل الاختياري والدعم</p><h3>بوابة n8n Webhooks · بلاغات الدعم</h3></div></div><p class="muted">جاري التحميل…</p>`;
  try {
    const [n8n, support] = await Promise.all([
      ctx.apiRequest('/api/v3/erp/operations/n8n/status'),
      ctx.apiRequest('/api/v3/erp/operations/support-reports')
    ]);
    const reports = support?.reports ?? [];
    host.innerHTML = `
      <div class="panel-head">
        <div><p class="eyebrow">التكامل الاختياري</p><h3>بوابة n8n Webhooks</h3></div>
        <span class="badge">${n8n?.enabled ? 'مفعّلة' : 'معطّلة افتراضياً'}</span>
      </div>
      <p class="muted">${n8n?.enabled ? `المضيف المستهدف: <span dir="ltr">${esc(n8n.targetHost)}</span> · توقيع HMAC-SHA256: ${n8n.secretConfigured ? 'مهيأ' : 'غير مضبوط'}` : 'غير مفعّلة: اضبط N8N_WEBHOOK_URL و N8N_WEBHOOK_SECRET على الخادم عند الحاجة.'}</p>
      <div class="panel-head v3-section-gap">
        <div><p class="eyebrow">دعم الميدان</p><h3>بلاغات الأعطال والدعم (${esc(fmtNum(reports.length))})</h3></div>
        <button type="button" class="button button-quiet" id="erp-support-refresh">تحديث</button>
      </div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>الفئة</th><th>الخطورة</th><th>الوصف</th><th>الحالة</th><th>التاريخ</th></tr></thead><tbody>
      ${reports.length ? reports.map((r) => `<tr><td>${esc(r.category)}</td><td><span class="badge">${esc(r.severity)}</span></td><td>${esc(r.description)}</td><td>${esc(r.status)}</td><td dir="ltr">${esc(String(r.createdAt || '').slice(0, 10))}</td></tr>`).join('') : '<tr><td colspan="5">لا توجد بلاغات دعم مسجلة حالياً.</td></tr>'}
      </tbody></table></div>`;
    host.querySelector('#erp-support-refresh')?.addEventListener('click', () => appendOpsErpPanels(content, ctx));
  } catch (err) {
    host.innerHTML = `<div class="panel-head"><h3>بوابة n8n Webhooks وبلاغات الدعم</h3></div><p class="inline-error">${esc(err.message)}</p>`;
  }
}
