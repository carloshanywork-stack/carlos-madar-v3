export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function formatMoney(piasters) {
  const num = Number(piasters ?? 0) / 100;
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num) + ' ج.م';
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { dateStyle: 'short', timeStyle: 'short' }).format(d);
}

export function renderStateCard(container, { kind, title, message, onRetry } = {}) {
  if (!container) return;
  const cls = kind === 'error' ? 'state-card is-error' : kind === 'loading' ? 'state-card is-loading' : 'state-card is-empty';
  const spinner = kind === 'loading' ? '<span class="spinner" aria-hidden="true"></span>' : '';
  container.innerHTML = `
    <div class="${cls}" role="${kind === 'error' ? 'alert' : 'status'}">
      <div class="state-card-head">${spinner}<strong>${escapeHtml(title || (kind === 'loading' ? 'جاري التحميل...' : kind === 'error' ? 'تعذر تحميل البيانات' : 'لا توجد بيانات'))}</strong></div>
      ${message ? `<p class="state-card-msg">${escapeHtml(message)}</p>` : ''}
      ${kind === 'error' && typeof onRetry === 'function' ? '<button type="button" class="button button-quiet state-retry-btn">إعادة المحاولة</button>' : ''}
    </div>`;
  if (kind === 'error' && typeof onRetry === 'function') {
    container.querySelector('.state-retry-btn')?.addEventListener('click', onRetry);
  }
}

function renderSimpleTable(columns, rows, emptyText = 'لا توجد سجلات حالياً.') {
  if (!Array.isArray(rows) || rows.length === 0) {
    return `<div class="state-card is-empty"><div class="state-card-head"><strong>${escapeHtml(emptyText)}</strong></div></div>`;
  }
  const head = columns.map((c) => `<th>${escapeHtml(c.label)}</th>`).join('');
  const body = rows.map((row) => `<tr>${columns.map((c) => `<td>${c.render ? c.render(row) : escapeHtml(row[c.key] ?? '—')}</td>`).join('')}</tr>`).join('');
  return `<div class="table-wrap"><table class="data-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

export async function renderSupervisorRadarConsole({ content, apiRequest, updateBreadcrumb }) {
  updateBreadcrumb('رادار المشرف');
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">المتابعة الميدانية</p><h1 id="page-title">رادار المشرف الحي</h1><p id="page-subtitle">متابعة ورديات المندوبين، الزيارات المعلقة، تنبيهات التتبع، وأوامر الصيانة النشطة.</p></div>
      <div class="page-actions"><button id="sup-refresh" class="button button-quiet" type="button">تحديث الرادار</button></div></section>
    <div id="sup-body" class="v2-stack"></div>`;
  const body = content.querySelector('#sup-body');
  const load = async () => {
    renderStateCard(body, { kind: 'loading', title: 'جاري تحميل رادار المشرف...' });
    try {
      const data = await apiRequest('/api/v3/v2-screens/supervisor');
      body.innerHTML = `
        <section class="kpi-grid">
          <article class="kpi-card"><span>ورديات المندوبين</span><strong>${data.dutySessions.length}</strong></article>
          <article class="kpi-card"><span>الزيارات المرصودة</span><strong>${data.visits.length}</strong></article>
          <article class="kpi-card"><span>تنبيهات التتبع</span><strong>${data.alerts.length}</strong></article>
          <article class="kpi-card"><span>أوامر الصيانة</span><strong>${data.activeOrders.length}</strong></article>
        </section>
        <section class="table-card"><h3>ورديات المندوبين</h3>${renderSimpleTable([
          { label: 'المندوب', key: 'rep_name' },
          { label: 'الحالة', key: 'status' },
          { label: 'بداية الوردية', render: (r) => escapeHtml(formatDateTime(r.started_at)) },
          { label: 'نهاية الوردية', render: (r) => escapeHtml(formatDateTime(r.ended_at)) }
        ], data.dutySessions, 'لا توجد ورديات مسجلة.')}</section>
        <section class="table-card"><h3>الزيارات الميدانية الأخيرة</h3>${renderSimpleTable([
          { label: 'الماكينة', render: (r) => `${escapeHtml(r.machine_code)} — ${escapeHtml(r.machine_name)}` },
          { label: 'المندوب', key: 'rep_name' },
          { label: 'النتيجة', key: 'outcome' },
          { label: 'قرار المراجعة', render: (r) => escapeHtml(r.review_decision || 'معلقة') },
          { label: 'التوقيت', render: (r) => escapeHtml(formatDateTime(r.started_at)) }
        ], data.visits, 'لا توجد زيارات مسجلة.')}</section>
        <section class="table-card"><h3>تنبيهات التتبع الميداني</h3>${renderSimpleTable([
          { label: 'النوع', key: 'alert_type' },
          { label: 'الخطورة', key: 'severity' },
          { label: 'الوقت', render: (r) => escapeHtml(formatDateTime(r.created_at)) },
          { label: 'الاعتماد', render: (r) => escapeHtml(r.acknowledged_at ? formatDateTime(r.acknowledged_at) : 'غير مؤكد') }
        ], data.alerts, 'لا توجد تنبيهات تتبع حالياً.')}</section>`;
    } catch (err) {
      renderStateCard(body, { kind: 'error', title: 'تعذر تحميل رادار المشرف', message: err.message, onRetry: load });
    }
  };
  content.querySelector('#sup-refresh')?.addEventListener('click', load);
  await load();
}

export async function renderGeneralLedgerConsole({ content, apiRequest, updateBreadcrumb }) {
  updateBreadcrumb('دفتر الأستاذ العام');
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">المحاسبة</p><h1 id="page-title">دفتر الأستاذ العام وميزان المراجعة</h1><p id="page-subtitle">استعراض شجرة الحسابات، الفترات المحاسبية، القيود اليومية، وميزان المراجعة.</p></div>
      <div class="page-actions">
        <input id="gl-month" class="toolbar-control" type="text" placeholder="الشهر YYYY-MM" dir="ltr" style="width:140px">
        <button id="gl-refresh" class="button button-quiet" type="button">تحديث</button>
      </div></section>
    <div id="gl-body" class="v2-stack"></div>`;
  const body = content.querySelector('#gl-body');
  const monthInput = content.querySelector('#gl-month');
  const load = async () => {
    renderStateCard(body, { kind: 'loading', title: 'جاري تحميل دفتر الأستاذ العام...' });
    try {
      const q = monthInput.value.trim() ? `?month=${encodeURIComponent(monthInput.value.trim())}` : '';
      const data = await apiRequest('/api/v3/v2-screens/accounting' + q);
      body.innerHTML = `
        <section class="table-card"><h3>ميزان المراجعة (القيود المرحلة)</h3>${renderSimpleTable([
          { label: 'الكود', key: 'code' },
          { label: 'اسم الحساب', key: 'name' },
          { label: 'النوع', key: 'account_type' },
          { label: 'مدين', render: (r) => escapeHtml(formatMoney(r.debit_piasters)) },
          { label: 'دائن', render: (r) => escapeHtml(formatMoney(r.credit_piasters)) }
        ], data.trialBalance, 'لا توجد حسابات مسجلة.')}</section>
        <section class="table-card"><h3>القيود اليومية</h3>${renderSimpleTable([
          { label: 'الفترة', key: 'period_month' },
          { label: 'المصدر', key: 'source_type' },
          { label: 'الحالة', key: 'status' },
          { label: 'مدين', render: (r) => escapeHtml(formatMoney(r.total_debit_piasters)) },
          { label: 'دائن', render: (r) => escapeHtml(formatMoney(r.total_credit_piasters)) },
          { label: 'الوصف', key: 'description' },
          { label: 'التاريخ', render: (r) => escapeHtml(formatDateTime(r.occurred_at)) }
        ], data.journalEntries, 'لا توجد قيود يومية.')}</section>`;
    } catch (err) {
      renderStateCard(body, { kind: 'error', title: 'تعذر تحميل دفتر الأستاذ', message: err.message, onRetry: load });
    }
  };
  content.querySelector('#gl-refresh')?.addEventListener('click', load);
  await load();
}

export async function renderPurchasesConsole({ content, apiRequest, updateBreadcrumb }) {
  updateBreadcrumb('المشتريات والموردون');
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">المشتريات</p><h1 id="page-title">المشتريات والموردون واستلام البضائع</h1><p id="page-subtitle">متابعة فواتير الشراء، أذون الاستلام المخزني، ومشتريات الورشة.</p></div>
      <div class="page-actions"><button id="pur-refresh" class="button button-quiet" type="button">تحديث</button></div></section>
    <div id="pur-body" class="v2-stack"></div>`;
  const body = content.querySelector('#pur-body');
  const load = async () => {
    renderStateCard(body, { kind: 'loading', title: 'جاري تحميل بيانات المشتريات...' });
    try {
      const data = await apiRequest('/api/v3/v2-screens/purchases');
      body.innerHTML = `
        <section class="table-card"><h3>فواتير المشتريات</h3>${renderSimpleTable([
          { label: 'المورد', key: 'supplier_name' },
          { label: 'المخزن', key: 'warehouse_name' },
          { label: 'الإجمالي', render: (r) => escapeHtml(formatMoney(r.total_piasters)) },
          { label: 'مصدر السداد', key: 'paid_from' },
          { label: 'الحالة', key: 'status' },
          { label: 'البنود', key: 'line_count' },
          { label: 'التاريخ', render: (r) => escapeHtml(formatDateTime(r.purchased_at)) }
        ], data.purchases, 'لا توجد فواتير شراء.')}</section>
        <section class="table-card"><h3>أذون استلام البضائع</h3>${renderSimpleTable([
          { label: 'المخزن', key: 'warehouse_name' },
          { label: 'الحالة', key: 'status' },
          { label: 'تاريخ الاستلام', render: (r) => escapeHtml(formatDateTime(r.received_at)) }
        ], data.goodsReceipts, 'لا توجد أذون استلام.')}</section>
        <section class="table-card"><h3>مشتريات خامات الورشة</h3>${renderSimpleTable([
          { label: 'المورد', key: 'supplier_name' },
          { label: 'الخامة', key: 'material_name' },
          { label: 'الإجمالي', render: (r) => escapeHtml(formatMoney(r.total_piasters)) },
          { label: 'الحالة', key: 'status' },
          { label: 'التاريخ', render: (r) => escapeHtml(formatDateTime(r.purchased_at)) }
        ], data.workshopPurchases, 'لا توجد مشتريات ورشة.')}</section>`;
    } catch (err) {
      renderStateCard(body, { kind: 'error', title: 'تعذر تحميل المشتريات', message: err.message, onRetry: load });
    }
  };
  content.querySelector('#pur-refresh')?.addEventListener('click', load);
  await load();
}

export async function renderAttendanceConsole({ content, apiRequest, updateBreadcrumb }) {
  updateBreadcrumb('الحضور والورديات');
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">شؤون الموظفين</p><h1 id="page-title">الحضور الشهري والورديات الإضافية</h1><p id="page-subtitle">متابعة حضور الموظفين، الإضافي والخصومات المرتبطة بالرواتب، وجلسات العمل والدوام.</p></div>
      <div class="page-actions">
        <input id="att-month" class="toolbar-control" type="text" placeholder="YYYY-MM" dir="ltr" style="width:130px">
        <button id="att-refresh" class="button button-quiet" type="button">تحديث</button>
      </div></section>
    <div id="att-body" class="v2-stack"></div>`;
  const body = content.querySelector('#att-body');
  const monthInput = content.querySelector('#att-month');
  const load = async () => {
    renderStateCard(body, { kind: 'loading', title: 'جاري تحميل سجلات الحضور والورديات...' });
    try {
      const q = monthInput.value.trim() ? `?month=${encodeURIComponent(monthInput.value.trim())}` : '';
      const data = await apiRequest('/api/v3/v2-screens/attendance' + q);
      body.innerHTML = `
        <section class="table-card"><h3>سجل تسويات الحضور والإضافي</h3>${renderSimpleTable([
          { label: 'الموظف', key: 'employee_name' },
          { label: 'النوع', key: 'kind' },
          { label: 'التاريخ', key: 'adjustment_date' },
          { label: 'الساعات', key: 'hours' },
          { label: 'الأيام', key: 'days' },
          { label: 'المبلغ', render: (r) => escapeHtml(formatMoney(r.amount_piasters)) },
          { label: 'السبب', key: 'reason' }
        ], data.adjustments, 'لا توجد تسويات حضور أو إضافي.')}</section>
        <section class="table-card"><h3>ورديات العمل بالورشة</h3>${renderSimpleTable([
          { label: 'الفني', key: 'employee_name' },
          { label: 'الحالة', key: 'status' },
          { label: 'المدة (ثانية)', key: 'duration_seconds' },
          { label: 'البداية', render: (r) => escapeHtml(formatDateTime(r.started_at)) }
        ], data.workSessions, 'لا توجد جلسات عمل ورشة.')}</section>`;
    } catch (err) {
      renderStateCard(body, { kind: 'error', title: 'تعذر تحميل الحضور', message: err.message, onRetry: load });
    }
  };
  content.querySelector('#att-refresh')?.addEventListener('click', load);
  await load();
}

export async function renderTechnicianWorkspaceConsole({ content, apiRequest, updateBreadcrumb }) {
  updateBreadcrumb('مساحة الفني');
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">الورشة</p><h1 id="page-title">مساحة الفني التنفيذية</h1><p id="page-subtitle">الأوامر المسندة ومراحل التنفيذ وجلسات المؤقت (بدون عرض أي أسعار أو بيانات مالية).</p></div>
      <div class="page-actions"><button id="tech-refresh" class="button button-quiet" type="button">تحديث</button></div></section>
    <div id="tech-body" class="v2-stack"></div>`;
  const body = content.querySelector('#tech-body');
  const load = async () => {
    renderStateCard(body, { kind: 'loading', title: 'جاري تحميل مساحة الفني...' });
    try {
      const data = await apiRequest('/api/v3/v2-screens/technician');
      body.innerHTML = `
        <section class="table-card"><h3>الأوامر المسندة</h3>${renderSimpleTable([
          { label: 'كود الأمر', key: 'order_code' },
          { label: 'المسؤول', key: 'responsible_name' },
          { label: 'الحالة', key: 'status' },
          { label: 'الملاحظات', key: 'notes' },
          { label: 'موعد التسليم', render: (r) => escapeHtml(formatDateTime(r.due_at)) }
        ], data.orders, 'لا توجد أوامر ورشة مسندة.')}</section>
        <section class="table-card"><h3>سجل المراحل</h3>${renderSimpleTable([
          { label: 'المرحلة', key: 'stage_name' },
          { label: 'الحالة', key: 'status' },
          { label: 'البدء', render: (r) => escapeHtml(formatDateTime(r.started_at)) },
          { label: 'الانتهاء', render: (r) => escapeHtml(formatDateTime(r.completed_at)) },
          { label: 'ملاحظات', key: 'notes' }
        ], data.stageLogs, 'لا توجد مراحل مسجلة.')}</section>`;
    } catch (err) {
      renderStateCard(body, { kind: 'error', title: 'تعذر تحميل مساحة الفني', message: err.message, onRetry: load });
    }
  };
  content.querySelector('#tech-refresh')?.addEventListener('click', load);
  await load();
}
export async function renderPhotoReviewConsole({ content, apiRequest, updateBreadcrumb }) {
  updateBreadcrumb('مراجعة الصور والتصحيحات');
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">الجودة والميدان</p><h1 id="page-title">مراجعة صور الزيارات وطلبات تصحيح الماكينات</h1><p id="page-subtitle">اعتماد أو رفض مراجعات الزيارات وطلبات تعديل أكواد/مواقع الماكينات.</p></div>
      <div class="page-actions"><button id="pr-refresh" class="button button-quiet" type="button">تحديث</button></div></section>
    <div id="pr-body" class="v2-stack"></div>`;
  const body = content.querySelector('#pr-body');
  const load = async () => {
    renderStateCard(body, { kind: 'loading', title: 'جاري تحميل طلبات المراجعة...' });
    try {
      const data = await apiRequest('/api/v3/v2-screens/photo-review');
      body.innerHTML = `
        <section class="table-card"><h3>مراجعة الزيارات والصور</h3>${renderSimpleTable([
          { label: 'الماكينة', render: (r) => `${escapeHtml(r.machine_code)} — ${escapeHtml(r.machine_name)}` },
          { label: 'المندوب', key: 'rep_name' },
          { label: 'عدد الصور', key: 'photo_count' },
          { label: 'القرار الحالي', render: (r) => escapeHtml(r.review_decision || 'بانتظار المراجعة') },
          { label: 'إجراء', render: (r) => `
            <div class="inline-actions">
              <button type="button" class="button button-quiet visit-act" data-id="${escapeHtml(r.id)}" data-decision="approved">اعتماد</button>
              <button type="button" class="button button-quiet visit-act" data-id="${escapeHtml(r.id)}" data-decision="needs_changes">مراجعة</button>
              <button type="button" class="button button-quiet visit-act" data-id="${escapeHtml(r.id)}" data-decision="rejected">رفض</button>
            </div>` }
        ], data.visits, 'لا توجد زيارات للمراجعة.')}</section>
        <section class="table-card"><h3>طلبات تصحيح الماكينات</h3>${renderSimpleTable([
          { label: 'الماكينة', render: (r) => `${escapeHtml(r.machine_code)} — ${escapeHtml(r.machine_name)}` },
          { label: 'الحالة', key: 'status' },
          { label: 'التفاصيل المطلوبة', render: (r) => `<code>${escapeHtml(JSON.stringify(r.requested_fields))}</code>` },
          { label: 'إجراء', render: (r) => r.status === 'pending' ? `
            <div class="inline-actions">
              <button type="button" class="button button-quiet req-act" data-id="${escapeHtml(r.id)}" data-decision="approved">اعتماد</button>
              <button type="button" class="button button-quiet req-act" data-id="${escapeHtml(r.id)}" data-decision="rejected">رفض</button>
            </div>` : escapeHtml(r.decision_reason || r.status) }
        ], data.machineChangeRequests, 'لا توجد طلبات تصحيح ماكينات.')}</section>`;
      body.querySelectorAll('.visit-act').forEach((btn) => btn.addEventListener('click', async () => {
        await apiRequest(`/api/v3/v2-screens/visits/${btn.dataset.id}/review`, { method: 'POST', body: JSON.stringify({ decision: btn.dataset.decision }) });
        await load();
      }));
      body.querySelectorAll('.req-act').forEach((btn) => btn.addEventListener('click', async () => {
        await apiRequest(`/api/v3/v2-screens/machine-requests/${btn.dataset.id}/decide`, { method: 'POST', body: JSON.stringify({ decision: btn.dataset.decision }) });
        await load();
      }));
    } catch (err) {
      renderStateCard(body, { kind: 'error', title: 'تعذر تحميل مراجعة الصور', message: err.message, onRetry: load });
    }
  };
  content.querySelector('#pr-refresh')?.addEventListener('click', load);
  await load();
}

export async function renderArchiveEmployeesConsole({ content, apiRequest, updateBreadcrumb, openOrderDetail, mode = 'all' }) {
  const showArchive = mode === 'all' || mode === 'archive';
  const showEmployees = mode === 'all' || mode === 'employees';
  const title = mode === 'archive' ? 'الأرشيف والمستندات' : mode === 'employees' ? 'دليل الموظفين' : 'الأرشيف والمستندات ومتابعة الموظفين';
  const subtitle = mode === 'archive'
    ? 'تصفح دورات وأوامر الصيانة المؤرشفة وبلاغات الدعم.'
    : mode === 'employees'
      ? 'سجل الموظفين والأقسام وتواريخ التعيين.'
      : 'تصفح دورات وأوامر الصيانة المؤرشفة، ملفات الموظفين، وبلاغات الدعم.';
  updateBreadcrumb(mode === 'archive' ? 'الأرشيف' : mode === 'employees' ? 'الموظفون' : 'الأرشيف والموظفون');
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">${mode === 'archive' ? 'الصيانة الميدانية' : mode === 'employees' ? 'الموارد البشرية' : 'الأرشيف والموارد البشرية'}</p><h1 id="page-title">${title}</h1><p id="page-subtitle">${subtitle}</p></div>
      <div class="page-actions"><button id="ae-refresh" class="button button-quiet" type="button">تحديث</button></div></section>
    <div id="ae-body" class="v2-stack"></div>`;
  const body = content.querySelector('#ae-body');
  const load = async () => {
    renderStateCard(body, { kind: 'loading', title: mode === 'archive' ? 'جاري تحميل الأرشيف...' : mode === 'employees' ? 'جاري تحميل دليل الموظفين...' : 'جاري تحميل الأرشيف وملفات الموظفين...' });
    try {
      const data = await apiRequest('/api/v3/v2-screens/archive-employees');
      const parts = [];
      if (showArchive) {
        parts.push(`<section class="table-card"><h3>أوامر الصيانة (للفتح والترتيب)</h3>${renderSimpleTable([
          { label: 'كود الأمر', key: 'order_code' },
          { label: 'العميل', key: 'client_name' },
          { label: 'الشهر', key: 'month' },
          { label: 'الحالة', key: 'status' },
          { label: 'التفاصيل', render: (r) => `<button type="button" class="button button-quiet open-order-detail" data-id="${escapeHtml(r.id)}">فتح الصور والترتيب</button>` }
        ], data.orders, 'لا توجد أوامر صيانة.')}</section>`);
      }
      if (showEmployees) {
        parts.push(`<section class="table-card"><h3>دليل الموظفين</h3>${renderSimpleTable([
          { label: 'الكود', key: 'employee_code' },
          { label: 'الاسم', key: 'full_name' },
          { label: 'القسم', key: 'department_name' },
          { label: 'تاريخ التعيين', key: 'start_date' },
          { label: 'الحالة', key: 'status' }
        ], data.employees, 'لا يوجد موظفون مسجلون.')}</section>`);
      }
      if (showArchive) {
        parts.push(`<section class="table-card"><h3>بلاغات الدعم والأعطال</h3>${renderSimpleTable([
          { label: 'الفئة', key: 'category' },
          { label: 'الخطورة', key: 'severity' },
          { label: 'الشاشة', key: 'screen_name' },
          { label: 'الحالة', key: 'status' },
          { label: 'الوصف', key: 'description' }
        ], data.incidents, 'لا توجد بلاغات دعم.')}</section>`);
      }
      body.innerHTML = parts.join('');
      body.querySelectorAll('.open-order-detail').forEach((btn) => btn.addEventListener('click', () => {
        if (typeof openOrderDetail === 'function') openOrderDetail(btn.dataset.id);
      }));
    } catch (err) {
      renderStateCard(body, { kind: 'error', title: 'تعذر تحميل البيانات', message: err.message, onRetry: load });
    }
  };
  content.querySelector('#ae-refresh')?.addEventListener('click', load);
  await load();
}

export async function renderNotificationsConsole({ content, apiRequest, updateBreadcrumb }) {
  updateBreadcrumb('مركز الإشعارات');
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">التنبيهات</p><h1 id="page-title">مركز الإشعارات وأحداث التشغيل</h1><p id="page-subtitle">متابعة الإشعارات الداخلية وسجل أحداث التشغيل اللحظية.</p></div>
      <div class="page-actions"><button id="not-refresh" class="button button-quiet" type="button">تحديث</button></div></section>
    <div id="not-body" class="v2-stack"></div>`;
  const body = content.querySelector('#not-body');
  const load = async () => {
    renderStateCard(body, { kind: 'loading', title: 'جاري تحميل الإشعارات...' });
    try {
      const data = await apiRequest('/api/v3/v2-screens/notifications');
      body.innerHTML = `
        <section class="table-card"><h3>الإشعارات الداخلية</h3>${renderSimpleTable([
          { label: 'النوع', key: 'event_type' },
          { label: 'التطبيق', key: 'app_code' },
          { label: 'التفاصيل', render: (r) => `<code>${escapeHtml(JSON.stringify(r.payload))}</code>` },
          { label: 'الوقت', render: (r) => escapeHtml(formatDateTime(r.created_at)) },
          { label: 'القراءة', render: (r) => r.read_at ? escapeHtml(formatDateTime(r.read_at)) : `<button type="button" class="button button-quiet mark-read" data-id="${escapeHtml(r.id)}">تحديد كمقروء</button>` }
        ], data.notifications, 'لا توجد إشعارات حالياً.')}</section>
        <section class="table-card"><h3>أحداث التشغيل (Operations Events)</h3>${renderSimpleTable([
          { label: 'الحدث', key: 'event_type' },
          { label: 'البيانات', render: (r) => `<code>${escapeHtml(JSON.stringify(r.payload))}</code>` },
          { label: 'الوقت', render: (r) => escapeHtml(formatDateTime(r.occurred_at)) }
        ], data.operationsEvents, 'لا توجد أحداث تشغيل مسجلة.')}</section>`;
      body.querySelectorAll('.mark-read').forEach((btn) => btn.addEventListener('click', async () => {
        await apiRequest(`/api/v3/v2-screens/notifications/${btn.dataset.id}/read`, { method: 'POST', body: '{}' });
        await load();
      }));
    } catch (err) {
      renderStateCard(body, { kind: 'error', title: 'تعذر تحميل الإشعارات', message: err.message, onRetry: load });
    }
  };
  content.querySelector('#not-refresh')?.addEventListener('click', load);
  await load();
}

export async function renderSystemSettingsConsole({ content, apiRequest, updateBreadcrumb }) {
  updateBreadcrumb('إعدادات النظام');
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">التهيئة</p><h1 id="page-title">إعدادات النظام والشركة</h1><p id="page-subtitle">إدارة بيانات الشركة، ساعات العمل، وحدود الاعتماد مع تسجيل كل تعديل في سجل التدقيق.</p></div></section>
    <section class="table-card">
      <form id="settings-form" class="inline-form">
        <input id="set-scope" class="toolbar-control" type="text" placeholder="النطاق (مثال: company)" value="company" required>
        <input id="set-key" class="toolbar-control" type="text" placeholder="المفتاح (مثال: working_hours)" required>
        <input id="set-val" class="toolbar-control" type="text" placeholder="القيمة (نص أو JSON)" required>
        <button class="button button-primary" type="submit">حفظ الإعداد</button>
      </form>
      <p id="set-msg" class="inline-error" role="status"></p>
    </section>
    <div id="set-body" class="v2-stack"></div>`;
  const body = content.querySelector('#set-body');
  const msg = content.querySelector('#set-msg');
  const load = async () => {
    renderStateCard(body, { kind: 'loading', title: 'جاري تحميل الإعدادات...' });
    try {
      const data = await apiRequest('/api/v3/v2-screens/settings');
      body.innerHTML = `<section class="table-card">${renderSimpleTable([
        { label: 'النطاق', key: 'scope' },
        { label: 'المفتاح', key: 'setting_key' },
        { label: 'القيمة', render: (r) => `<code>${escapeHtml(JSON.stringify(r.value))}</code>` },
        { label: 'الإصدار', key: 'version' },
        { label: 'آخر تحديث', render: (r) => escapeHtml(formatDateTime(r.updated_at)) }
      ], data.settings, 'لا توجد إعدادات محفوظة بعد.')}</section>`;
    } catch (err) {
      renderStateCard(body, { kind: 'error', title: 'تعذر تحميل الإعدادات', message: err.message, onRetry: load });
    }
  };
  content.querySelector('#settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.textContent = '';
    const scope = content.querySelector('#set-scope').value.trim();
    const settingKey = content.querySelector('#set-key').value.trim();
    const rawVal = content.querySelector('#set-val').value.trim();
    let value = rawVal;
    try { value = JSON.parse(rawVal); } catch { /* store as string */ }
    try {
      await apiRequest('/api/v3/v2-screens/settings', { method: 'POST', body: JSON.stringify({ scope, settingKey, value }) });
      msg.textContent = 'تم حفظ الإعداد بنجاح.';
      await load();
    } catch (err) {
      msg.textContent = err.message;
    }
  });
  await load();
}

export async function renderCutTemplatesConsole({ content, apiRequest, updateBreadcrumb }) {
  updateBreadcrumb('قوالب القص (DXF)');
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">الورشة</p><h1 id="page-title">قوالب القص (DXF)</h1><p id="page-subtitle">استعراض خطط القص المحفوظة وملفات DXF ومشتريات الخامات للورشة.</p></div>
      <div class="page-actions"><button id="ct-refresh" class="button button-quiet" type="button">تحديث</button></div></section>
    <div id="ct-body" class="v2-stack"></div>`;
  const body = content.querySelector('#ct-body');
  const load = async () => {
    renderStateCard(body, { kind: 'loading', title: 'جاري تحميل قوالب القص...' });
    try {
      const data = await apiRequest('/api/v3/v2-screens/cut-templates');
      body.innerHTML = `
        <section class="table-card"><h3>خطط وقوالب القص</h3>${renderSimpleTable([
          { label: 'الخوارزمية', key: 'algorithm_version' },
          { label: 'الحالة', key: 'status' },
          { label: 'الألواح', key: 'sheet_count' },
          { label: 'القطع', key: 'part_count' },
          { label: 'تاريخ الإنشاء', render: (r) => escapeHtml(formatDateTime(r.created_at)) }
        ], data.cutPlans, 'لا توجد خطط قص محفوظة.')}</section>
        <section class="table-card"><h3>مشتريات الورشة</h3>${renderSimpleTable([
          { label: 'المورد', key: 'supplier_name' },
          { label: 'الخامة', key: 'material_name' },
          { label: 'الإجمالي', render: (r) => escapeHtml(formatMoney(r.total_piasters)) },
          { label: 'الحالة', key: 'status' },
          { label: 'التاريخ', render: (r) => escapeHtml(formatDateTime(r.purchased_at)) }
        ], data.workshopPurchases, 'لا توجد مشتريات ورشة.')}</section>`;
    } catch (err) {
      renderStateCard(body, { kind: 'error', title: 'تعذر تحميل قوالب القص', message: err.message, onRetry: load });
    }
  };
  content.querySelector('#ct-refresh')?.addEventListener('click', load);
  await load();
}

export async function renderMaintenanceOrderDetailConsole({ content, apiRequest, updateBreadcrumb, orderId }) {
  updateBreadcrumb('تفاصيل أمر الصيانة');
  if (!orderId) {
    renderStateCard(content, { kind: 'empty', title: 'لم يتم اختيار أمر صيانة', message: 'افتح أي أمر صيانة من شاشة الأرشيف لعرض كروته وترتيب الصور.' });
    return;
  }
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">تفاصيل الأمر</p><h1 id="page-title">تفاصيل أمر الصيانة وترتيب الصور</h1><p id="page-subtitle">اسحب وأفلت الصور لترتيب قبل/بعد وحفظ الترتيب قبل التصدير.</p></div>
      <div class="page-actions"><button id="mod-save-order" class="button button-primary" type="button">حفظ ترتيب الصور</button></div></section>
    <p id="mod-msg" class="inline-error" role="status"></p>
    <div id="mod-body" class="v2-stack"></div>`;
  const body = content.querySelector('#mod-body');
  const msg = content.querySelector('#mod-msg');
  let photosState = [];
  let dragIndex = -1;

  const renderPhotos = () => {
    const host = body.querySelector('#mod-photo-list');
    if (!host) return;
    if (photosState.length === 0) {
      renderStateCard(host, { kind: 'empty', title: 'لا توجد صور مرتبطة بهذا الأمر بعد.' });
      return;
    }
    host.innerHTML = photosState.map((p, idx) => `
      <div class="photo-drag-item" draggable="true" data-index="${idx}">
        <span class="drag-handle" aria-hidden="true">⋮⋮</span>
        <div>
          <strong>${escapeHtml(p.display_name || p.file_id)}</strong>
          <small>الماكينة: ${escapeHtml(p.machine_code)} — الترتيب: ${idx + 1}</small>
        </div>
        <div class="inline-actions">
          <select class="toolbar-control photo-role-select" data-index="${idx}" style="width:110px">
            <option value="before" ${p.role === 'before' ? 'selected' : ''}>قبل</option>
            <option value="after" ${p.role === 'after' ? 'selected' : ''}>بعد</option>
            <option value="attachment" ${p.role === 'attachment' ? 'selected' : ''}>مرفق</option>
          </select>
          <button type="button" class="button button-quiet move-up" data-index="${idx}" ${idx === 0 ? 'disabled' : ''}>▲</button>
          <button type="button" class="button button-quiet move-down" data-index="${idx}" ${idx === photosState.length - 1 ? 'disabled' : ''}>▼</button>
        </div>
      </div>`).join('');

    host.querySelectorAll('.photo-drag-item').forEach((el) => {
      el.addEventListener('dragstart', () => { dragIndex = Number(el.dataset.index); el.classList.add('is-dragging'); });
      el.addEventListener('dragend', () => el.classList.remove('is-dragging'));
      el.addEventListener('dragover', (e) => e.preventDefault());
      el.addEventListener('drop', (e) => {
        e.preventDefault();
        const dropIndex = Number(el.dataset.index);
        if (dragIndex >= 0 && dropIndex >= 0 && dragIndex !== dropIndex) {
          const [moved] = photosState.splice(dragIndex, 1);
          photosState.splice(dropIndex, 0, moved);
          renderPhotos();
        }
      });
    });
    host.querySelectorAll('.photo-role-select').forEach((sel) => {
      sel.addEventListener('change', () => { photosState[Number(sel.dataset.index)].role = sel.value; });
    });
    host.querySelectorAll('.move-up').forEach((btn) => btn.addEventListener('click', () => {
      const i = Number(btn.dataset.index);
      if (i > 0) { [photosState[i - 1], photosState[i]] = [photosState[i], photosState[i - 1]]; renderPhotos(); }
    }));
    host.querySelectorAll('.move-down').forEach((btn) => btn.addEventListener('click', () => {
      const i = Number(btn.dataset.index);
      if (i < photosState.length - 1) { [photosState[i + 1], photosState[i]] = [photosState[i], photosState[i + 1]]; renderPhotos(); }
    }));
  };

  const load = async () => {
    renderStateCard(body, { kind: 'loading', title: 'جاري تحميل تفاصيل أمر الصيانة...' });
    try {
      const data = await apiRequest(`/api/v3/v2-screens/maintenance/orders/${orderId}`);
      photosState = data.photos || [];
      body.innerHTML = `
        <section class="kpi-grid">
          <article class="kpi-card"><span>رقم الأمر</span><strong>${escapeHtml(data.order.order_code)}</strong></article>
          <article class="kpi-card"><span>العميل</span><strong>${escapeHtml(data.order.client_name)}</strong></article>
          <article class="kpi-card"><span>الشهر</span><strong>${escapeHtml(data.order.month)}</strong></article>
          <article class="kpi-card"><span>الكروت</span><strong>${data.cards.length}</strong></article>
        </section>
        <section class="table-card"><h3>ترتيب صور قبل / بعد (سحب وإفلات)</h3><div id="mod-photo-list" class="photo-drag-list"></div></section>
        <section class="table-card"><h3>كروت الماكينات</h3>${renderSimpleTable([
          { label: 'الكود', key: 'machine_code' },
          { label: 'الماكينة', key: 'machine_name' },
          { label: 'المنطقة', key: 'area_name' },
          { label: 'الحالة', key: 'status' }
        ], data.cards, 'لا توجد كروت.')}</section>`;
      renderPhotos();
    } catch (err) {
      renderStateCard(body, { kind: 'error', title: 'تعذر تحميل تفاصيل الأمر', message: err.message, onRetry: load });
    }
  };

  content.querySelector('#mod-save-order')?.addEventListener('click', async () => {
    msg.textContent = '';
    try {
      const items = photosState.map((p, idx) => ({ linkId: p.link_id, role: p.role, position: idx }));
      await apiRequest(`/api/v3/v2-screens/maintenance/orders/${orderId}/photos/reorder`, { method: 'POST', body: JSON.stringify({ items }) });
      msg.textContent = 'تم حفظ ترتيب الصور بنجاح.';
    } catch (err) {
      msg.textContent = err.message;
    }
  });
  await load();
}
