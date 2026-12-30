import { createSupervisorMap } from './supervisor-map.mjs';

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

const SIGNAL_LABELS = Object.freeze({ fresh: 'إشارة حية', delayed: 'متأخرة', stale: 'متوقفة', none: 'بدون إشارة', low_accuracy: 'دقة ضعيفة' });
const MOTION_LABELS = Object.freeze({ moving: 'يتحرك', stationary: 'متوقف', unknown: 'غير معروف' });

export async function renderSupervisorRadarConsole({ content, apiRequest, updateBreadcrumb }) {
  updateBreadcrumb('رادار المشرف');
  content.innerHTML = `
    <section class="page-heading">
      <div>
        <p class="eyebrow">الصيانة الميدانية</p>
        <h1 id="page-title">رادار المشرف ومسارات المندوبين</h1>
        <p id="page-subtitle">متابعة حية للمندوبين، تحليل المسارات، مراجعة مواقع الماكينات، واعتماد زيارات الصيانة.</p>
      </div>
      <div class="page-actions">
        <button id="sup-export-xlsx" class="button button-quiet" type="button">تنزيل Excel المعتمد ↓</button>
        <button id="sup-refresh" class="button button-primary" type="button">تحديث الرادار ↻</button>
      </div>
    </section>
    <div id="sup-overdue-banner" class="sup-warning-banner" hidden></div>
    <div id="sup-subtabs" class="sub-tabs" role="tablist">
      <button type="button" class="sub-tab is-active" data-suptab="map">الخريطة ومسارات المندوبين</button>
      <button type="button" class="sub-tab" data-suptab="reviews">المراجعات والتصحيحات (<span id="sup-reviews-count">0</span>)</button>
    </div>
    <p id="sup-msg" class="inline-error" role="status"></p>
    <div id="sup-map-panel" class="v2-stack">
      <section class="filter-panel sup-controls">
        <label class="filter-field"><span>المندوب</span>
          <select id="sup-rep-select" class="toolbar-control"><option value="">كل المندوبين · نظرة عامة</option></select>
        </label>
        <div class="sup-date-presets">
          <button type="button" class="button button-quiet sup-preset" data-preset="today">النهارده</button>
          <button type="button" class="button button-quiet sup-preset" data-preset="7d">آخر 7 أيام</button>
        </div>
        <label class="filter-field"><span>من</span><input id="sup-from" class="toolbar-control ltr" dir="ltr" lang="en" type="date"></label>
        <label class="filter-field"><span>إلى</span><input id="sup-to" class="toolbar-control ltr" dir="ltr" lang="en" type="date"></label>
        <label class="review-check"><input id="sup-show-sites" type="checkbox" checked> مواقع الصيانة</label>
        <span class="badge" id="sup-points-badge">0 نقاط GPS</span>
      </section>
      <div id="sup-no-gps-banner" class="sup-info-banner" hidden></div>
      <div class="sup-radar-grid">
        <aside class="table-card sup-reps-panel">
          <div class="panel-head"><h3>المندوبون</h3></div>
          <input id="sup-rep-search" class="toolbar-control" type="search" placeholder="بحث باسم المندوب...">
          <div id="sup-reps-list" class="sup-reps-list"></div>
        </aside>
        <section class="table-card sup-map-panel">
          <div id="sup-map-host"></div>
        </section>
      </div>
      <section id="sup-route-analysis" class="v2-stack" hidden></section>
    </div>
    <div id="sup-reviews-panel" class="v2-stack" hidden></div>
    <dialog id="sup-lightbox" class="form-dialog sup-lightbox">
      <section class="record-form">
        <header class="dialog-head">
          <div><p class="eyebrow" id="sup-lb-meta"></p><h2 id="sup-lb-title">معاينة الصورة</h2></div>
          <div class="inline-actions">
            <button id="sup-lb-prev" class="button button-quiet" type="button">السابق</button>
            <button id="sup-lb-next" class="button button-quiet" type="button">التالي</button>
            <button id="sup-lb-close" class="button button-quiet" type="button">إغلاق</button>
          </div>
        </header>
        <div class="sup-lb-stage"><img id="sup-lb-img" alt="معاينة صورة الزيارة"></div>
      </section>
    </dialog>`;

  const msg = content.querySelector('#sup-msg');
  const overdueBanner = content.querySelector('#sup-overdue-banner');
  const noGpsBanner = content.querySelector('#sup-no-gps-banner');
  const repSelect = content.querySelector('#sup-rep-select');
  const fromInput = content.querySelector('#sup-from');
  const toInput = content.querySelector('#sup-to');
  const showSitesChk = content.querySelector('#sup-show-sites');
  const pointsBadge = content.querySelector('#sup-points-badge');
  const repSearch = content.querySelector('#sup-rep-search');
  const repsList = content.querySelector('#sup-reps-list');
  const mapHost = content.querySelector('#sup-map-host');
  const routeAnalysis = content.querySelector('#sup-route-analysis');
  const mapPanel = content.querySelector('#sup-map-panel');
  const reviewsPanel = content.querySelector('#sup-reviews-panel');
  const reviewsCountEl = content.querySelector('#sup-reviews-count');
  const lbDialog = content.querySelector('#sup-lightbox');
  const lbImg = content.querySelector('#sup-lb-img');
  const lbMeta = content.querySelector('#sup-lb-meta');
  const lbTitle = content.querySelector('#sup-lb-title');

  let activeTab = 'map';
  let radarData = null;
  let routeData = null;
  let locationsQueue = [];
  let qaQueue = [];
  let lbPhotos = [];
  let lbIndex = 0;
  let pollTimer = null;

  const map = createSupervisorMap(mapHost, {
    onCopyCoords: (text) => { msg.textContent = `تم نسخ الإحداثيات: ${text}`; }
  });

  const photoObjectUrls = new Map();
  const loadAuthPhoto = async (fileId) => {
    if (photoObjectUrls.has(fileId)) return photoObjectUrls.get(fileId);
    const token = localStorage.getItem('madar-v3-web-token');
    const headers = token ? { authorization: `Bearer ${token}` } : {};
    const res = await fetch(`/api/v3/maintenance/reports/photo-preview?fileId=${encodeURIComponent(fileId)}`, { headers, cache: 'no-store' });
    if (!res.ok) return '';
    const url = URL.createObjectURL(await res.blob());
    photoObjectUrls.set(fileId, url);
    return url;
  };

  const openLightbox = (photos, startIdx) => {
    lbPhotos = photos;
    lbIndex = startIdx;
    const renderSlide = async () => {
      const p = lbPhotos[lbIndex];
      if (!p) return;
      lbTitle.textContent = p.role === 'before' ? 'قبل الصيانة (Before)' : 'بعد الصيانة (After)';
      lbMeta.textContent = `${p.machineCode || ''} · ${formatDateTime(p.createdAt)} · تدوير ${Number(p.rotationAngle ?? 0)}°`;
      lbImg.src = await loadAuthPhoto(p.fileId);
      lbImg.dataset.rotation = String(Number(p.rotationAngle ?? 0));
    };
    void renderSlide();
    lbDialog.showModal();
    content.querySelector('#sup-lb-prev').onclick = () => { lbIndex = (lbIndex - 1 + lbPhotos.length) % lbPhotos.length; void renderSlide(); };
    content.querySelector('#sup-lb-next').onclick = () => { lbIndex = (lbIndex + 1) % lbPhotos.length; void renderSlide(); };
  };
  content.querySelector('#sup-lb-close')?.addEventListener('click', () => lbDialog.close());

  const renderRepsSidebar = () => {
    const q = (repSearch.value || '').trim().toLowerCase();
    const reps = (radarData?.reps || []).filter((r) => !q || String(r.repName).toLowerCase().includes(q));
    if (!reps.length) {
      repsList.innerHTML = '<p class="muted">لا يوجد مندوبون مطابقون.</p>';
      return;
    }
    repsList.innerHTML = reps.map((r) => `
      <button type="button" class="sup-rep-card${repSelect.value === r.repId ? ' is-active' : ''}" data-rep-id="${escapeHtml(r.repId)}">
        <div class="sup-rep-head">
          <strong>${escapeHtml(r.repName)}</strong>
          <span class="badge">${r.onDuty ? 'في الوردية' : 'خارج الوردية'}</span>
        </div>
        <div class="sup-rep-meta">
          <span>${escapeHtml(SIGNAL_LABELS[r.signalStatus] || r.signalStatus)}</span>
          <span>${escapeHtml(MOTION_LABELS[r.motionStatus] || r.motionStatus)}</span>
          <span class="ltr" dir="ltr">${Number(r.speedKmh ?? 0)} km/h</span>
        </div>
        <small class="muted ltr" dir="ltr">${r.lastSignal ? escapeHtml(new Date(r.lastSignal).toLocaleString('sv-SE', { timeZone: 'Africa/Cairo' }).slice(0, 16)) : '—'}</small>
      </button>
    `).join('');
    repsList.querySelectorAll('.sup-rep-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        repSelect.value = btn.dataset.repId;
        void loadRoute();
      });
    });
  };

  const renderRouteAnalysis = () => {
    if (!routeData) {
      routeAnalysis.hidden = true;
      noGpsBanner.hidden = true;
      pointsBadge.textContent = '0 نقاط GPS';
      return;
    }
    pointsBadge.textContent = `${routeData.pointCount} نقاط GPS`;
    const noDataDays = (routeData.days || []).filter((d) => d.dataStatus === 'no_data').map((d) => d.date);
    if (noDataDays.length) {
      noGpsBanner.hidden = false;
      noGpsBanner.innerHTML = `أيام بدون نقاط GPS: <span class="ltr" dir="ltr">${escapeHtml(noDataDays.join(', '))}</span>`;
    } else {
      noGpsBanner.hidden = true;
    }
    const s = routeData.summary;
    const timelineEvents = [];
    for (const day of routeData.days || []) {
      for (const stop of day.stops || []) {
        timelineEvents.push({
          type: 'stop',
          date: day.date,
          time: stop.startedAt,
          lat: stop.lat,
          lng: stop.lng,
          label: `${stop.longStop ? 'توقف طويل' : 'توقف'} (${stop.durationMinutes} دقيقة)`
        });
      }
      for (const gap of day.gaps || []) {
        timelineEvents.push({
          type: 'gap',
          date: day.date,
          time: gap.fromAt,
          label: `فجوة إشارة (${gap.durationMinutes} دقيقة)`
        });
      }
    }
    routeAnalysis.hidden = false;
    routeAnalysis.innerHTML = `
      <section class="table-card">
        <h3>تحليل المسار والفترة</h3>
        <div class="kpi-grid">
          <article class="kpi-card"><span>المسافة المقطوعة</span><strong class="ltr" dir="ltr">${s.distanceKm} km</strong></article>
          <article class="kpi-card"><span>متوسط سرعة الحركة</span><strong class="ltr" dir="ltr">${s.movingAverageKmh} km/h</strong></article>
          <article class="kpi-card"><span>زمن الحركة</span><strong>${s.movingTimeMinutes} دقيقة</strong></article>
          <article class="kpi-card"><span>زمن التوقف</span><strong>${s.stoppedTimeMinutes} دقيقة</strong></article>
          <article class="kpi-card"><span>عدد التوقفات</span><strong>${s.stopCount}</strong></article>
          <article class="kpi-card"><span>نسبة التغطية</span><strong class="ltr" dir="ltr">${s.coveragePercent}%</strong></article>
          <article class="kpi-card"><span>نقاط بلا دقة</span><strong>${s.unknownAccuracyCount}</strong></article>
          <article class="kpi-card"><span>الفجوات</span><strong>${s.gapCount} (${s.gapMinutes} دقيقة)</strong></article>
        </div>
        ${s.gapCount > 0 ? `<p class="sup-warning-banner">تم رصد ${s.gapCount} فجوة اتصال/قفزة غير منطقية بإجمالي ${s.gapMinutes} دقيقة.</p>` : ''}
      </section>
      <section class="table-card">
        <h3>الخط الزمني اليومي</h3>
        <div class="sup-timeline">
          ${timelineEvents.length ? timelineEvents.map((ev) => `
            <button type="button" class="sup-timeline-item" ${ev.lat !== undefined ? `data-lat="${ev.lat}" data-lng="${ev.lng}"` : 'disabled'}>
              <span class="ltr" dir="ltr">${escapeHtml(ev.date)} · ${escapeHtml(formatDateTime(ev.time))}</span>
              <strong>${escapeHtml(ev.label)}</strong>
            </button>
          `).join('') : '<p class="muted">لا توجد توقفات أو فجوات مسجلة في هذه الفترة.</p>'}
        </div>
      </section>`;
    routeAnalysis.querySelectorAll('.sup-timeline-item[data-lat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        map.focusPoint(Number(btn.dataset.lat), Number(btn.dataset.lng));
      });
    });
  };

  const loadRoute = async () => {
    const repId = repSelect.value;
    renderRepsSidebar();
    if (!repId) {
      routeData = null;
      renderRouteAnalysis();
      map.setData({ reps: radarData?.reps || [], locations: radarData?.maintenanceLocations || [], showLocations: showSitesChk.checked, routeDays: [] });
      return;
    }
    try {
      const from = fromInput.value || radarData?.businessDate;
      const to = toInput.value || from;
      routeData = await apiRequest(`/api/v3/supervisor/reps/${encodeURIComponent(repId)}/route?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
      renderRouteAnalysis();
      map.setData({
        reps: (radarData?.reps || []).filter((r) => r.repId === repId),
        locations: radarData?.maintenanceLocations || [],
        showLocations: showSitesChk.checked,
        routeDays: routeData.days || []
      });
    } catch (err) {
      msg.textContent = err.message;
    }
  };

  const renderReviews = () => {
    const totalPending = locationsQueue.length + qaQueue.length;
    reviewsCountEl.textContent = String(totalPending);
    const locHtml = locationsQueue.length ? locationsQueue.map((item) => `
      <article class="card-reason-block" data-loc-id="${escapeHtml(item.id)}">
        <div class="card-reason-head">
          <strong><span class="ltr" dir="ltr">${escapeHtml(item.machineCode)}</span> · ${escapeHtml(item.machineName)}</strong>
          <span class="muted">${escapeHtml(item.clientName)} · ${escapeHtml(item.areaName)}</span>
        </div>
        <div class="sup-loc-compare">
          <div><span>الموقع الحالي:</span> <span class="ltr" dir="ltr">${item.currentLocation ? `${item.currentLocation.lat.toFixed(5)}, ${item.currentLocation.lng.toFixed(5)}` : 'غير محدد'}</span></div>
          <div><span>المقترح:</span> <span class="ltr" dir="ltr">${item.proposedLocation ? `${item.proposedLocation.lat.toFixed(5)}, ${item.proposedLocation.lng.toFixed(5)} (±${item.proposedLocation.accuracy ?? '—'}m)` : '—'}</span></div>
        </div>
        <div class="card-reason-form">
          <input type="text" class="toolbar-control sup-loc-reason is-full" placeholder="ملاحظة قرار الموقع (اختياري)">
          <button type="button" class="button button-primary sup-loc-approve" data-id="${escapeHtml(item.id)}">اعتماد الموقع</button>
          <button type="button" class="button button-quiet sup-loc-reject" data-id="${escapeHtml(item.id)}">رفض المقترح</button>
        </div>
      </article>
    `).join('') : '<p class="muted">لا توجد طلبات تصحيح مواقع معلقة.</p>';

    const qaHtml = qaQueue.length ? qaQueue.map((v) => `
      <article class="card-reason-block" data-visit-id="${escapeHtml(v.visitId)}">
        <div class="card-reason-head">
          <label class="review-check">
            <input type="checkbox" class="sup-qa-select" value="${escapeHtml(v.visitId)}">
            <strong><span class="ltr" dir="ltr">${escapeHtml(v.machineCode)}</span> · ${escapeHtml(v.machineName)}</strong>
          </label>
          <span class="muted">${escapeHtml(v.repName)} · <span class="ltr" dir="ltr">${escapeHtml(formatDateTime(v.startedAt))}</span>${v.durationMinutesBetweenPhotos !== null ? ` · المدة بين الصور: ${v.durationMinutesBetweenPhotos} دقيقة` : ''}</span>
        </div>
        <div class="sup-qa-photos">
          ${(v.photos || []).map((p, idx) => `
            <div class="sup-qa-photo">
            <button type="button" class="sup-qa-thumb" data-visit="${escapeHtml(v.visitId)}" data-idx="${idx}">
              <img class="sup-qa-img" data-file-id="${escapeHtml(p.fileId)}" alt="${escapeHtml(p.role)}">
              <span>${p.role === 'before' ? 'قبل' : 'بعد'} (${Number(p.rotationAngle ?? 0)}°)</span>
            </button>
            <small>${escapeHtml(p.reviewDecision === 'reshoot' ? 'مطلوب إعادة تصوير' : p.reviewDecision === 'approve' ? 'صورة معتمدة' : 'بانتظار المراجعة')}</small>
            <button type="button" class="button button-quiet sup-photo-approve" data-link="${escapeHtml(p.linkId)}">اعتماد الصورة</button>
            <button type="button" class="button button-quiet sup-photo-reshoot" data-link="${escapeHtml(p.linkId)}">إعادة تصوير</button>
            </div>
          `).join('') || '<span class="muted">لا توجد صور مرتبطة بالزيارة.</span>'}
        </div>
        ${v.reasonNames?.length ? `<div class="card-reason-list">${v.inspectionItems.map((it) => `<div class="card-reason-item"><strong>${escapeHtml(it.reasonLabel)}</strong>${it.actionLabel ? `<span class="badge">${escapeHtml(it.actionLabel)}</span>` : ''}${it.partLabel ? `<span>${escapeHtml(it.partLabel)}</span>` : ''}${it.detailNote ? `<small class="muted">داخلي: ${escapeHtml(it.detailNote)}</small>` : ''}</div>`).join('')}</div>` : ''}
        ${v.maintenanceLines?.length ? `<div class="muted">الكميات: ${v.maintenanceLines.map((l) => `${escapeHtml(l.reasonLabel)} (${l.quantity} ${l.unit === 'set' ? 'طقم' : 'قطعة'})`).join(' · ')}</div>` : ''}
        <div class="card-reason-form">
          <input type="text" class="toolbar-control sup-qa-reason is-full" placeholder="ملاحظة المراجعة (إجبارية عند طلب إعادة التصوير)">
          <button type="button" class="button button-primary sup-qa-approve" data-id="${escapeHtml(v.visitId)}">اعتماد الزيارة</button>
          <button type="button" class="button button-quiet sup-qa-reshoot" data-id="${escapeHtml(v.visitId)}">طلب إعادة تصوير</button>
        </div>
      </article>
    `).join('') : '<p class="muted">لا توجد زيارات معلقة للمراجعة.</p>';

    reviewsPanel.innerHTML = `
      <section class="table-card">
        <h3>مراجعة مواقع الماكينات (${locationsQueue.length})</h3>
        <div class="v2-stack">${locHtml}</div>
      </section>
      <section class="table-card">
        <div class="panel-head">
          <h3>طابور اعتماد الزيارات (${qaQueue.length})</h3>
          <div class="inline-actions">
            <label class="review-check"><input type="checkbox" id="sup-qa-select-all"> تحديد الكل</label>
            <button type="button" id="sup-qa-approve-all" class="button button-primary">اعتماد جماعي ذرّي</button>
          </div>
        </div>
        <div class="v2-stack">${qaHtml}</div>
      </section>`;

    reviewsPanel.querySelectorAll('.sup-loc-approve, .sup-loc-reject').forEach((btn) => {
      btn.addEventListener('click', async () => {
        msg.textContent = '';
        const card = btn.closest('[data-loc-id]');
        const reason = card?.querySelector('.sup-loc-reason')?.value || '';
        const action = btn.classList.contains('sup-loc-approve') ? 'approve' : 'reject';
        try {
          await apiRequest(`/api/v3/supervisor/corrections/${btn.dataset.id}/${action}`, {
            method: 'POST', body: JSON.stringify({ reason })
          });
          await loadAll();
        } catch (err) { msg.textContent = err.message; }
      });
    });

    reviewsPanel.querySelectorAll('.sup-qa-img[data-file-id]').forEach((img) => {
      void loadAuthPhoto(img.dataset.fileId).then((url) => { if (url) img.src = url; });
    });

    reviewsPanel.querySelectorAll('.sup-qa-thumb').forEach((btn) => {
      btn.addEventListener('click', () => {
        const visit = qaQueue.find((q) => q.visitId === btn.dataset.visit);
        if (visit?.photos?.length) openLightbox(visit.photos, Number(btn.dataset.idx));
      });
    });

    reviewsPanel.querySelectorAll('.sup-qa-approve, .sup-qa-reshoot').forEach((btn) => {
      btn.addEventListener('click', async () => {
        msg.textContent = '';
        const card = btn.closest('[data-visit-id]');
        const reason = card?.querySelector('.sup-qa-reason')?.value || '';
        const decision = btn.classList.contains('sup-qa-approve') ? 'approve' : 'reshoot';
        try {
          await apiRequest(`/api/v3/supervisor/visits/${btn.dataset.id}/review`, {
            method: 'POST', body: JSON.stringify({ decision, reason })
          });
          await loadAll();
        } catch (err) { msg.textContent = err.message; }
      });
    });

    reviewsPanel.querySelectorAll('.sup-photo-approve, .sup-photo-reshoot').forEach((btn) => {
      btn.addEventListener('click', async () => {
        msg.textContent = '';
        const reason = btn.closest('[data-visit-id]')?.querySelector('.sup-qa-reason')?.value || '';
        const decision = btn.classList.contains('sup-photo-approve') ? 'approve' : 'reshoot';
        try {
          await apiRequest(`/api/v3/supervisor/card-photos/${btn.dataset.link}/review`, {
            method: 'POST', body: JSON.stringify({ decision, reason })
          });
          await loadAll();
        } catch (err) { msg.textContent = err.message; }
      });
    });

    const selectAll = reviewsPanel.querySelector('#sup-qa-select-all');
    selectAll?.addEventListener('change', () => {
      reviewsPanel.querySelectorAll('.sup-qa-select').forEach((c) => { c.checked = selectAll.checked; });
    });

    reviewsPanel.querySelector('#sup-qa-approve-all')?.addEventListener('click', async () => {
      msg.textContent = '';
      const visitIds = [...reviewsPanel.querySelectorAll('.sup-qa-select:checked')].map((c) => c.value);
      if (!visitIds.length) { msg.textContent = 'اختر زيارة واحدة على الأقل للاعتماد الجماعي.'; return; }
      try {
        await apiRequest('/api/v3/supervisor/visits/approve-all', {
          method: 'POST', body: JSON.stringify({ visitIds })
        });
        await loadAll();
      } catch (err) { msg.textContent = err.message; }
    });
  };

  const loadAll = async () => {
    msg.textContent = '';
    try {
      const [radar, locRes, qaRes] = await Promise.all([
        apiRequest('/api/v3/supervisor/radar'),
        apiRequest('/api/v3/supervisor/location-confirmations?status=pending'),
        apiRequest('/api/v3/supervisor/qa/queue')
      ]);
      radarData = radar;
      locationsQueue = locRes.items || [];
      qaQueue = qaRes.items || [];
      if (!fromInput.value) fromInput.value = radar.businessDate;
      if (!toInput.value) toInput.value = radar.businessDate;

      const prevRep = repSelect.value;
      repSelect.innerHTML = '<option value="">كل المندوبين · نظرة عامة</option>' +
        (radar.reps || []).map((r) => `<option value="${escapeHtml(r.repId)}">${escapeHtml(r.repName)}</option>`).join('');
      if ((radar.reps || []).some((r) => r.repId === prevRep)) repSelect.value = prevRep;

      if (radar.overdueAttendance?.length) {
        overdueBanner.hidden = false;
        overdueBanner.textContent = `تنبيه انصراف متأخر: ${radar.overdueAttendance.map((o) => `${o.repName} (${o.overdueHours} ساعة)`).join(' · ')}`;
      } else {
        overdueBanner.hidden = true;
      }

      renderReviews();
      await loadRoute();
    } catch (err) {
      msg.textContent = err.message;
    }
  };

  content.querySelectorAll('#sup-subtabs .sub-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.suptab;
      content.querySelectorAll('#sup-subtabs .sub-tab').forEach((b) => b.classList.toggle('is-active', b === btn));
      mapPanel.hidden = activeTab !== 'map';
      reviewsPanel.hidden = activeTab !== 'reviews';
    });
  });

  content.querySelectorAll('.sup-preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      const today = radarData?.businessDate || new Date().toISOString().slice(0, 10);
      if (btn.dataset.preset === 'today') {
        fromInput.value = today;
        toInput.value = today;
      } else {
        const start = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
        fromInput.value = start;
        toInput.value = today;
      }
      void loadRoute();
    });
  });

  repSelect.addEventListener('change', () => void loadRoute());
  fromInput.addEventListener('change', () => void loadRoute());
  toInput.addEventListener('change', () => void loadRoute());
  showSitesChk.addEventListener('change', () => void loadRoute());
  repSearch.addEventListener('input', renderRepsSidebar);
  content.querySelector('#sup-refresh')?.addEventListener('click', () => void loadAll());
  content.querySelector('#sup-export-xlsx')?.addEventListener('click', () => {
    const day = toInput.value || radarData?.businessDate || '';
    window.open(`/api/v3/supervisor/reports/approved-visits.xlsx?day=${encodeURIComponent(day)}`, '_blank', 'noopener');
  });

  await loadAll();
  pollTimer = window.setInterval(() => {
    if (!document.body.contains(content)) { window.clearInterval(pollTimer); return; }
    void loadAll();
  }, 60_000);
}

export async function renderGeneralLedgerConsole({ content, apiRequest, updateBreadcrumb }) {
  updateBreadcrumb('دفتر الأستاذ العام');
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">المحاسبة</p><h1 id="page-title">دفتر الأستاذ العام وميزان المراجعة</h1><p id="page-subtitle">استعراض شجرة الحسابات، الفترات المحاسبية، القيود اليومية، وميزان المراجعة.</p></div>
      <div class="page-actions">
        <input id="gl-month" class="toolbar-control w-140" type="text" placeholder="الشهر YYYY-MM" dir="ltr">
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
        <input id="att-month" class="toolbar-control w-130" type="text" placeholder="YYYY-MM" dir="ltr">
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
  const notificationLabel = (type) => ({
    'quotation.material_price_changed':'تغير سعر خامة لعرض مرسل',
    'quotation.repricing_requires_review':'مسودة تحتاج مراجعة التسعير',
    'quotation.pricing_policy_changed':'تغيرت سياسة تسعير عرض مرسل'
  })[type] || type;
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
          { label: 'النوع', render: (r) => escapeHtml(notificationLabel(r.event_type)) },
          { label: 'التطبيق', key: 'app_code' },
          { label: 'التفاصيل', render: (r) => r.event_type?.startsWith('quotation.') && r.payload?.displayNumber
            ? escapeHtml('عرض '+r.payload.displayNumber+(r.payload.pricePreserved?' · السعر المرسل محفوظ':' · راجع المسودة'))
            : `<code>${escapeHtml(JSON.stringify(r.payload))}</code>` },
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
    <section class="page-heading"><div><p class="eyebrow">التهيئة</p><h1 id="page-title">إعدادات النظام والشركة</h1><p id="page-subtitle">إدارة بيانات الشركة، ساعات العمل، قواعد القرارات والاستثناءات، وحدود الاعتماد مع تسجيل كل تعديل في سجل التدقيق.</p></div></section>
    <section class="table-card">
      <form id="settings-form" class="inline-form">
        <input id="set-scope" class="toolbar-control" type="text" placeholder="النطاق (مثال: company)" value="company" required>
        <input id="set-key" class="toolbar-control" type="text" placeholder="المفتاح (مثال: working_hours)" required>
        <input id="set-val" class="toolbar-control" type="text" placeholder="القيمة (نص أو JSON)" required>
        <button class="button button-primary" type="submit">حفظ الإعداد</button>
      </form>
      <p id="set-msg" class="inline-error" role="status"></p>
    </section>
    <div id="set-body" class="v2-stack"></div>
    <section class="table-card">
      <h3>قواعد القرارات والاستثناءات (الأكثر تخصيصًا أولًا)</h3>
      <p class="muted">الترتيب: طلب (4) ← عميل (3) ← خامة (2) ← فئة (1) ← عام (0). يُرفض تعارض قاعدتين نشطتين بنفس التخصيص والأولوية.</p>
      <form id="rule-form" class="inline-form">
        <input id="rule-key" class="toolbar-control" type="text" value="discount_min_margin_pct" placeholder="مفتاح القاعدة" required>
        <select id="rule-scope" class="toolbar-control">
          <option value="global">عام (0)</option>
          <option value="category">فئة (1)</option>
          <option value="material">خامة (2)</option>
          <option value="client">عميل (3)</option>
          <option value="order">طلب (4)</option>
        </select>
        <input id="rule-ref" class="toolbar-control" type="text" placeholder="المرجع (للاستثناء فقط)">
        <input id="rule-priority" class="toolbar-control" type="number" min="0" max="1000" value="10" placeholder="الأولوية">
        <input id="rule-label" class="toolbar-control" type="text" placeholder="وصف القاعدة" required>
        <input id="rule-value" class="toolbar-control" type="text" value="{&quot;pct&quot;:25}" placeholder="{&quot;pct&quot;:25}" required>
        <button class="button button-primary" type="submit">حفظ القاعدة</button>
      </form>
      <p id="rule-msg" class="muted" role="status"></p>
      <div id="rule-body" class="v2-stack"></div>
    </section>`;
  const body = content.querySelector('#set-body');
  const msg = content.querySelector('#set-msg');
  const ruleBody = content.querySelector('#rule-body');
  const ruleMsg = content.querySelector('#rule-msg');
  const loadRules = async () => {
    try {
      const res = await apiRequest('/api/v3/dashboard/rules');
      ruleBody.innerHTML = renderSimpleTable([
        { label: 'المفتاح', key: 'ruleKey' },
        { label: 'النطاق', render: (r) => `${escapeHtml(r.scopeLevel)} (${r.specificity})` },
        { label: 'المرجع', render: (r) => escapeHtml(r.scopeRef || '—') },
        { label: 'الأولوية', key: 'priority' },
        { label: 'الوصف', key: 'label' },
        { label: 'الحد', render: (r) => `<code>${escapeHtml(JSON.stringify(r.thresholdValue))}</code>` },
        { label: 'الحالة', render: (r) => r.active ? 'نشطة' : 'متوقفة' }
      ], res.rules || [], 'لا توجد قواعد قرارات محفوظة بعد.');
    } catch (err) {
      ruleBody.innerHTML = `<p class="inline-error">${escapeHtml(err.message)}</p>`;
    }
  };
  content.querySelector('#rule-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    ruleMsg.textContent = '';
    const ruleKey = content.querySelector('#rule-key').value.trim();
    const scopeLevel = content.querySelector('#rule-scope').value;
    const scopeRef = content.querySelector('#rule-ref').value.trim() || null;
    const priority = Number(content.querySelector('#rule-priority').value || 0);
    const label = content.querySelector('#rule-label').value.trim();
    let thresholdValue = content.querySelector('#rule-value').value.trim();
    try { thresholdValue = JSON.parse(thresholdValue); } catch { /* keep string */ }
    try {
      await apiRequest('/api/v3/dashboard/rules', {
        method: 'POST',
        body: JSON.stringify({ ruleKey, scopeLevel, scopeRef, priority, label, thresholdValue, active: true })
      });
      ruleMsg.className = 'muted';
      ruleMsg.textContent = 'تم حفظ القاعدة بنجاح.';
      await loadRules();
    } catch (err) {
      ruleMsg.className = 'inline-error';
      ruleMsg.textContent = err.message;
    }
  });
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
  await loadRules();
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
        ${Array.isArray(data.workshopPurchases) && data.workshopPurchases.length ? `<section class="table-card"><h3>مشتريات الورشة</h3>${renderSimpleTable([
          { label: 'المورد', key: 'supplier_name' },
          { label: 'الخامة', key: 'material_name' },
          { label: 'الإجمالي', render: (r) => escapeHtml(formatMoney(r.total_piasters)) },
          { label: 'الحالة', key: 'status' },
          { label: 'التاريخ', render: (r) => escapeHtml(formatDateTime(r.purchased_at)) }
        ], data.workshopPurchases, 'لا توجد مشتريات ورشة.')}</section>` : ''}`;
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
          <small>الماكينة: <span class="ltr" dir="ltr">${escapeHtml(p.machine_code)}</span> — الترتيب: ${idx + 1} — التدوير: <span class="ltr" dir="ltr">${Number(p.rotation_angle ?? 0)}°</span></small>
        </div>
        <div class="inline-actions">
          <select class="toolbar-control photo-role-select" data-index="${idx}">
            <option value="before" ${p.role === 'before' ? 'selected' : ''}>قبل</option>
            <option value="after" ${p.role === 'after' ? 'selected' : ''}>بعد</option>
            <option value="attachment" ${p.role === 'attachment' ? 'selected' : ''}>مرفق</option>
          </select>
          <select class="toolbar-control photo-rotate-select" data-index="${idx}" aria-label="زاوية التدوير">
            <option value="0" ${Number(p.rotation_angle ?? 0) === 0 ? 'selected' : ''}>0°</option>
            <option value="90" ${Number(p.rotation_angle ?? 0) === 90 ? 'selected' : ''}>90°</option>
            <option value="180" ${Number(p.rotation_angle ?? 0) === 180 ? 'selected' : ''}>180°</option>
            <option value="270" ${Number(p.rotation_angle ?? 0) === 270 ? 'selected' : ''}>270°</option>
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
    host.querySelectorAll('.photo-rotate-select').forEach((sel) => {
      sel.addEventListener('change', () => {
        photosState[Number(sel.dataset.index)].rotation_angle = Number(sel.value);
        renderPhotos();
      });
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
      const [data, catalog] = await Promise.all([
        apiRequest(`/api/v3/v2-screens/maintenance/orders/${orderId}`),
        apiRequest('/api/v3/v2-screens/maintenance/catalog').catch(() => ({ reasons: [], actionTypes: [] }))
      ]);
      photosState = data.photos || [];
      const activeReasons = (catalog.reasons || []).filter((r) => r.status === 'active' && r.current_version_id);
      const activeActions = (catalog.actionTypes || []).filter((a) => a.status === 'active');
      const cardReasonsMap = new Map();
      for (const row of data.cardReasons || []) {
        const list = cardReasonsMap.get(row.card_id) || [];
        list.push(row);
        cardReasonsMap.set(row.card_id, list);
      }

      const cardDescriptionsHtml = (data.cards || []).map((card) => {
        const existing = cardReasonsMap.get(card.id) || [];
        const existingRows = existing.map((cr) => `
          <div class="card-reason-item">
            <strong>${escapeHtml(cr.reason_label)}</strong>
            ${cr.action_type_label ? `<span class="badge">${escapeHtml(cr.action_type_label)}</span>` : ''}
            ${cr.part_label ? `<span>المكوّن: ${escapeHtml(cr.part_label)}</span>` : ''}
            ${cr.quantity !== null && cr.quantity !== undefined ? `<span>الكمية: ${escapeHtml(cr.quantity)} ${cr.unit_snapshot === 'set' ? 'طقم' : 'قطعة'}</span>` : ''}
            ${cr.detail_note ? `<small class="muted">ملاحظة داخلية: ${escapeHtml(cr.detail_note)}</small>` : ''}
          </div>`).join('') || '<p class="muted">لا توجد بنود وصف مسجلة لهذا الكارت بعد.</p>';
        return `
          <article class="card-reason-block" data-card-id="${escapeHtml(card.id)}">
            <div class="card-reason-head">
              <strong><span class="ltr" dir="ltr">${escapeHtml(card.machine_code)}</span> · ${escapeHtml(card.machine_name)}</strong>
              <span class="muted">${escapeHtml(card.area_name || '—')}</span>
            </div>
            <div class="card-reason-list">${existingRows}</div>
            <form class="card-reason-form" data-card-id="${escapeHtml(card.id)}">
              <select name="reasonVersionId" class="toolbar-control" required>
                <option value="">اختر السبب...</option>
                ${activeReasons.map((r) => `<option value="${escapeHtml(r.current_version_id)}" data-countable="${r.is_countable ? '1' : '0'}" data-unit="${escapeHtml(r.default_unit || 'piece')}">${escapeHtml(r.label)}${r.is_countable ? ' (يتطلب كمية)' : ''}</option>`).join('')}
              </select>
              <select name="actionTypeId" class="toolbar-control">
                <option value="">نوع الإجراء...</option>
                ${activeActions.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.label)}</option>`).join('')}
              </select>
              <input name="partLabel" class="toolbar-control" type="text" maxlength="200" placeholder="الجزء أو المكوّن (اختياري)">
              <input name="quantity" class="toolbar-control" type="number" step="0.01" min="0.01" placeholder="الكمية">
              <input name="quantityJustification" class="toolbar-control" type="text" placeholder="تبرير تعديل الكمية (عند التعديل)">
              <input name="detailNote" class="toolbar-control is-full" type="text" placeholder="ملاحظة تفصيلية داخلية (مستبعدة من PPTX)">
              <button type="submit" class="button button-primary">حفظ وصف الكارت</button>
            </form>
          </article>`;
      }).join('');

      body.innerHTML = `
        <section class="kpi-grid">
          <article class="kpi-card"><span>رقم الأمر</span><strong class="ltr" dir="ltr">${escapeHtml(data.order.order_code)}</strong></article>
          <article class="kpi-card"><span>العميل</span><strong>${escapeHtml(data.order.client_name)}</strong></article>
          <article class="kpi-card"><span>الشهر</span><strong class="ltr" dir="ltr">${escapeHtml(data.order.month)}</strong></article>
          <article class="kpi-card"><span>الكروت</span><strong>${data.cards.length}</strong></article>
        </section>
        <section class="table-card"><h3>وصف الصيانة المنظّم للكروت</h3><div id="mod-card-reasons" class="v2-stack">${cardDescriptionsHtml || '<p class="muted">لا توجد كروت.</p>'}</div></section>
        <section class="table-card"><h3>ترتيب وتدوير صور قبل / بعد</h3><div id="mod-photo-list" class="photo-drag-list"></div></section>`;
      renderPhotos();

      body.querySelectorAll('.card-reason-form').forEach((form) => {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          msg.textContent = '';
          const cId = form.dataset.cardId;
          const fd = new FormData(form);
          const selOpt = form.querySelector('select[name="reasonVersionId"]')?.selectedOptions?.[0];
          const unitSnapshot = selOpt?.dataset?.countable === '1' ? (selOpt.dataset.unit || 'piece') : null;
          const existingItems = (cardReasonsMap.get(cId) || []).map((cr) => ({
            reasonVersionId: cr.reason_version_id,
            actionTypeId: cr.action_type_id || undefined,
            partLabel: cr.part_label || undefined,
            quantity: cr.quantity ?? undefined,
            unitSnapshot: cr.unit_snapshot || undefined,
            detailNote: cr.detail_note || undefined,
            quantityJustification: cr.quantity_justification || undefined
          }));
          const newItem = {
            reasonVersionId: fd.get('reasonVersionId'),
            actionTypeId: fd.get('actionTypeId') || undefined,
            partLabel: fd.get('partLabel') || undefined,
            quantity: fd.get('quantity') ? Number(fd.get('quantity')) : undefined,
            unitSnapshot: unitSnapshot || undefined,
            quantityJustification: fd.get('quantityJustification') || undefined,
            detailNote: fd.get('detailNote') || undefined
          };
          const merged = [...existingItems.filter((item) => item.reasonVersionId !== newItem.reasonVersionId), newItem];
          try {
            await apiRequest(`/api/v3/v2-screens/maintenance/cards/${cId}/reasons`, {
              method: 'POST',
              body: JSON.stringify({ items: merged })
            });
            await load();
            msg.textContent = 'تم حفظ وصف الصيانة للكارت بنجاح.';
          } catch (err) {
            msg.textContent = err.message;
          }
        });
      });
    } catch (err) {
      renderStateCard(body, { kind: 'error', title: 'تعذر تحميل تفاصيل الأمر', message: err.message, onRetry: load });
    }
  };

  content.querySelector('#mod-save-order')?.addEventListener('click', async () => {
    msg.textContent = '';
    try {
      const items = photosState.map((p, idx) => ({
        linkId: p.link_id,
        role: p.role,
        position: idx,
        rotationAngle: Number(p.rotation_angle ?? 0)
      }));
      await apiRequest(`/api/v3/v2-screens/maintenance/orders/${orderId}/photos/reorder`, { method: 'POST', body: JSON.stringify({ items }) });
      msg.textContent = 'تم حفظ ترتيب وتدوير الصور بنجاح.';
    } catch (err) {
      msg.textContent = err.message;
    }
  });
  await load();
}

const ACTION_MEANING_LABELS = Object.freeze({
  observation: 'ملاحظة',
  assessment: 'فحص وتقييم',
  required_work: 'يتطلب تنفيذ عمل',
  executed_work: 'عمل تم تنفيذه',
  blocker: 'عائق'
});

export async function renderMaintenanceCatalogConsole({ content, apiRequest, updateBreadcrumb }) {
  updateBreadcrumb('أسباب الأعطال والإجراءات');
  let activeSubTab = 'reasons';
  let statusFilter = 'active';
  content.innerHTML = `
    <section class="page-heading">
      <div><p class="eyebrow">الصيانة الميدانية</p><h1 id="page-title">دليل أسباب الأعطال والإجراءات</h1><p id="page-subtitle">إدارة التصنيفات الـ 7 وأنواع الإجراءات الـ 5 وأسباب الأعطال (تعطيل فقط دون حذف نهائي).</p></div>
      <div class="page-actions"><button id="mc-refresh" class="button button-quiet" type="button">تحديث</button></div>
    </section>
    <div id="mc-subtabs" class="sub-tabs" role="tablist">
      <button type="button" class="sub-tab is-active" data-subtab="reasons">الأسباب (نشط / معطّل)</button>
      <button type="button" class="sub-tab" data-subtab="categories">التصنيفات الرئيسية</button>
      <button type="button" class="sub-tab" data-subtab="actions">أنواع الإجراءات</button>
    </div>
    <p id="mc-msg" class="inline-error" role="status"></p>
    <div id="mc-body" class="v2-stack"></div>`;
  const body = content.querySelector('#mc-body');
  const msg = content.querySelector('#mc-msg');

  const load = async () => {
    renderStateCard(body, { kind: 'loading', title: 'جاري تحميل دليل الأعطال والإجراءات...' });
    try {
      const data = await apiRequest('/api/v3/v2-screens/maintenance/catalog');
      if (activeSubTab === 'reasons') {
        const filtered = (data.reasons || []).filter((r) => statusFilter === 'all' || r.status === statusFilter);
        body.innerHTML = `
          <section class="table-card">
            <h3>إضافة / تحديث سبب عطل</h3>
            <form id="mc-reason-form" class="mc-reason-grid">
              <label class="mc-field"><span>التصنيف الرئيسي</span>
                <select name="categoryId" class="toolbar-control" required>
                  ${(data.categories || []).filter((c) => c.status === 'active').map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.label)}</option>`).join('')}
                </select>
              </label>
              <label class="mc-field"><span>الكود الإنجليزي</span>
                <input name="code" class="toolbar-control ltr" dir="ltr" type="text" placeholder="led_driver_fault" required>
              </label>
              <label class="mc-field"><span>وصف السبب بالعربية</span>
                <input name="label" class="toolbar-control" type="text" placeholder="وصف السبب بالعربية" required>
              </label>
              <label class="mc-field"><span>دلالة السبب</span>
                <select name="actionMeaning" class="toolbar-control">
                  <option value="required_work">يتطلب تنفيذ عمل</option>
                  <option value="executed_work">عمل تم تنفيذه</option>
                  <option value="assessment">فحص وتقييم</option>
                  <option value="observation">ملاحظة</option>
                  <option value="blocker">عائق</option>
                </select>
              </label>
              <label class="mc-field"><span>الوحدة الافتراضية</span>
                <select name="defaultUnit" class="toolbar-control">
                  <option value="piece">قطعة (piece)</option>
                  <option value="set">طقم (set)</option>
                </select>
              </label>
              <div class="mc-field mc-field-actions">
                <label class="review-check"><input type="checkbox" name="isCountable"> يحتاج كمية إجبارية</label>
                <button type="submit" class="button button-primary">حفظ السبب</button>
              </div>
            </form>
          </section>
          <section class="table-card">
            <div class="panel-head">
              <h3>قائمة الأسباب (${filtered.length})</h3>
              <select id="mc-status-filter" class="toolbar-control mc-status-filter" aria-label="تصفية حالة الأسباب">
                <option value="active" ${statusFilter === 'active' ? 'selected' : ''}>النشطة فقط</option>
                <option value="inactive" ${statusFilter === 'inactive' ? 'selected' : ''}>المعطّلة فقط</option>
                <option value="all" ${statusFilter === 'all' ? 'selected' : ''}>الكل</option>
              </select>
            </div>
            ${renderSimpleTable([
            { label: 'الكود', key: 'code' },
            { label: 'السبب', key: 'label' },
            { label: 'التصنيف', key: 'category_label' },
            { label: 'الدلالة', render: (r) => escapeHtml(ACTION_MEANING_LABELS[r.action_meaning] || '—') },
            { label: 'كمية', render: (r) => r.is_countable ? (r.default_unit === 'set' ? 'نعم (طقم)' : 'نعم (قطعة)') : 'لا' },
            { label: 'الإصدار', key: 'current_version' },
            { label: 'الحالة', render: (r) => r.status === 'active' ? 'نشط' : 'معطّل' },
            { label: 'إجراء', render: (r) => `<button type="button" class="button button-quiet mc-toggle-reason" data-id="${escapeHtml(r.id)}" data-cat="${escapeHtml(r.category_id)}" data-code="${escapeHtml(r.code)}" data-label="${escapeHtml(r.label)}" data-meaning="${escapeHtml(r.action_meaning || '')}" data-countable="${r.is_countable ? '1' : '0'}" data-unit="${escapeHtml(r.default_unit || 'piece')}" data-next="${r.status === 'active' ? 'inactive' : 'active'}">${r.status === 'active' ? 'تعطيل' : 'تفعيل'}</button>` }
          ], filtered, 'لا توجد أسباب مطابقة.')}</section>`;
        body.querySelector('#mc-status-filter')?.addEventListener('change', (e) => { statusFilter = e.target.value; void load(); });
        body.querySelector('#mc-reason-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          msg.textContent = '';
          const fd = new FormData(e.currentTarget);
          const isCountable = fd.get('isCountable') === 'on';
          try {
            await apiRequest('/api/v3/v2-screens/maintenance/catalog/reasons', {
              method: 'POST',
              body: JSON.stringify({
                categoryId: fd.get('categoryId'),
                code: fd.get('code'),
                label: fd.get('label'),
                actionMeaning: fd.get('actionMeaning'),
                isCountable,
                defaultUnit: isCountable ? fd.get('defaultUnit') : null,
                status: 'active'
              })
            });
            await load();
            msg.textContent = 'تم حفظ السبب وتحديث الإصدار.';
          } catch (err) { msg.textContent = err.message; }
        });
        body.querySelectorAll('.mc-toggle-reason').forEach((btn) => btn.addEventListener('click', async () => {
          msg.textContent = '';
          try {
            await apiRequest('/api/v3/v2-screens/maintenance/catalog/reasons', {
              method: 'POST',
              body: JSON.stringify({
                id: btn.dataset.id,
                categoryId: btn.dataset.cat,
                code: btn.dataset.code,
                label: btn.dataset.label,
                actionMeaning: btn.dataset.meaning || null,
                isCountable: btn.dataset.countable === '1',
                defaultUnit: btn.dataset.countable === '1' ? btn.dataset.unit : null,
                status: btn.dataset.next
              })
            });
            await load();
          } catch (err) { msg.textContent = err.message; }
        }));
      } else if (activeSubTab === 'categories') {
        body.innerHTML = `
          <section class="table-card"><h3>إضافة / تعديل تصنيف رئيسي</h3>
            <form id="mc-cat-form" class="card-reason-form">
              <input name="code" class="toolbar-control" type="text" placeholder="كود إنجليزي (مثال: signage_frame)" required>
              <input name="label" class="toolbar-control" type="text" placeholder="اسم التصنيف بالعربية" required>
              <button type="submit" class="button button-primary">حفظ التصنيف</button>
            </form>
          </section>
          <section class="table-card"><h3>التصنيفات الرئيسية (${(data.categories || []).length})</h3>${renderSimpleTable([
            { label: 'الكود', key: 'code' },
            { label: 'الاسم', key: 'label' },
            { label: 'الحالة', render: (r) => r.status === 'active' ? 'نشط' : 'معطّل' },
            { label: 'إجراء', render: (r) => `<button type="button" class="button button-quiet mc-toggle-cat" data-id="${escapeHtml(r.id)}" data-code="${escapeHtml(r.code)}" data-label="${escapeHtml(r.label)}" data-next="${r.status === 'active' ? 'inactive' : 'active'}">${r.status === 'active' ? 'تعطيل' : 'تفعيل'}</button>` }
          ], data.categories, 'لا توجد تصنيفات.')}</section>`;
        body.querySelector('#mc-cat-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          try {
            await apiRequest('/api/v3/v2-screens/maintenance/catalog/categories', { method: 'POST', body: JSON.stringify({ code: fd.get('code'), label: fd.get('label'), status: 'active' }) });
            await load();
          } catch (err) { msg.textContent = err.message; }
        });
        body.querySelectorAll('.mc-toggle-cat').forEach((btn) => btn.addEventListener('click', async () => {
          try {
            await apiRequest('/api/v3/v2-screens/maintenance/catalog/categories', { method: 'POST', body: JSON.stringify({ id: btn.dataset.id, code: btn.dataset.code, label: btn.dataset.label, status: btn.dataset.next }) });
            await load();
          } catch (err) { msg.textContent = err.message; }
        }));
      } else {
        body.innerHTML = `
          <section class="table-card"><h3>إضافة / تعديل نوع إجراء</h3>
            <form id="mc-act-form" class="card-reason-form">
              <input name="code" class="toolbar-control" type="text" placeholder="كود إنجليزي (مثال: calibration)" required>
              <input name="label" class="toolbar-control" type="text" placeholder="اسم نوع الإجراء بالعربية" required>
              <button type="submit" class="button button-primary">حفظ الإجراء</button>
            </form>
          </section>
          <section class="table-card"><h3>أنواع الإجراءات (${(data.actionTypes || []).length})</h3>${renderSimpleTable([
            { label: 'الكود', key: 'code' },
            { label: 'الاسم', key: 'label' },
            { label: 'الحالة', render: (r) => r.status === 'active' ? 'نشط' : 'معطّل' },
            { label: 'إجراء', render: (r) => `<button type="button" class="button button-quiet mc-toggle-act" data-id="${escapeHtml(r.id)}" data-code="${escapeHtml(r.code)}" data-label="${escapeHtml(r.label)}" data-next="${r.status === 'active' ? 'inactive' : 'active'}">${r.status === 'active' ? 'تعطيل' : 'تفعيل'}</button>` }
          ], data.actionTypes, 'لا توجد أنواع إجراءات.')}</section>`;
        body.querySelector('#mc-act-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          try {
            await apiRequest('/api/v3/v2-screens/maintenance/catalog/action-types', { method: 'POST', body: JSON.stringify({ code: fd.get('code'), label: fd.get('label'), status: 'active' }) });
            await load();
          } catch (err) { msg.textContent = err.message; }
        });
        body.querySelectorAll('.mc-toggle-act').forEach((btn) => btn.addEventListener('click', async () => {
          try {
            await apiRequest('/api/v3/v2-screens/maintenance/catalog/action-types', { method: 'POST', body: JSON.stringify({ id: btn.dataset.id, code: btn.dataset.code, label: btn.dataset.label, status: btn.dataset.next }) });
            await load();
          } catch (err) { msg.textContent = err.message; }
        }));
      }
    } catch (err) {
      renderStateCard(body, { kind: 'error', title: 'تعذر تحميل دليل الأعطال', message: err.message, onRetry: load });
    }
  };

  content.querySelectorAll('#mc-subtabs .sub-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeSubTab = btn.dataset.subtab;
      content.querySelectorAll('#mc-subtabs .sub-tab').forEach((b) => b.classList.toggle('is-active', b === btn));
      void load();
    });
  });
  content.querySelector('#mc-refresh')?.addEventListener('click', load);
  await load();
}
