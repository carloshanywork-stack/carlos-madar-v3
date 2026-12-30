import { collapseStationaryGpsJitter, splitGpsTrackSegments } from './gps-track-presentation.mjs';
import { createCommandSourceStatus, formatCommandSourceTime } from './command-source-status.mjs';
import {
  renderStateCard,
  renderSupervisorRadarConsole,
  renderGeneralLedgerConsole,
  renderPurchasesConsole,
  renderAttendanceConsole,
  renderTechnicianWorkspaceConsole,
  renderPhotoReviewConsole,
  renderArchiveEmployeesConsole,
  renderNotificationsConsole,
  renderSystemSettingsConsole,
  renderCutTemplatesConsole,
  renderMaintenanceOrderDetailConsole,
  renderMaintenanceCatalogConsole
} from './v2-screens.mjs';
import {
  appendTargetsPanel,
  appendWorkshopErpPanels,
  appendInventoryErpPanels,
  appendServiceExpensesPanel,
  appendOpsErpPanels
} from './erp-panels.mjs';
import {
  renderV5WorkflowsPanel,
  attachGlobalSearchResults,
  applyTableColumnPreferences
} from './v5-workflows.mjs';

async function applySavedTablePrefs(tableKey, tableEl) {
  if (!tableEl || !state.profile) return;
  try {
    if (!state.tablePrefsCache) {
      const ov = await apiRequest('/api/v3/v5/overview');
      state.tablePrefsCache = Array.isArray(ov?.tablePreferences) ? ov.tablePreferences : [];
    }
    const pref = state.tablePrefsCache.find((p) => p.table_key === tableKey);
    if (pref && Array.isArray(pref.columns_json) && pref.columns_json.length) {
      applyTableColumnPreferences(tableEl, pref.columns_json);
    }
  } catch {
    /* Non-blocking UI preference read */
  }
}
import {
  FORBIDDEN_SECTION_MESSAGE,
  LEGACY_SECTION_MAP,
  SESSION_EXPIRED_MESSAGE,
  buildRoutePath,
  getRoleEntry,
  parseRouteOrderId,
  parseRouteTarget,
  roleDeniedMessage
} from './navigation.mjs';

function erpPanelContext() {
  return {
    apiRequest,
    fmtEgp,
    showToast,
    openSimpleActionDialog,
    isAdmin: state.profile?.role === 'admin',
    permissionCodes: state.profile?.permissionCodes ?? [],
    inventoryOverview: state.inventoryOverview
  };
}

const root = document.querySelector('#app');
const dialog = document.querySelector('#form-dialog');
const machineHistoryDialog = document.querySelector('#machine-history-dialog');
const machineHistoryTitle = document.querySelector('#machine-history-title');
const machineHistoryContent = document.querySelector('#machine-history-content');
const form = document.querySelector('#record-form');
const formFields = document.querySelector('#form-fields');
const formError = document.querySelector('#form-error');
const submitRecord = document.querySelector('#submit-record');

document.querySelector('#machine-history-close')?.addEventListener('click', () => machineHistoryDialog.close());

const SESSION_TOKEN_KEY = 'madar-v3-web-token';
const ACTIVE_SECTION_KEY = 'madar-v3-web-section';
const NAV_OPEN_SECTIONS_KEY = 'madar-v3-web-nav-open';

const ROLE_LABELS = Object.freeze({ admin: 'مالك', operations: 'موظف ورشة', rep: 'مندوب' });

const MADAR_LOGO_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="12" cy="12" r="4.5"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/></svg>`;

const NAV_ICONS = {
  overview: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>',
  quotations: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>',
  invoices: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 2h16v20l-3-2-3 2-2-2-2 2-3-2-3 2V2z"/><path d="M8 7h8M8 11h8M8 15h4"/></svg>',
  workshop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
  treasury: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/></svg>',
  inventory: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"/><path d="M3 8l9 5 9-5M12 13v9"/></svg>',
  payroll: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/></svg>',
  clients: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 21h18M5 21V7l7-4 7 4v14"/><path d="M9 11h2M13 11h2M9 15h2M13 15h2"/></svg>',
  areas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2"/></svg>',
  sites: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 9l9-6 9 6v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9z"/><path d="M9 21V12h6v9"/></svg>',
  machines: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="8" y="8" width="8" height="5"/><path d="M8 17h8"/></svg>',
  cycles: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
  reports: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 3v18h18"/><path d="M7 15l4-4 4 3 5-6"/></svg>',
  gps: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>',
  admin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 2l7 4v6c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-4z"/></svg>',
  health: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></svg>',
  notifications: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
  decisions: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
  purchases: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.6 12.4a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 2-1.6L22 7H6"/></svg>',
  accounting: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 4a2 2 0 0 1 2-2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M15 2v5h5M8 12h8M8 16h5"/></svg>',
  attendance: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>',
  photos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-4 4-2-2-4 4"/></svg>',
  technician: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 20a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6"/><circle cx="12" cy="7" r="4"/></svg>',
  archive: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8"/><path d="M10 12h4"/></svg>',
  templates: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12"/></svg>'
};

const DIRECTORY = {
  clients: { label: 'العملاء', icon: 'ع', singular: 'عميل', subtitle: 'هويات العملاء المعتمدة في دليل V3.' },
  areas: { label: 'المناطق', icon: 'م', singular: 'منطقة', subtitle: 'نطاقات الخدمة مرتبطة بعميل واحد.' },
  sites: { label: 'المواقع', icon: 'و', singular: 'موقع', subtitle: 'أماكن الماكينات داخل المناطق.' },
  machines: { label: 'الماكينات', icon: 'ك', singular: 'ماكينة', subtitle: 'أكواد الماكينات الحالية ومواقعها.' }
};

const state = {
  token: null,
  profile: null,
  hub: 'directory',
  section: 'directory',
  entity: 'clients',
  inventoryTab: 'stock',
  inventoryOverview: null,
  maintenanceCycles: [],
  maintenanceCycleReferences: null,
  maintenanceCycleOperations: Object.create(null),
  adminTab: 'users',
  adminCursor: null,
  adminCursorStack: [],
  adminPage: null,
  adminAppCode: '',
  adminDeviceStatus: '',
  adminConflictState: 'pending',
  adminApprovalState: 'pending',
  adminAuditEntityType: '',
  adminDiagnosticStatus: 'new',
  adminDiagnosticAppCode: 'all',
  adminReleaseStatus: 'all',
  adminReleaseAppCode: 'all',
  adminRole: '',
  adminSearch: '',
  reportMonth: (() => {
    const parts = new Intl.DateTimeFormat('en', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
    return parts.find((p) => p.type === 'year').value + '-' + parts.find((p) => p.type === 'month').value;
  })(),
  reportKind: 'pdf',
  reportClientId: '',
  reportClients: [],
  reportCandidates: null,
  reportListRequest: 0,
  reportCandidateRequest: 0,
  reportVersions: [],
  reportPreview: null,
  reportPhotoObserver: null,
  reportPhotoUrls: new Set(),
  gpsServiceDate: new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }),
  gpsEmployeeId: '',
  gpsPlayback: null,
  gpsSessionId: '',
  gpsRouteProposal: null,
  search: '',
  clientId: '',
  areaId: '',
  cursor: null,
  cursorStack: [],
  page: null,
  clients: [],
  areas: [],
  sites: [],
  theme: localStorage.getItem('madar-v3-theme') === 'dark' ? 'dark' : 'light'
};

const themeIcon = () => state.theme === 'dark' ? '☼' : '◐';
document.documentElement.dataset.theme = state.theme;

function showToast(message, error = false) {
  document.querySelector('.toast')?.remove();
  const toast = document.createElement('div');
  toast.className = `toast${error ? ' is-error' : ''}`;
  toast.setAttribute('role', error ? 'alert' : 'status');
  toast.textContent = message;
  document.body.append(toast);
  window.setTimeout(() => toast.remove(), 4200);
}

function expireSession(message = SESSION_EXPIRED_MESSAGE) {
  const hadSession = Boolean(state.token || state.profile);
  state.token = null;
  state.profile = null;
  localStorage.removeItem(SESSION_TOKEN_KEY);
  localStorage.removeItem(ACTIVE_SECTION_KEY);
  closeSidebar(false);
  if (!hadSession) return;
  if (window.history?.replaceState) window.history.replaceState({}, '', '/');
  renderLogin(message);
}

async function apiRequest(path, options = {}) {
  const headers = new Headers(options.headers ?? {});
  const hadToken = Boolean(state.token);
  if (state.token) headers.set('authorization', `Bearer ${state.token}`);
  if (options.body) headers.set('content-type', 'application/json');
  const response = await fetch(path, { ...options, headers, cache: 'no-store' });
  let body;
  try { body = await response.json(); } catch { body = {}; }
  if (!response.ok) {
    const detail = body?.error?.message || body?.error?.code || 'تعذر إكمال الطلب.';
    const error = new Error(detail);
    error.status = response.status;
    error.code = body?.error?.code || null;
    error.details = body?.error?.details ?? null;
    const isAuthAttempt = String(path).startsWith('/api/v3/auth/sessions')
      || String(path).startsWith('/api/v3/auth/devices/approve-by-code')
      || String(path).startsWith('/api/v3/setup/');
    if (response.status === 401 && hadToken && !isAuthAttempt) {
      expireSession(SESSION_EXPIRED_MESSAGE);
    }
    throw error;
  }
  return body;
}

async function authorizedFetch(path, options = {}) {
  const headers = new Headers(options.headers ?? {});
  if (state.token) headers.set('authorization', `Bearer ${state.token}`);
  const response = await fetch(path, { ...options, headers, cache: 'no-store' });
  if (response.status === 401 && state.token) expireSession(SESSION_EXPIRED_MESSAGE);
  return response;
}

async function downloadInvoicePdf(invoiceId, documentNumber, version) {
  if (window.madarPreviewMode) throw new Error('إنشاء PDF غير متاح في المعاينة المعزولة.');
  const versionQuery = Number.isSafeInteger(version) && version > 0 ? `?version=${version}` : '';
  const response = await authorizedFetch(`/api/v3/sales/invoices/${encodeURIComponent(invoiceId)}/pdf${versionQuery}`);
  if (!response.ok) {
    let body = {};
    try { body = await response.json(); } catch { body = {}; }
    throw new Error(body?.error?.message || body?.error?.code || 'تعذر تحميل ملف PDF للفاتورة.');
  }
  const blob = await response.blob();
  if (!blob.size) throw new Error('ملف الفاتورة الناتج فاضي.');
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = `MADAR-V3-${documentNumber || invoiceId}${versionQuery ? `-v${version}` : ''}.pdf`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
  showToast(`تم تجهيز PDF الفاتورة ${documentNumber || ''}${versionQuery ? ` · الإصدار ${version}` : ''} بنفس رقمها.`);
}

async function downloadAuthorizedFile(path, filename, successMessage) {
  const response = await authorizedFetch(path);
  if (!response.ok) {
    let body = {};
    try { body = await response.json(); } catch { body = {}; }
    throw new Error(body?.error?.message || body?.error?.code || 'تعذر تجهيز الملف.');
  }
  const blob = await response.blob();
  if (!blob.size) throw new Error('الملف الناتج فاضي.');
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
  if (successMessage) showToast(successMessage);
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('تعذر قراءة الملف المختار.'));
    reader.readAsDataURL(file);
  });
}

function formatBase64Bytes(size) {
  const value = Number(size) || 0;
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} م.ب`;
  if (value >= 1024) return `${Math.round(value / 1024)} ك.ب`;
  return `${value} بايت`;
}

async function downloadLinkedInvoiceFile(file, invoiceId) {
  return downloadLinkedFile(file,'sales_invoice',invoiceId);
}

// Retain only retry identifiers. File bytes remain in memory and must be
// selected again after a reload. The server owns and validates progress.
const fileTransferAttempts = new Map();
function fileTransferAttempt(scope) {
  const key = 'madar-v3-file-attempt:' + JSON.stringify([state.profile?.userId || '', ...scope]);
  let id = fileTransferAttempts.get(key);
  if (!id) {
    try { id = localStorage.getItem(key); } catch { /* storage may be unavailable */ }
  }
  if (!id) {
    id = crypto.randomUUID();
    try { localStorage.setItem(key, id); } catch { /* keep the current in-memory attempt */ }
  }
  fileTransferAttempts.set(key, id);
  return { id, clear() {
    fileTransferAttempts.delete(key);
    try { localStorage.removeItem(key); } catch { /* storage may be unavailable */ }
  } };
}

async function downloadLinkedFile(file,entityType,entityId) {
  if (!file?.downloadable || !file.fileId) throw new Error('الملف غير متاح للتنزيل قبل قبول فحصه والتحقق من موقعه.');
  const attempt = fileTransferAttempt(['download', entityType, entityId, file.fileId]);
  const transfer = await apiRequest('/api/v3/files/downloads', {
    method: 'POST',
    body: JSON.stringify({
      operationId: attempt.id, fileId: file.fileId,
      entityType, entityId
    })
  });
  const chunks = [];
  let offset = 0;
  while (offset < Number(file.byteSize)) {
    const size = Math.min(256 * 1024, Number(file.byteSize) - offset);
    const response = await authorizedFetch('/api/v3/files/downloads/' + encodeURIComponent(transfer.transferId) +
      '/chunks?entityType=' + encodeURIComponent(entityType) + '&entityId=' + encodeURIComponent(entityId) +
      '&offset=' + offset + '&size=' + size);
    if (!response.ok) throw new Error('تعذر تنزيل جزء من الملف المرفق.');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length || bytes.length > size) throw new Error('استجابة جزء الملف غير صالحة.');
    chunks.push(bytes);
    offset += bytes.length;
  }
  const blob = new Blob(chunks, { type: 'application/octet-stream' });
  if (file.sha256) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
    const actual = Array.from(digest, (part) => part.toString(16).padStart(2, '0')).join('');
    if (actual !== file.sha256) throw new Error('بصمة الملف المنزّل غير مطابقة.');
  }
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = file.displayName || file.fileId;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  attempt.clear();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
}

async function uploadInvoiceAttachment(file, invoiceId) {
  return uploadLinkedFile(file, 'sales_invoice', invoiceId, 'attachment');
}

async function uploadLinkedFile(file, entityType, entityId, role) {
  if (window.madarPreviewMode) throw new Error('رفع الملفات غير متاح في المعاينة المعزولة. لم يُرسل أي ملف.');
  if (!(file instanceof File) || file.size > 50 * 1024 * 1024) throw new Error('حجم الملف يتجاوز الحد المحلي 50 ميجابايت.');
  if (!globalThis.crypto?.subtle) throw new Error('حساب بصمة الملف غير متاح في هذا المتصفح.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const expectedSha256 = Array.from(digest, (part) => part.toString(16).padStart(2, '0')).join('');
  const nameDigest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(file.name)));
  const nameHash = Array.from(nameDigest, (part) => part.toString(16).padStart(2, '0')).join('');
  const attempt = fileTransferAttempt(['upload', entityType, entityId, role, expectedSha256, nameHash]);
  const linkAttempt = fileTransferAttempt(['link', entityType, entityId, role, expectedSha256, nameHash]);
  const transfer = await apiRequest('/api/v3/files/transfers', {
    method: 'POST',
    body: JSON.stringify({
      operationId: attempt.id, expectedSha256,
      expectedBytes: file.size, displayName: file.name
    })
  });
  if (['failed', 'cancelled'].includes(transfer.state)) {
    attempt.clear();
    linkAttempt.clear();
    throw new Error('جلسة الرفع السابقة اتقفلت. أعد اختيار الملف لبدء جلسة جديدة.');
  }
  for (let offset = Number(transfer.completedBytes) || 0; offset < bytes.length;) {
    const chunk = bytes.subarray(offset, Math.min(offset + 256 * 1024, bytes.length));
    const response = await authorizedFetch('/api/v3/files/transfers/' + encodeURIComponent(transfer.transferId) + '/chunks', {
      method: 'PUT', headers: { 'content-type': 'application/octet-stream', 'upload-offset': String(offset) }, body: chunk
    });
    let body = {};
    try { body = await response.json(); } catch { /* API error below */ }
    if (!response.ok) throw new Error(body?.error?.message || 'تعذر رفع جزء الملف.');
    const nextOffset = Number(body.completedBytes);
    if (!Number.isSafeInteger(nextOffset) || nextOffset <= offset || nextOffset > bytes.length) {
      throw new Error('موضع استكمال رفع الملف غير صالح.');
    }
    offset = nextOffset;
  }
  const completed = await apiRequest('/api/v3/files/transfers/' + encodeURIComponent(transfer.transferId) + '/complete', { method: 'POST' });
  if (!completed.fileId) throw new Error('اكتمل الرفع دون معرّف ملف صالح.');
  const linked = await apiRequest('/api/v3/files/' + encodeURIComponent(completed.fileId) + '/links', {
    method: 'POST',
    body: JSON.stringify({
      operationId: linkAttempt.id, entityType,
      entityId, role, displayPosition: 0
    })
  });
  attempt.clear();
  linkAttempt.clear();
  return linked;
}

async function openInvoiceFilesDialog(invoiceId, documentNumber) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const dialog = document.createElement('div');
  dialog.className = 'modal-card';
  dialog.innerHTML = '<h3>مرفقات الفاتورة ' + escapeHtmlSafe(documentNumber || '') + '</h3>' +
    '<p class="muted">تُحفظ الملفات مشفرة محليًا. الملف يظل محجوزًا للتنزيل حتى قبول فحص المحتوى والتحقق من موقع التخزين.</p>' +
    '<div data-role="files"><p class="muted">جاري تحميل المرفقات...</p></div>' +
    '<label><span>إضافة مستند أو إيصال</span><input data-role="upload" class="input" type="file"></label>' +
    '<p class="inline-error" data-role="error" hidden></p>' +
    '<div class="v3-toolbar"><button type="button" class="button button-quiet" data-role="close">إغلاق</button></div>';
  backdrop.append(dialog);
  document.body.append(backdrop);
  const filesBox = dialog.querySelector('[data-role="files"]');
  const errorBox = dialog.querySelector('[data-role="error"]');
  dialog.querySelector('[data-role="close"]').addEventListener('click', () => backdrop.remove());
  const refresh = async () => {
    const result = await apiRequest('/api/v3/files/links?entityType=sales_invoice&entityId=' + encodeURIComponent(invoiceId));
    const links = result.links ?? [];
    filesBox.innerHTML = links.length
      ? '<ul class="v3-file-list">' + links.map((file) =>
        '<li><span>' + escapeHtmlSafe(file.displayName || file.fileId) + ' — ' +
        escapeHtmlSafe(file.scanState) + ' (' + escapeHtmlSafe(file.byteSize) + ' بايت)</span>' +
        (file.downloadable ? '<button type="button" class="button button-quiet" data-file-id="' +
          escapeHtmlSafe(file.fileId) + '" data-file-name="' + escapeHtmlSafe(file.displayName || '') +
          '" data-file-size="' + escapeHtmlSafe(file.byteSize) + '" data-file-downloadable="' +
          escapeHtmlSafe(file.downloadable) + '">تنزيل</button>' : '<span class="muted">محجوز حتى الفحص</span>') + '</li>'
      ).join('') + '</ul>'
      : '<p class="muted">لا توجد ملفات مرفقة بعد.</p>';
    filesBox.querySelectorAll('[data-file-id]').forEach((button) => button.addEventListener('click', async () => {
      try {
        await downloadLinkedInvoiceFile({
          fileId: button.dataset.fileId, displayName: button.dataset.fileName,
          byteSize: Number(button.dataset.fileSize), downloadable: button.dataset.fileDownloadable === 'true'
        }, invoiceId);
      } catch (error) {
        errorBox.textContent = error.message || 'تعذر تنزيل الملف.';
        errorBox.hidden = false;
      }
    }));
  };
  try { await refresh(); } catch (error) {
    filesBox.innerHTML = '<p class="inline-error">' + escapeHtmlSafe(error.message) + '</p>';
  }
  dialog.querySelector('[data-role="upload"]').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.disabled = true;
    errorBox.hidden = true;
    try {
      await uploadInvoiceAttachment(file, invoiceId);
      event.target.value = '';
      showToast('تم رفع المرفق وربطه بالفاتورة؛ حالته محجوزة حتى الفحص.');
      await refresh();
    } catch (error) {
      errorBox.textContent = error.message || 'تعذر رفع المرفق.';
      errorBox.hidden = false;
    } finally {
      event.target.disabled = false;
    }
  });
}

async function resendInvoiceManually(invoiceId, documentNumber) {
  if (window.madarPreviewMode) throw new Error('إرسال الفاتورة غير متاح في المعاينة المعزولة. لم يُرسل أي شيء.');
  const result = await apiRequest(`/api/v3/sales/invoices/${encodeURIComponent(invoiceId)}/resend`, { method: 'POST' });
  showToast(`تم تسجيل إعادة إرسال الفاتورة ${documentNumber || result.documentNumber || ''} (إرسال يدوي محلي).`);
  return result;
}

function normalizeLocalizedDigits(value) {
  return String(value).replace(/[٠-٩۰-۹]/g, (digit) => {
    const code = digit.charCodeAt(0);
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
  });
}

function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function renderLogin(message = '') {
  state.token = null;
  state.profile = null;
  root.innerHTML = `
    <main class="login-screen">
      <section class="login-aside">
        <div class="brand"><span class="brand-mark">${MADAR_LOGO_SVG}</span><div><div class="brand-name">MADAR V3</div><div class="brand-subtitle">إدارة مستقلة لعملياتك</div></div></div>
        <div class="hero-copy"><p class="eyebrow">نسخة محلية للمراجعة</p><h1>كل الشغل<br>في مدار واحد</h1><p>مساحة عربية موحدة لإدارة العمل اليومي، بهوية مستقلة وبيانات V3 فقط.</p></div>
        <div class="login-footnote">بيئة V3 محلية · الاتصال الخارجي متوقف</div>
      </section>
      <section class="login-panel">
        <form id="login-form" class="login-card">
          <p class="eyebrow">أهلًا بيك</p><h2>تسجيل الدخول</h2>
          <p>استخدم حسابًا معتمدًا في بيئة MADAR V3 المحلية.</p>
          <div class="field"><label for="login">اسم المستخدم</label><input id="login" name="login" dir="ltr" autocomplete="username" required maxlength="160" placeholder="اكتب اسم المستخدم" class="ltr-input"></div>
          <div class="field"><label for="password">كلمة المرور</label><input id="password" name="password" type="password" dir="ltr" autocomplete="current-password" required maxlength="256" placeholder="اكتب كلمة المرور" class="ltr-input"></div>
          <p id="login-error" class="login-error" role="alert"></p>
          <button class="button button-primary button-full" type="submit">دخول إلى مدار <span aria-hidden="true">←</span></button>
          <div class="login-tip login-note">لو دي أول مرة، هيظهر إعداد أول أدمن بعد تهيئة قاعدة V3 المحلية.</div>
        </form>
      </section>
    </main>`;
  document.querySelector('#login-error').textContent = message;
  document.querySelector('#login-form').addEventListener('submit', login);
}

function renderFirstAdmin(message = '') {
  root.innerHTML = `
    <main class="login-screen">
      <section class="login-aside">
        <div class="brand"><span class="brand-mark">${MADAR_LOGO_SVG}</span><div><div class="brand-name">MADAR V3</div><div class="brand-subtitle">إعداد محلي لأول استخدام</div></div></div>
        <div class="hero-copy"><p class="eyebrow">بدء آمن</p><h1>أول خطوة<br>في مدار V3</h1><p>أنشئ حساب الأدمن الأول لقاعدة V3 المحلية. بيتوقف الإعداد بعد إنشاء الحساب.</p></div>
        <div class="login-footnote">حساب منفصل · جهاز ويب محلي واحد</div>
      </section>
      <section class="login-panel">
        <form id="first-admin-form" class="login-card">
          <p class="eyebrow">إعداد أول أدمن</p><h2>أنشئ حسابك</h2>
          <p>الجهاز الحالي هيتعتمد لحساب الأدمن الأول فقط.</p>
          <div class="field"><label for="first-login">اسم المستخدم</label><input id="first-login" name="login" autocomplete="username" required maxlength="160"></div>
          <div class="field"><label for="first-password">كلمة مرور جديدة</label><input id="first-password" name="password" type="password" autocomplete="new-password" minlength="12" maxlength="256" required><small>12 حرف على الأقل</small></div>
          <div class="field"><label for="password-confirmation">تأكيد كلمة المرور</label><input id="password-confirmation" name="passwordConfirmation" type="password" autocomplete="new-password" minlength="12" maxlength="256" required></div>
          <p id="setup-error" class="login-error" role="alert"></p>
          <button class="button button-primary button-full" type="submit">إنشاء حساب الأدمن</button>
          <div class="login-tip login-note">الإعداد متاح مرة واحدة فقط على قاعدة V3 المحلية.</div>
        </form>
      </section>
    </main>`;
  const form = document.querySelector('#first-admin-form');
  document.querySelector('#setup-error').textContent = message;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    const errorNode = document.querySelector('#setup-error');
    const values = new FormData(form);
    if (values.get('password') !== values.get('passwordConfirmation')) {
      errorNode.textContent = 'كلمتا المرور مش متطابقتين.';
      return;
    }
    submit.disabled = true;
    submit.textContent = 'جاري إنشاء الحساب…';
    errorNode.textContent = '';
    try {
      await apiRequest('/api/v3/setup/admin', {
        method: 'POST',
        body: JSON.stringify({
          login: values.get('login'),
          password: values.get('password'),
          passwordConfirmation: values.get('passwordConfirmation'),
          installationId: getInstallationId()
        })
      });
      renderLogin('تم إعداد أول أدمن. سجّل الدخول بنفس البيانات.');
      document.querySelector('#login').value = values.get('login');
      document.querySelector('#password').focus();
    } catch (error) {
      errorNode.textContent = error.message;
      submit.disabled = false;
      submit.textContent = 'إنشاء حساب الأدمن';
    }
  });
}

async function login(event) {
  event.preventDefault();
  const submit = event.currentTarget.querySelector('button[type="submit"]');
  const errorNode = document.querySelector('#login-error');
  submit.disabled = true;
  submit.textContent = 'جاري التحقق…';
  errorNode.textContent = '';
  const values = new FormData(event.currentTarget);
  try {
    const result = await apiRequest('/api/v3/auth/sessions', {
      method: 'POST',
      body: JSON.stringify({
        login: values.get('login'), password: values.get('password'), appCode: 'web',
        platform: 'web', installationId: getInstallationId()
      })
    });
    if (result.status === 'device_pending') {
      errorNode.textContent = 'الجهاز غير معتمد بعد (' + result.deviceId + '). أدخل كود الاعتماد (PIN) أو اعتمده من لوحة الأجهزة:';
      let pinBox = document.querySelector('#device-pin-box');
      if (!pinBox) {
        pinBox = document.createElement('div');
        pinBox.id = 'device-pin-box';
        pinBox.className = 'field';
        pinBox.innerHTML = '<label for="device-pin-input">كود اعتماد الجهاز</label><div class="inline-actions"><input id="device-pin-input" type="password" inputmode="numeric" placeholder="أدخل كود اعتماد الجهاز" autocomplete="off"><button id="device-pin-submit" type="button" class="button button-primary">اعتماد ودخول</button></div>';
        errorNode.after(pinBox);
      }
      const pinBtn = pinBox.querySelector('#device-pin-submit');
      pinBtn.onclick = async () => {
        const codeVal = pinBox.querySelector('#device-pin-input').value.trim();
        if (!codeVal) { errorNode.textContent = 'أدخل كود اعتماد الجهاز أولاً.'; return; }
        pinBtn.disabled = true;
        try {
          const approved = await apiRequest('/api/v3/auth/devices/approve-by-code', {
            method: 'POST',
            body: JSON.stringify({
              login: values.get('login'),
              password: values.get('password'),
              appCode: 'web',
              platform: 'web',
              installationId: getInstallationId(),
              deviceId: result.deviceId,
              approvalCode: codeVal
            })
          });
          if (approved.status === 'authenticated' && approved.accessToken) {
            state.token = approved.accessToken;
            localStorage.setItem(SESSION_TOKEN_KEY, approved.accessToken);
            const { profile } = await apiRequest('/api/v3/auth/me');
            const outcome = await completeWebSignIn(profile);
            if (!outcome.ok) {
              state.token = null;
              state.profile = null;
              localStorage.removeItem(SESSION_TOKEN_KEY);
              errorNode.textContent = outcome.message;
            }
          }
        } catch (err) {
          errorNode.textContent = err.message;
        } finally {
          pinBtn.disabled = false;
        }
      };
      return;
    }
    if (result.status !== 'authenticated' || typeof result.accessToken !== 'string') {
      errorNode.textContent = 'تعذر إنشاء جلسة دخول للحساب.';
      return;
    }
    state.token = result.accessToken;
    localStorage.setItem(SESSION_TOKEN_KEY, result.accessToken);
    const { profile } = await apiRequest('/api/v3/auth/me');
    const outcome = await completeWebSignIn(profile);
    if (!outcome.ok) {
      state.token = null;
      state.profile = null;
      localStorage.removeItem(SESSION_TOKEN_KEY);
      errorNode.textContent = outcome.message;
      return;
    }
  } catch (error) {
    state.token = null;
    state.profile = null;
    localStorage.removeItem(SESSION_TOKEN_KEY);
    errorNode.textContent = error.message;
  } finally {
    if (document.body.contains(submit)) {
      submit.disabled = false;
      submit.innerHTML = 'دخول إلى مدار <span aria-hidden="true">←</span>';
    }
  }
}

async function completeWebSignIn(profile, options = {}) {
  const entry = getRoleEntry(profile);
  if (!entry) return { ok: false, message: roleDeniedMessage(profile) };
  state.profile = profile;
  const permissions = profile.permissionCodes ?? [];
  if (profile.role !== 'operations' && permissions.includes('directory.manage')) {
    await loadReferenceLists();
  }
  const routeTarget = parseRouteTarget(window.location);
  const orderId = parseRouteOrderId(window.location);
  if (orderId) state.selectedOrderDetailId = orderId;
  await openResolvedSection(routeTarget || entry.section, {
    replace: true,
    initial: options.initial === true
  });
  return { ok: true };
}

function getInstallationId() {
  const key = 'madar-v3-web-installation';
  let id = localStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(key, id);
  }
  return id;
}

function canManageDecisions() {
  const profile = state.profile;
  if (!profile || profile.role !== 'admin') return false;
  const permissions = profile.permissionCodes ?? [];
  return permissions.includes('approvals.manage') || permissions.includes('conflicts.manage');
}

async function refreshDecisionBadge() {
  const button = document.querySelector('#topbar-decisions');
  if (!button || !canManageDecisions()) return;
  try {
    const data = await apiRequest('/api/v3/dashboard/overview');
    const count = Number(data?.operations?.pending_approvals ?? 0) + Number(data?.operations?.pending_conflicts ?? 0);
    const badge = button.querySelector('#topbar-decisions-count');
    if (badge) {
      badge.hidden = count <= 0;
      badge.textContent = count > 0 ? count.toLocaleString('en-US') : '';
    }
    button.setAttribute('aria-label', count > 0 ? `القرارات المعلقة (${count})` : 'القرارات المعلقة');
  } catch {
    /* Decision source unavailable: keep the counter hidden instead of guessing. */
  }
}

function findPageSearchInput() {
  const candidates = [...document.querySelectorAll('.content input[type="search"], #filters input[type="search"], .page-heading input[type="search"]')];
  return candidates.find((element) => element.getClientRects().length > 0 && !element.hidden) || null;
}

function bindTopbarSearch() {
  const input = document.querySelector('#topbar-search');
  const form = document.querySelector('#topbar-search-form');
  if (!input) return;
  input.addEventListener('input', () => {
    const pageSearch = findPageSearchInput();
    if (!pageSearch) return;
    pageSearch.value = input.value;
    pageSearch.dispatchEvent(new Event('input', { bubbles: true }));
  });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    input.value = '';
    const pageSearch = findPageSearchInput();
    if (pageSearch) {
      pageSearch.value = '';
      pageSearch.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  form?.addEventListener('submit', (event) => {
    const pageSearch = findPageSearchInput();
    if (pageSearch && input.value.trim() && document.activeElement !== input) {
      event.preventDefault();
      pageSearch.focus();
    }
  });
  attachGlobalSearchResults(form, input, {
    apiRequest,
    onSelectResult: (entityType) => {
      if (entityType === 'workshop_order') void openResolvedSection('workshop');
      else if (entityType === 'client') void openResolvedSection('clients');
      else if (entityType === 'invoice') void openResolvedSection('invoices');
      else if (entityType === 'quotation') void openResolvedSection('quotations');
      else if (entityType === 'machine') void openResolvedSection('machines');
    }
  });
}

function openSidebar() {
  const sidebar = document.querySelector('#sidebar');
  if (!sidebar) return;
  sidebar.classList.add('is-open');
  const backdrop = document.querySelector('#sidebar-backdrop');
  if (backdrop) backdrop.hidden = false;
  document.querySelector('#mobile-menu')?.setAttribute('aria-expanded', 'true');
  document.body.classList.add('sidebar-drawer-open');
  document.querySelector('#sidebar-close')?.focus();
}

function closeSidebar(returnFocus = false) {
  const sidebar = document.querySelector('#sidebar');
  if (!sidebar?.classList.contains('is-open')) {
    const backdrop = document.querySelector('#sidebar-backdrop');
    if (backdrop) backdrop.hidden = true;
    document.body.classList.remove('sidebar-drawer-open');
    return;
  }
  sidebar.classList.remove('is-open');
  const backdrop = document.querySelector('#sidebar-backdrop');
  if (backdrop) backdrop.hidden = true;
  const menu = document.querySelector('#mobile-menu');
  if (menu) {
    menu.setAttribute('aria-expanded', 'false');
    if (returnFocus) menu.focus();
  }
  document.body.classList.remove('sidebar-drawer-open');
}

function bindShellEvents() {
  document.querySelector('#theme-toggle')?.addEventListener('click', toggleTheme);
  document.querySelector('#logout-button')?.addEventListener('click', logout);
  document.querySelector('#sidebar-notifications')?.addEventListener('click', () => void openResolvedSection('notifications'));
  document.querySelector('#topbar-decisions')?.addEventListener('click', () => {
    state.adminTab = 'approvals';
    void openResolvedSection('admin');
  });
  document.querySelector('#create-button')?.addEventListener('click', () => {
    if (state.section === 'directory') openCreateDialog();
    else if (state.section === 'admin' && state.adminTab === 'users') openAdminUserDialog();
  });
  document.querySelector('#mobile-menu')?.addEventListener('click', openSidebar);
  document.querySelector('#sidebar-close')?.addEventListener('click', () => closeSidebar(true));
  document.querySelector('#sidebar-backdrop')?.addEventListener('click', () => closeSidebar(true));
  document.querySelector('#skip-to-content')?.addEventListener('click', () => {
    document.querySelector('#main-content')?.focus();
  });
  bindTopbarSearch();
  if (canManageDecisions()) void refreshDecisionBadge();
}

function renderWorkspace() {
  const profile = state.profile;
  const isOperations = profile?.role === 'operations';
  const permissions = profile?.permissionCodes ?? [];
  const canDecide = canManageDecisions();
  const themeLabel = state.theme === 'dark' ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن';
  const accountRoleLabel = ROLE_LABELS[profile?.role] || 'مستخدم';
  const accountName = profile?.login || (profile?.role === 'admin' ? 'حساب المالك' : accountRoleLabel);
  const accountAvatar = (profile?.login || (profile?.role === 'operations' ? 'و' : profile?.role === 'rep' ? 'م' : 'م')).slice(0, 1).toUpperCase();
  root.innerHTML = `
    <main class="workspace">
      <button id="skip-to-content" class="skip-link" type="button">تخطي إلى المحتوى</button>
      <div id="sidebar-backdrop" class="sidebar-backdrop" hidden></div>
      <aside id="sidebar" class="sidebar" aria-label="قائمة النظام">
        <div class="sidebar-head">
          <div class="brand"><span class="brand-mark">${MADAR_LOGO_SVG}</span><div><div class="brand-name">MADAR V3</div><div class="brand-subtitle">مساحة تشغيل مستقلة</div></div></div>
          <button id="sidebar-close" class="icon-button sidebar-close" type="button" aria-label="إغلاق القائمة" title="إغلاق القائمة">×</button>
        </div>
        <div class="sidebar-nav"><nav id="directory-nav" class="nav-list" aria-label="قائمة النظام"></nav></div>
        <div class="sidebar-bottom">
          <div class="account-row"><span class="avatar">${escapeHtmlSafe(accountAvatar)}</span><div class="account-meta"><div class="account-name">${escapeHtmlSafe(accountName)}</div><div class="account-role">${escapeHtmlSafe(accountRoleLabel)} · MADAR V3</div></div></div>
          <div class="sidebar-footer-row">
            ${isOperations ? '' : `<button id="sidebar-notifications" class="icon-button" type="button" aria-label="الإشعارات" title="الإشعارات">${NAV_ICONS.notifications}</button>`}
            <button id="logout-button" class="button button-quiet sidebar-logout" type="button">تسجيل الخروج</button>
          </div>
          <details id="sidebar-summary" class="sidebar-summary">
            <summary>ملخص الجلسة</summary>
            <div class="sidebar-summary-body">
              <div class="connection-chip"><span class="connection-dot" aria-hidden="true"></span><span>خدمة V3 محلية · خارج الشبكة</span></div>
              <div class="sidebar-summary-line">الدور: <b>${escapeHtmlSafe(ROLE_LABELS[profile?.role] || 'مستخدم')}</b></div>
              <div class="sidebar-summary-line">الصلاحيات: <b class="font-num">${escapeHtmlSafe(permissions.length)}</b></div>
            </div>
          </details>
        </div>
      </aside>
      <section class="workspace-main">
        <header class="topbar" aria-label="شريط الأدوات">
          <button id="mobile-menu" class="icon-button mobile-menu" type="button" aria-label="فتح القائمة" aria-controls="sidebar" aria-expanded="false">☰</button>
          <form id="topbar-search-form" class="topbar-search" role="search">
            <label class="visually-hidden" for="topbar-search">بحث في الشاشة الحالية</label>
            <span class="topbar-search-icon" aria-hidden="true">⌕</span>
            <input id="topbar-search" type="search" placeholder="ابحث في الشاشة الحالية…" autocomplete="off">
          </form>
          <div class="topbar-actions">
            <button id="topbar-decisions" class="icon-button topbar-decision" type="button" aria-label="القرارات المعلقة" title="القرارات المعلقة" ${canDecide ? '' : 'hidden'}>
              ${NAV_ICONS.decisions}
              <span id="topbar-decisions-count" class="decision-count" hidden></span>
            </button>
            <button id="theme-toggle" class="icon-button" type="button" aria-label="${themeLabel}" title="${themeLabel}" aria-pressed="${state.theme === 'dark'}">${themeIcon()}</button>
          </div>
        </header>
        <div class="context-bar">
          <div id="breadcrumbs" class="breadcrumbs" aria-label="مسار الصفحة"><strong>الرئيسية</strong></div>
          <details id="context-summary" class="context-summary">
            <summary>ملخص الصفحة</summary>
            <div id="context-summary-body" class="context-summary-body"></div>
          </details>
        </div>
        <div id="hub-tabs" class="hub-tabs" role="tablist" aria-label="تبويبات القسم" hidden></div>
        <div class="content" id="main-content" tabindex="-1">
          <div id="service-banner" class="service-banner" hidden><span aria-hidden="true">◷</span><div><strong>البيانات للقراءة فقط في هذه الشاشة</strong><span>إضافة السجلات وتغيير هوية الماكينة متاحان عبر أوامر V3 المعتمدة.</span></div></div>
          <section class="page-heading">
            <div><p class="eyebrow">دليل الصيانة</p><h1 id="page-title">العملاء</h1><p id="page-subtitle"></p></div>
            <button id="create-button" class="button button-primary"><span aria-hidden="true">＋</span> إضافة <span id="create-label">عميل</span></button>
          </section>
          <section id="filters" class="filter-panel" aria-label="تصفية الدليل"></section>
          <section id="results" class="table-card" aria-live="polite"></section>
        </div>
      </section>
    </main>`;
  renderNavigation();
  renderHubTabs();
  bindShellEvents();
  renderActiveSectionSafely();
}


function renderActiveSectionSafely() {
  const content = document.querySelector('.content');
  const openOrderDetail = (orderId) => {
    state.selectedOrderDetailId = orderId;
    state.section = 'maintenance-detail';
    state.hub = 'maintenance-hub';
    syncRoute();
    renderWorkspace();
  };
  const v2Ctx = { content, apiRequest, updateBreadcrumb, openOrderDetail };
  const run = async () => {
    if (state.section === 'inventory') return renderInventoryConsole();
    if (state.section === 'cycles') return renderMaintenanceCyclesConsole();
    if (state.section === 'reports') return renderMaintenanceReports();
    if (state.section === 'gps') return renderGpsConsole();
    if (state.section === 'overview') return renderOverviewConsole();
    if (state.section === 'quotations') return renderQuotationsConsole();
    if (state.section === 'invoices') return renderInvoicesConsole();
    if (state.section === 'payroll') return renderPayrollConsole();
    if (state.section === 'treasury') return renderTreasuryConsole();
    if (state.section === 'workshop') return renderWorkshopConsole();
    if (state.section === 'health') return renderHealthCenterConsole();
    if (state.section === 'supervisor') return renderSupervisorRadarConsole(v2Ctx);
    if (state.section === 'accounting') return renderGeneralLedgerConsole(v2Ctx);
    if (state.section === 'purchases') return renderPurchasesConsole(v2Ctx);
    if (state.section === 'attendance') return renderAttendanceConsole(v2Ctx);
    if (state.section === 'technician') return renderTechnicianWorkspaceConsole(v2Ctx);
    if (state.section === 'photo-review') return renderPhotoReviewConsole(v2Ctx);
    if (state.section === 'archive') return renderArchiveEmployeesConsole({ ...v2Ctx, mode: 'archive' });
    if (state.section === 'employees') return renderArchiveEmployeesConsole({ ...v2Ctx, mode: 'employees' });
    if (state.section === 'archive-employees') return renderArchiveEmployeesConsole(v2Ctx);
    if (state.section === 'notifications') return renderNotificationsConsole(v2Ctx);
    if (state.section === 'settings') return renderSystemSettingsConsole(v2Ctx);
    if (state.section === 'cut-templates') return renderCutTemplatesConsole(v2Ctx);
    if (state.section === 'maintenance-detail') return renderMaintenanceOrderDetailConsole({ ...v2Ctx, orderId: state.selectedOrderDetailId });
    if (state.section === 'maintenance-catalog') return renderMaintenanceCatalogConsole(v2Ctx);
    if (state.section === 'v5-workflows') {
      const tabNames = {
        pricing: 'منشئ عروض الأسعار',
        changes: 'أوامر التغيير والفروق',
        reval: 'إعادة تقييم المخزون',
        shortages: 'عجز الخامات',
        refunds: 'مستحقات رد الأموال',
        attendance: 'الحضور وتصحيحات الرواتب',
        defects: 'حالات العيوب وفقد الشحن',
        merge: 'دمج العملاء وسجل الأرقام',
        prefs: 'تخصيص أعمدة الجداول'
      };
      const initTab = state.v5InitialTab || null;
      const initialMappingKey = state.v5MappingKey || null;
      state.v5InitialTab = null;
      state.v5MappingKey = null;
      updateBreadcrumb(['إدارة التسعير والعمليات', tabNames[initTab] || 'لوحة العمليات']);
      return renderV5WorkflowsPanel(content, {
        apiRequest,
        uploadLinkedFile,
        initialTab: initTab,
        initialMappingKey,
        submitOp: async (...args) => {
          const out = await submitV3SyncOperation(...args);
          if (args[0] === 'ui.table-pref.save') state.tablePrefsCache = null;
          return out;
        },
        profile: state.profile,
        onNotify: (msg) => showToast(msg, false)
      });
    }
    return buildFilters();
  };
  Promise.resolve().then(run).catch((error) => {
    if (content) {
      renderStateCard(content, {
        kind: 'error',
        title: 'تعذر عرض الشاشة الحالية (تم عزل الخطأ)',
        message: error?.message || 'حدث خطأ غير متوقع داخل هذه الشاشة فقط.',
        onRetry: () => renderActiveSectionSafely()
      });
    }
  });
}

function isTypingTarget(target) {
  if (!(target instanceof Element)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function handleGlobalKeys(event) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    const pageSearch = document.querySelector('#directory-search, #admin-search');
    if (pageSearch) pageSearch.focus();
    else document.querySelector('#topbar-search')?.focus();
    return;
  }
  if (event.key === 'Escape' && document.querySelector('#sidebar.is-open')) {
    closeSidebar(true);
    return;
  }
  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !isTypingTarget(event.target)) {
    event.preventDefault();
    document.querySelector('#topbar-search')?.focus();
  }
}

function setTheme(mode) {
  state.theme = mode === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = state.theme;
  localStorage.setItem('madar-v3-theme', state.theme);
  const button = document.querySelector('#theme-toggle');
  if (button) {
    button.textContent = themeIcon();
    button.setAttribute('aria-pressed', String(state.theme === 'dark'));
    const label = state.theme === 'dark' ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن';
    button.setAttribute('aria-label', label);
    button.title = label;
  }
  document.querySelectorAll('.mode-toggle button').forEach((item) => {
    item.classList.toggle('is-active', item.dataset.mode === state.theme);
  });
}

function toggleTheme() {
  setTheme(state.theme === 'dark' ? 'light' : 'dark');
}

const commandSourceStatus = createCommandSourceStatus();

async function logout() {
  try {
    const headers = new Headers();
    if (state.token) headers.set('authorization', `Bearer ${state.token}`);
    await fetch('/api/v3/auth/logout', { method: 'POST', headers, cache: 'no-store' });
  } catch {
    /* The browser session is still cleared locally. */
  }
  state.token = null;
  state.profile = null;
  commandSourceStatus.clear();
  localStorage.removeItem(SESSION_TOKEN_KEY);
  localStorage.removeItem(ACTIVE_SECTION_KEY);
  closeSidebar(false);
  if (window.history?.replaceState) window.history.replaceState({}, '', '/');
  renderLogin('');
  showToast('تم تسجيل الخروج.');
}

function readOpenNavSections() {
  try {
    const raw = JSON.parse(localStorage.getItem(NAV_OPEN_SECTIONS_KEY) || '[]');
    return new Set(Array.isArray(raw) ? raw.filter((value) => typeof value === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeOpenNavSections(openSections) {
  try {
    localStorage.setItem(NAV_OPEN_SECTIONS_KEY, JSON.stringify([...openSections]));
  } catch {
    /* Navigation state is a convenience only. */
  }
}

function getAllowedHubs(profile = state.profile) {
  const perms = profile?.permissionCodes ?? [];
  const has = (code) => perms.includes(code);
  const isAdmin = profile?.role === 'admin';
  const isOperations = profile?.role === 'operations';
  const hubs = [
    {
      id: 'overview',
      icon: 'overview',
      label: 'الرئيسية',
      allowed: isAdmin,
      tabs: []
    },
    {
      id: 'directory',
      icon: 'clients',
      label: 'العملاء والمواقع',
      allowed: isAdmin && has('directory.manage'),
      tabs: [
        { id: 'clients', label: 'العملاء', allowed: true },
        { id: 'areas', label: 'المناطق', allowed: true },
        { id: 'sites', label: 'المواقع', allowed: true },
        { id: 'machines', label: 'الماكينات', allowed: true }
      ]
    },
    {
      id: 'sales',
      icon: 'invoices',
      label: 'المبيعات',
      allowed: isAdmin && (has('finance.manage') || has('users.manage')),
      tabs: [
        { id: 'quotations', label: 'عروض الأسعار', allowed: true },
        { id: 'invoices', label: 'الفواتير والتحصيل', allowed: true }
      ]
    },
    {
      id: 'workshop-hub',
      icon: 'workshop',
      label: 'الورشة والإنتاج',
      allowed: (isAdmin && (has('users.manage') || has('finance.manage'))) || (isOperations && has('workshop.production')),
      tabs: [
        { id: 'workshop', label: 'أوامر الشغل', allowed: true },
        { id: 'cut-templates', label: 'قوالب القص (DXF)', allowed: true },
        { id: 'technician', label: 'مساحة الفني', allowed: true },
        { id: 'v5-workflows', label: 'إدارة التسعير والعمليات', allowed: true }
      ]
    },
    {
      id: 'inventory-hub',
      icon: 'inventory',
      label: 'المخزون والمشتريات',
      allowed: isAdmin && (has('finance.manage') || has('users.manage')),
      tabs: [
        { id: 'inventory', label: 'المخزون والبواقي والعُهد', allowed: has('finance.manage') },
        { id: 'purchases', label: 'المشتريات والموردون', allowed: has('finance.manage') || has('users.manage') }
      ]
    },
    {
      id: 'finance-hub',
      icon: 'treasury',
      label: 'المالية والمحاسبة',
      allowed: isAdmin && (has('finance.manage') || has('users.manage')),
      tabs: [
        { id: 'treasury', label: 'الخزنة', allowed: true },
        { id: 'accounting', label: 'دفتر الأستاذ العام', allowed: true }
      ]
    },
    {
      id: 'maintenance-hub',
      icon: 'cycles',
      label: 'الصيانة الميدانية',
      allowed: isAdmin && (has('maintenance.manage') || has('directory.manage')),
      tabs: [
        { id: 'cycles', label: 'دورات الصيانة', allowed: has('maintenance.manage') },
        { id: 'reports', label: 'التقارير (PDF/PPTX/DOCX)', allowed: has('maintenance.manage') },
        { id: 'photo-review', label: 'مراجعة الصور', allowed: has('maintenance.manage') || has('directory.manage') },
        { id: 'supervisor', label: 'رادار المشرف', allowed: has('maintenance.manage') },
        { id: 'gps', label: 'GPS والمسارات', allowed: has('maintenance.manage') },
        { id: 'archive', label: 'الأرشيف', allowed: has('maintenance.manage') },
        { id: 'maintenance-catalog', label: 'أسباب الأعطال والإجراءات', allowed: has('maintenance.manage') }
      ]
    },
    {
      id: 'hr-hub',
      icon: 'payroll',
      label: 'الموظفون والرواتب',
      allowed: isAdmin && (has('payroll.manage') || has('users.manage') || has('maintenance.manage')),
      tabs: [
        { id: 'employees', label: 'الموظفون', allowed: has('payroll.manage') || has('maintenance.manage') },
        { id: 'attendance', label: 'الحضور والورديات', allowed: has('payroll.manage') || has('users.manage') },
        { id: 'payroll', label: 'الرواتب والسُلف', allowed: has('payroll.manage') || has('users.manage') }
      ]
    },
    {
      id: 'system-hub',
      icon: 'settings',
      label: 'الإدارة والنظام',
      dividerBefore: true,
      allowed: isAdmin,
      tabs: [
        { id: 'notifications', label: 'الإشعارات', allowed: true },
        { id: 'admin', label: 'الحسابات والأجهزة', allowed: has('users.manage') || has('diagnostics.read') },
        { id: 'health', label: 'صحة النظام', allowed: has('users.manage') || has('diagnostics.read') },
        { id: 'settings', label: 'إعدادات الشركة', allowed: has('users.manage') }
      ]
    }
  ];
  return hubs
    .filter((hub) => hub.allowed)
    .map((hub) => ({ ...hub, tabs: hub.tabs.filter((tab) => tab.allowed) }))
    .filter((hub) => hub.id === 'overview' || hub.tabs.length > 0);
}

function resolveSectionAndTab(rawSection, profile = state.profile) {
  const hubs = getAllowedHubs(profile);
  const legacyMap = {
    ...LEGACY_SECTION_MAP,
    'directory': state.entity || 'clients'
  };
  const target = legacyMap[rawSection] || rawSection;
  for (const hub of hubs) {
    if (hub.id === target) {
      return { hubId: hub.id, tabId: hub.tabs[0]?.id ?? null };
    }
    if (hub.tabs.some((tab) => tab.id === target)) {
      return { hubId: hub.id, tabId: target };
    }
  }
  if (target === 'maintenance-detail' && hubs.some((hub) => hub.id === 'maintenance-hub')) {
    return { hubId: 'maintenance-hub', tabId: 'maintenance-detail' };
  }
  const fallbackHub = hubs[0];
  return { hubId: fallbackHub?.id ?? 'overview', tabId: fallbackHub?.tabs[0]?.id ?? null };
}

function isSectionAllowed(rawSection, profile = state.profile) {
  if (typeof rawSection !== 'string' || !rawSection) return true;
  const hubs = getAllowedHubs(profile);
  const target = LEGACY_SECTION_MAP[rawSection] || rawSection;
  if (target === 'directory') return hubs.some((hub) => hub.id === 'directory');
  if (target === 'maintenance-detail') return hubs.some((hub) => hub.id === 'maintenance-hub');
  return hubs.some((hub) => hub.id === target || hub.tabs.some((tab) => tab.id === target));
}

function syncRoute({ replace = false } = {}) {
  if (typeof window === 'undefined' || !window.history) return;
  const section = state.section === 'directory' ? 'directory' : state.section;
  const path = buildRoutePath(section, { entity: state.entity, orderId: state.selectedOrderDetailId });
  if (window.location.pathname + window.location.search === path && !window.location.hash) return;
  try {
    window.history[replace ? 'replaceState' : 'pushState']({ section: state.section, hub: state.hub }, '', path);
  } catch {
    /* History is a convenience; in-memory navigation still works. */
  }
}

async function openResolvedSection(rawSection, options = {}) {
  const entry = getRoleEntry(state.profile);
  const fallbackSection = entry?.section ?? 'overview';
  const requested = typeof rawSection === 'string' && rawSection
    ? rawSection
    : (parseRouteTarget(window.location) || fallbackSection);
  const allowed = isSectionAllowed(requested);
  if (!allowed) window.setTimeout(() => showToast(FORBIDDEN_SECTION_MESSAGE, true), 0);
  const { hubId, tabId } = resolveSectionAndTab(requested);
  state.hub = hubId;
  state.reportPreview = null;
  state.gpsRouteProposal = null;
  const routeOptions = { replace: Boolean(options.fromHistory || options.replace) };
  if (hubId === 'directory') {
    state.section = 'directory';
    state.entity = tabId || 'clients';
    state.search = typeof options.search === 'string' ? options.search : '';
    state.cursor = null;
    state.cursorStack = [];
    state.clientId = '';
    state.areaId = '';
    localStorage.setItem(ACTIVE_SECTION_KEY, state.entity);
    syncRoute(routeOptions);
    renderWorkspace();
    await loadDirectory();
  } else if (tabId === 'admin') {
    localStorage.setItem(ACTIVE_SECTION_KEY, 'admin');
    syncRoute(routeOptions);
    renderWorkspace();
    await enterAdminView(state.adminTab || 'users');
  } else if (tabId === 'inventory') {
    state.section = 'inventory';
    localStorage.setItem(ACTIVE_SECTION_KEY, 'inventory');
    syncRoute(routeOptions);
    renderWorkspace();
    await loadInventoryOverview();
  } else if (tabId === 'cycles') {
    state.section = 'cycles';
    localStorage.setItem(ACTIVE_SECTION_KEY, 'cycles');
    syncRoute(routeOptions);
    renderWorkspace();
    await loadMaintenanceCycles();
  } else {
    state.section = tabId || hubId;
    localStorage.setItem(ACTIVE_SECTION_KEY, state.section);
    syncRoute(routeOptions);
    renderWorkspace();
  }
  closeSidebar(false);
}

async function handleHistoryNavigation() {
  if (!state.token || !state.profile) return;
  const entry = getRoleEntry(state.profile);
  if (!entry) return;
  const target = parseRouteTarget(window.location) || entry.section;
  const orderId = parseRouteOrderId(window.location);
  if (target === 'maintenance-detail' && orderId) state.selectedOrderDetailId = orderId;
  await openResolvedSection(target, { fromHistory: true });
}

function renderHubTabs() {
  const container = document.querySelector('#hub-tabs');
  if (!container) return;
  container.replaceChildren();
  const hubs = getAllowedHubs();
  const activeHub = hubs.find((hub) => hub.id === state.hub)
    || hubs.find((hub) => hub.tabs.some((tab) => tab.id === (state.section === 'directory' ? state.entity : state.section)));
  if (!activeHub || !activeHub.tabs.length) {
    container.hidden = true;
    return;
  }
  const activeTabId = state.section === 'directory' ? state.entity : state.section;
  container.hidden = false;
  for (const tab of activeHub.tabs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isActive = tab.id === activeTabId;
    btn.className = 'hub-tab' + (isActive ? ' is-active' : '');
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(isActive));
    btn.textContent = tab.label;
    btn.addEventListener('click', () => {
      if (tab.id !== activeTabId) void openResolvedSection(tab.id);
    });
    container.append(btn);
  }
}

function renderNavigation() {
  const nav = document.querySelector('#directory-nav');
  if (!nav) return;
  nav.replaceChildren();
  const hubs = getAllowedHubs();
  const currentHubId = state.section === 'maintenance-detail'
    ? 'maintenance-hub'
    : (hubs.find((hub) => hub.id === state.hub)?.id
      ?? hubs.find((hub) => hub.tabs.some((tab) => tab.id === (state.section === 'directory' ? state.entity : state.section)))?.id
      ?? hubs[0]?.id);
  state.hub = currentHubId;

  const makeButton = (hub) => {
    const button = document.createElement('button');
    button.type = 'button';
    const isActive = hub.id === currentHubId;
    button.className = 'nav-button' + (isActive ? ' is-active' : '');
    button.innerHTML = `<span class="nav-glyph">${NAV_ICONS[hub.icon] || ''}</span><span></span>`;
    button.querySelector('span:last-child').textContent = hub.label;
    if (isActive) button.setAttribute('aria-current', 'page');
    button.addEventListener('click', () => void openResolvedSection(hub.id));
    return button;
  };

  for (const hub of hubs) {
    if (hub.dividerBefore && nav.children.length > 0) {
      const divider = document.createElement('hr');
      divider.className = 'nav-divider';
      nav.append(divider);
    }
    nav.append(makeButton(hub));
  }
}

async function enterAdminView(tab = 'users') {
  state.section = 'admin';
  state.adminTab = tab;
  state.adminCursor = null;
  state.adminCursorStack = [];
  renderNavigation();
  renderAdminConsole();
  await loadAdminRecords();
}

function reportKindLabel(kind) {
  return kind === 'docx' ? 'Word (DOCX)' : kind === 'powerpoint' ? 'PowerPoint' : 'PDF';
}

async function renderMaintenanceReports() {
  const content = document.querySelector('.content');
  if (!content) return;
  const createButton = document.querySelector('#create-button');
  if (createButton) createButton.hidden = true;
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">صيانة CIB</p><h1 id="page-title">تقارير الصيانة الشهرية</h1><p id="page-subtitle">راجع كروت الشهر وأنشئ نسخة تقرير ثابتة قابلة للمراجعة.</p></div></section>
    <section class="filter-panel report-filters" aria-label="اختيار الشهر والعميل">
      <label class="filter-field"><span>عميل التقرير</span><select id="report-client" class="toolbar-control"></select></label>
      <label class="filter-field"><span>الشهر</span><input id="report-month" class="toolbar-control" type="text" inputmode="numeric" dir="ltr" lang="en" pattern="[0-9]{4}-(0[1-9]|1[0-2])" placeholder="مثال 2026-12" autocomplete="off" required></label>
      <label class="filter-field"><span>نوع التقرير</span><select id="report-kind" class="toolbar-control"><option value="pdf">نسخة PDF</option><option value="powerpoint">نسخة PowerPoint</option><option value="docx">نسخة Word (DOCX)</option></select></label>
      <button id="report-load" class="button button-quiet" type="button">عرض الإصدارات</button>
      <button id="report-create" class="button button-primary" type="button" disabled>إنشاء مسودة</button>
    </section>
    <p class="console-disclaimer">التنزيل بيُنشئ ملفًا من النسخة المحفوظة، وبيتأكد من صلاحية الصور المختارة وقت التصدير.</p>
    <section id="report-editor" class="table-card report-editor" aria-live="polite"></section>
    <section id="report-results" class="table-card" aria-live="polite"></section>
    <section id="report-preview" class="table-card report-preview" aria-live="polite" hidden></section>`;
  updateBreadcrumb('تقارير الصيانة');
  let clients = [];
  const clientSelect = document.querySelector('#report-client');
  const reportMonthInput = document.querySelector('#report-month');
  clientSelect.append(new Option('اختر عميل CIB', ''));
  reportMonthInput.value = state.reportMonth;
  document.querySelector('#report-kind').value = state.reportKind;
  clientSelect.addEventListener('change', () => { state.reportClientId = clientSelect.value; loadMaintenanceReports().catch(showConsoleError); loadReportCandidates().catch(showConsoleError); });
  reportMonthInput.addEventListener('input', (event) => {
    event.currentTarget.value = normalizeLocalizedDigits(event.currentTarget.value);
  });
  reportMonthInput.addEventListener('change', (event) => {
    state.reportMonth = normalizeLocalizedDigits(event.currentTarget.value).trim();
    event.currentTarget.value = state.reportMonth;
    loadMaintenanceReports().catch(showConsoleError);
    loadReportCandidates().catch(showConsoleError);
  });
  document.querySelector('#report-kind').addEventListener('change', (event) => {
    state.reportKind = event.currentTarget.value;
    loadMaintenanceReports().catch(showConsoleError);
    loadReportCandidates().catch(showConsoleError);
  });
  document.querySelector('#report-load').addEventListener('click', () => loadMaintenanceReports().catch(showConsoleError));
  document.querySelector('#report-create').addEventListener('click', () => createMaintenanceReportDraft().catch(showConsoleError));
  try {
    const result = await apiRequest('/api/v3/maintenance/reports/clients');
    if (!document.querySelector('#report-client')) return;
    state.reportClients = Array.isArray(result.clients) ? result.clients : [];
    clients = state.reportClients;
    for (const client of clients) clientSelect.append(new Option(`${client.code} · ${client.name}`, client.id));
    if (!state.reportClientId || !clients.some((client) => client.id === state.reportClientId)) state.reportClientId = clients[0]?.id ?? '';
    clientSelect.value = state.reportClientId;
  } catch (error) {
    renderConsoleError('#report-results', error);
    return;
  }
  if (!clients.length) {
    renderConsoleMessage('#report-editor', 'لا يوجد عميل CIB نشط في دليل V3 المحلي.');
    renderConsoleMessage('#report-results', 'لا يوجد عميل CIB نشط في دليل V3 المحلي.');
    return;
  }
  await Promise.all([loadMaintenanceReports(), loadReportCandidates()]);
}

async function loadReportCandidates() {
  const editor = document.querySelector('#report-editor');
  if (!editor) return;
  if (!state.reportClientId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(state.reportMonth)) {
    renderConsoleMessage('#report-editor', 'اختار عميل CIB وشهر صالح علشان تظهر اختيارات التقرير.');
    return;
  }
  editor.innerHTML = '<div class="loading-state"><span class="spinner" aria-hidden="true"></span><span>جاري تحميل الزيارات والاختيارات المؤهلة…</span></div>';
  const createButton = document.querySelector('#report-create'); if (createButton) createButton.disabled = true;
  const requestId = ++state.reportCandidateRequest;
  const query = new URLSearchParams({ clientId: state.reportClientId, month: state.reportMonth });
  try {
    const candidates = await apiRequest('/api/v3/maintenance/reports/candidates?' + query);
    if (requestId !== state.reportCandidateRequest || !document.querySelector('#report-editor')) return;
    state.reportCandidates = candidates;
    if (createButton) createButton.disabled = !Array.isArray(candidates.cards) || candidates.cards.length === 0;
    renderReportCandidates();
  } catch (error) {
    if (requestId !== state.reportCandidateRequest) return;
    renderConsoleError('#report-editor', error);
  }
}

function renderReportCandidates() {
  const editor = document.querySelector('#report-editor');
  if (!editor) return;
  state.reportPhotoObserver?.disconnect();
  state.reportPhotoObserver = null;
  for (const url of state.reportPhotoUrls) URL.revokeObjectURL(url);
  state.reportPhotoUrls.clear();
  if ('IntersectionObserver' in window) {
    state.reportPhotoObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        state.reportPhotoObserver?.unobserve(entry.target);
        startReportPhotoPreview(entry.target);
      }
    }, { rootMargin: '160px' });
  }
  editor.replaceChildren();
  const candidates = state.reportCandidates;
  const header = document.createElement('div'); header.className = 'table-head';
  const title = document.createElement('div'); title.className = 'table-title'; title.textContent = `محتوى ${candidates?.client?.name ?? 'التقرير'}`;
  const caption = document.createElement('div'); caption.className = 'table-caption'; caption.textContent = `${candidates?.cards?.length ?? 0} كارت · اختار الصور والأسباب والإجراءات يدويًا`;
  header.append(title, caption); editor.append(header);
  const cards = Array.isArray(candidates?.cards) ? candidates.cards : [];
  if (!cards.length) { renderConsoleMessage('#report-editor', 'مفيش كروت صيانة مسجلة للشهر ده.'); return; }
  const list = document.createElement('div'); list.className = 'report-candidate-list';
  for (const card of cards) {
    const group = document.createElement('article'); group.className = 'report-candidate-card';
    const heading = document.createElement('div'); heading.className = 'report-candidate-heading';
    const name = document.createElement('strong'); name.textContent = `${card.machineCode} · ${card.machineName || 'ماكينة'}`;
    const meta = document.createElement('span'); meta.textContent = `${card.areaName} · ${card.visits.length} زيارة`;
    heading.append(name, meta); group.append(heading);
    appendReportPublicNoteEditor(group, card);
    const available = [
      ...card.photos.map((photo) => ({ kind: 'photo', item: photo, label: `${photo.role === 'before' ? 'قبل' : 'بعد'} · ${photo.displayName} · ${formatBytes(photo.byteSize)}` })),
      ...card.reasons.map((reason) => ({ kind: 'reason', item: reason, label: `${reason.label} · ${formatDateTime(card.visits.find((visit) => visit.visitId === reason.sourceVisitId)?.startedAt)}` })),
      ...card.actions.map((action) => ({ kind: 'action', item: action, label: `${action.label} · ${formatDateTime(card.visits.find((visit) => visit.visitId === action.sourceVisitId)?.startedAt)}` }))
    ];
    if (state.reportKind === 'pdf') {
      available.push(...(card.internalNotes ?? []).map((note) => ({
        kind: 'internal_note', item: note,
        label: `${note.machineCode} · ${String(note.text || note.followUps?.map((item) => item.text).join('، ') || 'متابعة داخلية').slice(0, 180)}`
      })));
    }
    if (!available.length) { const empty = document.createElement('p'); empty.className = 'report-candidate-empty'; empty.textContent = card.visits.length ? 'لا توجد صور مقبولة أو أسباب وإجراءات مسجلة للاختيار.' : 'لا توجد زيارة أو اختيارات مؤهلة.'; group.append(empty); }
    for (const candidate of available) group.append(makeReportCandidateControl(card, candidate.kind, candidate.item, candidate.label));
    list.append(group);
  }
  editor.append(list);
}

function appendReportPublicNoteEditor(group, card) {
  const wrapper = document.createElement('div');
  wrapper.className = 'form-grid';
  const field = document.createElement('label');
  field.className = 'filter-field';
  const caption = document.createElement('span'); caption.textContent = 'الملاحظة العامة (تظهر مرقمة في PDF/Word/PowerPoint)';
  const input = document.createElement('textarea');
  input.className = 'toolbar-control'; input.rows = 2; input.maxLength = 2000;
  input.value = typeof card.publicNote === 'string' ? card.publicNote : '';
  input.setAttribute('aria-label', `الملاحظة العامة لماكينة ${card.machineCode}`);
  field.append(caption, input);
  const action = document.createElement('div');
  action.className = 'inline-actions';
  const save = document.createElement('button'); save.type = 'button'; save.className = 'button button-quiet'; save.textContent = 'حفظ الملاحظة العامة';
  save.addEventListener('click', async () => {
    save.disabled = true;
    try {
      await apiRequest(`/api/v3/maintenance/cards/${encodeURIComponent(card.cardId)}/public-note`, {
        method: 'POST', body: JSON.stringify({ publicNote: input.value })
      });
      showToast('اتحفظت الملاحظة العامة للكارت.');
      await loadReportCandidates();
    } catch (error) {
      showToast(error.message, true);
      if (save.isConnected) save.disabled = false;
    }
  });
  action.append(save);
  wrapper.append(field, action);
  group.append(wrapper);
}

function makeReportCandidateControl(card, kind, item, labelText) {
  const label = document.createElement('label'); label.className = `report-candidate-option is-${kind.replace('_', '-')}`;
  const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.dataset.kind = kind;
  checkbox.dataset.cardId = card.cardId;
  if (kind === 'photo') {
    checkbox.dataset.fileId = item.fileId; checkbox.dataset.sourceType = item.sourceType; checkbox.dataset.sourceId = item.sourceId;
    checkbox.disabled = true;
  } else if (kind === 'reason') {
    checkbox.dataset.reasonVersionId = item.reasonVersionId; checkbox.dataset.sourceVisitId = item.sourceVisitId;
  } else if (kind === 'internal_note') {
    checkbox.dataset.sourceVisitId = item.sourceVisitId;
    checkbox.disabled = true;
  } else {
    checkbox.dataset.actionTypeId = item.actionTypeId; checkbox.dataset.sourceVisitId = item.sourceVisitId;
  }
  const text = document.createElement('span'); text.textContent = `${kind === 'photo' ? 'صورة' : kind === 'reason' ? 'سبب' : kind === 'internal_note' ? 'ملاحظة داخلية بعد مراجعة الصور' : 'إجراء'} · ${labelText}`;
  label.append(checkbox, text);
  if (kind === 'photo') {
    const preview = document.createElement('img');
    preview.className = 'report-photo-thumb'; preview.alt = `معاينة ${item.role === 'before' ? 'صورة قبل الصيانة' : 'صورة بعد الصيانة'}`;
    preview.loading = 'lazy'; preview.dataset.fileId = item.fileId; preview.dataset.sourceType = item.sourceType; preview.dataset.sourceId = item.sourceId;
    const previewStatus = document.createElement('small'); previewStatus.className = 'report-photo-preview-status'; previewStatus.textContent = 'جاري انتظار معاينة الصورة…';
    label.append(preview, previewStatus);
    checkbox.addEventListener('change', () => updateReportInternalNoteAvailability(card.cardId));
    if (state.reportPhotoObserver) state.reportPhotoObserver.observe(preview);
    else startReportPhotoPreview(preview);
  }
  return label;
}

function updateReportInternalNoteAvailability(cardId) {
  const photos = [...document.querySelectorAll('#report-editor input[type="checkbox"][data-kind="photo"]')]
    .filter((input) => input.dataset.cardId === cardId && input.checked);
  const reviewed = photos.length > 0 && photos.every((input) => input.closest('label')?.querySelector('.report-photo-thumb')?.dataset.previewReady === 'true');
  for (const note of document.querySelectorAll('#report-editor input[type="checkbox"][data-kind="internal_note"]')) {
    if (note.dataset.cardId !== cardId) continue;
    if (!reviewed) note.checked = false;
    note.disabled = !reviewed;
  }
}

function startReportPhotoPreview(image) {
  if (image.dataset.loading === 'true' || image.dataset.previewReady === 'true') return;
  image.dataset.loading = 'true';
  const checkbox = image.closest('label')?.querySelector('input[type="checkbox"]');
  const status = image.closest('label')?.querySelector('.report-photo-preview-status');
  const query = new URLSearchParams({ clientId: state.reportClientId, month: state.reportMonth,
    fileId: image.dataset.fileId, sourceType: image.dataset.sourceType, sourceId: image.dataset.sourceId });
  const headers = new Headers();
  if (state.token) headers.set('authorization', `Bearer ${state.token}`);
  fetch('/api/v3/maintenance/reports/photo-preview?' + query, { headers, cache: 'no-store' }).then(async (response) => {
    if (!response.ok) {
      let message = 'تعذرت معاينة الصورة، والاختيار متوقف.';
      try { message = (await response.json())?.error?.message || message; } catch {}
      throw new Error(message);
    }
    const mime = response.headers.get('content-type')?.split(';', 1)[0];
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) throw new Error('صيغة الصورة غير مدعومة للمعاينة.');
    const url = URL.createObjectURL(await response.blob());
    if (!image.isConnected) { URL.revokeObjectURL(url); return; }
    state.reportPhotoUrls.add(url);
    image.onload = () => { image.dataset.previewReady = 'true'; if (checkbox) checkbox.disabled = false; if (status) status.textContent = 'عاين الصورة قبل إضافتها للتقرير.'; updateReportInternalNoteAvailability(checkbox?.dataset.cardId); };
    image.onerror = () => {
      if (checkbox) { checkbox.checked = false; checkbox.disabled = true; }
      if (status) status.textContent = 'فشل عرض الصورة؛ الاختيار متوقف.';
      updateReportInternalNoteAvailability(checkbox?.dataset.cardId);
    };
    image.src = url;
  }).catch((error) => {
    if (status && status.isConnected) status.textContent = error.message || 'تعذرت معاينة الصورة، والاختيار متوقف.';
    if (checkbox) checkbox.disabled = true;
  }).finally(() => { image.dataset.loading = 'false'; });
}

async function loadMaintenanceReports() {
  const results = document.querySelector('#report-results');
  if (!results) return;
  if (!state.reportClientId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(state.reportMonth)) {
    renderConsoleMessage('#report-results', 'اختار عميل CIB وشهر صالح الأول.');
    return;
  }
  results.innerHTML = '<div class="loading-state"><span class="spinner" aria-hidden="true"></span><span>جاري تحميل إصدارات الشهر…</span></div>';
  const requestId = ++state.reportListRequest;
  const query = new URLSearchParams({ clientId: state.reportClientId, month: state.reportMonth, reportKind: state.reportKind });
  try {
    const data = await apiRequest('/api/v3/maintenance/reports?' + query);
    if (requestId !== state.reportListRequest || !document.querySelector('#report-results')) return;
    state.reportVersions = Array.isArray(data.reports) ? data.reports : [];
    renderMaintenanceReportVersions();
  } catch (error) {
    if (requestId !== state.reportListRequest) return;
    renderConsoleError('#report-results', error);
  }
}

function renderMaintenanceReportVersions() {
  const results = document.querySelector('#report-results');
  if (!results) return;
  results.replaceChildren();
  const header = document.createElement('div');
  header.className = 'table-head';
  const title = document.createElement('div'); title.className = 'table-title'; title.textContent = `إصدارات ${state.reportMonth}`;
  const caption = document.createElement('div'); caption.className = 'table-caption';
  caption.textContent = state.reportVersions.length ? `${state.reportVersions.length} نسخة محفوظة` : 'لا توجد نسخ محفوظة لهذا النوع من التقرير.';
  header.append(title, caption); results.append(header);
  if (!state.reportVersions.length) {
    const empty = document.createElement('div'); empty.className = 'empty-state';
    const box = document.createElement('div'); const mark = document.createElement('div'); mark.className = 'empty-mark'; mark.textContent = 'ت';
    const heading = document.createElement('h3'); heading.textContent = 'لسه مفيش نسخة للشهر';
    const note = document.createElement('p'); note.textContent = 'إنشاء المسودة يحفظ snapshot ثابتًا من كروت الشهر والزيارات.';
    box.append(mark, heading, note); empty.append(box); results.append(empty); return;
  }
  const list = document.createElement('div'); list.className = 'console-list';
  for (const report of state.reportVersions) {
    const row = document.createElement('article'); row.className = 'console-row';
    const details = document.createElement('div');
    const heading = document.createElement('strong'); heading.textContent = `إصدار ${report.version} · ${reportKindLabel(report.reportKind)}`;
    const meta = document.createElement('p'); meta.textContent = `الحالة: ${report.status === 'draft' ? 'مسودة' : report.status} · ${formatDateTime(report.createdAt)} · التصدير عند الطلب`;
    details.append(heading, meta);
    const open = document.createElement('button'); open.type = 'button'; open.className = 'button button-quiet'; open.textContent = 'معاينة البيانات';
    open.addEventListener('click', () => openMaintenanceReport(report.reportVersionId).catch(showConsoleError));
    const download = document.createElement('button'); download.type = 'button'; download.className = 'button button-primary'; download.textContent = `تنزيل ${report.reportKind ? reportKindLabel(report.reportKind) : 'التقرير'}`;
    download.addEventListener('click', () => downloadMaintenanceReport(report).catch(showConsoleError));
    row.append(details, open, download); list.append(row);
  }
  results.append(list);
}

async function createMaintenanceReportDraft() {
  if (!state.reportClientId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(state.reportMonth)) {
    showToast('اختار عميل CIB وشهر صالح الأول.', true); return;
  }
  const button = document.querySelector('#report-create');
  button.disabled = true;
  try {
    const selections = collectReportSelections();
    const result = await apiRequest('/api/v3/maintenance/reports', {
      method: 'POST', body: JSON.stringify({
        operationId: crypto.randomUUID(), clientId: state.reportClientId, month: state.reportMonth,
        reportKind: state.reportKind, ...selections
      })
    });
    state.reportPreview = result;
    await loadMaintenanceReports();
    renderMaintenanceReportPreview(result);
    showToast(result.duplicate ? 'المسودة موجودة بالفعل.' : 'اتحفظت نسخة التقرير كمسودة snapshot.');
  } finally {
    if (document.body.contains(button)) button.disabled = false;
  }
}

function collectReportSelections() {
  const photos = []; const reasons = []; const actions = []; const internalNotes = [];
  const positions = new Map();
  const nextPosition = (kind, cardId) => {
    const key = `${kind}:${cardId}`;
    const position = positions.get(key) ?? 0;
    positions.set(key, position + 1);
    return position;
  };
  for (const checkbox of document.querySelectorAll('#report-editor input[type="checkbox"]:checked')) {
    const kind = checkbox.dataset.kind; const cardId = checkbox.dataset.cardId;
    const displayPosition = nextPosition(kind, cardId);
    if (kind === 'photo') photos.push({ fileId: checkbox.dataset.fileId, sourceType: checkbox.dataset.sourceType,
      sourceId: checkbox.dataset.sourceId, displayPosition });
    else if (kind === 'reason') reasons.push({ reasonVersionId: checkbox.dataset.reasonVersionId, cardId,
      sourceVisitId: checkbox.dataset.sourceVisitId, displayPosition });
    else if (kind === 'internal_note') internalNotes.push({ sourceVisitId: checkbox.dataset.sourceVisitId, displayPosition });
    else if (kind === 'action') actions.push({ actionTypeId: checkbox.dataset.actionTypeId, cardId,
      sourceVisitId: checkbox.dataset.sourceVisitId, displayPosition });
  }
  return { selectedPhotos: photos, selectedReasons: reasons, selectedActions: actions, selectedInternalNotes: internalNotes };
}

async function openMaintenanceReport(reportVersionId) {
  const result = await apiRequest(`/api/v3/maintenance/reports/${encodeURIComponent(reportVersionId)}`);
  state.reportPreview = result;
  renderMaintenanceReportPreview(result);
}

async function downloadMaintenanceReport(report) {
  const format = report.reportKind;
  const artifact = format === 'pdf'
    ? { extension: 'pdf', contentType: 'application/pdf', label: 'PDF' }
    : format === 'docx'
      ? { extension: 'docx', contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', label: 'Word' }
      : { extension: 'pptx', contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', label: 'PowerPoint' };
  const headers = new Headers();
  if (state.token) headers.set('authorization', `Bearer ${state.token}`);
  const response = await fetch(`/api/v3/maintenance/reports/${encodeURIComponent(report.reportVersionId)}/export?format=${encodeURIComponent(format)}`, {
    method: 'GET', headers, cache: 'no-store'
  });
  if (!response.ok) {
    let message = 'تعذر تنزيل ملف التقرير.';
    try { message = (await response.json())?.error?.message || message; } catch {}
    throw new Error(message);
  }
  if (response.headers.get('content-type')?.split(';', 1)[0] !== artifact.contentType) throw new Error('صيغة الملف الراجع مش مطابقة لنوع التقرير.');
  const blob = await response.blob();
  if (!blob.size) throw new Error('ملف التقرير الناتج فاضي.');
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = `MADAR-V3-${report.month}-v${report.version}.${artifact.extension}`;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
  showToast(`بدأ تنزيل ${artifact.label}.`);
}

function renderMaintenanceReportPreview(report) {
  const panel = document.querySelector('#report-preview');
  if (!panel) return;
  panel.hidden = false; panel.replaceChildren();
  const snapshot = report.snapshot;
  const data = report.reportKind === 'powerpoint'
    ? snapshot?.powerpointSnapshot
    : report.reportKind === 'docx'
      ? snapshot?.docxSnapshot
      : snapshot?.pdfSnapshot;
  const header = document.createElement('div'); header.className = 'table-head';
  const heading = document.createElement('div'); heading.className = 'table-title';
  heading.textContent = `${reportKindLabel(report.reportKind)} · ${report.month} · إصدار ${report.version}`;
  const status = document.createElement('div'); status.className = 'table-caption';
  status.textContent = `الحالة ${report.status} · الملف بيتولد عند الطلب من النسخة المحفوظة`;
  const download = document.createElement('button'); download.type = 'button'; download.className = 'button button-primary';
  download.textContent = `تنزيل ${reportKindLabel(report.reportKind)}`;
  download.addEventListener('click', () => downloadMaintenanceReport(report).catch(showConsoleError));
  header.append(heading, status, download); panel.append(header);
  if (!data) { const note = document.createElement('p'); note.textContent = 'محتوى النسخة غير متاح.'; panel.append(note); return; }
  const summary = document.createElement('p'); summary.className = 'report-summary';
  summary.textContent = `${data.client?.name ?? 'عميل'} · ${data.month} · ${data.counts?.areas ?? 0} منطقة · ${data.counts?.cards ?? 0} كارت · ${data.counts?.visits ?? 0} زيارة · ${data.counts?.photos ?? 0} صورة مختارة`;
  panel.append(summary);
  const areas = Array.isArray(data.areas) ? data.areas : [];
  for (const area of areas) {
    const section = document.createElement('section'); section.className = 'report-area';
    const areaTitle = document.createElement('h3'); areaTitle.textContent = area.areaName || 'منطقة بدون اسم'; section.append(areaTitle);
    const cards = Array.isArray(area.cards) ? area.cards : [];
    for (const card of cards.slice(0, 60)) {
      const item = document.createElement('article'); item.className = 'report-card';
      const title = document.createElement('strong'); title.textContent = `${card.machineCode ?? 'بدون كود'} · ${card.machineName ?? 'ماكينة'}`;
      item.append(title);
      const visits = Array.isArray(card.visits) ? card.visits : [];
      const visitText = document.createElement('p');
      visitText.textContent = visits.length ? visits.map((visit) => `${visit.outcome} · ${visit.publicReason || 'بدون سبب عام'}`).join(' — ') : 'لا توجد زيارة مسجلة في النسخة.';
      item.append(visitText);
      if (typeof card.publicNote === 'string' && card.publicNote.trim()) {
        const publicNote = document.createElement('p');
        publicNote.textContent = `الملاحظة العامة: ${card.publicNote.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line, index) => `${index + 1}. ${line}`).join(' / ')}`;
        item.append(publicNote);
      }
      const photos = Array.isArray(card.photos) ? card.photos : [];
      if (photos.length) { const photoNote = document.createElement('p'); photoNote.textContent = `${photos.length} صورة مقبولة مختارة؛ عرض الصورة غير متاح في المسودة.`; item.append(photoNote); }
      for (const publicItem of [...(card.publicReasons ?? []), ...(card.publicActions ?? [])]) {
        const line = document.createElement('p'); line.textContent = publicItem.label; item.append(line);
      }
      section.append(item);
    }
    if (cards.length > 60) { const note = document.createElement('p'); note.textContent = `المعاينة تعرض أول 60 من ${cards.length} كارتًا في المنطقة.`; section.append(note); }
    panel.append(section);
  }
  const internalNotes = Array.isArray(data.internalNotes) ? data.internalNotes : [];
  if (report.reportKind === 'pdf' && internalNotes.length) {
    const notes = document.createElement('details'); notes.className = 'report-internal-notes';
    const summaryNode = document.createElement('summary'); summaryNode.textContent = `ملاحظات داخلية للأدمن (${internalNotes.length})`;
    notes.append(summaryNode);
    for (const note of internalNotes.slice(0, 100)) { const line = document.createElement('p'); line.textContent = `${note.machineCode ?? ''} · ${note.text ?? note.followUpText ?? note.text ?? ''}`; notes.append(line); }
    panel.append(notes);
  }
}

function renderGpsConsole() {
  const content = document.querySelector('.content');
  if (!content) return;
  const createButton = document.querySelector('#create-button');
  if (createButton) createButton.hidden = true;
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">دوام المندوب</p><h1 id="page-title">GPS والمسارات</h1><p id="page-subtitle">استعرض الجلسات والنقاط والفجوات، ثم اطلب ترتيبًا تقريبيًا للكروت المفتوحة.</p></div></section>
    <form id="gps-filter" class="filter-panel gps-filters">
      <label class="filter-field"><span>تاريخ الخدمة</span><input id="gps-date" class="toolbar-control" type="text" inputmode="numeric" dir="ltr" lang="en" pattern="[0-9]{4}-[0-9]{2}-[0-9]{2}" placeholder="مثال 2026-12-14" autocomplete="off" required></label>
      <label class="filter-field gps-employee-filter"><span>رقم الموظف (اختياري)</span><input id="gps-employee" class="toolbar-control" type="text" inputmode="text" maxlength="36" placeholder="معرّف الموظف"></label>
      <button class="button button-primary" type="submit">عرض الجلسات</button>
    </form>
    <p class="console-disclaimer">المسار خط بين نقاط GPS في V3 فقط، بدون خريطة شوارع. المسافة المعروضة تقدير خط مستقيم وليست مسافة قيادة؛ الجلسات الفارغة أو الفجوات لا تُعامل كتوقف مؤكد.</p>
    <section id="gps-results" class="table-card" aria-live="polite"></section>`;
  updateBreadcrumb('GPS والمسارات');
  document.querySelector('#gps-date').value = state.gpsServiceDate;
  document.querySelector('#gps-date').addEventListener('input', (event) => {
    event.currentTarget.value = normalizeLocalizedDigits(event.currentTarget.value);
  });
  document.querySelector('#gps-employee').value = state.gpsEmployeeId;
  document.querySelector('#gps-filter').addEventListener('submit', (event) => {
    event.preventDefault();
    state.gpsServiceDate = document.querySelector('#gps-date').value;
    state.gpsEmployeeId = document.querySelector('#gps-employee').value.trim();
    state.gpsRouteProposal = null;
    loadGpsPlayback().catch((error) => renderConsoleError('#gps-results', error));
  });
  if (state.gpsPlayback?.serviceDate === state.gpsServiceDate) renderGpsSessions();
  else loadGpsPlayback().catch((error) => renderConsoleError('#gps-results', error));
}

async function loadGpsPlayback() {
  const results = document.querySelector('#gps-results');
  if (!results) return;
  if (!isValidIsoDate(state.gpsServiceDate)) { renderConsoleMessage('#gps-results', 'اكتب تاريخ خدمة صالح بصيغة سنة-شهر-يوم.'); return; }
  results.innerHTML = '<div class="loading-state"><span class="spinner" aria-hidden="true"></span><span>جاري تحميل جلسات GPS…</span></div>';
  const query = new URLSearchParams({ serviceDate: state.gpsServiceDate });
  if (state.gpsEmployeeId) query.set('employeeId', state.gpsEmployeeId);
  state.gpsPlayback = await apiRequest('/api/v3/admin/gps/duty-sessions?' + query);
  if (!state.gpsPlayback.sessions.some((session) => session.dutySessionId === state.gpsSessionId)) {
    state.gpsSessionId = state.gpsPlayback.sessions[0]?.dutySessionId ?? '';
  }
  state.gpsRouteProposal = null;
  renderGpsSessions();
}

function renderGpsSessions() {
  const results = document.querySelector('#gps-results');
  if (!results) return;
  results.replaceChildren();
  const header = document.createElement('div'); header.className = 'table-head';
  const title = document.createElement('div'); title.className = 'table-title'; title.textContent = `جلسات ${state.gpsServiceDate}`;
  const sessions = state.gpsPlayback?.sessions ?? [];
  const caption = document.createElement('div'); caption.className = 'table-caption'; caption.textContent = `${sessions.length} جلسة في النتيجة`;
  header.append(title, caption); results.append(header);
  if (!sessions.length) {
    const empty = document.createElement('div'); empty.className = 'empty-state';
    const box = document.createElement('div'); const mark = document.createElement('div'); mark.className = 'empty-mark'; mark.textContent = 'GPS';
    const heading = document.createElement('h3'); heading.textContent = 'مفيش جلسات في التاريخ ده';
    const note = document.createElement('p'); note.textContent = 'التتبع الفعلي من تطبيق Android لسه غير متاح في نسخة V3 الحالية.';
    box.append(mark, heading, note); empty.append(box); results.append(empty); return;
  }
  const list = document.createElement('div'); list.className = 'console-list gps-session-list';
  for (const session of sessions) {
    const row = document.createElement('article'); row.className = 'console-row gps-session' + (session.dutySessionId === state.gpsSessionId ? ' is-selected' : '');
    const details = document.createElement('div');
    const heading = document.createElement('strong'); heading.textContent = `${session.employee?.code ?? ''} · ${session.employee?.name ?? 'مندوب'}`;
    const meta = document.createElement('p'); meta.textContent = `${gpsStateLabel(session.trackingState)} · ${session.points.length} نقطة · ${formatDuration(session.startedAt, session.endedAt)}`;
    const distance = document.createElement('p'); distance.textContent = `تقدير خط مستقيم: ${formatDistance(session.estimatedDistanceMeters)} · ${session.gaps.length} فجوة تتبع`;
    details.append(heading, meta, distance);
    const choose = document.createElement('button'); choose.type = 'button'; choose.className = 'button button-quiet'; choose.textContent = session.dutySessionId === state.gpsSessionId ? 'محدد' : 'عرض المسار';
    choose.addEventListener('click', () => { state.gpsSessionId = session.dutySessionId; state.gpsRouteProposal = null; renderGpsSessions(); });
    row.append(details, choose); list.append(row);
  }
  results.append(list);
  const selected = sessions.find((session) => session.dutySessionId === state.gpsSessionId);
  if (!selected) return;
  results.append(renderGpsTrack(selected));
  const routeBox = document.createElement('section'); routeBox.className = 'route-proposal';
  const routeButton = document.createElement('button'); routeButton.type = 'button'; routeButton.className = 'button button-primary';
  routeButton.textContent = 'اقتراح ترتيب للكروت المفتوحة'; routeButton.addEventListener('click', () => loadGpsRouteProposal(selected.dutySessionId).catch((error) => showToast(error.message, true)));
  routeBox.append(routeButton);
  const routeNote = document.createElement('p'); routeNote.className = 'console-disclaimer'; routeNote.textContent = 'الاقتراح لا يغيّر التكليف أو الترتيب المحفوظ.'; routeBox.append(routeNote);
  if (state.gpsRouteProposal?.dutySessionId === selected.dutySessionId) routeBox.append(renderGpsRouteProposal(state.gpsRouteProposal));
  results.append(routeBox);
}

function renderGpsTrack(session) {
  const section = document.createElement('section'); section.className = 'gps-track-panel';
  const heading = document.createElement('h2'); heading.textContent = 'خط الحركة المسجل'; section.append(heading);
  const note = document.createElement('p'); note.textContent = 'عرض إحداثيات على مساحة نسبية؛ لا تظهر خريطة جغرافية أو طرق. تُجمع نقاط تذبذب الوقوف الأقل من 12 مترًا للعرض فقط، ولا تتغير بيانات المصدر.'; section.append(note);
  if (!session.points.length) { const empty = document.createElement('p'); empty.textContent = 'لا توجد نقاط GPS مقبولة في الجلسة.'; section.append(empty); return section; }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 640 240'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'مسار نسبي لنقاط GPS المسجلة');
  svg.classList.add('gps-track');
  const sourcePoints = session.points.filter((point) => Number.isFinite(point.latitude) && Number.isFinite(point.longitude));
  const chunks = splitGpsTrackSegments(sourcePoints).map((segment) => collapseStationaryGpsJitter(segment, 12));
  const points = chunks.flat();
  if (!points.length) { const empty = document.createElement('p'); empty.textContent = 'لا توجد إحداثيات صالحة للعرض.'; section.append(empty); return section; }
  const minLat = Math.min(...points.map((point) => point.latitude)); const maxLat = Math.max(...points.map((point) => point.latitude));
  const minLon = Math.min(...points.map((point) => point.longitude)); const maxLon = Math.max(...points.map((point) => point.longitude));
  const latSpan = maxLat - minLat || 0.00001; const lonSpan = maxLon - minLon || 0.00001;
  const project = (point) => ({ x: 24 + ((point.longitude - minLon) / lonSpan) * 592, y: 20 + ((maxLat - point.latitude) / latSpan) * 200 });
  for (const group of chunks) {
    const stride = Math.max(1, Math.ceil(group.length / 240));
    const selected = group.filter((_, index) => index % stride === 0 || index === group.length - 1);
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', selected.map((point, index) => { const p = project(point); return `${index ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`; }).join(' '));
    path.setAttribute('class', 'gps-track-line'); svg.append(path);
  }
  for (const point of [points[0], points.at(-1)]) {
    const p = project(point); const circle = document.createElementNS(svg.namespaceURI, 'circle');
    circle.setAttribute('cx', p.x.toFixed(1)); circle.setAttribute('cy', p.y.toFixed(1)); circle.setAttribute('r', '6');
    circle.setAttribute('class', point === points[0] ? 'gps-track-start' : 'gps-track-end'); svg.append(circle);
  }
  section.append(svg);
  if (session.gaps.length) { const gap = document.createElement('p'); gap.className = 'gps-gap-note'; gap.textContent = `الفجوات: ${session.gaps.map((item) => formatDuration(item.from, item.to)).join(' · ')}`; section.append(gap); }
  return section;
}

async function loadGpsRouteProposal(dutySessionId) {
  const query = new URLSearchParams({ dutySessionId });
  state.gpsRouteProposal = await apiRequest('/api/v3/admin/gps/routes/propose?' + query);
  renderGpsSessions();
}

function renderGpsRouteProposal(proposal) {
  const panel = document.createElement('section'); panel.className = 'route-results';
  const heading = document.createElement('h2'); heading.textContent = 'ترتيب مقترح · معاينة فقط'; panel.append(heading);
  const note = document.createElement('p'); note.textContent = `طريقة الترتيب: ${proposal.routeMethod === 'nearest_site_by_haversine' ? 'أقرب موقع بخط مستقيم' : 'ترتيب أبجدي لعدم توافر نقطة بداية'}. لا يتم تعديل التكليف.`; panel.append(note);
  const stops = Array.isArray(proposal.stops) ? proposal.stops : [];
  if (!stops.length) { const empty = document.createElement('p'); empty.textContent = 'لا توجد كروت مفتوحة قابلة للاقتراح.'; panel.append(empty); }
  for (const [index, stop] of stops.entries()) {
    const item = document.createElement('article'); item.className = 'route-stop';
    const name = document.createElement('strong'); name.textContent = `${index + 1}. ${stop.siteName || stop.machineCode || 'موقع بلا اسم'}`; item.append(name);
    const machineNames = (stop.machines ?? []).map((machine) => machine.machineCode).join('، ');
    const meta = document.createElement('p'); meta.textContent = `${machineNames || 'ماكينة'} · ${stop.machines?.length ?? 0} كارت`; item.append(meta); panel.append(item);
  }
  const unplaced = Array.isArray(proposal.unplaced) ? proposal.unplaced : [];
  if (unplaced.length) { const note = document.createElement('p'); note.textContent = `كروت بلا إحداثيات موثوقة: ${unplaced.map((item) => item.machineCode).join('، ')}`; panel.append(note); }
  return panel;
}

function updateBreadcrumb(sectionLabel) {
  const breadcrumb = document.querySelector('#breadcrumbs');
  const hubs = getAllowedHubs();
  const activeHub = hubs.find((hub) => hub.id === state.hub)
    || hubs.find((hub) => hub.tabs.some((tab) => tab.id === (state.section === 'directory' ? state.entity : state.section)));
  const parentLabel = activeHub?.label;
  const currentLabel = sectionLabel || parentLabel || 'الرئيسية';
  if (breadcrumb) {
    if (!parentLabel || parentLabel === sectionLabel) {
      const current = document.createElement('strong');
      current.textContent = currentLabel;
      current.setAttribute('aria-current', 'page');
      breadcrumb.replaceChildren(current);
    } else {
      const divider = document.createElement('span');
      divider.setAttribute('aria-hidden', 'true');
      divider.textContent = '/';
      const current = document.createElement('strong');
      current.textContent = sectionLabel;
      current.setAttribute('aria-current', 'page');
      breadcrumb.replaceChildren(document.createTextNode(`${parentLabel} `), divider, document.createTextNode(' '), current);
    }
  }
  const summary = document.querySelector('#context-summary-body');
  if (summary) {
    const roleLabel = ROLE_LABELS[state.profile?.role] || 'مستخدم';
    const path = parentLabel && parentLabel !== currentLabel ? `${parentLabel} / ${currentLabel}` : currentLabel;
    const nowText = new Date().toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo' });
    summary.textContent = `${path} · الدور: ${roleLabel} · ${nowText}`;
  }
}

function renderConsoleMessage(selector, message) {
  const target = document.querySelector(selector); if (!target) return;
  target.replaceChildren(); const node = document.createElement('p'); node.className = 'empty-state'; node.textContent = message; target.append(node);
}

function renderConsoleError(selector, error) {
  const target = document.querySelector(selector); if (!target) { showToast(error.message, true); return; }
  target.replaceChildren(); const box = document.createElement('div'); box.className = 'empty-state';
  const heading = document.createElement('h3'); heading.textContent = 'تعذر تحميل البيانات';
  const message = document.createElement('p'); message.textContent = error.message; box.append(heading, message); target.append(box);
}

function showConsoleError(error) { showToast(error.message, true); }
function gpsStateLabel(value) { return ({ no_points: 'بدون نقاط', signal_gap: 'فجوة إشارة', points_available: 'نقاط متاحة', closed: 'منتهية' })[value] ?? 'حالة غير معروفة'; }
function formatDistance(meters) { return Number.isFinite(meters) ? meters >= 1000 ? `${(meters / 1000).toFixed(1)} كم` : `${meters} م` : 'غير متاح'; }
function formatDateTime(value) { const date = new Date(value); return Number.isNaN(date.getTime()) ? 'تاريخ غير متاح' : date.toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo' }); }
function formatBytes(value) { return Number.isFinite(value) ? value >= 1024 * 1024 ? `${(value / (1024 * 1024)).toFixed(1)} م.ب` : `${Math.max(1, Math.round(value / 1024))} ك.ب` : 'حجم غير متاح'; }
function formatDuration(start, end) {
  if (!start || !end) return start ? 'الجلسة مفتوحة' : 'الوقت غير متاح';
  const seconds = Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 1000));
  const hours = Math.floor(seconds / 3600); const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours} س ${minutes} د`;
}

function renderAdminConsole() {
  const content = document.querySelector('.content');
  if (!content) return;
  content.innerHTML = '<section class="page-heading"><div><p class="eyebrow">إدارة الوصول</p><h1 id="page-title"></h1><p id="page-subtitle"></p></div><button id="create-button" class="button button-primary"><span aria-hidden="true">＋</span> <span id="create-button-label">إضافة حساب</span></button></section><div id="admin-tabs" class="admin-tabs" role="tablist" aria-label="لوحة الإدارة"></div><section id="admin-filters" class="filter-panel" aria-label="تصفية"></section><section id="results" class="table-card" aria-live="polite"></section>';
  const isUsers = state.adminTab === 'users';
  const isDevices = state.adminTab === 'devices';
  const isConflicts = state.adminTab === 'conflicts';
  const isAudit = state.adminTab === 'audit';
  const isApprovals = state.adminTab === 'approvals';
  const isDiagnostics = state.adminTab === 'diagnostics';
  const isReleases = state.adminTab === 'releases';
  const titleText = isUsers ? 'الحسابات' : isDevices ? 'الأجهزة' : isConflicts ? 'تعارضات المزامنة' : isApprovals ? 'اعتمادات العمليات' : isDiagnostics ? 'تقارير التشخيص' : isReleases ? 'سجل الإصدارات' : 'سجل النشاط';
  document.querySelector('#page-title').textContent = titleText;
  document.querySelector('#page-subtitle').textContent = isUsers
    ? 'ثلاثة أدوار ثابتة، وربط منفصل بسجل الموظف والتطبيقات المسموحة.'
    : isDevices ? 'راجع الأجهزة ووافق على طلب جديد أو اسحب اعتمادًا قائمًا.'
      : isConflicts ? 'راجع اختلافات التعديلات المتزامنة وسجّل قرارًا وسببًا لكل تعارض.'
        : isApprovals ? 'راجع العمليات المعلّقة ووافق عليها أو ارفضها بسبب موثق.'
          : isDiagnostics ? 'استورد ملفًا منقحًا يدويًا، تابع حالته، وسجّل ملخص الحل في سجل النشاط.'
            : isReleases ? 'سجّل حزم الإصدارات وبصماتها وأهداف المنصات، واتحكم في إتاحتها للاختبار فقط.'
              : 'راجع تغييرات MADAR V3 المسجلة مع إخفاء بيانات الدخول وتقليل البيانات الكبيرة.';
  updateBreadcrumb(titleText);
  const create = document.querySelector('#create-button');
  create.hidden = !(isUsers || isReleases);
  const createLabel = document.querySelector('#create-button-label');
  if (createLabel) createLabel.textContent = isReleases ? 'إضافة إصدار' : 'إضافة حساب';
  create.addEventListener('click', () => {
    if (isReleases) openAdminReleaseDialog();
    else openAdminUserDialog();
  });
  const tabs = document.querySelector('#admin-tabs');
  const tabItems = [['users', 'الحسابات'], ['devices', 'الأجهزة']];
  if (state.profile?.permissionCodes?.includes('conflicts.manage')) tabItems.push(['conflicts', 'التعارضات']);
  if (state.profile?.permissionCodes?.includes('approvals.manage')) tabItems.push(['approvals', 'الاعتمادات']);
  if (state.profile?.permissionCodes?.includes('diagnostics.read')) tabItems.push(['diagnostics', 'تقارير التشخيص']);
  if (state.profile?.permissionCodes?.includes('devices.manage')) tabItems.push(['releases', 'الإصدارات']);
  if (state.profile?.permissionCodes?.includes('audit.read')) tabItems.push(['audit', 'سجل النشاط']);
  for (const [tab, label] of tabItems) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'admin-tab' + (state.adminTab === tab ? ' is-active' : '');
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(state.adminTab === tab));
    button.textContent = label;
    button.addEventListener('click', () => {
      state.adminTab = tab; state.adminCursor = null; state.adminCursorStack = [];
      renderAdminConsole(); loadAdminRecords();
    });
    tabs.append(button);
  }
  const filterPanel = document.querySelector('#admin-filters');
  const searchLabel = document.createElement('label');
  searchLabel.className = 'filter-field search-field';
  const caption = document.createElement('span');
  caption.textContent = isUsers ? 'بحث باسم الدخول' : 'فلترة الأجهزة';
  const search = document.createElement('input');
  search.id = 'admin-search';
  search.className = 'toolbar-control';
  search.type = 'search';
  search.placeholder = isUsers ? 'اكتب اسم المستخدم' : 'رقم أو نوع التطبيق';
  search.setAttribute('aria-keyshortcuts', 'Control+K Meta+K');
  searchLabel.append(caption, search);
  if (isUsers) filterPanel.append(searchLabel);
  if (isUsers) {
    const roleLabel = document.createElement('label');
    roleLabel.className = 'filter-field';
    const roleCaption = document.createElement('span'); roleCaption.textContent = 'الدور';
    const role = document.createElement('select'); role.id = 'admin-role-filter'; role.className = 'toolbar-control';
    role.append(new Option('كل الأدوار', ''));
    role.append(new Option('أدمن', 'admin'), new Option('الورشة', 'operations'), new Option('مندوب', 'rep'));
    roleLabel.append(roleCaption, role); filterPanel.append(roleLabel);
    role.addEventListener('change', () => { state.adminRole = role.value; state.adminCursor = null; state.adminCursorStack = []; loadAdminRecords(); });
  } else if (isDevices) {
    const statusLabel = document.createElement('label');
    statusLabel.className = 'filter-field';
    const statusCaption = document.createElement('span'); statusCaption.textContent = 'الحالة';
    const status = document.createElement('select'); status.id = 'admin-device-status'; status.className = 'toolbar-control';
    status.append(new Option('كل الحالات', ''), new Option('معلق', 'pending'), new Option('معتمد', 'approved'), new Option('مسحوب', 'revoked'), new Option('مرفوض', 'blocked'));
    statusLabel.append(statusCaption, status); filterPanel.append(statusLabel);
    status.addEventListener('change', () => { state.adminDeviceStatus = status.value; state.adminCursor = null; state.adminCursorStack = []; loadAdminRecords(); });
    const appLabel = document.createElement('label'); appLabel.className = 'filter-field';
    const appCaption = document.createElement('span'); appCaption.textContent = 'التطبيق';
    const app = document.createElement('select'); app.id = 'admin-app-filter'; app.className = 'toolbar-control';
    app.append(new Option('كل التطبيقات', ''), new Option('الويب', 'web'), new Option('Windows', 'windows'), new Option('MADAR مندوب', 'rep-android'), new Option('MADAR إدارة', 'admin-android'));
    app.value = state.adminAppCode; appLabel.append(appCaption, app); filterPanel.append(appLabel);
    app.addEventListener('change', () => { state.adminAppCode = app.value; state.adminCursor = null; state.adminCursorStack = []; loadAdminRecords(); });
  } else if (isConflicts) {
    const stateLabel = document.createElement('label'); stateLabel.className = 'filter-field';
    const stateCaption = document.createElement('span'); stateCaption.textContent = 'الحالة';
    const status = document.createElement('select'); status.id = 'admin-conflict-state'; status.className = 'toolbar-control';
    status.append(new Option('مفتوح', 'pending'), new Option('كل القرارات', 'all'),
      new Option('اعتماد الحالي', 'accepted_current'), new Option('اعتماد المقترح', 'accepted_proposed'),
      new Option('مدمج', 'merged'), new Option('مرفوض', 'rejected'));
    status.value = state.adminConflictState;
    stateLabel.append(stateCaption, status); filterPanel.append(stateLabel);
    status.addEventListener('change', () => {
      state.adminConflictState = status.value; state.adminCursor = null; state.adminCursorStack = []; loadAdminRecords();
    });
  } else if (isDiagnostics) {
    const statusLabel = document.createElement('label'); statusLabel.className = 'filter-field';
    const statusCaption = document.createElement('span'); statusCaption.textContent = 'الحالة';
    const status = document.createElement('select'); status.id = 'admin-diagnostic-status'; status.className = 'toolbar-control';
    status.append(new Option('جديدة', 'new'), new Option('قيد المراجعة', 'reviewing'),
      new Option('تم الحل', 'resolved'), new Option('مؤرشفة', 'archived'), new Option('كل الحالات', 'all'));
    status.value = state.adminDiagnosticStatus;
    statusLabel.append(statusCaption, status); filterPanel.append(statusLabel);
    status.addEventListener('change', () => {
      state.adminDiagnosticStatus = status.value; state.adminCursor = null; state.adminCursorStack = []; loadAdminRecords();
    });
    const appLabel = document.createElement('label'); appLabel.className = 'filter-field';
    const appCaption = document.createElement('span'); appCaption.textContent = 'التطبيق';
    const app = document.createElement('select'); app.id = 'admin-diagnostic-app'; app.className = 'toolbar-control';
    app.append(new Option('كل التطبيقات', 'all'), new Option('الويب', 'web'), new Option('Windows', 'windows'),
      new Option('MADAR مندوب', 'rep-android'), new Option('MADAR إدارة', 'admin-android'));
    app.value = state.adminDiagnosticAppCode;
    appLabel.append(appCaption, app); filterPanel.append(appLabel);
    app.addEventListener('change', () => {
      state.adminDiagnosticAppCode = app.value; state.adminCursor = null; state.adminCursorStack = []; loadAdminRecords();
    });
    renderDiagnosticImportControls(filterPanel);
  } else if (isReleases) {
    const statusLabel = document.createElement('label'); statusLabel.className = 'filter-field';
    const statusCaption = document.createElement('span'); statusCaption.textContent = 'الحالة';
    const status = document.createElement('select'); status.id = 'admin-release-status'; status.className = 'toolbar-control';
    status.append(new Option('كل الحالات', 'all'), new Option('مسودة', 'draft'),
      new Option('متاح للاختبار', 'test_available'), new Option('مسحوب', 'withdrawn'), new Option('مستبدل', 'superseded'));
    status.value = state.adminReleaseStatus;
    statusLabel.append(statusCaption, status); filterPanel.append(statusLabel);
    status.addEventListener('change', () => {
      state.adminReleaseStatus = status.value; state.adminCursor = null; state.adminCursorStack = []; loadAdminRecords();
    });
    const appLabel = document.createElement('label'); appLabel.className = 'filter-field';
    const appCaption = document.createElement('span'); appCaption.textContent = 'التطبيق';
    const app = document.createElement('select'); app.id = 'admin-release-app'; app.className = 'toolbar-control';
    app.append(new Option('كل التطبيقات', 'all'), new Option('الويب', 'web'), new Option('Windows', 'windows'),
      new Option('MADAR مندوب', 'rep-android'), new Option('MADAR إدارة', 'admin-android'));
    app.value = state.adminReleaseAppCode;
    appLabel.append(appCaption, app); filterPanel.append(appLabel);
    app.addEventListener('change', () => {
      state.adminReleaseAppCode = app.value; state.adminCursor = null; state.adminCursorStack = []; loadAdminRecords();
    });
  } else if (isAudit) {
    const entityLabel = document.createElement('label'); entityLabel.className = 'filter-field';
    const entityCaption = document.createElement('span'); entityCaption.textContent = 'نوع السجل';
    const entity = document.createElement('select'); entity.id = 'admin-audit-entity'; entity.className = 'toolbar-control';
    entity.append(new Option('كل الأنواع', ''), new Option('ماكينة', 'machine'), new Option('زيارة صيانة', 'maintenance_visit'),
      new Option('كارت صيانة', 'maintenance_card'), new Option('حساب', 'user'), new Option('جهاز', 'device'),
      new Option('ملف', 'file'), new Option('دفعة مالية', 'treasury_entry'), new Option('كشف راتب', 'payroll_run'),
      new Option('تقرير تشخيص', 'diagnostic'), new Option('إصدار', 'release'));
    entity.value = state.adminAuditEntityType;
    entityLabel.append(entityCaption, entity); filterPanel.append(entityLabel);
    entity.addEventListener('change', () => {
      state.adminAuditEntityType = entity.value; state.adminCursor = null; state.adminCursorStack = []; loadAdminRecords();
    });
  } else if (isApprovals) {
    const stateLabel = document.createElement('label'); stateLabel.className = 'filter-field';
    const stateCaption = document.createElement('span'); stateCaption.textContent = 'الحالة';
    const status = document.createElement('select'); status.id = 'admin-approval-state'; status.className = 'toolbar-control';
    status.append(new Option('معلّق', 'pending'), new Option('كل القرارات', 'all'), new Option('موافق عليه', 'approved'), new Option('مرفوض', 'rejected'), new Option('قديم', 'stale'));
    status.value = state.adminApprovalState;
    stateLabel.append(stateCaption, status); filterPanel.append(stateLabel);
    status.addEventListener('change', () => {
      state.adminApprovalState = status.value; state.adminCursor = null; state.adminCursorStack = []; loadAdminRecords();
    });
  }
  let timer;
  search.value = state.adminSearch ?? '';
  search.addEventListener('input', () => {
    state.adminSearch = search.value;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { state.adminCursor = null; state.adminCursorStack = []; loadAdminRecords(); }, 240);
  });
}

function renderDiagnosticImportControls(panel) {
  if (!state.profile?.permissionCodes?.includes('diagnostics.manage')) return;
  const input = document.createElement('input');
  input.id = 'admin-diagnostic-import-file';
  input.type = 'file';
  input.accept = 'application/json,.json';
  input.hidden = true;
  const choose = document.createElement('button');
  choose.type = 'button';
  choose.className = 'button button-quiet';
  choose.textContent = 'اختيار ملف JSON منقح';
  const submit = document.createElement('button');
  submit.type = 'button';
  submit.className = 'button button-primary';
  submit.textContent = 'استيراد إلى سجل V3';
  submit.disabled = true;
  const status = document.createElement('span');
  status.className = 'muted';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  panel.append(input, choose, submit, status);
  let report = null;
  choose.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    report = null;
    submit.disabled = true;
    status.textContent = '';
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 256 * 1024 || !file.name.toLowerCase().endsWith('.json')) {
      input.value = '';
      status.textContent = 'اختار ملف JSON لا يتجاوز 256 كيلوبايت.';
      return;
    }
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid report');
      report = parsed;
      submit.disabled = false;
      const app = report.application?.code || 'غير محدد';
      const reportId = report.reportId || 'غير متاح';
      status.textContent = 'تم اختيار ' + file.name + ' · التطبيق: ' + app + ' · معرّف التقرير: ' + reportId + '. راجع أن الملف صادر من شاشة المعاينة.';
    } catch {
      input.value = '';
      status.textContent = 'محتوى الملف مش JSON صالح.';
    }
  });
  submit.addEventListener('click', async () => {
    if (!report || !window.confirm('هيتراجع الملف ويتحفظ تقرير التشخيص المنقح داخل قاعدة V3 المحلية. متابعة؟')) return;
    submit.disabled = true;
    status.textContent = 'جاري فحص التقرير وحفظه في سجل V3…';
    try {
      const result = await apiRequest('/api/v3/admin/diagnostics/import', {
        method: 'POST', body: JSON.stringify({ report })
      });
      report = null;
      input.value = '';
      status.textContent = result.duplicate ? 'التقرير موجود بالفعل؛ ما اتعملش سجل مكرر.' : 'تم استيراد التقرير. غيّر حالته من البطاقة وسجّل ملخص الحل.';
      showToast(result.duplicate ? 'التقرير موجود بالفعل.' : 'تم استيراد تقرير التشخيص.');
      await loadAdminRecords();
    } catch (error) {
      status.textContent = error.message;
      submit.disabled = false;
    }
  });
}

async function loadAdminRecords() {
  const results = document.querySelector('#results');
  if (!results || state.section !== 'admin') return;
  results.innerHTML = '<div class="loading-state"><span class="spinner" aria-hidden="true"></span><span>جاري تحميل بيانات الإدارة…</span></div>';
  const query = new URLSearchParams({ limit: state.adminTab === 'audit' ? '20' : '50' });
  if (state.adminCursor) query.set('cursor', state.adminCursor);
  if (state.adminTab === 'users' && state.adminSearch?.trim()) query.set('search', state.adminSearch.trim());
  if (state.adminTab === 'devices' && state.adminAppCode) query.set('appCode', state.adminAppCode);
  if (state.adminTab === 'users' && state.adminRole) query.set('role', state.adminRole);
  if (state.adminTab === 'devices' && state.adminDeviceStatus) query.set('status', state.adminDeviceStatus);
  if (state.adminTab === 'conflicts' && state.adminConflictState !== 'all') query.set('state', state.adminConflictState);
  if (state.adminTab === 'approvals' && state.adminApprovalState !== 'all') query.set('state', state.adminApprovalState);
  if (state.adminTab === 'diagnostics' && state.adminDiagnosticStatus !== 'all') query.set('status', state.adminDiagnosticStatus);
  if (state.adminTab === 'diagnostics' && state.adminDiagnosticAppCode !== 'all') query.set('appCode', state.adminDiagnosticAppCode);
  if (state.adminTab === 'releases' && state.adminReleaseStatus !== 'all') query.set('status', state.adminReleaseStatus);
  if (state.adminTab === 'releases' && state.adminReleaseAppCode !== 'all') query.set('appCode', state.adminReleaseAppCode);
  if (state.adminTab === 'audit' && state.adminAuditEntityType) query.set('entityType', state.adminAuditEntityType);
  const path = state.adminTab === 'users' ? '/api/v3/admin/users?'
    : state.adminTab === 'devices' ? '/api/v3/admin/devices?'
      : state.adminTab === 'conflicts' ? '/api/v3/admin/conflicts?'
        : state.adminTab === 'approvals' ? '/api/v3/admin/approvals?'
          : state.adminTab === 'diagnostics' ? '/api/v3/admin/diagnostics?'
            : state.adminTab === 'releases' ? '/api/v3/admin/releases?' : '/api/v3/admin/audit?';
  try {
    const page = await apiRequest(path + query);
    state.adminPage = { ...page, hasMore: page.hasMore ?? Boolean(page.nextCursor),
      users: page.users ?? [], devices: page.devices ?? [], conflicts: page.conflicts ?? [], approvals: page.approvals ?? [],
      diagnostics: page.diagnostics ?? [], releases: page.releases ?? [], events: page.events ?? [] };
    renderAdminResults();
  } catch (error) {
    results.replaceChildren();
    const box = document.createElement('div'); box.className = 'empty-state';
    const inner = document.createElement('div');
    const mark = document.createElement('div'); mark.className = 'empty-mark'; mark.textContent = '!';
    const title = document.createElement('h3'); title.textContent = 'تعذر تحميل بيانات الإدارة';
    const message = document.createElement('p'); message.textContent = error.message;
    inner.append(mark, title, message); box.append(inner); results.append(box);
  }
}

function renderAdminResults() {
  const results = document.querySelector('#results');
  const page = state.adminPage;
  if (!results || !page) return;
  results.replaceChildren();
  const isDiagnostics = state.adminTab === 'diagnostics';
  const isReleases = state.adminTab === 'releases';
  const items = state.adminTab === 'users' ? page.users : state.adminTab === 'devices' ? page.devices
    : state.adminTab === 'conflicts' ? page.conflicts : state.adminTab === 'approvals' ? page.approvals
      : isDiagnostics ? page.diagnostics : isReleases ? page.releases : page.events;
  const head = document.createElement('div'); head.className = 'table-head';
  const heading = document.createElement('div');
  const title = document.createElement('div'); title.className = 'table-title';
  title.textContent = state.adminTab === 'users' ? 'حسابات V3' : state.adminTab === 'devices' ? 'الأجهزة المسجلة'
    : state.adminTab === 'conflicts' ? 'تعارضات المزامنة' : state.adminTab === 'approvals' ? 'اعتمادات العمليات'
      : isDiagnostics ? 'تقارير التشخيص' : isReleases ? 'سجل إصدارات V3' : 'سجل نشاط V3';
  const caption = document.createElement('div'); caption.className = 'table-caption'; caption.textContent = items.length ? 'يعرض ' + items.length + ' سجل في الصفحة' : 'لا توجد سجلات مطابقة.';
  heading.append(title, caption); head.append(heading);
  const badge = document.createElement('span'); badge.className = 'heading-kicker'; badge.innerHTML = '<b>V3</b> صلاحيات خادمية'; head.append(badge);
  results.append(head);
  if (items.length && state.adminTab === 'conflicts') {
    const list = document.createElement('div'); list.className = 'conflict-list';
    for (const item of items) list.append(renderAdminConflictRow(item));
    results.append(list);
  } else if (items.length && state.adminTab === 'audit') {
    const list = document.createElement('div'); list.className = 'audit-list';
    for (const item of items) list.append(renderAdminAuditEvent(item));
    results.append(list);
  } else if (items.length && state.adminTab === 'approvals') {
    const list = document.createElement('div'); list.className = 'conflict-list';
    for (const item of items) list.append(renderAdminApprovalRow(item));
    results.append(list);
  } else if (items.length && isDiagnostics) {
    const list = document.createElement('div'); list.className = 'conflict-list';
    for (const item of items) list.append(renderAdminDiagnosticRow(item));
    results.append(list);
  } else if (items.length && isReleases) {
    const list = document.createElement('div'); list.className = 'conflict-list';
    for (const item of items) list.append(renderAdminReleaseRow(item));
    results.append(list);
  } else if (items.length) {
    const wrap = document.createElement('div'); wrap.className = 'table-scroll';
    const table = document.createElement('table'); const thead = document.createElement('thead'); const trHead = document.createElement('tr');
    const headings = state.adminTab === 'users'
      ? ['اسم الدخول', 'الموظف', 'الدور', 'التطبيقات', 'الحالة', 'آخر دخول', 'إجراء']
      : ['المستخدم', 'التطبيق', 'المنصة', 'الحالة', 'تاريخ التسجيل', 'إجراء'];
    for (const text of headings) { const th = document.createElement('th'); th.textContent = text; trHead.append(th); }
    thead.append(trHead); table.append(thead);
    const tbody = document.createElement('tbody');
    for (const item of items) tbody.append(state.adminTab === 'users' ? renderAdminUserRow(item) : renderAdminDeviceRow(item));
    table.append(tbody); wrap.append(table); results.append(wrap);
  } else {
    const empty = document.createElement('div'); empty.className = 'empty-state';
    const inner = document.createElement('div'); const mark = document.createElement('div'); mark.className = 'empty-mark'; mark.textContent = '＋';
    const title = document.createElement('h3'); title.textContent = state.adminTab === 'users' ? 'مفيش حسابات مطابقة' : state.adminTab === 'devices' ? 'مفيش أجهزة مسجلة' : state.adminTab === 'conflicts' ? 'مفيش تعارضات للحالة دي' : state.adminTab === 'approvals' ? 'مفيش عمليات للحالة دي' : isDiagnostics ? 'مفيش تقارير تشخيص مطابقة' : isReleases ? 'مفيش إصدارات مطابقة' : 'مفيش نشاط مسجل';
    const message = document.createElement('p'); message.textContent = state.adminTab === 'users' ? 'أنشئ حسابًا واربطه بالدور والتطبيق المسموح.' : state.adminTab === 'devices' ? 'طلبات الأجهزة هتظهر هنا بعد أول محاولة دخول.' : state.adminTab === 'conflicts' ? 'التعارضات الجديدة هتظهر هنا بعد مزامنة عملية متضاربة.' : state.adminTab === 'approvals' ? 'العمليات المحتاجة مراجعة أدمن هتظهر هنا بعد المزامنة.' : isDiagnostics ? 'استورد ملف التشخيص المنقح الذي حفظه التطبيق بعد المراجعة.' : isReleases ? 'سجّل مسودة إصدار ببصمة الملف وأهداف المنصات قبل إتاحتها للاختبار.' : 'الأوامر والتغييرات المسجلة في V3 هتظهر هنا.';
    inner.append(mark, title, message); empty.append(inner); results.append(empty);
  }
  const pagination = document.createElement('div'); pagination.className = 'pagination';
  const note = document.createElement('span'); note.textContent = 'الصفحات مرتبة بمؤشر ثابت من قاعدة V3.';
  const buttons = document.createElement('div'); buttons.className = 'pagination-actions';
  const previous = document.createElement('button'); previous.type = 'button'; previous.className = 'button button-quiet'; previous.textContent = 'السابق';
  previous.disabled = state.adminCursorStack.length === 0;
  previous.addEventListener('click', () => { state.adminCursor = state.adminCursorStack.pop() ?? null; loadAdminRecords(); });
  const next = document.createElement('button'); next.type = 'button'; next.className = 'button button-quiet'; next.textContent = 'التالي';
  next.disabled = !page.hasMore || !page.nextCursor;
  next.addEventListener('click', () => { state.adminCursorStack.push(state.adminCursor); state.adminCursor = page.nextCursor; loadAdminRecords(); });
  buttons.append(previous, next); pagination.append(note, buttons); results.append(pagination);
}

function cellText(text, secondary = '') {
  const cell = document.createElement('td');
  const main = document.createElement('div'); main.className = 'record-primary'; main.textContent = text || '—'; cell.append(main);
  if (secondary) { const sub = document.createElement('div'); sub.className = 'record-secondary'; sub.textContent = secondary; cell.append(sub); }
  return cell;
}

function renderAdminUserRow(user) {
  const row = document.createElement('tr');
  const assignment = user.assignments.map((item) => (item.role === 'operations' ? 'الورشة' : item.role === 'rep' ? 'مندوب' : 'أدمن') + ' · ' + item.appCode).join('، ');
  row.append(cellText(user.login), cellText(user.employeeName, user.employeeCode || (user.employeeId ? user.employeeId : 'غير مرتبط')), cellText(user.roleLabel.join('، '), assignment), cellText(user.apps.join('، ')), cellText(user.status === 'active' ? 'نشط' : user.status === 'disabled' ? 'موقوف' : 'مقفل'), cellText(user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString('ar-EG-u-nu-latn') : 'لم يسجل دخول'));
  const actions = document.createElement('td'); const button = document.createElement('button');
  button.type = 'button'; button.className = 'row-action'; button.textContent = user.status === 'active' ? 'إيقاف' : 'تفعيل';
  button.disabled = user.id === state.profile?.userId && user.status !== 'disabled';
  button.addEventListener('click', () => openAdminUserStatusDialog(user, user.status === 'active' ? 'disabled' : 'active'));
  actions.append(button); row.append(actions); return row;
}

function renderAdminDeviceRow(device) {
  const row = document.createElement('tr');
  const labels = { 'rep-android': 'MADAR مندوب', 'admin-android': 'MADAR إدارة', web: 'الويب', windows: 'Windows' };
  const states = { pending: 'معلق', approved: 'معتمد', revoked: 'مسحوب', blocked: 'مرفوض' };
  row.append(cellText(device.login, device.ownerUserId), cellText(labels[device.appCode] ?? device.appCode), cellText(device.platform), cellText(states[device.status] ?? device.status), cellText(new Date(device.createdAt).toLocaleString('ar-EG-u-nu-latn')));
  const actions = document.createElement('td'); const group = document.createElement('div'); group.className = 'row-actions';
  const decisions = device.status === 'pending' ? [['approved', 'اعتماد'], ['rejected', 'رفض']] : device.status === 'approved' ? [['revoked', 'سحب الاعتماد']] : [];
  for (const [decision, label] of decisions) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'row-action'; button.textContent = label;
    button.addEventListener('click', () => openAdminDeviceDecisionDialog(device, decision));
    group.append(button);
  }
  if (!decisions.length) group.textContent = '—';
  actions.append(group); row.append(actions); return row;
}

function conflictValueLabel(conflict, value) {
  if (!value) return 'غير متاح';
  if (conflict.command === 'directory.machine.code.change') return value.code || 'غير متاح';
  if (conflict.command === 'directory.machine.site.change') {
    if (!value.siteId) return 'بدون موقع';
    const site = state.sites.find((item) => item.id === value.siteId);
    return site ? [site.clientCode, site.areaName, site.name].filter(Boolean).join(' · ') : 'موقع ' + value.siteId;
  }
  return 'محتاج مراجعة متخصصة';
}

function renderAdminConflictRow(conflict) {
  const card = document.createElement('article'); card.className = 'conflict-card';
  const heading = document.createElement('div'); heading.className = 'conflict-card-head';
  const title = document.createElement('h3');
  title.textContent = conflict.command === 'directory.machine.code.change' ? 'تغيير كود ماكينة'
    : conflict.command === 'directory.machine.site.change' ? 'تغيير موقع ماكينة' : 'عملية متعارضة';
  const statusLabels = { pending: 'مفتوح', accepted_current: 'اعتماد الحالي', accepted_proposed: 'اعتماد المقترح', merged: 'مدمج', rejected: 'مرفوض' };
  const status = document.createElement('span'); status.className = 'conflict-state' + (conflict.state === 'pending' ? ' is-pending' : '');
  status.textContent = statusLabels[conflict.state] ?? conflict.state;
  heading.append(title, status); card.append(heading);

  const meta = document.createElement('p'); meta.className = 'conflict-meta';
  meta.textContent = `${conflict.actorLogin || 'حساب غير معروف'} · ${conflict.appCode || 'تطبيق غير معروف'} · ${new Date(conflict.occurredAt).toLocaleString('ar-EG-u-nu-latn')} · ${conflict.entityId}`;
  card.append(meta);

  const values = document.createElement('div'); values.className = 'conflict-values';
  for (const [label, value] of [['القيمة الحالية', conflictValueLabel(conflict, conflict.currentValue)], ['القيمة المقترحة', conflictValueLabel(conflict, conflict.proposedValue)]]) {
    const item = document.createElement('div'); item.className = 'conflict-value';
    const caption = document.createElement('span'); caption.textContent = label;
    const text = document.createElement('strong'); text.textContent = value;
    item.append(caption, text); values.append(item);
  }
  card.append(values);
  if (conflict.reason) { const reason = document.createElement('p'); reason.className = 'conflict-reason'; reason.textContent = 'سبب المندوب: ' + conflict.reason; card.append(reason); }
  if (conflict.decisionReason) { const reason = document.createElement('p'); reason.className = 'conflict-reason'; reason.textContent = 'سبب القرار: ' + conflict.decisionReason; card.append(reason); }
  if (conflict.state === 'pending') {
    const actions = document.createElement('div'); actions.className = 'row-actions conflict-actions';
    const decisions = [['accepted_current', 'اعتماد الحالي']];
    if (conflict.reviewable) decisions.push(['accepted_proposed', 'اعتماد المقترح'], ['merged', 'دمج يدوي']);
    decisions.push(['rejected', 'رفض العملية']);
    for (const [decision, label] of decisions) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'row-action'; button.textContent = label;
      button.addEventListener('click', () => openAdminConflictDecisionDialog(conflict, decision));
      actions.append(button);
    }
    card.append(actions);
  }
  return card;
}

function renderAdminDiagnosticRow(item) {
  const card = document.createElement('article');
  card.className = 'conflict-card';
  const head = document.createElement('div'); head.className = 'conflict-card-head';
  const title = document.createElement('h3');
  const appName = item.appCode === 'rep-android' ? 'MADAR مندوب' : item.appCode === 'admin-android' ? 'MADAR إدارة' : item.appCode;
  const categoryName = ({ connection: 'اتصال', login: 'دخول', sync: 'مزامنة', storage: 'تخزين', queue: 'الطابور', interface: 'واجهة', other: 'أخرى' })[item.category] || item.category;
  title.textContent = appName + ' · ' + item.report.incident.errorCode;
  const statusBadge = document.createElement('span'); statusBadge.className = 'conflict-state' + (item.status === 'new' ? ' is-pending' : '');
  statusBadge.textContent = ({ new: 'جديد', reviewing: 'قيد المراجعة', resolved: 'تم الحل', archived: 'مؤرشف' })[item.status] || item.status;
  head.append(title, statusBadge); card.append(head);
  const meta = document.createElement('p'); meta.className = 'conflict-meta';
  meta.textContent = 'التصنيف: ' + categoryName + ' · الجهاز: ' + item.report.device.platform + ' / ' + item.report.device.architecture
    + ' · الإصدار: ' + item.report.application.version + ' · وقت التقرير: ' + new Date(item.report.generatedAt).toLocaleString('ar-EG-u-nu-latn');
  card.append(meta);
  if (item.report.incident.description) {
    const description = document.createElement('p'); description.className = 'conflict-reason';
    description.textContent = item.report.incident.description;
    card.append(description);
  }
  const counts = document.createElement('p'); counts.className = 'conflict-meta';
  counts.textContent = 'المعلّق: ' + (item.report.sync.pendingOperations ?? 'غير متاح')
    + ' · المسودات: ' + (item.report.sync.localDrafts ?? 'غير متاح')
    + ' · مساحة القرص المتاحة: ' + (item.report.resources.diskFreePercent === null ? 'غير متاح' : item.report.resources.diskFreePercent + '%');
  card.append(counts);
  const services = document.createElement('p'); services.className = 'conflict-meta';
  services.textContent = 'الخدمات: ' + item.report.services.map((service) => service.name + ' — ' + service.state).join('، ');
  card.append(services);
  const history = document.createElement('button'); history.type = 'button'; history.className = 'button button-quiet';
  history.textContent = 'عرض سجل التغييرات';
  history.addEventListener('click', () => {
    state.adminAuditEntityType = 'diagnostic';
    enterAdminView('audit');
  });
  card.append(history);
  if (state.profile?.permissionCodes?.includes('diagnostics.manage') && item.status !== 'archived') {
    const form = document.createElement('form'); form.className = 'conflict-actions';
    const status = document.createElement('select'); status.className = 'toolbar-control'; status.setAttribute('aria-label', 'الحالة الجديدة');
    const transitions = item.status === 'new' ? [['reviewing', 'قيد المراجعة'], ['resolved', 'تم الحل'], ['archived', 'أرشفة']]
      : item.status === 'reviewing' ? [['resolved', 'تم الحل'], ['archived', 'أرشفة']]
        : [['reviewing', 'إعادة للمراجعة'], ['archived', 'أرشفة']];
    status.append(...transitions.map(([value, label]) => new Option(label, value)));
    const note = document.createElement('textarea'); note.className = 'toolbar-control'; note.maxLength = 1000;
    note.rows = 2; note.placeholder = 'ملخص الحل أو سبب الأرشفة؛ هيتم تنقيحه وحفظه في سجل النشاط.';
    note.setAttribute('aria-label', 'ملاحظة المراجعة');
    note.required = ['resolved', 'archived'].includes(status.value);
    status.addEventListener('change', () => { note.required = ['resolved', 'archived'].includes(status.value); });
    const save = document.createElement('button'); save.type = 'submit'; save.className = 'button button-primary'; save.textContent = 'حفظ الحالة';
    form.append(status, note, save);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      save.disabled = true;
      try {
        await apiRequest('/api/v3/admin/diagnostics/' + encodeURIComponent(item.id) + '/status', {
          method: 'PATCH',
          body: JSON.stringify({ expectedStatus: item.status, status: status.value, note: note.value })
        });
        showToast('اتحدثت حالة التقرير واتسجلت في سجل النشاط.');
        await loadAdminRecords();
      } catch (error) {
        showToast(error.message, true);
        save.disabled = false;
      }
    });
    card.append(form);
  }
  return card;
}

function renderAdminReleaseRow(release) {
  const card = document.createElement('article'); card.className = 'conflict-card';
  const head = document.createElement('div'); head.className = 'conflict-card-head';
  const appNames = { web: 'الويب', windows: 'Windows', 'rep-android': 'MADAR مندوب', 'admin-android': 'MADAR إدارة' };
  const statusLabels = { draft: 'مسودة', test_available: 'متاح للاختبار', withdrawn: 'مسحوب', superseded: 'مستبدل' };
  const title = document.createElement('h3'); title.textContent = `${appNames[release.appCode] ?? release.appCode} · ${release.versionName} (#${release.versionCode})`;
  const statusBadge = document.createElement('span'); statusBadge.className = 'conflict-state' + (release.status === 'draft' ? ' is-pending' : '');
  statusBadge.textContent = statusLabels[release.status] ?? release.status;
  head.append(title, statusBadge); card.append(head);
  const meta = document.createElement('p'); meta.className = 'conflict-meta';
  meta.textContent = `مراجعة المصدر: ${release.sourceRevision} · ${release.sourceTreeDirty ? 'شجرة المصدر متسخة' : 'شجرة المصدر نظيفة'} · تاريخ التسجيل: ${new Date(release.createdAt).toLocaleString('ar-EG-u-nu-latn')}`;
  card.append(meta);
  const artifact = document.createElement('p'); artifact.className = 'conflict-meta';
  artifact.textContent = `بصمة الملف: ${release.artifactSha256}`;
  card.append(artifact);
  const signer = document.createElement('p'); signer.className = 'conflict-meta';
  signer.textContent = release.signerCertificateSha256
    ? `بصمة شهادة التوقيع: ${release.signerCertificateSha256}`
    : release.appCode === 'web' ? 'بصمة شهادة التوقيع: غير مطلوبة لتطبيق الويب' : 'بصمة شهادة التوقيع: غير مسجلة (مطلوبة قبل إتاحة الاختبار)';
  card.append(signer);
  const releaseTargets = Array.isArray(release.targets) ? release.targets : [];
  const targets = document.createElement('p'); targets.className = 'conflict-meta';
  targets.textContent = releaseTargets.length
    ? 'أهداف المنصات: ' + releaseTargets.map((target) => {
      const range = [target.minimumVersionCode !== null ? `من ${target.minimumVersionCode}` : null,
        target.maximumVersionCode !== null ? `إلى ${target.maximumVersionCode}` : null].filter(Boolean).join(' ');
      return `${target.platform} · مخطط ${target.schemaVersion}${range ? ' · ' + range : ''} · ${target.optionalUpdate ? 'تحديث اختياري' : 'تحديث إلزامي'}`;
    }).join('، ')
    : 'أهداف المنصات: غير مسجلة (مطلوبة قبل إتاحة الاختبار)';
  card.append(targets);
  const history = document.createElement('button'); history.type = 'button'; history.className = 'button button-quiet';
  history.textContent = 'عرض سجل التغييرات';
  history.addEventListener('click', () => {
    state.adminAuditEntityType = 'release';
    enterAdminView('audit');
  });
  card.append(history);
  if (state.profile?.permissionCodes?.includes('devices.manage')) {
    const transitions = release.status === 'draft'
      ? [['test_available', 'إتاحة للاختبار'], ['withdrawn', 'سحب']]
      : release.status === 'test_available' ? [['superseded', 'استبدال'], ['withdrawn', 'سحب']] : [];
    if (transitions.length) {
      const actions = document.createElement('div'); actions.className = 'row-actions conflict-actions';
      for (const [nextStatus, label] of transitions) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'row-action'; button.textContent = label;
        button.addEventListener('click', () => openAdminReleaseStatusDialog(release, nextStatus, label));
        actions.append(button);
      }
      card.append(actions);
    }
  }
  return card;
}

function openAdminReleaseStatusDialog(release, status, label) {
  const fields = [labelField('سبب نقل الحالة', 'reason', { required: true, full: true, placeholder: 'اكتب سببًا واضحًا يُحفظ في سجل النشاط' })];
  openDialog(label, fields, async (values) => {
    await apiRequest('/api/v3/admin/releases/' + encodeURIComponent(release.id) + '/status', {
      method: 'PATCH',
      body: JSON.stringify({ expectedStatus: release.status, status, reason: values.reason })
    });
  }, label);
}

function openAdminReleaseDialog() {
  const appField = labelField('التطبيق', 'appCode', {
    required: true,
    options: [
      { value: 'web', label: 'الويب' },
      { value: 'windows', label: 'Windows' },
      { value: 'rep-android', label: 'MADAR مندوب' },
      { value: 'admin-android', label: 'MADAR إدارة' }
    ]
  });
  const dirtyField = labelField('حالة شجرة المصدر', 'sourceTreeDirty', {
    required: true,
    options: [{ value: 'false', label: 'نظيفة' }, { value: 'true', label: 'متسخة' }],
    value: 'false'
  });
  const targetDirty = dirtyField.querySelector('select');
  targetDirty.value = 'false';
  const platformField = labelField('منصة هدف الإصدار (اختياري)', 'targetPlatform', {
    options: [
      { value: 'windows-x64', label: 'windows-x64' },
      { value: 'windows-arm64', label: 'windows-arm64' },
      { value: 'android-arm64-v8a', label: 'android-arm64-v8a' },
      { value: 'web', label: 'web' }
    ]
  });
  const optionalField = labelField('تحديث اختياري', 'optionalUpdate', { type: 'checkbox', full: true });
  const fields = [
    appField,
    dirtyField,
    labelField('رقم الإصدار (versionCode)', 'versionCode', { type: 'number', required: true, placeholder: 'مثال 30100' }),
    labelField('اسم الإصدار (versionName)', 'versionName', { required: true, placeholder: 'مثال 3.1.0' }),
    labelField('مراجعة المصدر', 'sourceRevision', { required: true, full: true, placeholder: 'مثال 30f1711 أو committish واضح' }),
    labelField('بصمة ملف الإصدار SHA-256', 'artifactSha256', { required: true, full: true, placeholder: '64 حرفًا صغيرًا' }),
    labelField('بصمة شهادة التوقيع SHA-256 (اختياري للويب)', 'signerCertificateSha256', { full: true, placeholder: '64 حرفًا صغيرًا' }),
    platformField,
    labelField('رقم مخطط البيانات', 'schemaVersion', { type: 'number', value: '1', placeholder: 'مثال 12' }),
    optionalField
  ];
  openDialog('إضافة إصدار جديد', fields, async (values) => {
    const body = {
      appCode: values.appCode,
      versionCode: Number(values.versionCode),
      versionName: values.versionName.trim(),
      sourceRevision: values.sourceRevision.trim(),
      sourceTreeDirty: values.sourceTreeDirty === 'true',
      artifactSha256: values.artifactSha256.trim(),
      signerCertificateSha256: values.signerCertificateSha256.trim() || null,
      targets: values.targetPlatform ? [{
        platform: values.targetPlatform,
        schemaVersion: Number(values.schemaVersion),
        optionalUpdate: Boolean(values.optionalUpdate)
      }] : []
    };
    await apiRequest('/api/v3/admin/releases', { method: 'POST', body: JSON.stringify(body) });
  }, 'حفظ مسودة الإصدار');
}

function renderAdminApprovalRow(approval) {
  const card = document.createElement('article'); card.className = 'conflict-card';
  const heading = document.createElement('div'); heading.className = 'conflict-card-head';
  const title = document.createElement('h3'); title.textContent = approval.command;
  const states = { pending: 'معلّق', approved: 'موافق عليه', rejected: 'مرفوض', stale: 'نسخة قديمة' };
  const status = document.createElement('span'); status.className = 'conflict-state' + (approval.state === 'pending' ? ' is-pending' : '');
  status.textContent = states[approval.state] ?? approval.state;
  heading.append(title, status); card.append(heading);
  const meta = document.createElement('p'); meta.className = 'conflict-meta';
  meta.textContent = `${approval.actorLogin || 'حساب غير معروف'} · ${approval.appCode} · ${approval.entityType} · ${approval.entityId}`;
  card.append(meta);
  const permission = document.createElement('p'); permission.className = 'conflict-meta';
  permission.textContent = `الصلاحية المطلوبة: ${approval.requiredPermission} · النسخة: ${approval.expectedVersion ?? 'غير محددة'}`;
  card.append(permission);
  if (approval.reason) { const reason = document.createElement('p'); reason.className = 'conflict-reason'; reason.textContent = 'سبب الطلب: ' + approval.reason; card.append(reason); }
  if (approval.decisionReason) { const reason = document.createElement('p'); reason.className = 'conflict-reason'; reason.textContent = 'سبب القرار: ' + approval.decisionReason; card.append(reason); }
  if (approval.state === 'pending') {
    const actions = document.createElement('div'); actions.className = 'row-actions conflict-actions';
    for (const [decision, label] of [['approved', 'موافقة'], ['rejected', 'رفض']]) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'row-action'; button.textContent = label;
      button.addEventListener('click', () => openAdminApprovalDecisionDialog(approval, decision));
      actions.append(button);
    }
    card.append(actions);
  }
  return card;
}

function renderAdminAuditEvent(event) {
  const card = document.createElement('article'); card.className = 'audit-card';
  const heading = document.createElement('div'); heading.className = 'conflict-card-head';
  const action = document.createElement('h3'); action.textContent = event.action;
  const time = document.createElement('time'); time.className = 'conflict-state';
  time.dateTime = event.occurredAt; time.textContent = new Date(event.occurredAt).toLocaleString('ar-EG-u-nu-latn');
  heading.append(action, time); card.append(heading);
  const typeLabels = { machine: 'ماكينة', maintenance_visit: 'زيارة صيانة', maintenance_card: 'كارت صيانة', user: 'حساب', device: 'جهاز', file: 'ملف', treasury_entry: 'حركة خزنة', payroll_run: 'كشف راتب', diagnostic: 'تقرير تشخيص', release: 'إصدار' };
  const meta = document.createElement('p'); meta.className = 'conflict-meta';
  meta.textContent = `${typeLabels[event.entityType] ?? event.entityType} · ${event.entityId ?? 'بدون كيان'} · حساب ${event.actorId ?? 'غير معروف'} · جهاز ${event.deviceId ?? 'غير معروف'}`;
  card.append(meta);
  if (event.operationId) { const operation = document.createElement('p'); operation.className = 'conflict-meta'; operation.textContent = 'معرّف العملية: ' + event.operationId; card.append(operation); }
  const details = document.createElement('details'); details.className = 'audit-details';
  const summary = document.createElement('summary'); summary.textContent = 'عرض التغيير المنقّح'; details.append(summary);
  for (const [label, value] of [['قبل', event.before], ['بعد', event.after]]) {
    const section = document.createElement('div'); section.className = 'audit-data';
    const caption = document.createElement('strong'); caption.textContent = label;
    const contents = document.createElement('pre'); contents.textContent = value === null ? '—' : JSON.stringify(value, null, 2);
    section.append(caption, contents); details.append(section);
  }
  card.append(details); return card;
}

async function openAdminUserDialog() {
  let employees = [];
  try {
    const response = await apiRequest('/api/v3/admin/employees/options?limit=100');
    employees = response.employees;
  } catch (error) { showToast(error.message, true); return; }
  const roleField = labelField('الدور', 'role', {
    required: true,
    options: [{ value: 'admin', label: 'أدمن' }, { value: 'operations', label: 'الورشة' }, { value: 'rep', label: 'مندوب' }],
    value: 'admin'
  });
  const employeeField = labelField('الموظف المرتبط', 'employeeId', {
    options: optionsFrom(employees, (item) => item.employeeCode + ' · ' + item.fullName + (item.departmentName ? ' · ' + item.departmentName : '')),
    full: true
  });
  const roleSelect = roleField.querySelector('select'); const employeeSelect = employeeField.querySelector('select');
  roleSelect.addEventListener('change', () => { employeeSelect.required = roleSelect.value !== 'admin'; });
  const fields = [
    labelField('اسم الدخول', 'login', { required: true, placeholder: 'اسم فريد للحساب' }),
    roleField,
    employeeField,
    labelField('كلمة المرور الأولية', 'password', { type: 'password', required: true, full: true }),
    labelField('تأكيد كلمة المرور', 'passwordConfirmation', { type: 'password', required: true, full: true })
  ];
  openDialog('إضافة حساب جديد', fields, async (values) => {
    await apiRequest('/api/v3/admin/users', { method: 'POST', body: JSON.stringify(values) });
  }, 'إنشاء الحساب');
}

function openAdminUserStatusDialog(user, status) {
  const label = status === 'disabled' ? 'إيقاف الحساب' : 'إعادة تفعيل الحساب';
  const fields = [labelField('سبب التغيير', 'reason', { required: true, full: true, placeholder: 'اكتب سببًا واضحًا' })];
  openDialog(label, fields, async (values) => {
    await apiRequest('/api/v3/admin/users/' + user.id + '/status', {
      method: 'PATCH',
      body: JSON.stringify({ status, reason: values.reason, baseVersion: user.version })
    });
  }, label);
}

function openAdminDeviceDecisionDialog(device, decision) {
  const labels = { approved: 'اعتماد الجهاز', rejected: 'رفض الجهاز', revoked: 'سحب اعتماد الجهاز' };
  const fields = [labelField('سبب القرار', 'reason', { required: true, full: true, placeholder: 'سبب يظهر في سجل النشاط' })];
  const context = { operationId: crypto.randomUUID(), entityId: device.id, baseVersion: device.version };
  openDialog(labels[decision], fields, async (values, operationContext) => {
    await pushOperation('device.approve', 'device', { decision, reason: values.reason }, operationContext);
  }, labels[decision], context);
}

async function openAdminConflictDecisionDialog(conflict, decision) {
  const labels = { accepted_current: 'اعتماد القيمة الحالية', accepted_proposed: 'اعتماد القيمة المقترحة', merged: 'دمج يدوي', rejected: 'رفض العملية' };
  const fields = [];
  if (decision === 'merged' && conflict.command === 'directory.machine.code.change') {
    fields.push(labelField('كود الماكينة بعد الدمج', 'code', { required: true, full: true, value: conflict.proposedValue?.code ?? '' }));
  }
  if (decision === 'merged' && conflict.command === 'directory.machine.site.change') {
    if (!conflict.clientId) { showToast('تعذر تحديد عميل الماكينة لاختيار موقع آمن.', true); return; }
    let sites;
    try { sites = await readAll('sites', { clientId: conflict.clientId }); }
    catch (error) { showToast(error.message, true); return; }
    const options = [{ value: '__none__', label: 'بدون موقع' }, ...optionsFrom(sites, (item) => [item.areaName, item.name].filter(Boolean).join(' · '))];
    fields.push(labelField('الموقع بعد الدمج', 'siteId', { required: true, options, full: true, value: conflict.proposedValue?.siteId ?? '__none__' }));
  }
  fields.push(labelField('سبب القرار', 'reason', { required: true, full: true, placeholder: 'اكتب سببًا واضحًا للمراجعة' }));
  openDialog(labels[decision], fields, async (values) => {
    const body = { decision, reason: values.reason };
    if (decision === 'merged') {
      body.mergeValue = conflict.command === 'directory.machine.code.change'
        ? { code: values.code }
        : { siteId: values.siteId === '__none__' ? null : values.siteId };
    }
    await apiRequest('/api/v3/admin/conflicts/' + conflict.id + '/decision', { method: 'POST', body: JSON.stringify(body) });
  }, labels[decision]);
}

function openAdminApprovalDecisionDialog(approval, decision) {
  const label = decision === 'approved' ? 'اعتماد العملية' : 'رفض العملية';
  const fields = [labelField('سبب القرار', 'reason', { required: true, full: true, placeholder: 'اكتب سببًا واضحًا للاعتماد أو الرفض' })];
  openDialog(label, fields, async (values) => {
    await apiRequest('/api/v3/admin/approvals/' + approval.id + '/decision', {
      method: 'POST', body: JSON.stringify({ decision, reason: values.reason })
    });
  }, label);
}
const INVENTORY_TABS = [['stock', 'أرصدة المخزن'], ['custody', 'العُهد'], ['offcuts', 'بواقي الألواح'], ['movements', 'الحركات']];
const INVENTORY_ACTIONS = [
  ['create-material', 'إضافة خامة'], ['create-warehouse', 'إضافة مخزن'], ['create-offcut', 'تسجيل باقي موجود'], ['reserve-offcut', 'اقتراح وحجز باقي'], ['reference-price', 'تحديث سعر السوق'], ['calculate-price', 'حاسبة تكلفة تقديرية'], ['estimate-packaging', 'حاسبة التغليف'], ['compare-plans-v2', 'مقارنة خطط الصرف (التكلفة ثم الهالك)'], ['purchase', 'شراء مخزون الصيانة'], ['workshop-purchase', 'شراء خامة مباشر (بدون مورد)'],
  ['open-account', 'فتح عهدة'], ['cash-advance', 'صرف سلفة'],
  ['cash-return', 'رد نقدية'], ['custody-settlement', 'تسوية عهدة'], ['issue-material', 'صرف مواد أو أدوات'], ['consume-material', 'تسجيل استهلاك'],
  ['return-material', 'إرجاع مواد أو أدوات']
];

function addPackagingEstimateFields(fields) {
  const note = document.createElement('div'); note.className = 'inventory-note full';
  note.textContent = 'تقدير إرشادي بالمليمتر: سعر المتر من طول الرول الصالح. اكتب تغطية الأطراف والسماح والتداخل المقاس فعليًا؛ الحاسبة لا تفترض نمط تغليف أو شد.';
  fields.push(note);
  fields.push(labelField('طول الطرد بالمليمتر', 'parcelLengthMm', { type: 'number', placeholder: 'اختياري حتى استخدام رول' }));
  fields.push(labelField('عرض الطرد بالمليمتر', 'parcelWidthMm', { type: 'number', placeholder: 'اختياري حتى استخدام رول' }));
  fields.push(labelField('ارتفاع الطرد بالمليمتر', 'parcelHeightMm', { type: 'number', placeholder: 'اختياري حتى استخدام رول' }));
  fields.push(labelField('عدد الطرود بنفس المقاس', 'parcelQuantity', { type: 'number', value: '1' }));
  for (const [prefix, title] of [['bubble', 'فقاعات'], ['stretch', 'استرتش']]) {
    const heading = document.createElement('div'); heading.className = 'inventory-note full'; heading.textContent = `رول ${title} — اترك السعر فارغًا لو مش هتستخدمه.`; fields.push(heading);
    fields.push(labelField(`سعر رول ${title} بالجنيه`, `${prefix}Price`, { placeholder: 'اختياري' }));
    fields.push(labelField(`الطول الصالح للرول ${title} بالمليمتر`, `${prefix}LengthMm`, { type: 'number', value: '100000' }));
    fields.push(labelField(`العرض الصالح للرول ${title} بالمليمتر`, `${prefix}WidthMm`, { type: 'number', value: prefix === 'bubble' ? '500' : '250' }));
    fields.push(labelField(`التداخل المقاس لرول ${title} بالمليمتر`, `${prefix}OverlapMm`, { type: 'number', value: '20' }));
    fields.push(labelField(`عدد الطبقات لرول ${title}`, `${prefix}Layers`, { type: 'number', value: prefix === 'bubble' ? '2' : '1' }));
    fields.push(labelField(`سماح إغلاق اللفة لرول ${title} بالمليمتر`, `${prefix}SeamMm`, { type: 'number', value: '0' }));
    fields.push(labelField(`تغطية الطرفين الكلية لرول ${title} بالمليمتر`, `${prefix}EndCoverageMm`, { type: 'number', value: '0' }));
    fields.push(labelField(`تكلفة يدوية بديلة لرول ${title} بالجنيه`, `${prefix}Override`, { placeholder: 'اختياري' }));
    fields.push(labelField(`سبب تعديل تكلفة ${title}`, `${prefix}OverrideReason`, { placeholder: 'مطلوب عند التعديل اليدوي', full: true }));
  }
}

function makePackagingEstimate(values) {
  const rolls = [];
  for (const [prefix, kind] of [['bubble', 'bubble'], ['stretch', 'stretch']]) {
    if (!values[`${prefix}Price`]) continue;
    const dimension = (field, allowZero = false) => {
      const value = Number(values[field]);
      if (!Number.isSafeInteger(value) || (allowZero ? value < 0 : value <= 0)) throw new Error(`راجع قيمة ${field} بالمليمتر.`);
      return value;
    };
    const roll = {
      kind,
      rollPricePiasters: currencyToPiasters(values[`${prefix}Price`], { allowZero: true }),
      usableLengthMm: dimension(`${prefix}LengthMm`),
      usableWidthMm: dimension(`${prefix}WidthMm`),
      overlapMm: dimension(`${prefix}OverlapMm`, true),
      layers: dimension(`${prefix}Layers`),
      seamAllowanceMm: dimension(`${prefix}SeamMm`, true),
      endCoverageMm: dimension(`${prefix}EndCoverageMm`, true)
    };
    if (values[`${prefix}Override`]) {
      roll.manualOverridePiasters = currencyToPiasters(values[`${prefix}Override`], { allowZero: true });
      roll.manualOverrideReason = values[`${prefix}OverrideReason`];
    } else if (values[`${prefix}OverrideReason`]) throw new Error('اكتب مبلغ التعديل اليدوي وسببه معًا.');
    rolls.push(roll);
  }
  if (!rolls.length) return null;
  const dimension = (field) => {
    const value = Number(values[field]);
    if (!Number.isSafeInteger(value) || value <= 0) throw new Error('أدخل طول وعرض وارتفاع الطرد بالمليمتر.');
    return value;
  };
  const quantity = Number(values.parcelQuantity);
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error('عدد الطرود لازم يكون عددًا صحيحًا موجبًا.');
  return { rolls, parcels: [{ lengthMm: dimension('parcelLengthMm'), widthMm: dimension('parcelWidthMm'), heightMm: dimension('parcelHeightMm'), quantity }] };
}

function openComparePlansV2Dialog() {
  document.querySelectorAll('.modal-backdrop').forEach((el) => el.remove());
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const card = document.createElement('div');
  card.className = 'modal-card';
  card.innerHTML = `
    <form id="compare-plans-form" class="form-grid v2-calc-grid">
      <h3>مقارنة خطط الصرف (التكلفة الكلية أولًا ثم الهالك)</h3>
      <div class="inventory-note full">يقارن الخادم الخطط الصالحة بالأولوية: أقل تكلفة كلية أولًا، ثم أقل نسبة هالك عند التساوي.</div>
      <label><span>اسم الخطة الأولى (بواقي)</span><input name="label1" class="input" type="text" value="سحب من البواقي الفرعية" required></label>
      <label><span>المصدر</span><select name="source1" class="input"><option value="offcut" selected>بواقي</option><option value="mixed">مختلط</option><option value="full_sheet">لوح كامل</option></select></label>
      <label><span>التكلفة الكلية (ج.م)</span><input name="cost1" class="input" type="number" step="0.01" min="0" value="620" required></label>
      <label><span>نسبة الهالك (%)</span><input name="waste1" class="input" type="number" step="0.01" min="0" max="100" value="8" required></label>
      <label><span>اسم الخطة الثانية (لوح كامل)</span><input name="label2" class="input" type="text" value="سحب لوح كامل" required></label>
      <label><span>المصدر</span><select name="source2" class="input"><option value="full_sheet" selected>لوح كامل</option><option value="mixed">مختلط</option><option value="offcut">بواقي</option></select></label>
      <label><span>التكلفة الكلية (ج.م)</span><input name="cost2" class="input" type="number" step="0.01" min="0" value="1000" required></label>
      <label><span>نسبة الهالك (%)</span><input name="waste2" class="input" type="number" step="0.01" min="0" max="100" value="10" required></label>
      <div class="v3-toolbar full">
        <button type="submit" class="button button-primary">قارن الخطط (خادم V3)</button>
        <button type="button" class="button button-quiet" id="compare-plans-close">إغلاق</button>
      </div>
      <div id="compare-plans-out" class="full"></div>
    </form>`;
  backdrop.append(card);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
  card.querySelector('#compare-plans-close')?.addEventListener('click', () => backdrop.remove());
  card.querySelector('#compare-plans-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.currentTarget);
    const out = card.querySelector('#compare-plans-out');
    out.innerHTML = '<p class="muted">جاري المقارنة…</p>';
    try {
      const res = await apiRequest('/api/v3/workshop/compare-plans-v2', {
        method: 'POST',
        body: JSON.stringify({
          plans: [
            {
              id: 'plan-1',
              label: String(fd.get('label1') || '').trim(),
              sourceKind: String(fd.get('source1') || 'offcut'),
              totalCostPiasters: Math.round(Number(fd.get('cost1')) * 100),
              wastePercent: String(fd.get('waste1') || '0')
            },
            {
              id: 'plan-2',
              label: String(fd.get('label2') || '').trim(),
              sourceKind: String(fd.get('source2') || 'full_sheet'),
              totalCostPiasters: Math.round(Number(fd.get('cost2')) * 100),
              wastePercent: String(fd.get('waste2') || '0')
            }
          ]
        })
      });
      out.innerHTML = `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>الترتيب</th><th>الخطة</th><th>التكلفة</th><th>الفرق عن الأفضل</th><th>الهالك</th><th>التوصية</th></tr></thead>
        <tbody>${(res.rankedPlans ?? []).map((p) => `<tr>
          <td>${escapeHtmlSafe(p.rank)}</td>
          <td>${escapeHtmlSafe(p.label)}</td>
          <td>${fmtEgp(p.totalCostPiasters)}</td>
          <td>${fmtEgp(p.costDeltaFromBestPiasters)}</td>
          <td>${escapeHtmlSafe(p.wastePercent)}%</td>
          <td>${p.recommended ? '<span class="badge is-success">موصى بها</span>' : 'بديل'}</td>
        </tr>`).join('')}</tbody>
      </table></div>`;
    } catch (err) {
      out.innerHTML = `<p class="inline-error">${escapeHtmlSafe(err.message)}</p>`;
    }
  });
  document.body.append(backdrop);
}

function renderInventoryConsole() {
  const content = document.querySelector('.content');
  if (!content) return;
  content.innerHTML = `
    <section class="page-heading inventory-heading">
      <div><p class="eyebrow">إدارة المخزون</p><h1>المخزون والعُهد</h1><p>مخزن الصيانة، العُهد النقدية وعُهد المواد والأدوات.</p></div>
      <button id="inventory-refresh" class="button button-quiet" type="button">تحديث الأرصدة</button>
    </section>
    <div class="inventory-actions" aria-label="حركات المخزون والعهد"></div>
    <div id="inventory-limit-note" class="inventory-note" hidden>بعض قوائم الاختيار تجاوزت حد العرض؛ تم إيقاف تسجيل الحركات حتى لا تختار سجلًا غير ظاهر.</div>
    <div class="inventory-note">الباقي يحتفظ بالخامة والمقاس والتكلفة الدفترية. اقتراح الباقي لا يغيّر السعر، والحجز لا يتم إلا بعد موافقة الأدمن على أمر الورشة.</div>
    <div class="admin-tabs inventory-tabs" role="tablist" aria-label="أقسام المخزون"></div>
    <section id="inventory-results" class="inventory-results" aria-live="polite"></section>`;
  updateBreadcrumb('المخزون والبواقي والعُهد');
  const locked = Object.values(state.inventoryOverview?.references?.truncated ?? {}).some(Boolean);
  document.querySelector('#inventory-limit-note').hidden = !locked;
  const actions = document.querySelector('.inventory-actions');
  for (const [action, label] of INVENTORY_ACTIONS) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'button button-primary inventory-action';
    button.textContent = label; button.disabled = locked && !['create-material', 'create-warehouse', 'compare-plans-v2'].includes(action);
    button.addEventListener('click', () => action === 'compare-plans-v2' ? openComparePlansV2Dialog() : openInventoryDialog(action)); actions.append(button);
  }
  for (const [tab, label] of INVENTORY_TABS) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'admin-tab' + (state.inventoryTab === tab ? ' is-active' : '');
    button.setAttribute('role', 'tab'); button.setAttribute('aria-selected', String(state.inventoryTab === tab)); button.textContent = label;
    button.addEventListener('click', () => { state.inventoryTab = tab; renderInventoryTab(); });
    document.querySelector('.inventory-tabs').append(button);
  }
  document.querySelector('#inventory-refresh').addEventListener('click', () => loadInventoryOverview());
  renderInventoryTab();
  const invContent = document.querySelector('.content');
  if (invContent) void appendInventoryErpPanels(invContent, erpPanelContext());
}

async function loadInventoryOverview() {
  const results = document.querySelector('#inventory-results');
  if (results) results.innerHTML = '<div class="loading-state">جاري تحميل الأرصدة والحركات…</div>';
  try {
    state.inventoryOverview = await apiRequest('/api/v3/inventory/overview');
    renderInventoryConsole();
  } catch (error) {
    if (!results) return;
    results.replaceChildren();
    const message = document.createElement('p'); message.className = 'inline-error'; message.textContent = error.message; results.append(message);
  }
}

function inventoryCell(value) {
  const cell = document.createElement('td'); cell.textContent = value === undefined || value === null || value === '' ? '—' : String(value); return cell;
}

function inventoryTable(host, headings, rows, emptyMessage) {
  if (!rows.length) {
    const empty = document.createElement('div'); empty.className = 'empty-state';
    const copy = document.createElement('p'); copy.textContent = emptyMessage; empty.append(copy); host.append(empty); return;
  }
  const wrapper = document.createElement('div'); wrapper.className = 'table-scroll';
  const table = document.createElement('table'); const head = document.createElement('thead'); const headRow = document.createElement('tr');
  for (const heading of headings) { const cell = document.createElement('th'); cell.textContent = heading; headRow.append(cell); }
  head.append(headRow); table.append(head); const body = document.createElement('tbody');
  for (const row of rows) { const tr = document.createElement('tr'); for (const value of row) tr.append(inventoryCell(value)); body.append(tr); }
  table.append(body); wrapper.append(table); host.append(wrapper);
}

function formatPiasters(value) {
  const amount = BigInt(value ?? 0); const abs = amount < 0n ? -amount : amount;
  return `${amount < 0n ? '−' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')} ج.م`;
}

function piastersToInput(value) {
  if (value === undefined || value === null) return '';
  const amount = BigInt(value); return `${amount / 100n}.${(amount % 100n).toString().padStart(2, '0')}`;
}

function formatInventoryQuantity(value) {
  const text = String(value ?? '0');
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
}

function inventoryQuantityScaled4(value) {
  const match = /^(0|[1-9]\d{0,13})(?:\.(\d{1,4}))?$/.exec(String(value ?? ''));
  return match ? BigInt(match[1]) * 10_000n + BigInt((match[2] ?? '').padEnd(4, '0') || '0') : null;
}

function formatInventoryDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat('ar-EG-u-nu-latn', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Cairo' }).format(date);
}

function appendInventoryNote(host, message) {
  const note = document.createElement('p'); note.className = 'inventory-note'; note.textContent = message; host.append(note);
}

function renderInventoryTab() {
  const host = document.querySelector('#inventory-results');
  if (!host) return;
  host.replaceChildren(); const overview = state.inventoryOverview;
  if (!overview) { const loading = document.createElement('div'); loading.className = 'loading-state'; loading.textContent = 'مستنيين قراءة الأرصدة من قاعدة V3.'; host.append(loading); return; }
  document.querySelectorAll('.inventory-tabs .admin-tab').forEach((button, index) => {
    const active = INVENTORY_TABS[index][0] === state.inventoryTab;
    button.classList.toggle('is-active', active); button.setAttribute('aria-selected', String(active));
  });
  if (state.inventoryTab === 'stock') {
    const title = document.createElement('h2'); title.className = 'inventory-section-title'; title.textContent = 'مخزن الصيانة'; host.append(title);
    const stockRows = overview.stockBalances.filter((row) => row.warehouseKind === 'maintenance_stock');
    inventoryTable(host, ['كود المخزن', 'الخامة', 'الكمية', 'القيمة الدفترية'], stockRows.map((row) => [
      `${row.warehouseCode} · ${row.warehouseName}`, `${row.materialCode} · ${row.materialName}`,
      `${formatInventoryQuantity(row.quantity)} ${row.unit}`, formatPiasters(row.valuePiasters)
    ]), 'لا توجد أرصدة حالية في مخزن الصيانة.');
    const valuationTitle = document.createElement('h2'); valuationTitle.className = 'inventory-section-title';
    valuationTitle.textContent = 'مصالحة تقييم المخزون'; host.append(valuationTitle);
    inventoryTable(host, ['الخامة / المخزن', 'التاريخ', 'المصدر', 'فرق التقييم', 'الترحيل'], (overview.stockValuations ?? []).map(row => [
      `${row.materialCode} · ${row.warehouseCode}`, formatInventoryDate(row.valuedAt), row.sourceId,
      formatPiasters(row.deltaPiasters), row.postingStatus === 'posted' ? 'مرحّل' : 'بانتظار ربط الحسابات'
    ]), 'لا توجد فروق تقييم مسجلة.');
    for (const row of overview.stockValuations ?? []) if (row.postingStatus === 'pending_mapping') {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'button button-quiet';
      button.textContent = `ترحيل فرق ${row.materialCode} · ${row.warehouseCode}`;
      button.addEventListener('click', async () => {
        button.disabled = true;
        try { await submitV3SyncOperation(row.kind === 'offcut' ? 'inventory.offcut-valuation.post' : 'inventory.valuation.post', 'stock_valuation', row.id, {}, null, null, button); await loadInventoryOverview(); }
        catch (error) { showToast(error.message || 'تعذر ترحيل فرق التقييم.'); button.disabled = false; }
      }); host.append(button);
    }
    if (overview.truncated.stockBalances) appendInventoryNote(host, 'نتائج أرصدة المخازن اتقصت عند 1000 صف.');
    const priceTitle = document.createElement('h2'); priceTitle.className = 'inventory-section-title'; priceTitle.textContent = 'آخر سعر شراء فعلي'; host.append(priceTitle);
    inventoryTable(host, ['الخامة', 'السعر للوحدة', 'ساري من'], overview.lastActualPrices.map((row) => [
      row.materialCode, `${formatPiasters(row.pricePiasters)} / ${row.unit}`, formatInventoryDate(row.effectiveFrom)
    ]), 'لسه مفيش أسعار شراء مسجلة.');
    const referenceTitle = document.createElement('h2'); referenceTitle.className = 'inventory-section-title'; referenceTitle.textContent = 'آخر سعر سوق مرجعي يدوي'; host.append(referenceTitle);
    inventoryTable(host, ['الخامة', 'السعر للوحدة', 'ساري من'], overview.lastReferencePrices.map((row) => [
      row.materialCode, `${formatPiasters(row.pricePiasters)} / ${row.unit}`, formatInventoryDate(row.effectiveFrom)
    ]), 'مفيش أسعار سوق مرجعية يدوية.');
    const workshopPurchasesTitle = document.createElement('h2'); workshopPurchasesTitle.className = 'inventory-section-title';
    workshopPurchasesTitle.textContent = 'مشتريات خامات الورشة من غير إضافة رصيد ألواح'; host.append(workshopPurchasesTitle);
    inventoryTable(host, ['التاريخ', 'الخامة', 'الكمية', 'المدفوع', 'السعر الفعلي للوحدة', 'المحمّل على الأوامر', 'غير الموزع'],
      (overview.workshopMaterialPurchases ?? []).map((row) => [
        formatInventoryDate(row.purchasedAt), `${row.materialCode} · ${row.materialName}`, `${formatInventoryQuantity(row.quantity)} ${row.unit}`,
        formatPiasters(row.totalPiasters), formatPiasters(row.unitCostPiasters), formatPiasters(row.allocatedPiasters), formatPiasters(row.unallocatedPiasters)
      ]), 'لا توجد مشتريات ورشة مسجلة.');
    for (const purchase of (overview.workshopMaterialPurchases ?? []).filter((row) => row.status === 'posted' && BigInt(row.unallocatedPiasters) > 0n)) {
      const card = document.createElement('div'); card.className = 'inventory-note';
      const summary = document.createElement('span'); summary.textContent = `${purchase.materialCode}: باقي ${formatPiasters(purchase.unallocatedPiasters)} غير موزع على استهلاك أمر ورشة.`;
      const allocate = document.createElement('button'); allocate.type = 'button'; allocate.className = 'button button-primary'; allocate.textContent = 'تحميل تكلفة على أمر';
      allocate.addEventListener('click', () => openInventoryDialog('allocate-workshop-cost', purchase));
      card.append(summary, allocate); host.append(card);
    }
  } else if (state.inventoryTab === 'custody') {
    const title = document.createElement('h2'); title.className = 'inventory-section-title'; title.textContent = 'العُهد النشطة'; host.append(title);
    const kinds = { cash: 'نقدية', material: 'مواد', tool: 'أدوات' };
    inventoryTable(host, ['الموظف', 'النوع', 'رصيد النقدية', 'تاريخ الفتح'], overview.custodyAccounts.map((row) => [
      `${row.employeeCode} · ${row.employeeName}`, kinds[row.kind] ?? row.kind,
      row.kind === 'cash' ? formatPiasters(row.cashBalancePiasters) : '—', formatInventoryDate(row.openedAt)
    ]), 'لا توجد عهد نشطة.');
    const materialTitle = document.createElement('h2'); materialTitle.className = 'inventory-section-title'; materialTitle.textContent = 'أرصدة المواد والأدوات مع الموظفين'; host.append(materialTitle);
    inventoryTable(host, ['الموظف', 'الخامة', 'الكمية', 'القيمة'], overview.custodyMaterials.map((row) => [
      `${row.employeeCode} · ${row.employeeName}`, `${row.materialCode} · ${row.materialName}`,
      `${formatInventoryQuantity(row.quantity)} ${row.unit}`, formatPiasters(row.valuePiasters)
    ]), 'لا توجد مواد أو أدوات بعهد الموظفين.');
    const settlementsTitle = document.createElement('h2'); settlementsTitle.className = 'inventory-section-title'; settlementsTitle.textContent = 'التسويات اليدوية'; host.append(settlementsTitle);
    inventoryTable(host, ['الموظف', 'النوع', 'التاريخ', 'رد نقدي', 'قيمة مواد مرتجعة', 'الحالة', 'ملاحظات'], overview.custodySettlements.map((row) => [
      `${row.employeeCode} · ${row.employeeName}`, row.kind === 'cash' ? 'نقدية' : row.kind === 'tool' ? 'أدوات' : 'مواد',
      formatInventoryDate(row.settledAt), formatPiasters(row.cashPiasters), formatPiasters(row.materialValuePiasters),
      row.status === 'draft' ? 'مسودة' : row.status === 'posted' ? 'مُرحّلة' : row.status, row.notes
    ]), 'لا توجد تسويات مسجلة.');
    for (const draft of overview.custodySettlements.filter((row) => row.status === 'draft')) {
      const card = document.createElement('div'); card.className = 'inventory-note';
      const summary = document.createElement('span'); summary.textContent = `مسودة ${draft.employeeCode}: نقدي ${formatPiasters(draft.cashPiasters)} · مواد ${formatPiasters(draft.materialValuePiasters)} · ${draft.lineCount} بند. راجعها قبل الترحيل.`;
      const post = document.createElement('button'); post.type = 'button'; post.className = 'button button-primary'; post.textContent = 'ترحيل التسوية';
      post.addEventListener('click', () => openInventoryDialog('post-settlement', draft));
      card.append(summary, post); host.append(card);
    }
    if (overview.truncated.custodyAccounts || overview.truncated.custodyMaterials) appendInventoryNote(host, 'نتائج العهد اتقصت عند 1000 صف.');
  } else if (state.inventoryTab === 'offcuts') {
    const title = document.createElement('h2'); title.className = 'inventory-section-title'; title.textContent = 'بواقي الألواح المسجلة'; host.append(title);
    const records = overview.offcuts ?? [];
    if (!records.length) {
      const empty = document.createElement('div'); empty.className = 'empty-state';
      const copy = document.createElement('p'); copy.textContent = 'مفيش بواقي مسجلة. سجّل فقط باقيًا فعليًا معروف المقاس والتكلفة.'; empty.append(copy); host.append(empty);
    } else {
      const wrapper = document.createElement('div'); wrapper.className = 'table-scroll';
      const table = document.createElement('table'); const head = document.createElement('thead'); const headRow = document.createElement('tr');
      for (const label of ['الخامة', 'المقاس الفعلي', 'الحالة', 'القيمة الدفترية', 'المخزن / الأمر', 'الإجراء']) { const th = document.createElement('th'); th.textContent = label; headRow.append(th); }
      head.append(headRow); table.append(head); const body = document.createElement('tbody');
      const statuses = { available: 'متاح', reserved: 'محجوز', consumed: 'مستهلك', scrapped: 'هالك', sold: 'مباع', review: 'مراجعة' };
      const qualities = { usable: 'صالح', limited: 'محدود', scrap: 'هالك', review: 'مراجعة' };
      for (const item of records) {
        const row = document.createElement('tr');
        row.append(inventoryCell(`${item.materialCode} · ${item.materialName}`));
        const dimensionsCell=inventoryCell(`${item.widthMm} × ${item.lengthMm} مم${item.thicknessMm ? ` · سُمك ${item.thicknessMm} مم` : ''} · ${item.shape?.color || 'لون غير مسجل'} · ${item.shape?.orientation || 'الاتجاه غير مسجل'}`);
        if (item.shape?.geometry==='irregular' && Array.isArray(item.shape.outlineMm)) {
          const detail=document.createElement('details'), summary=document.createElement('summary'); summary.textContent='عرض حدود الباقي';
          const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
          svg.setAttribute('viewBox',`0 0 ${Number(item.widthMm)} ${Number(item.lengthMm)}`); svg.setAttribute('width','140'); svg.setAttribute('height','100');
          const polygon=document.createElementNS('http://www.w3.org/2000/svg','polygon');
          polygon.setAttribute('points',item.shape.outlineMm.map(p=>`${Number(p[0])},${Number(p[1])}`).join(' '));
          polygon.setAttribute('fill','#8cb9ad'); svg.append(polygon); detail.append(summary,svg); dimensionsCell.append(detail);
        }
        row.append(dimensionsCell);
        row.append(inventoryCell(`${statuses[item.status] ?? item.status} · ${qualities[item.quality] ?? item.quality}`));
        row.append(inventoryCell(formatPiasters(item.bookValuePiasters)));
        row.append(inventoryCell(`${item.warehouseCode ?? '—'}${item.workshopOrderNumber ? ` · ${item.workshopOrderNumber}` : ''}`));
        const actionCell = document.createElement('td');
        if (item.status === 'reserved' && item.reservedPlanId) {
          actionCell.textContent='محجوز في مخطط أمر الورشة · '+(item.workshopOrderNumber||'');
        } else if (item.status === 'reserved' && item.allocationId) {
          const confirmCut = document.createElement('button'); confirmCut.type = 'button'; confirmCut.className = 'button button-primary'; confirmCut.textContent = 'تأكيد القص';
          confirmCut.addEventListener('click', () => openInventoryDialog('confirm-offcut-cut', item)); actionCell.append(confirmCut);
          const release = document.createElement('button'); release.type = 'button'; release.className = 'button button-quiet'; release.textContent = 'تحرير الحجز';
          release.addEventListener('click', () => openInventoryDialog('release-offcut', item)); actionCell.append(release);
        } else if (item.status === 'available') {
          const sell = document.createElement('button'); sell.type = 'button'; sell.className = 'button button-quiet'; sell.textContent = 'بيع وإيداع';
          sell.addEventListener('click', () => openInventoryDialog('sell-offcut', item)); actionCell.append(sell);
          if(item.shape?.geometry==='irregular'&&item.shape.reviewRequired===false&&item.quality==='limited') {
            const manual=document.createElement('button');manual.type='button';manual.className='button button-quiet';manual.textContent='حجز يدوي داخل الرسم';
            manual.addEventListener('click',()=>openInventoryDialog('reserve-irregular',item));actionCell.append(manual);
          }
        } else if (item.status==='review' && item.shape?.reviewRequired===true && ['irregular','rectangle'].includes(item.shape?.geometry)) {
          const review=document.createElement('button'); review.type='button'; review.className='button button-quiet'; review.textContent='مراجعة الرسم';
          review.addEventListener('click',()=>openInventoryDialog('review-offcut-outline',item)); actionCell.append(review);
        } else actionCell.textContent = '—';
        row.append(actionCell); body.append(row);
      }
      table.append(body); wrapper.append(table); host.append(wrapper);
    }
    appendInventoryNote(host, 'القيمة الدفترية متاحة للأدمن فقط. العامل لا يرى الأسعار. أمر تأكيد القص يسجل القياسات والهالك أو الباقي مرة واحدة؛ واجهة العامل المستقلة ستتصل بهذا الأمر ضمن Card20.');
    if (overview.truncated.offcuts) appendInventoryNote(host, 'قائمة البواقي اتقصت عند 1000 سجل.');
    const cutsTitle = document.createElement('h2'); cutsTitle.className = 'inventory-section-title'; cutsTitle.textContent = 'تأكيد القص وفرق المقاس والتكلفة'; host.append(cutsTitle);
    const cuts = overview.offcutCutConfirmations ?? [];
    inventoryTable(host,
      ['الأمر / الخامة', 'المخطط مم', 'الفعلي مم', 'الفرق مم', 'المتبقي', 'تكلفة المستهلك', 'قيمة المتبقي', 'مراجعة التكلفة', 'العامل / الوقت'],
      cuts.map((cut) => [
        `${cut.workshopOrderNumber} · ${cut.materialCode}`,
        `${cut.plannedWidthMm} × ${cut.plannedLengthMm}`,
        `${cut.actualWidthMm} × ${cut.actualLengthMm}${cut.actualRotation ? ' · مدوّر' : ''}`,
        `${cut.widthDifferenceMm} × ${cut.lengthDifferenceMm}`,
        cut.remainderOffcutId ? `${cut.remainderAreaMm2} مم² · ${cut.remainderSide === 'both' ? 'يمين وأسفل' : cut.remainderSide === 'right' ? 'يمين' : 'أسفل'}` : 'هالك',
        formatPiasters(cut.consumedValuePiasters), formatPiasters(cut.remainderValuePiasters),
        cut.costStatus === 'pending' ? 'بانتظار اعتماد الأدمن' : cut.costStatus === 'posted' ? 'مُرحّلة' : 'لا يوجد ربط شراء',
        `${cut.confirmedByLogin} · ${formatInventoryDate(cut.confirmedAt)}`
      ]), 'لسه مفيش تأكيد قص مسجل.');
    for (const cut of cuts.filter((item) => item.costStatus === 'pending')) {
      const card = document.createElement('div'); card.className = 'inventory-note';
      const summary = document.createElement('span'); summary.textContent = `${cut.workshopOrderNumber} · تكلفة مستهلكة ${formatPiasters(cut.consumedValuePiasters)} · باقي ${formatPiasters(cut.remainderValuePiasters)}. راجع الأبعاد قبل ترحيل تكلفة المخزون.`;
      const postCost = document.createElement('button'); postCost.type = 'button'; postCost.className = 'button button-primary'; postCost.textContent = 'اعتماد التكلفة وترحيلها';
      postCost.addEventListener('click', () => openInventoryDialog('post-offcut-cost', cut));
      card.append(summary, postCost); host.append(card);
    }
    if (overview.truncated.offcutCutConfirmations) appendInventoryNote(host, 'سجل تأكيد القص اتقص عند 1000 حركة.');
  } else {
    const rows = [
      ...overview.recentStockMovements.map((row) => ({ date: row.occurredAt, kind: 'مخزون', source: row.movementKind,
        subject: `${row.materialCode} · ${row.warehouseCode}`,
        quantity: `${row.quantityDelta} ${overview.references.materials.find((m) => m.id === row.materialId)?.unit ?? ''}`,
        amount: formatPiasters(row.amountPiasters) })),
      ...overview.recentCustodyMovements.map((row) => ({ date: row.occurredAt, kind: 'عهدة', source: row.sourceType,
        subject: row.materialCode ? `${row.materialCode} · ${row.employeeCode}` : `نقدية · ${row.employeeCode}`,
        quantity: row.quantity === null ? '—' : `${row.direction === 'out' ? '−' : '+'}${formatInventoryQuantity(row.quantity)}`,
        amount: formatPiasters(row.amountPiasters) }))
    ].sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime()).slice(0, 100);
    inventoryTable(host, ['التاريخ', 'النوع', 'الحركة', 'الخامة / الموظف', 'الكمية', 'القيمة'], rows.map((row) => [
      formatInventoryDate(row.date), row.kind, row.source, row.subject, row.quantity, row.amount
    ]), 'لا توجد حركات مسجلة.');
  }
}

function inventorySelect(items, labelFor, includeNone = false) {
  const options = items.map((item) => ({ value: item.id, label: labelFor(item) }));
  if (includeNone) options.unshift({ value: 'none', label: 'بدون ربط' });
  return options;
}

function orderOptions(overview, includeNone = false) {
  const options = [
    ...overview.references.maintenanceOrders.map((row) => ({ value: `maintenance:${row.id}`, label: `صيانة · ${row.month} · ${row.id.slice(0, 8)}` })),
    ...overview.references.workshopOrders.map((row) => ({ value: `workshop:${row.id}`, label: `ورشة · ${row.displayNumber} · ${row.id.slice(0, 8)}` }))
  ];
  if (includeNone) options.unshift({ value: 'none', label: 'بدون ربط بأمر' });
  return options;
}

function inventoryDateField(label, name) {
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return labelField(label, name, { type: 'date', required: true, value: `${part.year}-${part.month}-${part.day}` });
}

function currencyToPiasters(value, { allowZero = false } = {}) {
  const match = /^(0|[1-9]\d{0,11})(?:\.(\d{1,2}))?$/.exec(String(value ?? '').trim());
  if (!match) throw new Error('اكتب مبلغًا بالجنيه لحد قرشين، من غير فواصل أو رموز.');
  const cents = BigInt(match[1]) * 100n + BigInt((match[2] ?? '').padEnd(2, '0') || '0');
  if (cents > 9223372036854775807n || (!allowZero && cents <= 0n)) throw new Error('المبلغ لازم يكون أكبر من صفر وضمن الحد المسموح.');
  return cents.toString();
}

function splitOrderReference(value) {
  if (!value || value === 'none') return {};
  const [kind, id] = value.split(':');
  return kind === 'maintenance' ? { maintenanceOrderId: id } : { workshopOrderId: id };
}

async function pushInventoryOperation(command, entityType, payload, entityId = crypto.randomUUID()) {
  return pushOperation(command, entityType, payload, { operationId: crypto.randomUUID(), entityId, baseVersion: null });
}

function openInventoryDialog(action, record = null) {
  const overview = state.inventoryOverview;
  if (!overview) { showToast('حمّل أرصدة المخزون الأول.', true); return; }
  const refs = overview.references;
  const cashAccounts = overview.custodyAccounts.filter((account) => account.kind === 'cash');
  const materialAccounts = overview.custodyAccounts.filter((account) => ['material', 'tool'].includes(account.kind));
  const stockWarehouses = refs.warehouses.filter((warehouse) => warehouse.kind === 'maintenance_stock');
  const fields = []; let title; let submitLabel; let onSubmit;
  if (action === 'create-material') {
    title = 'إضافة خامة للمخزون'; submitLabel = 'إضافة الخامة';
    fields.push(labelField('كود الخامة', 'code', { required: true, placeholder: 'مثال WIRE-01' }));
    fields.push(labelField('اسم الخامة', 'name', { required: true, full: true }));
    fields.push(labelField('وحدة القياس', 'unit', { required: true, options: [
      { value: 'piece', label: 'قطعة' }, { value: 'meter', label: 'متر طولي' }, { value: 'square_meter', label: 'متر مربع' },
      { value: 'kilogram', label: 'كيلوجرام' }, { value: 'gram', label: 'جرام' }, { value: 'liter', label: 'لتر' },
      { value: 'roll', label: 'لفة' }, { value: 'set', label: 'طقم' }, { value: 'box', label: 'علبة' }, { value: 'unit', label: 'وحدة' }
    ] }));
    onSubmit = (values) => pushInventoryOperation('inventory.material.create', 'material', values);
  } else if (action === 'reference-price') {
    title = 'تحديث سعر السوق المرجعي'; submitLabel = 'حفظ السعر المرجعي';
    fields.push(labelField('الخامة', 'materialId', { required: true, options: inventorySelect(refs.materials, (row) => `${row.code} · ${row.name} (${row.unit})`), full: true }));
    fields.push(labelField('السعر بالجنيه للوحدة', 'price', { required: true, placeholder: 'مثال 42.50' }));
    fields.push(labelField('سبب تحديث السعر', 'reason', { required: true, full: true, placeholder: 'مصدر سعر السوق أو تاريخ العرض' }));
    onSubmit = (values) => {
      const material = refs.materials.find((item) => item.id === values.materialId);
      return pushInventoryOperation('inventory.reference-price.set', 'material_price', {
        materialId: values.materialId, unit: material?.unit, pricePiasters: currencyToPiasters(values.price, { allowZero: true }), reason: values.reason
      });
    };
  } else if (action === 'calculate-price') {
    title = 'حاسبة تكلفة تقديرية'; submitLabel = 'احسب التكلفة';
    const estimateNote = document.createElement('div'); estimateNote.className = 'inventory-note full';
    estimateNote.textContent = 'الحساب لا يغيّر سعر عميل. اكتب رقم عرض لحفظ نسخة تكلفة وسعر كمسودة داخل V3؛ النسخة القديمة لا تتغير تلقائيًا.'; fields.push(estimateNote);
    const materialField = labelField('الخامة', 'materialId', { required: true, options: inventorySelect(refs.materials, (row) => `${row.code} · ${row.name} (${row.unit})`), full: true });
    const actualPriceField = labelField('تكلفة الشراء الفعلية للوحدة بالجنيه', 'actualUnitCost', { required: true, placeholder: '0.00' });
    const referencePriceField = labelField('سعر السوق المرجعي للوحدة بالجنيه', 'referenceUnitPrice', { required: true, placeholder: '0.00' });
    const fillPrices = () => {
      const id = materialField.querySelector('select').value;
      actualPriceField.querySelector('input').value = piastersToInput(overview.lastActualPrices.find((row) => row.materialId === id)?.pricePiasters);
      referencePriceField.querySelector('input').value = piastersToInput(overview.lastReferencePrices.find((row) => row.materialId === id)?.pricePiasters);
    };
    materialField.querySelector('select').addEventListener('change', fillPrices);
    fields.push(materialField);
    fields.push(labelField('الكمية', 'quantity', { required: true, value: '1' }));
    const etoPartLengthField = labelField('ETO طول القطعة مم (اختياري)', 'etoPartLengthMm', { type: 'number', placeholder: 'مثال 1200' });
    const etoPartWidthField = labelField('ETO عرض القطعة مم (اختياري)', 'etoPartWidthMm', { type: 'number', placeholder: 'مثال 600' });
    const etoSheetLengthField = labelField('ETO طول اللوح مم', 'etoSheetLengthMm', { type: 'number', value: '2400' });
    const etoSheetWidthField = labelField('ETO عرض اللوح مم', 'etoSheetWidthMm', { type: 'number', value: '1200' });
    const physicalPercentField = labelField('نسبة الاستخدام الفعلية %', 'physicalPercent', { required: true, value: '100' });
    const syncEtoPercent = () => {
      const pL = Number(etoPartLengthField.querySelector('input').value);
      const pW = Number(etoPartWidthField.querySelector('input').value);
      const sL = Number(etoSheetLengthField.querySelector('input').value) || 2400;
      const sW = Number(etoSheetWidthField.querySelector('input').value) || 1200;
      if (pL > 0 && pW > 0 && sL > 0 && sW > 0) {
        const pct = Math.min(100, Math.max(0.01, ((pL * pW) / (sL * sW)) * 100));
        physicalPercentField.querySelector('input').value = Number(pct.toFixed(2)).toString();
      }
    };
    [etoPartLengthField, etoPartWidthField, etoSheetLengthField, etoSheetWidthField].forEach((f) => {
      f.querySelector('input').addEventListener('input', syncEtoPercent);
    });
    fields.push(etoPartLengthField, etoPartWidthField, etoSheetLengthField, etoSheetWidthField);
    fields.push(physicalPercentField);
    const billingRuleField = labelField('طريقة احتساب النسبة', 'billingRule', { required: true, options: [
      { value: 'exact', label: 'بالنسبة الفعلية' }, { value: 'sheet-5-percent', label: 'لوح: تقريب 5% وحد 85%' }
    ] });
    const remainderField = labelField('الباقي متصل وصالح لإعادة الاستخدام', 'reusableRemainder', { type: 'checkbox', full: true });
    remainderField.hidden = true;
    billingRuleField.querySelector('select').addEventListener('change', (event) => { remainderField.hidden = event.currentTarget.value !== 'sheet-5-percent'; });
    fields.push(billingRuleField, remainderField);
    fields.push(actualPriceField, referencePriceField);
    fields.push(labelField('نوع الشغل', 'complexity', { required: true, options: [{ value: 'standard', label: 'عادي × 3' }, { value: 'large_or_difficult', label: 'كبير أو صعب × 4' }] }));
    fields.push(labelField('معامل الضرب اليدوي (اختياري للأدمن)', 'multiplierOverride', { type: 'number', placeholder: 'اتركه فارغًا للمعامل الافتراضي' }));
    fields.push(labelField('مستلزمات بالجنيه', 'supplies', { placeholder: '0.00' }));
    const packagingManualField = labelField('تغليف يدوي بالجنيه (بديل حاسبة الرول)', 'packaging', { placeholder: '0.00' });
    fields.push(packagingManualField);
    fields.push(labelField('نقل بالجنيه', 'transport', { placeholder: '0.00' }));
    fields.push(labelField('مباشر متفق عليه بالجنيه', 'direct', { placeholder: '0.00' }));
    fields.push(labelField('السعر النهائي اليدوي بالجنيه', 'finalPrice', { placeholder: 'اتركه فارغًا لاستخدام المقترح', full: true }));
    fields.push(labelField('وصف بند العرض (اختياري للحساب)', 'quoteDescription', { placeholder: 'مثال: ستاند أكريليك شفاف' }));
    fields.push(labelField('رقم عرض جديد لحفظ مسودة (اختياري)', 'quoteDisplayNumber', { placeholder: 'رقم فريد داخل V3' }));
    fields.push(labelField('رقم عرض سابق لإصدار مراجعة (اختياري)', 'quotationId', { placeholder: 'رقم مرجعي لعرض محفوظ سابقًا', full: true }));
    fields.push(labelField('قرار السعر المرجعي عند مراجعة عرض قديم', 'referenceDecision', { options: [
      { value: 'keep_current', label: 'الاحتفاظ بالنسخة الحالية' }, { value: 'use_latest_all', label: 'تحديث كل الخامات بالسعر المرجعي الحالي' },
      { value: 'use_latest_selected', label: 'تحديث الخامة المختارة فقط' }, { value: 'manual', label: 'إدخال يدوي موثق' }
    ] }));
    fields.push(labelField('سبب إصدار المراجعة', 'revisionReason', { placeholder: 'مطلوب عند مراجعة عرض قديم', full: true }));
    addPackagingEstimateFields(fields);
    const packagingInputEl = packagingManualField.querySelector('input');
    const rollPriceEls = fields
      .map((f) => f.querySelector('input[name="bubblePrice"], input[name="stretchPrice"]'))
      .filter(Boolean);
    const syncPackagingExclusion = () => {
      const hasManual = Boolean(packagingInputEl.value.trim()) && Number(packagingInputEl.value) > 0;
      const hasRoll = rollPriceEls.some((el) => Boolean(el.value.trim()) && Number(el.value) >= 0 && el.value.trim() !== '');
      rollPriceEls.forEach((el) => { el.disabled = hasManual; });
      packagingInputEl.disabled = hasRoll;
    };
    packagingInputEl.addEventListener('input', syncPackagingExclusion);
    rollPriceEls.forEach((el) => el.addEventListener('input', syncPackagingExclusion));
    onSubmit = async (values) => {
      const packagingEstimate = makePackagingEstimate(values);
      if (packagingEstimate && values.packaging) throw new Error('استخدم تقدير الرول أو مبلغ التغليف اليدوي، مش الاتنين معًا.');
      const pricingInput = {
        complexity: values.complexity,
        materials: [{ materialId: values.materialId, quantity: values.quantity,
          actualUnitCostPiasters: currencyToPiasters(values.actualUnitCost, { allowZero: true }),
          referenceUnitPricePiasters: currencyToPiasters(values.referenceUnitPrice, { allowZero: true }),
          physicalPercent: values.physicalPercent, billingRule: values.billingRule, reusableRemainder: values.reusableRemainder === 'on' }],
        pricingCosts: { suppliesPiasters: currencyToPiasters(values.supplies || '0', { allowZero: true }),
          packagingPiasters: packagingEstimate ? '0' : currencyToPiasters(values.packaging || '0', { allowZero: true }),
          transportPiasters: currencyToPiasters(values.transport || '0', { allowZero: true }),
          directPiasters: currencyToPiasters(values.direct || '0', { allowZero: true }) },
        finalPricePiasters: values.finalPrice ? currencyToPiasters(values.finalPrice, { allowZero: true }) : undefined
      };
      if (values.multiplierOverride && String(values.multiplierOverride).trim() !== '') {
        pricingInput.multiplierOverride = String(values.multiplierOverride).trim();
      }
      if (packagingEstimate) pricingInput.packagingEstimate = packagingEstimate;
      if (values.quotationId || values.quoteDisplayNumber) {
        if (!values.quoteDescription) throw new Error('اكتب وصف بند العرض قبل حفظ نسخة التسعير.');
        if (values.quotationId && values.quoteDisplayNumber) throw new Error('استخدم رقم عرض جديد أو معرّف عرض قديم، مش الاتنين معًا.');
        if (values.quotationId && ['use_latest_all', 'use_latest_selected'].includes(values.referenceDecision)) {
          const preview = await apiRequest(`/api/v3/pricing/quotes/${values.quotationId}/reference-changes`);
          if (preview.changedMaterials.length && !window.confirm(`السعر المرجعي هيغيّر أساس التسعير بمقدار ${formatPiasters(preview.impactPiasters)}. النسخة الحالية هتفضل محفوظة؛ إنشاء مراجعة جديدة؟`)) {
            throw new Error('اتلغى حفظ المراجعة؛ النسخة الحالية لسه محفوظة من غير تغيير.');
          }
        }
        const saveBody = values.quotationId
          ? { operationId: crypto.randomUUID(), quotationId: values.quotationId, description: values.quoteDescription,
              referenceDecision: values.referenceDecision, revisionReason: values.revisionReason, pricingInput,
              ...(values.referenceDecision === 'use_latest_selected' ? { selectedMaterialIds: [values.materialId] } : {}) }
          : { operationId: crypto.randomUUID(), displayNumber: values.quoteDisplayNumber, description: values.quoteDescription, pricingInput,
              componentDetails: [{ dimensions: { physicalPercent: values.physicalPercent } }] };
        const saved = await apiRequest('/api/v3/pricing/quotes', { method: 'POST', body: JSON.stringify(saveBody) });
        return { toastMessage: saved.keptCurrent
          ? `اتسجل قرار الاحتفاظ بعرض ${saved.displayNumber} · إصدار ${saved.version} من غير تغيير السعر.`
          : `اتحفظت مسودة ${saved.displayNumber} · إصدار ${saved.version} · السعر ${formatPiasters(saved.calculation.finalPricePiasters)} · التكلفة الفعلية ${formatPiasters(saved.calculation.actualCostPiasters)} · معرّف العرض ${saved.quotationId}.` };
      }
      const result = await apiRequest('/api/v3/pricing/calculate', { method: 'POST', body: JSON.stringify(pricingInput) });
      const warnings = [
        result.warningBelowPricingCost ? '⚠️ أقل من تكلفة التسعير' : '',
        result.warningBelowActualCost ? '⚠️ أقل من التكلفة الفعلية' : ''
      ].filter(Boolean).join(' · ');
      const netPiasters = BigInt(result.finalPricePiasters);
      const vat14 = (netPiasters * 14n + 50n) / 100n;
      const wht1 = (netPiasters * 1n + 50n) / 100n;
      const wht3 = (netPiasters * 3n + 50n) / 100n;
      const taxSummary = `ض.ق.م 14% تقديري: ${formatPiasters(vat14)} · خصم تحصيل (1% توريدات: ${formatPiasters(wht1)} / 3% خدمات: ${formatPiasters(wht3)}) [منفصل عن الربح]`;
      return { toastMessage: `تكلفة التسعير ${formatPiasters(result.pricingCostPiasters)} · التكلفة الفعلية ${formatPiasters(result.actualCostPiasters)} · المقترح ${formatPiasters(result.proposedPricePiasters)} · الربح الفعلي ${formatPiasters(result.profitAgainstActualCostPiasters)}${warnings ? ' · ' + warnings : ''} | ${taxSummary}` };
    };
  } else if (action === 'estimate-packaging') {
    title = 'حاسبة التغليف الإرشادية'; submitLabel = 'احسب التغليف';
    addPackagingEstimateFields(fields);
    onSubmit = async (values) => {
      const packagingEstimate = makePackagingEstimate(values);
      if (!packagingEstimate) throw new Error('سجّل سعر رول فقاعات أو استرتش واحد على الأقل.');
      const result = await apiRequest('/api/v3/pricing/packaging-estimate', { method: 'POST', body: JSON.stringify(packagingEstimate) });
      return { toastMessage: `التغليف المقترح ${formatPiasters(result.totalPiasters)} · ${result.rolls.map((roll) => `${roll.kind === 'bubble' ? 'فقاعات' : 'استرتش'} ${roll.requiredLengthMeters} م`).join(' · ')}. التقدير لا يرحّل شراءً أو تكلفة فعلية.` };
    };
  } else if (action === 'create-warehouse') {
    title = 'إضافة مخزن'; submitLabel = 'إضافة المخزن';
    fields.push(labelField('نوع المخزن', 'kind', { required: true, value: 'maintenance_stock', options: [
      { value: 'maintenance_stock', label: 'مخزن صيانة' }, { value: 'offcuts', label: 'مخزن بواقي ألواح' }
    ] }));
    fields.push(labelField('كود المخزن', 'code', { required: true, placeholder: 'مثال MAIN-STORE' }));
    fields.push(labelField('اسم المخزن', 'name', { required: true, full: true }));
    fields.push(labelField('الموقع', 'location', { placeholder: 'اختياري', full: true }));
    onSubmit = (values) => {
      const payload = { ...values };
      if (!payload.location) delete payload.location;
      return pushInventoryOperation('inventory.warehouse.create', 'warehouse', payload);
    };
  } else if (action === 'create-offcut') {
    title = 'تسجيل باقي ألواح موجود'; submitLabel = 'تسجيل الباقي';
    const offcutWarehouses = refs.warehouses.filter((warehouse) => warehouse.kind === 'offcuts');
    const offcutMaterialField = labelField('الخامة', 'materialId', { required: true, options: inventorySelect(refs.materials, (row) => `${row.code} · ${row.name}`), full: true });
    fields.push(offcutMaterialField);
    fields.push(labelField('مخزن البواقي', 'warehouseId', { required: true, options: inventorySelect(offcutWarehouses, (row) => `${row.code} · ${row.name}`), full: true }));
    fields.push(labelField('العرض بالمليمتر', 'widthMm', { required: true, placeholder: 'مثال 450' }));
    fields.push(labelField('الطول بالمليمتر', 'lengthMm', { required: true, placeholder: 'مثال 900' }));
    fields.push(labelField('السُمك بالمليمتر، لو معروف', 'thicknessMm', { placeholder: 'اتركه فارغًا لو غير معروف' }));
    fields.push(labelField('شكل الباقي','geometry',{options:[{value:'rectangle',label:'مستطيل'},{value:'irregular',label:'غير منتظم، يحتاج مراجعة'}]}));
    fields.push(labelField('نقاط حدود الشكل غير المنتظم بالمليمتر، إن توفرت','outlineMm',{placeholder:'[["0","0"],["100","0"],["0","100"]]',full:true}));
    const bookValueField = labelField('التكلفة الدفترية بالجنيه', 'bookValue', { required: true, placeholder: 'التكلفة المحفوظة من اللوح الأصلي' });
    const sourcePurchases = (overview.workshopMaterialPurchases ?? []).filter((purchase) => purchase.status === 'posted' && BigInt(purchase.unallocatedPiasters) > 0n);
    const sourcePurchaseField = labelField('شراء خامة الورشة المرتبط، لو معروف', 'sourcePurchaseId', {
      options: inventorySelect(sourcePurchases, (purchase) => `${purchase.materialCode} · غير موزع ${formatPiasters(purchase.unallocatedPiasters)}`, true), full: true
    });
    const sourceQuantityField = labelField('كمية الشراء المخصصة للباقي', 'sourceQuantity', { placeholder: 'مثال 0.28 من لوح واحد' });
    const updateSourcePurchaseOptions = () => {
      const selectedMaterialId = offcutMaterialField.querySelector('select').value;
      const select = sourcePurchaseField.querySelector('select'); const previous = select.value;
      select.replaceChildren(new Option('اختار', ''), new Option('بدون ربط', 'none'));
      for (const purchase of sourcePurchases.filter((row) => row.materialId === selectedMaterialId)) {
        select.append(new Option(`${purchase.materialCode} · غير موزع ${formatPiasters(purchase.unallocatedPiasters)}`, purchase.id));
      }
      select.value = sourcePurchases.some((row) => row.id === previous && row.materialId === selectedMaterialId) ? previous : 'none';
      sourceQuantityField.querySelector('input').required = select.value !== 'none';
    };
    const updateSourceShare = () => {
      const purchase = sourcePurchases.find((row) => row.id === sourcePurchaseField.querySelector('select').value);
      if (!purchase) return;
      const amount = inventoryQuantityScaled4(sourceQuantityField.querySelector('input').value);
      const purchased = purchase ? inventoryQuantityScaled4(purchase.quantity) : null;
      const remaining = purchase ? inventoryQuantityScaled4(purchase.unallocatedQuantity) : null;
      if (amount === null || amount <= 0n || purchased === null || remaining === null || amount > remaining) {
        bookValueField.querySelector('input').value = '';
        return;
      }
      const unallocated = BigInt(purchase.unallocatedPiasters);
      const value = amount === remaining ? unallocated : (unallocated * amount + remaining / 2n) / remaining;
      bookValueField.querySelector('input').value = piastersToInput(value.toString());
    };
    sourcePurchaseField.querySelector('select').addEventListener('change', () => {
      sourceQuantityField.querySelector('input').required = sourcePurchaseField.querySelector('select').value !== 'none';
      updateSourceShare();
    });
    sourceQuantityField.querySelector('input').addEventListener('input', updateSourceShare);
    offcutMaterialField.querySelector('select').addEventListener('change', () => { updateSourcePurchaseOptions(); updateSourceShare(); });
    updateSourcePurchaseOptions();
    fields.push(bookValueField, sourcePurchaseField, sourceQuantityField,
      labelField('معرّف أمر الورشة لو الباقي ناتج عنه', 'workshopOrderId', {placeholder:'اختياري عند ربط شراء المصدر'}));
    const sourceNote = document.createElement('div'); sourceNote.className = 'inventory-note full';
    sourceNote.textContent = 'لو اخترت شراءً، حدد جزء الكمية الفعلي للباقي واكتب قيمته الدفترية الدقيقة؛ النظام يطابقهما مع التكلفة غير الموزعة ويقيد القيمة كأصل مخزون.'; fields.push(sourceNote);
    fields.push(labelField('حالة الجودة', 'quality', { required: true, options: [{ value: 'usable', label: 'صالح لإعادة الاستخدام' }, { value: 'limited', label: 'محدود، لا يدخل في الحجز الآلي' }] }));
    fields.push(labelField('اللون', 'color', { required: true }));
    fields.push(labelField('اتجاه النسيج أو الطباعة', 'orientation', { required: true }));
    fields.push(labelField('مصدر معرفة الباقي والتكلفة', 'reason', { required: true, full: true }));
    onSubmit = (values) => pushInventoryOperation('inventory.offcut.create', 'offcut', {
      materialId: values.materialId, warehouseId: values.warehouseId, widthMm: values.widthMm, lengthMm: values.lengthMm,
      bookValuePiasters: currencyToPiasters(values.bookValue), quality: values.quality, color: values.color,
      orientation: values.orientation, reason: values.reason,
      ...(values.workshopOrderId?.trim() ? {workshopOrderId:values.workshopOrderId.trim()} : {}),
      ...(values.geometry==='irregular' ? {geometry:'irregular',...(values.outlineMm?.trim() ? {outlineMm:JSON.parse(values.outlineMm)} : {})} : {}),
      ...(values.sourcePurchaseId && values.sourcePurchaseId !== 'none'
        ? { sourcePurchaseId: values.sourcePurchaseId, sourceQuantity: values.sourceQuantity } : {})
    });
  } else if (action === 'review-offcut-outline') {
    title='مراجعة حدود الباقي غير المنتظم'; submitLabel='اعتماد الرسم للمراجعة اليدوية';
    fields.push(labelField('نقاط الحدود بالمليمتر بصيغة JSON','outlineMm',{required:true,full:true,placeholder:'[["0","0"],["100","0"],["0","100"]]',value:JSON.stringify(record?.shape?.outlineMm || [])}));
    fields.push(labelField('الفتحات بالمليمتر بصيغة JSON','holesMm',{required:true,full:true,value:JSON.stringify(record?.shape?.holesMm || [])}));
    fields.push(labelField('سبب اعتماد الرسم','reason',{required:true,full:true}));
    onSubmit=values=>pushInventoryOperation('inventory.offcut.outline.review','offcut',{
      offcutId:record.id,expectedVersion:record.version,outlineMm:JSON.parse(values.outlineMm),holesMm:JSON.parse(values.holesMm),reason:values.reason
    },record.id);
  } else if (action === 'reserve-irregular') {
    title='حجز قص داخل الرسم المعتمد';submitLabel='تأكيد الحجز اليدوي';
    fields.push(labelField('أمر الورشة','workshopOrderId',{required:true,options:inventorySelect(refs.workshopOrders,r=>r.displayNumber+' · '+r.status),full:true}));
    for(const [name,label] of [['requiredWidthMm','عرض القطعة'],['requiredLengthMm','طول القطعة'],['xMm','موضع X'],['yMm','موضع Y']])
      fields.push(labelField(label+' بالمليمتر',name,{required:true,placeholder:'مم'}));
    fields.push(labelField('راجعت موضع القطعة داخل الرسم دون تدوير، والمتبقي يسجل هالكًا','confirmed',{type:'checkbox',full:true,required:true}));
    onSubmit=v=>pushInventoryOperation('inventory.offcut.reserve','offcut_allocation',{
      offcutId:record.id,workshopOrderId:v.workshopOrderId,requiredWidthMm:v.requiredWidthMm,requiredLengthMm:v.requiredLengthMm,
      expectedVersion:record.version,allowRotation:false,manualPlacement:{xMm:v.xMm,yMm:v.yMm,outlineVersion:record.version,confirmed:v.confirmed==='on'}
    });
  } else if (action === 'reserve-offcut') {
    title = 'اقتراح وحجز باقي مناسب لأمر ورشة'; submitLabel = 'اعرض البدائل واحجز';
    const note = document.createElement('div'); note.className = 'inventory-note full';
    note.textContent = 'الاقتراح يطابق الخامة والمقاس الفعلي، ويسمح بالدوران عند اختياره. لو الباقي اتحجز، اعرض بديلًا من القائمة من غير تغيير السعر.'; fields.push(note);
    fields.push(labelField('أمر الورشة المعتمد', 'workshopOrderId', { required: true,
      options: inventorySelect(refs.workshopOrders, (row) => `${row.displayNumber} · ${row.status}`), full: true }));
    fields.push(labelField('الخامة', 'materialId', { required: true,
      options: inventorySelect(refs.materials, (row) => `${row.code} · ${row.name}`), full: true }));
    fields.push(labelField('العرض المطلوب بالمليمتر', 'requiredWidthMm', { required: true, placeholder: 'مثال 300' }));
    fields.push(labelField('الطول المطلوب بالمليمتر', 'requiredLengthMm', { required: true, placeholder: 'مثال 450' }));
    fields.push(labelField('السُمك المطلوب بالمليمتر، لو معروف', 'requiredThicknessMm', { placeholder: 'اختياري' }));
    fields.push(labelField('السماح بتدوير الباقي 90 درجة', 'allowRotation', { type: 'checkbox', full: true }));
    onSubmit = async (values) => {
      const query = new URLSearchParams({ materialId: values.materialId, widthMm: values.requiredWidthMm,
        lengthMm: values.requiredLengthMm, allowRotation: values.allowRotation === 'on' ? 'true' : 'false' });
      if (values.requiredThicknessMm) query.set('thicknessMm', values.requiredThicknessMm);
      const result = await apiRequest(`/api/v3/inventory/offcuts?${query}`);
      if (!result.candidates.length) throw new Error('مفيش باقي متاح يدخل في المقاس ده. السعر يفضل كما هو؛ راجع مقاسًا آخر أو لوحًا جديدًا.');
      const currentSelection = values.offcutId;
      let selection = document.querySelector('#field-offcutId');
      let versionInput = form.querySelector('[name="expectedVersion"]');
      if (!selection) {
        const candidates = labelField('الباقي الأنسب المتاح', 'offcutId', { required: true,
          options: inventorySelect(result.candidates, (row) => `${row.materialCode} · ${row.widthMm} × ${row.lengthMm} مم · ${row.warehouseCode} · قيمة ${formatPiasters(row.bookValuePiasters)}`), full: true });
        versionInput = document.createElement('input'); versionInput.type = 'hidden'; versionInput.name = 'expectedVersion';
        candidates.append(versionInput); formFields.append(candidates); selection = candidates.querySelector('select');
        selection.addEventListener('change', () => {
          const candidate = result.candidates.find((row) => row.id === selection.value);
          versionInput.value = candidate ? String(candidate.version) : '';
        });
        throw new Error('اختار الباقي المقترح ثم اضغط حجز مرة تانية. السعر لم يتغير.');
      }
      const selected = result.candidates.find((row) => row.id === currentSelection);
      if (!selected) {
        const oldValue = currentSelection;
        selection.replaceChildren(new Option('اختار باقيًا متاحًا', ''));
        for (const candidate of result.candidates) selection.append(new Option(
          `${candidate.materialCode} · ${candidate.widthMm} × ${candidate.lengthMm} مم · ${candidate.warehouseCode} · قيمة ${formatPiasters(candidate.bookValuePiasters)}`,
          candidate.id));
        selection.value = '';
        versionInput.value = '';
        throw new Error(oldValue ? 'الباقي المحدد اتحجز من مستخدم آخر. اختار البديل المعروض ثم أعد المحاولة؛ السعر لم يتغير.' : 'اختار الباقي المقترح ثم اضغط حجز مرة تانية.');
      }
      try {
        await pushInventoryOperation('inventory.offcut.reserve', 'offcut_allocation', {
          offcutId: selected.id, workshopOrderId: values.workshopOrderId,
          requiredWidthMm: values.requiredWidthMm, requiredLengthMm: values.requiredLengthMm,
          ...(values.requiredThicknessMm ? { requiredThicknessMm: values.requiredThicknessMm } : {}),
          allowRotation: values.allowRotation === 'on', expectedVersion: selected.version
        });
      } catch (error) {
        const refreshed = await apiRequest(`/api/v3/inventory/offcuts?${query}`);
        if (!refreshed.candidates.some((candidate) => candidate.id === selected.id)) {
          selection.replaceChildren(new Option('اختار باقيًا بديلًا', ''));
          for (const candidate of refreshed.candidates) selection.append(new Option(
            `${candidate.materialCode} · ${candidate.widthMm} × ${candidate.lengthMm} مم · ${candidate.warehouseCode} · قيمة ${formatPiasters(candidate.bookValuePiasters)}`,
            candidate.id));
          selection.value = ''; versionInput.value = '';
          throw new Error('الباقي اتاخد في نفس اللحظة. ظهرت بدائل مناسبة؛ اختار واحدًا من غير ما السعر يتغير.');
        }
        throw error;
      }
    };
  } else if (action === 'release-offcut') {
    title = 'تحرير حجز باقي'; submitLabel = 'تحرير الحجز';
    fields.push(labelField('سبب تحرير الحجز', 'reason', { required: true, full: true, placeholder: 'إلغاء الأمر قبل بدء القص' }));
    onSubmit = (values) => pushInventoryOperation('inventory.offcut.release', 'offcut_allocation', {
      allocationId: record?.allocationId, reason: values.reason
    });
  } else if (action === 'sell-offcut') {
    title = 'بيع باقي وإيداع الحصيلة بالخزنة'; submitLabel = 'تسجيل البيع والإيداع';
    fields.push(labelField('قيمة البيع بالجنيه', 'amountEgp', { required: true, placeholder: 'مثال 250.00' }));
    fields.push(inventoryDateField('تاريخ التحصيل', 'receivedDate'));
    fields.push(labelField('طريقة التحصيل', 'method', { required: true, options: [
      { value: 'cash', label: 'نقدي' }, { value: 'bank', label: 'تحويل بنكي' }, { value: 'cib', label: 'CIB' }, { value: 'other', label: 'أخرى' }
    ] }));
    fields.push(labelField('سبب/مرجع البيع', 'reason', { required: true, maxLength: 500, full: true }));
    onSubmit = (values) => {
      const amountPiasters = currencyToPiasters(values.amountEgp);
      if (!Number.isSafeInteger(amountPiasters) || amountPiasters <= 0) throw new Error('أدخل قيمة بيع صحيحة بالقروش.');
      return pushInventoryOperation('inventory.offcut.sell', 'offcut_sale', {
        offcutId: record.id, expectedVersion: record.version, amountPiasters,
        receivedDate: values.receivedDate, method: values.method, reason: values.reason
      });
    };
  } else if (action === 'open-account') {
    title = 'فتح عهدة لموظف'; submitLabel = 'فتح العهدة';
    fields.push(labelField('الموظف', 'employeeId', { required: true, options: inventorySelect(refs.employees, (row) => `${row.code} · ${row.name}`), full: true }));
    fields.push(labelField('نوع العهدة', 'kind', { required: true, options: [{ value: 'cash', label: 'نقدية' }, { value: 'material', label: 'مواد' }, { value: 'tool', label: 'أدوات' }] }));
    onSubmit = (values) => pushInventoryOperation('custody.account.open', 'custody_account', { employeeId: values.employeeId, kind: values.kind });
  } else if (action === 'cash-advance' || action === 'cash-return') {
    const advancing = action === 'cash-advance'; const dateName = advancing ? 'issueDate' : 'returnDate';
    title = advancing ? 'صرف سلفة عهدة نقدية' : 'رد نقدية للخزنة'; submitLabel = advancing ? 'صرف السلفة' : 'تسجيل الرد';
    fields.push(labelField('العهدة النقدية', 'custodyAccountId', { required: true, options: inventorySelect(cashAccounts, (row) => `${row.employeeCode} · ${row.employeeName}`), full: true }));
    fields.push(labelField('المبلغ بالجنيه', 'amount', { required: true, placeholder: 'مثال 1250.50' }));
    fields.push(inventoryDateField('التاريخ', dateName));
    onSubmit = (values) => pushInventoryOperation(advancing ? 'custody.cash.advance' : 'custody.cash.return', 'custody_movement', {
      custodyAccountId: values.custodyAccountId, amountPiasters: currencyToPiasters(values.amount), [dateName]: values[dateName]
    });
  } else if (action === 'custody-settlement') {
    title = 'إعداد مسودة تسوية عهدة'; submitLabel = 'حفظ المسودة للمراجعة';
    const accountField = labelField('عهدة الموظف', 'custodyAccountId', { required: true,
      options: inventorySelect(overview.custodyAccounts, (row) => `${row.employeeCode} · ${row.employeeName} · ${row.kind === 'cash' ? 'نقدية' : row.kind === 'tool' ? 'أدوات' : 'مواد'}`), full: true });
    const cashField = labelField('المبلغ المرتجع للخزنة بالجنيه', 'cashAmount', { placeholder: '0.00', value: '0.00' });
    const cashGroup = document.createElement('div'); cashGroup.className = 'full'; cashGroup.append(cashField);
    const materialGroup = document.createElement('div'); materialGroup.className = 'full inventory-settlement-lines'; materialGroup.hidden = true;
    const lineRows = [];
    let lineIndex = 0;
    const addLine = document.createElement('button'); addLine.type = 'button'; addLine.className = 'button button-quiet'; addLine.textContent = 'إضافة مادة أو أداة للتسوية';
    const createLine = () => {
      if (lineRows.length >= 50) { showToast('التسوية تقبل حتى 50 بندًا.', true); return; }
      const row = document.createElement('div'); row.className = 'inventory-settlement-line';
      const suffix = lineIndex++;
      const materialField = labelField('المادة أو الأداة', `settlementMaterial${suffix}`, { options: inventorySelect(refs.materials, (item) => `${item.code} · ${item.name} (${item.unit})`) });
      const quantityField = labelField('الكمية المرتجعة', `settlementQuantity${suffix}`, { placeholder: 'حتى 4 خانات عشرية' });
      const warehouseField = labelField('مخزن الصيانة', `settlementWarehouse${suffix}`, { options: inventorySelect(stockWarehouses, (item) => `${item.code} · ${item.name}`) });
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'button button-quiet'; remove.textContent = 'حذف البند';
      const entry = { row, materialField, quantityField, warehouseField };
      remove.addEventListener('click', () => { row.remove(); lineRows.splice(lineRows.indexOf(entry), 1); });
      row.append(materialField, quantityField, warehouseField, remove); materialGroup.append(row); lineRows.push(entry);
      return entry;
    };
    addLine.addEventListener('click', createLine);
    materialGroup.append(addLine);
    const note = document.createElement('div'); note.className = 'inventory-note full';
    note.textContent = 'تقدر ترد أكتر من خامة أو أداة في تسوية واحدة. الرصيد المتبقي يفضل مفتوحًا لحد تسوية لاحقة.';
    const switchKind = () => {
      const account = overview.custodyAccounts.find((row) => row.id === accountField.querySelector('select').value);
      const isCash = account?.kind === 'cash';
      cashGroup.hidden = !isCash; materialGroup.hidden = !account || isCash;
      cashField.querySelector('input').required = isCash;
      if (account && !isCash && lineRows.length === 0) createLine();
      for (const line of lineRows) {
        line.materialField.querySelector('select').required = Boolean(account && !isCash);
        line.quantityField.querySelector('input').required = Boolean(account && !isCash);
        line.warehouseField.querySelector('select').required = Boolean(account && !isCash);
      }
    };
    accountField.querySelector('select').addEventListener('change', switchKind);
    fields.push(accountField, cashGroup, note, materialGroup, inventoryDateField('تاريخ التسوية', 'settlementDate'));
    fields.push(labelField('ملاحظات', 'notes', { full: true, placeholder: 'اختياري' }));
    onSubmit = async (values) => {
      const account = overview.custodyAccounts.find((row) => row.id === values.custodyAccountId);
      const lines = lineRows.map((line) => ({
        materialId: line.materialField.querySelector('select').value,
        quantity: line.quantityField.querySelector('input').value,
        warehouseId: line.warehouseField.querySelector('select').value
      })).filter((line) => line.materialId && line.quantity && line.warehouseId);
      if (account && account.kind !== 'cash' && lines.length !== lineRows.length) throw new Error('كمّل كل بنود الإرجاع أو احذف البند الناقص.');
      const payload = {
        custodyAccountId: values.custodyAccountId, settlementDate: values.settlementDate,
        cashAmountPiasters: account?.kind === 'cash' ? currencyToPiasters(values.cashAmount || '0', { allowZero: true }) : '0',
        lines: account && account.kind !== 'cash' ? lines : [],
        ...(values.notes ? { notes: values.notes } : {})
      };
      await pushInventoryOperation('custody.settlement.create', 'custody_settlement', payload);
      return { toastMessage: 'المسودة اتحفظت. راجع المبلغ والكمية ثم رحّلها من جدول التسويات؛ العهدة تفضل مفتوحة.' };
    };
  } else if (action === 'post-settlement') {
    title = 'مراجعة وترحيل التسوية'; submitLabel = 'ترحيل بعد المراجعة';
    const review = document.createElement('div'); review.className = 'inventory-note full';
    review.textContent = `${record?.employeeCode} · رد نقدي ${formatPiasters(record?.cashPiasters)} · قيمة مواد ${formatPiasters(record?.materialValuePiasters)}. الترحيل ذري، وحساب العهدة لا يُغلق تلقائيًا.`;
    fields.push(review);
    onSubmit = () => pushInventoryOperation('custody.settlement.post', 'custody_settlement', { settlementId: record?.id });
  } else if (action === 'post-offcut-cost') {
    title = 'اعتماد تكلفة القص'; submitLabel = 'ترحيل التكلفة';
    const review = document.createElement('div'); review.className = 'inventory-note full';
    review.textContent = `${record?.workshopOrderNumber} · المستهلك ${formatPiasters(record?.consumedValuePiasters)} · الباقي ${formatPiasters(record?.remainderValuePiasters)}. الترحيل يقفل المراجعة ويحول تكلفة الجزء المستهلك لمصروف خامة.`;
    fields.push(review);
    onSubmit = () => pushInventoryOperation('workshop.offcut.cost.post', 'offcut_cut_confirmation',
      { confirmationId: record?.id }, record?.id);
  } else if (action === 'confirm-offcut-cut') {
    title = 'تأكيد قص الباقي المحجوز'; submitLabel = 'تأكيد القص';
    fields.push(labelField('العرض الفعلي المقصوص (مم)', 'actualWidthMm', { required: true, type: 'number', value: String(record?.widthMm ?? '') }));
    fields.push(labelField('الطول الفعلي المقصوص (مم)', 'actualLengthMm', { required: true, type: 'number', value: String(record?.lengthMm ?? '') }));
    fields.push(labelField('حالة المتبقي', 'remainderDisposition', { required: true, options: [
      { value: 'usable', label: 'باقي صالح لإعادة الاستخدام' }, { value: 'scrap', label: 'هالك (Scrap)' }
    ] }));
    fields.push(labelField('موضع المتبقي (للباقي الصالح)', 'remainderSide', { options: [
      { value: 'right', label: 'يمين' }, { value: 'bottom', label: 'أسفل' }, { value:'both', label:'يمين وأسفل، قطعتان مستقلتان' },
      { value:'custom', label:'بواقي متعددة بمقاسات ومواضع محددة' }
    ] }));
    const custom = labelField('القطع بالمليمتر من أعلى يسار المصدر، JSON لكل قطعة xMm وyMm وwidthMm وlengthMm', 'remainderPieces', { full:true });
    const textarea = document.createElement('textarea'); textarea.name='remainderPieces'; textarea.placeholder='[{"xMm":"100","yMm":"0","widthMm":"50","lengthMm":"80"}]';
    custom.querySelector('input').replaceWith(textarea); fields.push(custom);
    fields.push(labelField('سُمك القص بالمليمتر للمواضع المخصصة', 'kerfMm', { type:'number', value:'0' }));
    fields.push(labelField('ملاحظة / سبب (اختياري)', 'reason', { placeholder: 'تعديل مقاس فعلي إن وجد', full: true }));
    onSubmit = (values) => pushInventoryOperation('workshop.offcut.confirm-cut', 'offcut_allocation', {
      allocationId: record?.allocationId,
      actualWidthMm: values.actualWidthMm,
      actualLengthMm: values.actualLengthMm,
      actualRotation: false,
      expectedVersion: record?.version,
      remainderDisposition: values.remainderDisposition,
      remainderSide: values.remainderDisposition === 'usable' ? values.remainderSide : null,
      ...(values.remainderDisposition === 'usable' && values.remainderSide === 'custom'
        ? { remainderPieces:JSON.parse(values.remainderPieces || '[]'), kerfMm:values.kerfMm || '0' } : {}),
      ...(values.reason?.trim() ? { reason: values.reason.trim() } : {})
    }, record?.allocationId);
  } else if (action === 'purchase') {
    title = 'شراء لمخزن الصيانة'; submitLabel = 'تسجيل الشراء';
    const sourceField = labelField('الدفع من', 'paidFrom', { required: true, options: [{ value: 'treasury', label: 'الخزنة' }, { value: 'custody', label: 'عهدة نقدية' }] });
    const accountField = labelField('عهدة الدفع', 'custodyAccountId', { options: inventorySelect(cashAccounts, (row) => `${row.employeeCode} · ${row.employeeName}`) });
    accountField.hidden = true;
    sourceField.querySelector('select').addEventListener('change', (event) => {
      accountField.hidden = event.currentTarget.value !== 'custody'; accountField.querySelector('select').required = !accountField.hidden;
    });
    fields.push(sourceField, accountField);
    fields.push(labelField('مخزن الصيانة', 'warehouseId', { required: true, options: inventorySelect(stockWarehouses, (row) => `${row.code} · ${row.name}`), full: true }));
    fields.push(labelField('الخامة', 'materialId', { required: true, options: inventorySelect(refs.materials, (row) => `${row.code} · ${row.name} (${row.unit})`), full: true }));
    fields.push(labelField('الكمية', 'quantity', { required: true, placeholder: 'حتى 4 خانات عشرية' }));
    fields.push(labelField('سعر الوحدة بالجنيه', 'unitCost', { required: true, placeholder: 'مثال 18.75' }));
    fields.push(labelField('اسم المورد', 'supplierName', { placeholder: 'اختياري' }));
    fields.push(inventoryDateField('تاريخ الشراء', 'purchaseDate'));
    fields.push(labelField('الأمر المرتبط', 'orderRef', { options: orderOptions(overview, true), full: true }));
    onSubmit = (values) => {
      const material = refs.materials.find((item) => item.id === values.materialId);
      return pushInventoryOperation('inventory.purchase.create', 'purchase', {
        warehouseId: values.warehouseId, purchaseDate: values.purchaseDate, paidFrom: values.paidFrom,
        ...(values.paidFrom === 'custody' ? { custodyAccountId: values.custodyAccountId } : {}),
        ...(values.supplierName ? { supplierName: values.supplierName } : {}), ...splitOrderReference(values.orderRef),
        lines: [{ materialId: values.materialId, quantity: values.quantity, unit: material?.unit, unitCostPiasters: currencyToPiasters(values.unitCost, { allowZero: true }) }]
      });
    };
  } else if (action === 'workshop-purchase') {
    title = 'شراء خامة للورشة بدون رصيد ألواح'; submitLabel = 'تسجيل الشراء';
    const note = document.createElement('div'); note.className = 'inventory-note full';
    note.textContent = 'قيمة الشراء تتسجل كتكلفة غير موزعة وتحدّث آخر سعر فعلي. العملية لا تضيف كمية لمخزن الألواح؛ وزّع تكلفة المستهلك على أمر الورشة بعد تسجيله.'; fields.push(note);
    const sourceField = labelField('الدفع من', 'paidFrom', { required: true, options: [{ value: 'treasury', label: 'الخزنة' }, { value: 'custody', label: 'عهدة نقدية' }] });
    const accountField = labelField('عهدة الدفع', 'custodyAccountId', { options: inventorySelect(cashAccounts, (row) => `${row.employeeCode} · ${row.employeeName}`) });
    accountField.hidden = true;
    sourceField.querySelector('select').addEventListener('change', (event) => {
      accountField.hidden = event.currentTarget.value !== 'custody'; accountField.querySelector('select').required = !accountField.hidden;
    });
    const materialField = labelField('الخامة', 'materialId', { required: true, options: inventorySelect(refs.materials, (row) => `${row.code} · ${row.name} (${row.unit})`), full: true });
    fields.push(sourceField, accountField, materialField);
    const sourceUnitField = labelField('وحدة الكمية المدخلة', 'sourceUnit', { options: [{value:'',label:'وحدة الخامة المسجلة'}] });
    const unitGroups = {
      meter:[['meter','متر'],['centimeter','سنتيمتر'],['millimeter','مليمتر']],
      kilogram:[['kilogram','كيلوجرام'],['gram','جرام']],
      liter:[['liter','لتر'],['milliliter','مليلتر']],
      square_meter:[['square_meter','متر مربع'],['square_centimeter','سنتيمتر مربع']]
    };
    materialField.querySelector('select').addEventListener('change', () => {
      const material = refs.materials.find((item) => item.id === materialField.querySelector('select').value);
      const select = sourceUnitField.querySelector('select');
      select.replaceChildren(new Option('وحدة الخامة المسجلة',''));
      for (const [value,label] of unitGroups[material?.unit] || []) select.add(new Option(label,value));
    });
    fields.push(sourceUnitField);
    fields.push(labelField('الكمية المشتراة', 'quantity', { required: true, placeholder: 'حتى 4 خانات عشرية' }));
    fields.push(labelField('إجمالي المدفوع بالجنيه', 'totalCost', { required: true, placeholder: 'إجمالي الفاتورة النقدية' }));
    fields.push(inventoryDateField('تاريخ الشراء', 'purchaseDate'));
    fields.push(labelField('سبب أو مرجع الشراء', 'reason', { required: true, full: true }));
    onSubmit = (values) => {
      const material = refs.materials.find((item) => item.id === values.materialId);
      return pushInventoryOperation('workshop.material-purchase.create', 'workshop_material_purchase', {
        materialId: values.materialId, quantity: values.quantity, unit: material?.unit,
        ...(values.sourceUnit ? {sourceUnit:values.sourceUnit} : {}),
        totalPiasters: currencyToPiasters(values.totalCost), purchaseDate: values.purchaseDate,
        paidFrom: values.paidFrom, ...(values.paidFrom === 'custody' ? { custodyAccountId: values.custodyAccountId } : {}), reason: values.reason
      });
    };
  } else if (action === 'allocate-workshop-cost') {
    title = 'تحميل تكلفة الخامة على أمر الورشة'; submitLabel = 'تسجيل التكلفة المستهلكة';
    const note = document.createElement('div'); note.className = 'inventory-note full';
    note.textContent = `${record?.materialCode} · غير موزع ${formatPiasters(record?.unallocatedPiasters)}. حمّل الكمية المستهلكة فقط؛ المتبقي يفضل أصلًا غير موزع.`; fields.push(note);
    fields.push(labelField('أمر الورشة المعتمد', 'workshopOrderId', { required: true,
      options: inventorySelect(refs.workshopOrders, (row) => `${row.displayNumber} · ${row.status}`), full: true }));
    fields.push(labelField('الكمية المستهلكة', 'quantity', { required: true, placeholder: `المتبقي ${record?.quantity} ${record?.unit}` }));
    fields.push(inventoryDateField('تاريخ تحميل التكلفة', 'allocationDate'));
    fields.push(labelField('مركز التكلفة', 'costCenterId', { options: inventorySelect(refs.costCenters, (row) => `${row.code} · ${row.name}`), full: true }));
    fields.push(labelField('سبب التحميل', 'reason', { required: true, full: true }));
    onSubmit = (values) => pushInventoryOperation('workshop.material-cost.allocate', 'workshop_material_cost_allocation', {
      purchaseId: record?.id, workshopOrderId: values.workshopOrderId, quantity: values.quantity,
      allocationDate: values.allocationDate, ...(values.costCenterId ? { costCenterId: values.costCenterId } : {}), reason: values.reason
    });
  } else {
    const issuing = action === 'issue-material'; const consuming = action === 'consume-material';
    title = issuing ? 'صرف مواد أو أدوات لموظف' : consuming ? 'تسجيل استهلاك مواد' : 'إرجاع مواد أو أدوات للمخزن';
    submitLabel = issuing ? 'صرف المواد' : consuming ? 'تسجيل الاستهلاك' : 'تسجيل الإرجاع';
    const eligibleAccounts = consuming ? materialAccounts.filter((account) => account.kind === 'material') : materialAccounts;
    fields.push(labelField('عهدة الموظف', 'custodyAccountId', { required: true, options: inventorySelect(eligibleAccounts, (row) => `${row.employeeCode} · ${row.employeeName} · ${row.kind === 'tool' ? 'أدوات' : 'مواد'}`), full: true }));
    fields.push(labelField('الخامة أو الأداة', 'materialId', { required: true, options: inventorySelect(refs.materials, (row) => `${row.code} · ${row.name} (${row.unit})`), full: true }));
    fields.push(labelField('الكمية', 'quantity', { required: true, placeholder: 'حتى 4 خانات عشرية' }));
    fields.push(inventoryDateField('تاريخ الحركة', 'movementDate'));
    if (!consuming) fields.push(labelField('مخزن الصيانة', 'warehouseId', { required: true, options: inventorySelect(stockWarehouses, (row) => `${row.code} · ${row.name}`), full: true }));
    fields.push(labelField(consuming ? 'أمر الصيانة أو الورشة' : 'الأمر المرتبط', 'orderRef', { required: consuming, options: orderOptions(overview, !consuming), full: true }));
    if (consuming) fields.push(labelField('مركز التكلفة', 'costCenterId', { options: inventorySelect(refs.costCenters, (row) => `${row.code} · ${row.name}`), full: true }));
    onSubmit = (values) => pushInventoryOperation(issuing ? 'custody.material.issue' : consuming ? 'custody.material.consume' : 'custody.material.return', 'custody_movement', {
      custodyAccountId: values.custodyAccountId, materialId: values.materialId, quantity: values.quantity, movementDate: values.movementDate,
      ...(values.warehouseId ? { warehouseId: values.warehouseId } : {}), ...splitOrderReference(values.orderRef),
      ...(values.costCenterId ? { costCenterId: values.costCenterId } : {})
    });
  }
  openDialog(title, fields, onSubmit, submitLabel);
}

function labelField(label, name, { type = 'text', placeholder = '', required = false, full = false, options = null, value = '' } = {}) {
  const wrapper = document.createElement('div');
  wrapper.className = `field${full ? ' full' : ''}`;
  const labelNode = document.createElement('label');
  labelNode.htmlFor = `field-${name}`;
  labelNode.textContent = label;
  let input;
  if (options) {
    input = document.createElement('select');
    input.append(new Option('اختار', ''));
    for (const option of options) input.append(new Option(option.label, option.value));
  } else {
    input = document.createElement('input');
    input.type = type;
    if (type === 'number') input.step = 'any';
    input.placeholder = placeholder;
  }
  input.id = `field-${name}`;
  input.name = name;
  input.required = required;
  if (value !== '') input.value = value;
  wrapper.append(labelNode, input);
  return wrapper;
}

function openDialog(title, fields, onSubmit, submitLabel = 'حفظ في V3', operationContext = null) {
  document.querySelector('#dialog-title').textContent = title;
  formFields.replaceChildren(...fields);
  formError.textContent = '';
  submitRecord.textContent = submitLabel;
  form.onsubmit = async (event) => {
    event.preventDefault();
    submitRecord.disabled = true;
    formError.textContent = '';
    try {
      const values = Object.fromEntries(new FormData(form));
      const outcome = await onSubmit(values, operationContext);
      dialog.close();
      showToast(outcome?.toastMessage || 'تم حفظ التغيير داخل MADAR V3.');
      if (state.section === 'directory') { await loadReferenceLists(); await loadDirectory(); }
      else if (state.section === 'inventory') await loadInventoryOverview();
      else await loadAdminRecords();
    } catch (error) {
      if (error.operationRejected && operationContext) operationContext.operationId = crypto.randomUUID();
      formError.textContent = error.message;
    } finally {
      submitRecord.disabled = false;
    }
  };
  dialog.showModal();
}

function optionsFrom(items, labelFor) {
  return items.map((item) => ({ value: item.id, label: labelFor(item) }));
}

async function openCreateDialog() {
  const entity = state.entity;
  const meta = DIRECTORY[entity];
  const fields = [];
  let command;
  if (entity === 'clients') {
    command = 'directory.client.create';
    fields.push(labelField('كود العميل', 'clientCode', { required: true, placeholder: 'مثال CIB-01' }));
    fields.push(labelField('اسم العرض', 'name', { required: true, placeholder: 'اسم العميل' }));
    fields.push(labelField('الاسم بالعربي', 'nameAr', { placeholder: 'اختياري' }));
    fields.push(labelField('الاسم بالإنجليزي', 'nameEn', { placeholder: 'اختياري' }));
    fields.push(labelField('جهة الاتصال', 'contactName', { placeholder: 'اختياري' }));
    fields.push(labelField('الموبايل', 'phone', { required: true, placeholder: '010...' }));
    fields.push(labelField('البريد الإلكتروني', 'email', { type: 'email', placeholder: 'اختياري' }));
    fields.push(labelField('العنوان', 'address', { placeholder: 'اختياري', full: true }));
    fields.push(labelField('ملاحظات', 'notes', { placeholder: 'اختياري', full: true }));
  } else if (entity === 'areas') {
    command = 'directory.area.create';
    fields.push(labelField('العميل', 'clientId', { required: true, options: optionsFrom(state.clients, (item) => `${item.clientCode} · ${item.name}`), full: true }));
    fields.push(labelField('اسم المنطقة', 'name', { required: true, full: true }));
  } else if (entity === 'sites') {
    command = 'directory.site.create';
    fields.push(labelField('المنطقة', 'areaId', { required: true, options: optionsFrom(state.areas, (item) => `${item.clientCode} · ${item.name}`), full: true }));
    fields.push(labelField('اسم الموقع', 'name', { required: true, full: true }));
    fields.push(labelField('خط العرض', 'latitude', { type: 'number', placeholder: 'اختياري' }));
    fields.push(labelField('خط الطول', 'longitude', { type: 'number', placeholder: 'اختياري' }));
    fields.push(labelField('العنوان', 'address', { full: true, placeholder: 'اختياري' }));
  } else {
    command = 'directory.machine.create';
    const clientField = labelField('العميل', 'clientId', { required: true, options: optionsFrom(state.clients, (item) => `${item.clientCode} · ${item.name}`) });
    const siteField = labelField('الموقع', 'siteId', { options: [{ value: 'none', label: 'بدون موقع' }] });
    const siteSelect = siteField.querySelector('select');
    clientField.querySelector('select').addEventListener('change', (event) => {
      const sites = state.sites.filter((site) => site.clientId === event.currentTarget.value);
      siteSelect.replaceChildren(new Option('اختار', ''), new Option('بدون موقع', 'none'));
      for (const site of sites) siteSelect.append(new Option(site.name, site.id));
    });
    fields.push(clientField);
    fields.push(siteField);
    fields.push(labelField('كود الماكينة', 'code', { required: true }));
    fields.push(labelField('الاسم بالعربي', 'nameAr', {}));
    fields.push(labelField('الاسم بالإنجليزي', 'nameEn', {}));
    fields.push(labelField('خط العرض', 'latitude', { type: 'number', placeholder: 'اختياري' }));
    fields.push(labelField('خط الطول', 'longitude', { type: 'number', placeholder: 'اختياري' }));
  }
  const context = { operationId: crypto.randomUUID(), entityId: crypto.randomUUID(), baseVersion: null };
  openDialog(`إضافة ${meta.singular}`, fields, async (values, operationContext) => {
    const payload = { ...values };
    for (const name of ['latitude', 'longitude']) {
      if (payload[name] === '') delete payload[name];
      else if (payload[name] !== undefined) payload[name] = Number(payload[name]);
    }
    if (payload.siteId === '' || payload.siteId === 'none') payload.siteId = null;
    const hasLatitude = payload.latitude !== undefined;
    const hasLongitude = payload.longitude !== undefined;
    if (hasLatitude !== hasLongitude) throw new Error('أدخل خط العرض والطول معًا، أو اتركهما فارغين.');
    await pushOperation(command, entity.slice(0, -1), payload, operationContext);
  }, `إضافة ${meta.singular}`, context);
}

async function openMachineChange(row, change) {
  if (change === 'code') {
    const fields = [
      labelField('الكود الجديد', 'newCode', { required: true, value: row.code }),
      labelField('سبب التغيير', 'reason', { required: true, full: true, placeholder: 'اكتب سببًا واضحًا للتغيير' })
    ];
    const context = { operationId: crypto.randomUUID(), entityId: row.id, baseVersion: row.version };
    openDialog('تغيير كود الماكينة', fields, async (values, operationContext) => {
      await pushOperation('directory.machine.code.change', 'machine', values, operationContext);
    }, 'حفظ الكود', context);
    return;
  }
  const sites = state.sites.filter((site) => site.clientId === row.clientId);
  const fields = [
    labelField('الموقع الجديد', 'siteId', {
      options: [{ value: 'none', label: 'بدون موقع' }, ...optionsFrom(sites, (site) => site.name)],
      value: row.siteId ?? 'none', full: true
    }),
    labelField('سبب التغيير', 'reason', { required: true, full: true, placeholder: 'اكتب سببًا واضحًا للتغيير' })
  ];
  const context = { operationId: crypto.randomUUID(), entityId: row.id, baseVersion: row.version };
  openDialog('تغيير موقع الماكينة', fields, async (values, operationContext) => {
    await pushOperation('directory.machine.site.change', 'machine', { ...values, siteId: values.siteId === 'none' ? null : values.siteId }, operationContext);
  }, 'حفظ الموقع', context);
}

async function openMachineHistory(row) {
  machineHistoryTitle.textContent = `تاريخ هوية ${row.code}`;
  machineHistoryContent.replaceChildren();
  const loading = document.createElement('p'); loading.className = 'conflict-meta'; loading.textContent = 'جاري تحميل سجل الهوية…';
  machineHistoryContent.append(loading);
  machineHistoryDialog.showModal();
  let cursor = null;
  const cursorStack = [];
  const load = async () => {
    machineHistoryContent.replaceChildren();
    const query = new URLSearchParams({ limit: '20' });
    if (cursor) query.set('cursor', cursor);
    const page = await apiRequest(`/api/v3/maintenance/machines/${row.id}/history?${query}`);
    if (!page.events.length) {
      const empty = document.createElement('p'); empty.className = 'conflict-meta'; empty.textContent = 'مفيش تغييرات كود أو موقع مسجلة للماكينة دي.';
      machineHistoryContent.append(empty);
    }
    for (const event of page.events) {
      const card = document.createElement('article'); card.className = 'machine-history-event';
      const heading = document.createElement('div'); heading.className = 'conflict-card-head';
      const field = document.createElement('strong'); field.textContent = event.fieldLabel;
      const time = document.createElement('time'); time.dateTime = event.effectiveAt; time.textContent = new Date(event.effectiveAt).toLocaleString('ar-EG-u-nu-latn');
      heading.append(field, time); card.append(heading);
      const valueLabel = (value) => {
        if (value === null) return '—';
        if (event.field === 'site_id') {
          const site = state.sites.find((item) => item.id === value);
          return site ? `${site.clientCode} · ${site.areaName} · ${site.name}` : value;
        }
        return value;
      };
      const values = document.createElement('p'); values.className = 'machine-history-values';
      values.textContent = `من ${valueLabel(event.oldValue)} إلى ${valueLabel(event.newValue)}`; card.append(values);
      const meta = document.createElement('p'); meta.className = 'conflict-meta';
      meta.textContent = `بواسطة ${event.actorLogin || 'حساب غير معروف'} · ${event.reason}`; card.append(meta);
      machineHistoryContent.append(card);
    }
    const pagination = document.createElement('div'); pagination.className = 'pagination';
    const note = document.createElement('span'); note.textContent = 'سجل الهوية يعرض تغييرات الكود والموقع فقط.';
    const actions = document.createElement('div'); actions.className = 'pagination-actions';
    const previous = document.createElement('button'); previous.type = 'button'; previous.className = 'button button-quiet'; previous.textContent = 'السابق';
    previous.disabled = cursorStack.length === 0;
    previous.addEventListener('click', () => { cursor = cursorStack.pop() ?? null; load().catch(showHistoryError); });
    const next = document.createElement('button'); next.type = 'button'; next.className = 'button button-quiet'; next.textContent = 'التالي';
    next.disabled = !page.nextCursor;
    next.addEventListener('click', () => { cursorStack.push(cursor); cursor = page.nextCursor; load().catch(showHistoryError); });
    actions.append(previous, next); pagination.append(note, actions); machineHistoryContent.append(pagination);
  };
  function showHistoryError(error) {
    machineHistoryContent.replaceChildren();
    const message = document.createElement('p'); message.className = 'inline-error'; message.textContent = error.message;
    machineHistoryContent.append(message);
  }
  try { await load(); } catch (error) { showHistoryError(error); }
}

async function pushOperation(command, entityType, payload, operationContext) {
  const envelope = {
    operationId: operationContext.operationId, entityType, entityId: operationContext.entityId, baseVersion: operationContext.baseVersion,
    schemaVersion: 1, occurredAt: new Date().toISOString()
  };
  const result = await apiRequest('/api/v3/sync/push', {
    method: 'POST', body: JSON.stringify({ operations: [{ command, envelope, payload }] })
  });
  const response = result.results?.[0]?.response;
  if (!response || response.status !== 'applied') {
    if(response?.errorCode==='FINANCE_ACCOUNT_MAPPING_REQUIRED' && response.mappingKey)
      showAccountMappingReview(response.mappingKey,response.mappingLabel);
    const error = new Error(response?.errorCode ? `تعذر حفظ العملية: ${response.errorCode}` : 'تعذر حفظ العملية.');
    error.operationRejected = true;
    throw error;
  }
  return response;
}

async function loadReferenceLists() {
  try {
    [state.clients, state.areas, state.sites] = await Promise.all([
      readAll('clients'), readAll('areas'), readAll('sites')
    ]);
  } catch { /* Main screen will report API errors when loaded. */ }
}

async function readAll(entity, filters = {}) {
  const items = [];
  let cursor = null;
  for (let page = 0; page < 100; page += 1) {
    const query = new URLSearchParams({ entity, limit: '100', ...filters });
    if (cursor) query.set('cursor', cursor);
    const result = await apiRequest('/api/v3/maintenance/directory?' + query);
    items.push(...result.items);
    if (!result.hasMore || !result.nextCursor) break;
    cursor = result.nextCursor;
  }
  return items;
}

function buildFilters() {
  const filters = document.querySelector('#filters');
  if (!filters) return;
  filters.replaceChildren();
  filters.append(selectFilter('العميل', 'filter-client', state.clients, (item) => `${item.clientCode} · ${item.name}`, state.clientId, (value) => {
    state.clientId = value; state.areaId = ''; buildFilters(); resetAndLoad();
  }));
  if (['sites', 'machines'].includes(state.entity)) {
    const areas = state.clientId ? state.areas.filter((area) => area.clientId === state.clientId) : state.areas;
    filters.append(selectFilter('المنطقة', 'filter-area', areas, (item) => item.name, state.areaId, (value) => {
      state.areaId = value; resetAndLoad();
    }));
  }
  const searchWrap = document.createElement('label');
  searchWrap.className = 'filter-field search-field';
  const caption = document.createElement('span'); caption.textContent = 'بحث في الدليل';
  const search = document.createElement('input');
  search.id = 'directory-search'; search.className = 'toolbar-control'; search.type = 'search'; search.placeholder = 'اكتب اسمًا أو كودًا · Ctrl+K'; search.value = state.search;
  search.setAttribute('aria-keyshortcuts', 'Control+K Meta+K');
  searchWrap.append(caption, search); filters.append(searchWrap);
  let timer;
  search.addEventListener('input', () => {
    state.search = search.value; window.clearTimeout(timer); timer = window.setTimeout(resetAndLoad, 240);
  });
  const reset = document.createElement('button'); reset.type = 'button'; reset.className = 'button button-quiet'; reset.textContent = 'مسح الفلاتر';
  reset.addEventListener('click', () => { state.search = ''; state.clientId = ''; state.areaId = ''; buildFilters(); resetAndLoad(); });
  filters.append(reset);
  renderMachineImportPanel();
  updateHeader();
}

function selectFilter(caption, id, items, labelFor, selected, onChange) {
  const wrapper = document.createElement('label'); wrapper.className = 'filter-field';
  const span = document.createElement('span'); span.textContent = caption;
  const select = document.createElement('select'); select.id = id; select.className = 'toolbar-control';
  select.append(new Option('كل السجلات', ''));
  for (const item of items) select.append(new Option(labelFor(item), item.id));
  select.value = selected;
  select.addEventListener('change', () => onChange(select.value));
  wrapper.append(span, select);
  return wrapper;
}

async function loadMaintenanceCycles() {
  const results = document.querySelector('#results');
  if (!results || state.section !== 'cycles') return;
  results.innerHTML = '<p class="muted">جاري تحميل دورات الصيانة...</p>';
  try {
    const [cycles, references] = await Promise.all([
      apiRequest('/api/v3/admin/maintenance/cycles?limit=100'),
      apiRequest('/api/v3/admin/maintenance/cycle-references')
    ]);
    state.maintenanceCycles = Array.isArray(cycles.cycles) ? cycles.cycles : [];
    state.maintenanceCycleReferences = references;
    renderMaintenanceCyclesConsole();
  } catch (error) {
    results.innerHTML = `<div class="empty-state"><div><div class="empty-mark">!</div><h3>تعذر تحميل دورات الصيانة</h3><p>${escapeHtmlSafe(error.message || 'تحقق من الاتصال والصلاحية.')}</p></div></div>`;
  }
}

function maintenanceMachinesForArea(references, cycle, areaId) {
  return (references.machines ?? []).filter((machine) => machine.clientId === cycle.clientId
    && machine.areaId === areaId && (!machine.effectiveMonth || machine.effectiveMonth <= cycle.month));
}

function renderMaintenanceCyclesConsole() {
  const title = document.querySelector('#page-title');
  const subtitle = document.querySelector('#page-subtitle');
  const eyebrow = document.querySelector('.page-heading .eyebrow');
  const createButton = document.querySelector('#create-button');
  const filters = document.querySelector('#filters');
  const results = document.querySelector('#results');
  if (!results) return;
  if (title) title.textContent = 'دورات الصيانة الشهرية';
  if (subtitle) subtitle.textContent = 'إنشاء دورة CIB ونشر مناطقها لمندوب معتمد؛ النشر يضيف الماكينات المؤهلة دون تكرار.';
  if (eyebrow) eyebrow.textContent = 'التشغيل الميداني';
  if (createButton) createButton.hidden = true;
  if (filters) filters.hidden = true;
  const references = state.maintenanceCycleReferences;
  if (!references) {
    results.innerHTML = '<p class="muted">جاري تحميل البيانات...</p>';
    return;
  }
  const clients = references.clients ?? [];
  const areas = references.areas ?? [];
  const representatives = references.representatives ?? [];
  const clientOptions = clients.map((item) => `<option value="${escapeHtmlSafe(item.clientId)}">${escapeHtmlSafe(item.clientName)}</option>`).join('');
  const cycleRows = (state.maintenanceCycles ?? []).map((cycle) => {
    const publishedAreas = Array.isArray(cycle.publishedAreas) ? cycle.publishedAreas : [];
    const publishedAreaIds = new Set(publishedAreas.map((area) => area.areaId));
    const availableAreas = areas.filter((area) => area.clientId === cycle.clientId && !publishedAreaIds.has(area.areaId));
    const areaOptions = availableAreas
      .map((area) => `<option value="${escapeHtmlSafe(area.areaId)}">${escapeHtmlSafe(area.areaName)}</option>`).join('');
    const machineOptions = maintenanceMachinesForArea(references, cycle, availableAreas[0]?.areaId)
      .map((machine) => `<option selected value="${escapeHtmlSafe(machine.machineId)}">${escapeHtmlSafe(machine.machineCode)}</option>`).join('');
    const repOptions = representatives.map((rep) => `<option value="${escapeHtmlSafe(rep.employeeId)}">${escapeHtmlSafe(rep.employeeName)}</option>`).join('');
    return `<article class="panel v3-section-gap">
      <div class="panel-head"><div><h3>${escapeHtmlSafe(cycle.clientName)} · ${escapeHtmlSafe(cycle.month)}</h3>
        <p class="muted">الحالة ${escapeHtmlSafe(cycle.status)} · ${escapeHtmlSafe(cycle.orderCount)} تكليف · ${escapeHtmlSafe(cycle.cardCount)} ماكينة · نسخة ${escapeHtmlSafe(cycle.version)}</p></div></div>
      ${publishedAreas.length ? `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>المنطقة المنشورة</th><th>المندوب</th><th>رقم التكليف</th><th>أرشيف الصور</th></tr></thead>
        <tbody>${publishedAreas.map((area) => `<tr><td>${escapeHtmlSafe(area.areaName)}</td><td>${escapeHtmlSafe(area.repName || 'غير متاح')}</td><td>${escapeHtmlSafe(area.orderId)}</td><td><button type="button" class="button button-quiet" data-trip-order="${escapeHtmlSafe(area.orderId)}">استخدام أمر الصور</button></td></tr>`).join('')}</tbody>
      </table></div>` : ''}
      ${areaOptions && repOptions ? `<div class="form-grid">
        <label class="filter-field"><span>المنطقة</span><select class="toolbar-control" data-cycle-area="${escapeHtmlSafe(cycle.cycleId)}">${areaOptions}</select></label>
        <label class="filter-field"><span>المندوب المعتمد</span><select class="toolbar-control" data-cycle-rep="${escapeHtmlSafe(cycle.cycleId)}">${repOptions}</select></label>
        <label class="filter-field"><span>الماكينات المطلوبة (يمكن اختيار أكثر من ماكينة)</span><select multiple class="toolbar-control" data-cycle-machines="${escapeHtmlSafe(cycle.cycleId)}">${machineOptions}</select></label>
        <label class="filter-field"><span>ملاحظة التكليف</span><input class="toolbar-control" maxlength="2000" data-cycle-note="${escapeHtmlSafe(cycle.cycleId)}" placeholder="ملاحظة اختيارية"></label>
        <div><button type="button" class="button button-primary" data-cycle-publish="${escapeHtmlSafe(cycle.cycleId)}">نشر المنطقة</button></div>
      </div>` : '<p class="muted">يلزم وجود منطقة نشطة ومندوب له وصول معتمد لتطبيق المندوب قبل النشر.</p>'}
    </article>`;
  }).join('');
  results.innerHTML = `
    <section class="panel">
      <div class="panel-head"><div><p class="eyebrow">Card 11 · دورة شهرية</p><h2>إنشاء دورة جديدة</h2></div>
        <div class="v3-toolbar">
          <button type="button" class="button button-quiet" id="cycles-reopen-card">إعادة فتح كارت</button>
          <button type="button" class="button button-quiet" id="cycles-refresh">تحديث</button>
        </div></div>
      ${clients.length ? `<div class="form-grid">
        <label class="filter-field"><span>عميل CIB النشط</span><select class="toolbar-control" id="cycle-client">${clientOptions}</select></label>
        <label class="filter-field"><span>الشهر</span><input class="toolbar-control" id="cycle-month" type="month" value="${escapeHtmlSafe(state.reportMonth)}"></label>
        <div><button type="button" class="button button-primary" id="cycle-create">إنشاء الدورة</button></div>
      </div>` : '<p class="empty-state">لا يوجد عميل نشط برمز CIB؛ إنشاء الدورات محصور بهذا العميل ولا يغيّر بيانات العملاء.</p>'}
      <div id="cycle-status" aria-live="polite"></div>
    </section>
    <section class="v3-section-gap"><h2>الدورات الحالية</h2>
      ${cycleRows || '<div class="empty-state"><div><h3>لا توجد دورات صيانة بعد</h3><p>أنشئ دورة شهرية لعميل CIB لبدء نشر المناطق.</p></div></div>'}
    </section>
    <section class="panel v3-section-gap" id="trip-folder-panel">
      <div class="panel-head"><div><h2>صور الرحلة (ZIP)</h2>
        <p class="muted">ارفع أرشيف مجلدات الماكينات؛ الصور المطابقة تُربط تلقائيًا بالماكينات، والمجلدات غير المطابقة تظهر بالأسفل للربط في خطوة واحدة.</p></div></div>
      <div class="form-grid">
        <label class="filter-field"><span>رقم أمر الصيانة (Order ID)</span><input id="trip-order-id" class="toolbar-control" type="text" dir="ltr" lang="en" placeholder="00000000-0000-0000-0000-000000000000"></label>
        <label class="filter-field"><span>أرشيف ZIP</span><input id="trip-zip-file" class="toolbar-control" type="file" accept=".zip,application/zip"></label>
        <div><button type="button" class="button button-primary" id="trip-zip-upload">رفع أرشيف الرحلة</button></div>
        <div><button type="button" class="button button-quiet" id="trip-folders-load">عرض المجلدات غير المطابقة</button></div>
      </div>
      <div id="trip-folder-status" aria-live="polite"></div>
      <div id="trip-unmatched-list" class="v3-section-gap"></div>
    </section>
    <section class="panel v3-section-gap" id="maintenance-analysis-panel">
      <div class="panel-head"><div><h2>تحليل المناطق والملاحظات</h2>
        <p class="muted">إنجاز المناطق، ملاحظات الماكينات العامة، سجل البنود، وتصدير Excel.</p></div></div>
      <div class="form-grid">
        <label class="filter-field"><span>العميل</span><select id="analysis-client" class="toolbar-control">
          <option value="">كل العملاء</option>
          ${clients.map((client) => `<option value="${escapeHtmlSafe(client.clientId)}">${escapeHtmlSafe(client.clientName)}</option>`).join('')}
        </select></label>
        <label class="filter-field"><span>الشهر (اختياري)</span><input id="analysis-month" class="toolbar-control" type="text" inputmode="numeric" dir="ltr" lang="en" pattern="[0-9]{4}-(0[1-9]|1[0-2])" placeholder="2026-11" value="${escapeHtmlSafe(state.reportMonth)}"></label>
        <div><button type="button" class="button button-primary" id="analysis-load">عرض التحليل</button></div>
        <div><button type="button" class="button button-quiet" id="analysis-export">تصدير Excel</button></div>
      </div>
      <div id="analysis-status" aria-live="polite"></div>
      <div id="analysis-results" class="v3-section-gap"></div>
    </section>`;
  document.querySelector('#cycles-refresh')?.addEventListener('click', loadMaintenanceCycles);
  document.querySelector('#cycles-reopen-card')?.addEventListener('click', () => {
    openSimpleActionDialog({
      title: 'إعادة فتح كارت صيانة', submitLabel: 'إعادة فتح الكارت',
      fields: [
        { name: 'cardId', label: 'رقم كارت الصيانة', type: 'text', placeholder: 'أدخل رقم كارت الصيانة المرجعي' },
        { name: 'reason', label: 'سبب إعادة الفتح', type: 'text', placeholder: 'استكمال صور أو مراجعة إضافية' }
      ],
      onSubmit: async (vals) => {
        const cardId = String(vals.cardId || '').trim();
        await submitV3SyncOperation('maintenance.card.reopen', 'maintenance_card', cardId, {
          cardId,
          reason: String(vals.reason || '').trim()
        });
        showToast('تمت إعادة فتح الكارت وتسجيل العملية.');
        await loadMaintenanceCycles();
      }
    });
  });
  document.querySelector('#cycle-create')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const clientId = document.querySelector('#cycle-client')?.value;
    const month = document.querySelector('#cycle-month')?.value;
    const status = document.querySelector('#cycle-status');
    if (!clientId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? '')) {
      if (status) status.innerHTML = '<p class="inline-error">اختر عميل CIB وشهرًا صحيحًا.</p>';
      return;
    }
    const key = `cycle:${clientId}:${month}`;
    const operation = state.maintenanceCycleOperations[key] ??= { cycleId: crypto.randomUUID(), operationId: crypto.randomUUID() };
    button.disabled = true;
    try {
      await apiRequest('/api/v3/admin/maintenance/cycles', {
        method: 'POST',
        body: JSON.stringify({ clientId, month, ...operation })
      });
      delete state.maintenanceCycleOperations[key];
      if (status) status.innerHTML = '<p class="success-note">تم حفظ الدورة بأمان.</p>';
      await loadMaintenanceCycles();
    } catch (error) {
      if (status) status.innerHTML = `<p class="inline-error">${escapeHtmlSafe(error.message || 'تعذر إنشاء الدورة؛ أعد المحاولة بنفس الطلب.')}</p>`;
    } finally {
      button.disabled = false;
    }
  });
  results.querySelectorAll('[data-cycle-area]').forEach((select) => {
    select.addEventListener('change', () => {
      const cycleId = select.getAttribute('data-cycle-area');
      const cycle = state.maintenanceCycles.find((item) => item.cycleId === cycleId);
      const machines = results.querySelector(`[data-cycle-machines="${cycleId}"]`);
      if (!cycle || !machines) return;
      machines.innerHTML = maintenanceMachinesForArea(references, cycle, select.value)
        .map((machine) => `<option selected value="${escapeHtmlSafe(machine.machineId)}">${escapeHtmlSafe(machine.machineCode)}</option>`).join('');
    });
  });
  results.querySelectorAll('[data-cycle-publish]').forEach((button) => {
    button.addEventListener('click', async () => {
      const cycleId = button.getAttribute('data-cycle-publish');
      const areaId = results.querySelector(`[data-cycle-area="${cycleId}"]`)?.value;
      const repEmployeeId = results.querySelector(`[data-cycle-rep="${cycleId}"]`)?.value;
      const note = results.querySelector(`[data-cycle-note="${cycleId}"]`)?.value ?? '';
      const machineIds = Array.from(results.querySelector(`[data-cycle-machines="${cycleId}"]`)?.selectedOptions ?? [], (option) => option.value).sort();
      const status = document.querySelector('#cycle-status');
      if (!areaId || !repEmployeeId || !machineIds.length) {
        if (status) status.innerHTML = '<p class="inline-error">اختار المنطقة والمندوب وماكينة واحدة على الأقل.</p>';
        return;
      }
      const key = `publish:${cycleId}:${areaId}`;
      const signature = JSON.stringify({ areaId, repEmployeeId, note, machineIds });
      const operation = state.maintenanceCycleOperations[key] ??= { orderId: crypto.randomUUID(), operationId: crypto.randomUUID(), signature };
      if (operation.signature !== signature) {
        if (status) status.innerHTML = '<p class="inline-error">فيه محاولة نشر سابقة غير مؤكدة. أعد المحاولة بنفس البيانات أو أعد تحميل الصفحة.</p>';
        return;
      }
      button.disabled = true;
      try {
        await apiRequest(`/api/v3/admin/maintenance/cycles/${encodeURIComponent(cycleId)}/areas`, {
          method: 'POST',
          body: JSON.stringify({ orderId: operation.orderId, operationId: operation.operationId, areaId, repEmployeeId, note, machineIds })
        });
        delete state.maintenanceCycleOperations[key];
        await loadMaintenanceCycles();
      } catch (error) {
        button.disabled = false;
        if (status) status.innerHTML = `<p class="inline-error">${escapeHtmlSafe(error.message || 'تعذر نشر المنطقة؛ راجع الدورة والتكليف.')}</p>`;
      }
    });
  });

  const tripStatus = document.querySelector('#trip-folder-status');
  const unmatchedList = document.querySelector('#trip-unmatched-list');
  const setTripStatus = (message, isError = false) => {
    if (!tripStatus) return;
    tripStatus.replaceChildren();
    const p = document.createElement('p');
    p.className = isError ? 'inline-error' : 'success-note';
    p.textContent = message;
    tripStatus.append(p);
  };
  const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  async function loadUnmatchedFolders() {
    const orderId = document.querySelector('#trip-order-id')?.value.trim() ?? '';
    if (!UUID_PATTERN.test(orderId)) throw new Error('أدخل رقم أمر صيانة صحيح.');
    setTripStatus('جاري تحميل المجلدات غير المطابقة...');
    const [folderResult, machines] = await Promise.all([
      apiRequest(`/api/v3/maintenance/orders/${encodeURIComponent(orderId)}/unmatched-folders`),
      readAll('machines')
    ]);
    const folders = folderResult.folders ?? [];
    renderUnmatchedFoldersList(unmatchedList, folders, machines, async () => {
      await loadUnmatchedFolders();
    }, setTripStatus);
    const pending = folders.filter((folder) => folder.status !== 'linked').length;
    setTripStatus(folders.length ? `المجلدات غير المطابقة: ${folders.length} (بانتظار الربط: ${pending}).` : 'لا توجد مجلدات غير مطابقة لهذا الأمر.');
  }
  document.querySelector('#trip-zip-upload')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const orderId = document.querySelector('#trip-order-id')?.value.trim() ?? '';
    const file = document.querySelector('#trip-zip-file')?.files?.[0];
    if (!UUID_PATTERN.test(orderId)) { setTripStatus('أدخل رقم أمر صيانة صحيح.', true); return; }
    if (!file) { setTripStatus('اختر ملف ZIP لأرشيف الرحلة.', true); return; }
    button.disabled = true;
    setTripStatus('جاري رفع أرشيف الرحلة وتحليل الصور...');
    try {
      const contentBase64 = await readFileAsBase64(file);
      const result = await apiRequest(`/api/v3/maintenance/orders/${encodeURIComponent(orderId)}/trip-folders/import`, {
        method: 'POST',
        body: JSON.stringify({ operationId: crypto.randomUUID(), contentBase64, fileName: file.name })
      });
      await loadUnmatchedFolders();
      setTripStatus(`تم استيراد أرشيف الرحلة: ${result.matchedFolders} مجلد مطابق (${result.importedPhotos} صورة) و${result.unmatchedFolders} مجلد غير مطابق (${result.unmatchedPhotos} صورة) على ${result.cardsTouched} كارت.`);
    } catch (error) {
      setTripStatus(error.message || 'تعذر استيراد أرشيف الرحلة.', true);
    } finally {
      if (button.isConnected) button.disabled = false;
    }
  });
  document.querySelector('#trip-folders-load')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await loadUnmatchedFolders();
    } catch (error) {
      setTripStatus(error.message || 'تعذر تحميل المجلدات غير المطابقة.', true);
    } finally {
      if (button.isConnected) button.disabled = false;
    }
  });
  results.querySelectorAll('[data-trip-order]').forEach((button) => {
    button.addEventListener('click', async () => {
      const orderId = button.getAttribute('data-trip-order') ?? '';
      const orderInput = document.querySelector('#trip-order-id');
      if (orderInput) orderInput.value = orderId;
      try {
        await loadUnmatchedFolders();
      } catch (error) {
        setTripStatus(error.message || 'تعذر تحميل المجلدات غير المطابقة.', true);
      }
    });
  });

  const analysisStatus = document.querySelector('#analysis-status');
  const setAnalysisStatus = (message, isError = false) => {
    if (!analysisStatus) return;
    analysisStatus.replaceChildren();
    const p = document.createElement('p');
    p.className = isError ? 'inline-error' : 'success-note';
    p.textContent = message;
    analysisStatus.append(p);
  };
  const analysisQuery = () => {
    const query = new URLSearchParams();
    const clientId = document.querySelector('#analysis-client')?.value ?? '';
    const month = document.querySelector('#analysis-month')?.value.trim() ?? '';
    if (clientId) query.set('clientId', clientId);
    if (month) query.set('month', month);
    return query;
  };
  const loadAnalysis = async () => {
    const query = analysisQuery().toString();
    const suffix = query ? `?${query}` : '';
    setAnalysisStatus('جاري تحميل تحليل المناطق والملاحظات...');
    try {
      const [analysis, records, notes] = await Promise.all([
        apiRequest(`/api/v3/maintenance/analysis/areas${suffix}`),
        apiRequest(`/api/v3/maintenance/analysis/records${suffix}`),
        apiRequest(`/api/v3/maintenance/analysis/notes${suffix}`)
      ]);
      renderAnalysisResults({ analysis, records, notes });
      setAnalysisStatus('تم تحميل التحليل.');
    } catch (error) {
      setAnalysisStatus(error.message || 'تعذر تحميل التحليل.', true);
    }
  };
  document.querySelector('#analysis-load')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try { await loadAnalysis(); } finally { if (button.isConnected) button.disabled = false; }
  });
  document.querySelector('#analysis-export')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const query = analysisQuery().toString();
    button.disabled = true;
    try {
      await downloadAuthorizedFile(`/api/v3/maintenance/analysis/export${query ? `?${query}` : ''}`, 'MADAR-V3-maintenance-analysis.xlsx', 'بدأ تنزيل ملف تحليل الصيانة.');
    } catch (error) {
      setAnalysisStatus(error.message || 'تعذر تصدير ملف التحليل.', true);
    } finally {
      if (button.isConnected) button.disabled = false;
    }
  });
  loadAnalysis();
}

function renderUnmatchedFoldersList(container, folders, machines, onChanged, setStatus) {
  if (!container) return;
  container.replaceChildren();
  if (!folders.length) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'لا توجد مجلدات غير مطابقة لهذا الأمر.';
    container.append(empty);
    return;
  }
  const activeMachines = machines.filter((machine) => machine.status === 'active');
  const wrappers = [];
  for (const folder of folders) {
    const article = document.createElement('article');
    article.className = 'panel v3-section-gap';
    const head = document.createElement('div');
    head.className = 'panel-head';
    const info = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = folder.folderName;
    const meta = document.createElement('p');
    meta.className = 'muted';
    meta.textContent = `${folder.phase === 'after' ? 'بعد الصيانة' : 'قبل الصيانة'} · ${folder.photoCount} صورة · ${formatBase64Bytes((folder.manifest ?? []).reduce((sum, item) => sum + Number(item.byteSize ?? 0), 0))}`;
    info.append(title, meta);
    const badge = document.createElement('span');
    badge.className = 'status-pill';
    badge.textContent = folder.status === 'linked' ? 'تم الربط' : 'بانتظار الربط';
    head.append(info, badge);
    article.append(head);
    if (folder.status === 'linked') {
      const linked = document.createElement('p');
      linked.className = 'success-note';
      linked.textContent = `تم ربط المجلد بكارت الصيانة ${folder.linkedCardId || ''}.`;
      article.append(linked);
    } else {
      const row = document.createElement('div');
      row.className = 'form-grid';
      const field = document.createElement('label');
      field.className = 'filter-field';
      const caption = document.createElement('span');
      caption.textContent = 'الماكينة المناسبة (ضمن نطاق أمر الصيانة)';
      const select = document.createElement('select');
      select.className = 'toolbar-control';
      select.setAttribute('data-unmatched-machine', folder.id);
      select.append(new Option('اختر الماكينة', ''));
      for (const machine of activeMachines) {
        const option = new Option(`${machine.code} · ${machine.nameAr || machine.nameEn || ''}`, machine.id);
        select.append(option);
      }
      field.append(caption, select);
      const action = document.createElement('div');
      const linkButton = document.createElement('button');
      linkButton.type = 'button';
      linkButton.className = 'button button-primary';
      linkButton.textContent = 'ربط المجلد في خطوة واحدة';
      linkButton.setAttribute('data-link-folder', folder.id);
      linkButton.addEventListener('click', async () => {
        const machineId = select.value;
        if (!machineId) {
          setStatus('اختر الماكينة قبل ربط المجلد.', true);
          return;
        }
        linkButton.disabled = true;
        try {
          const linked = await apiRequest(`/api/v3/maintenance/unmatched-folders/${encodeURIComponent(folder.id)}/link`, {
            method: 'POST',
            body: JSON.stringify({ operationId: crypto.randomUUID(), machineId })
          });
          setStatus(`تم ربط المجلد "${folder.folderName}" بالماكينة (${linked.linkedPhotoCount} صورة).`);
          await onChanged();
        } catch (error) {
          setStatus(error.message || 'تعذر ربط المجلد.', true);
          if (linkButton.isConnected) linkButton.disabled = false;
        }
      });
      action.append(linkButton);
      row.append(field, action);
      article.append(row);
    }
    wrappers.push(article);
  }
  container.append(...wrappers);
}

function renderAnalysisResults({ analysis, records, notes }) {
  const container = document.querySelector('#analysis-results');
  if (!container) return;
  container.replaceChildren();
  const totals = analysis?.totals ?? { areas: 0, machines: 0, completed: 0, missing: 0 };
  const summary = document.createElement('p');
  summary.className = 'muted';
  summary.textContent = `إجمالي المناطق ${totals.areas} · الماكينات ${totals.machines} · المكتملة ${totals.completed} · المتبقية ${totals.missing}`;
  container.append(summary);

  const areaWrap = document.createElement('div');
  areaWrap.className = 'v3-section-gap';
  const areaHeading = document.createElement('h3');
  areaHeading.textContent = 'إنجاز المناطق';
  areaWrap.append(areaHeading);
  if (!(analysis?.areas ?? []).length) {
    const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'لا توجد بيانات إنجاز للمناطق بالفلاتر الحالية.'; areaWrap.append(empty);
  } else {
    const tableWrap = document.createElement('div'); tableWrap.className = 'table-wrap';
    tableWrap.innerHTML = `<table class="data-table">
      <thead><tr><th>المنطقة</th><th>الإجمالي</th><th>المكتمل</th><th>المتبقي</th><th>نسبة الإنجاز</th><th>الماكينات غير المكتملة</th></tr></thead>
      <tbody>${analysis.areas.map((area) => `<tr>
        <td>${escapeHtmlSafe(area.area)}</td>
        <td dir="ltr">${escapeHtmlSafe(area.totalCount)}</td>
        <td dir="ltr">${escapeHtmlSafe(area.completedCount)}</td>
        <td dir="ltr">${escapeHtmlSafe(area.missingCount)}</td>
        <td dir="ltr">${escapeHtmlSafe(String(Math.round((area.completionRatio ?? 0) * 10000) / 100))}%</td>
        <td>${escapeHtmlSafe((area.missingMachines ?? []).map((machine) => `${machine.code} ${machine.nameAr || machine.nameEn || ''}`.trim()).join('، ') || '—')}</td>
      </tr>`).join('')}</tbody>
    </table>`;
    areaWrap.append(tableWrap);
  }
  container.append(areaWrap);

  const recordsWrap = document.createElement('div');
  recordsWrap.className = 'v3-section-gap';
  const recordsHeading = document.createElement('h3');
  recordsHeading.textContent = 'سجل بنود الصيانة والملاحظات العامة';
  recordsWrap.append(recordsHeading);
  const recordRows = records?.records ?? [];
  if (!recordRows.length) {
    const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'لا توجد سجلات صيانة بالفلاتر الحالية.'; recordsWrap.append(empty);
  } else {
    const tableWrap = document.createElement('div'); tableWrap.className = 'table-wrap';
    tableWrap.innerHTML = `<table class="data-table">
      <thead><tr><th>المنطقة</th><th>الماكينة</th><th>الشهر</th><th>الحالة</th><th>التصنيفات</th><th>الأسباب</th><th>الإجراءات</th><th>الأجزاء والكميات</th><th>الملاحظة العامة</th></tr></thead>
      <tbody>${recordRows.map((record) => `<tr>
        <td>${escapeHtmlSafe(record.area || '—')}</td>
        <td>${escapeHtmlSafe(record.machineCode)}${record.machineName ? `<br><span class="muted">${escapeHtmlSafe(record.machineName)}</span>` : ''}</td>
        <td dir="ltr">${escapeHtmlSafe(record.month || '')}</td>
        <td>${escapeHtmlSafe(record.statusLabel)}</td>
        <td>${escapeHtmlSafe([...new Set((record.lines ?? []).map((line) => line.category).filter(Boolean))].join('، ') || '—')}</td>
        <td>${escapeHtmlSafe([...new Set((record.lines ?? []).map((line) => line.label).filter(Boolean))].join('، ') || '—')}</td>
        <td>${escapeHtmlSafe([...new Set((record.lines ?? []).map((line) => line.action).filter(Boolean))].join('، ') || '—')}</td>
        <td>${escapeHtmlSafe((record.lines ?? []).map((line) => [line.part, line.quantity === null || line.quantity === undefined ? '' : `${line.quantity} ${line.unit ?? ''}`].filter(Boolean).join(' ')).filter(Boolean).join('، ') || '—')}</td>
        <td>${escapeHtmlSafe(record.publicNote || '—')}</td>
      </tr>`).join('')}</tbody>
    </table>`;
    recordsWrap.append(tableWrap);
  }
  container.append(recordsWrap);

  const notesWrap = document.createElement('div');
  notesWrap.className = 'v3-section-gap';
  const notesHeading = document.createElement('h3');
  notesHeading.textContent = 'ملاحظات الماكينات العامة';
  notesWrap.append(notesHeading);
  const noteMachines = (notes?.areas ?? []).flatMap((area) => (area.machines ?? []).map((machine) => ({ ...machine, area: area.area })));
  if (!noteMachines.length) {
    const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'لا توجد ملاحظات ماكينات للعرض.'; notesWrap.append(empty);
  } else {
    const tableWrap = document.createElement('div'); tableWrap.className = 'table-wrap';
    tableWrap.innerHTML = `<table class="data-table">
      <thead><tr><th>المنطقة</th><th>الكود</th><th>الماكينة</th><th>ملاحظة الصيانة</th><th>آخر ملاحظة عامة</th><th>سجل الملاحظات</th></tr></thead>
      <tbody>${noteMachines.map((machine) => `<tr>
        <td>${escapeHtmlSafe(machine.area || '—')}</td>
        <td dir="ltr">${escapeHtmlSafe(machine.code)}</td>
        <td>${escapeHtmlSafe(machine.nameAr || machine.nameEn || '')}</td>
        <td>${escapeHtmlSafe(machine.maintenanceNote || '—')}</td>
        <td>${escapeHtmlSafe(machine.latestPublicNote || '—')}${machine.latestPublicNoteMonth ? `<br><span class="muted" dir="ltr">${escapeHtmlSafe(machine.latestPublicNoteMonth)}</span>` : ''}</td>
        <td><button type="button" class="button button-quiet" data-machine-notes="${escapeHtmlSafe(machine.machineId)}" data-machine-label="${escapeHtmlSafe(`${machine.code} · ${machine.nameAr || machine.nameEn || ''}`)}">عرض السجل</button></td>
      </tr>`).join('')}</tbody>
    </table>`;
    notesWrap.append(tableWrap);
  }
  const historyPanel = document.createElement('div');
  historyPanel.id = 'machine-notes-history';
  historyPanel.className = 'v3-section-gap';
  notesWrap.append(historyPanel);
  container.append(notesWrap);

  notesWrap.querySelectorAll('[data-machine-notes]').forEach((button) => {
    button.addEventListener('click', async () => {
      const machineId = button.getAttribute('data-machine-notes') ?? '';
      const label = button.getAttribute('data-machine-label') || 'الماكينة';
      historyPanel.replaceChildren();
      const loading = document.createElement('p'); loading.className = 'muted'; loading.textContent = 'جاري تحميل سجل الملاحظات...'; historyPanel.append(loading);
      button.disabled = true;
      try {
        const history = await apiRequest(`/api/v3/maintenance/machines/${encodeURIComponent(machineId)}/notes`);
        historyPanel.replaceChildren();
        const heading = document.createElement('h3');
        heading.textContent = `سجل ملاحظات ${label}`;
        historyPanel.append(heading);
        const entries = history?.entries ?? [];
        if (!entries.length) {
          const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'لا توجد ملاحظات مسجلة لهذه الماكينة.'; historyPanel.append(empty);
        } else {
          const tableWrap = document.createElement('div'); tableWrap.className = 'table-wrap';
          tableWrap.innerHTML = `<table class="data-table">
            <thead><tr><th>الشهر</th><th>التاريخ</th><th>المندوب</th><th>النتيجة</th><th>السبب العام</th><th>الملاحظة الداخلية</th><th>الملاحظة العامة للكارت</th></tr></thead>
            <tbody>${entries.map((entry) => `<tr>
              <td dir="ltr">${escapeHtmlSafe(entry.month || '')}</td>
              <td>${escapeHtmlSafe(entry.formattedDate || entry.startedAt || '')}</td>
              <td>${escapeHtmlSafe(entry.repName || '')}</td>
              <td>${escapeHtmlSafe(entry.outcome || '')}</td>
              <td>${escapeHtmlSafe(entry.publicReason || '—')}</td>
              <td>${escapeHtmlSafe(entry.privateNote || '—')}</td>
              <td>${escapeHtmlSafe(entry.publicNote || '—')}</td>
            </tr>`).join('')}</tbody>
          </table>`;
          historyPanel.append(tableWrap);
        }
      } catch (error) {
        historyPanel.replaceChildren();
        const failure = document.createElement('p'); failure.className = 'inline-error'; failure.textContent = error.message || 'تعذر تحميل سجل الملاحظات.'; historyPanel.append(failure);
      } finally {
        if (button.isConnected) button.disabled = false;
      }
    });
  });
}

function renderMachineImportPanel() {
  const content = document.querySelector('.content');
  if (!content) return;
  const existing = content.querySelector('#machine-import-panel');
  if (existing) existing.remove();
  const profile = state.profile;
  const allowed = state.section === 'directory' && state.entity === 'machines'
    && profile?.role === 'admin' && (profile.permissionCodes ?? []).includes('maintenance.manage');
  if (!allowed) return;
  const activeClients = (state.clients ?? []).filter((client) => client.status === 'active');
  const panel = document.createElement('section');
  panel.className = 'panel v3-section-gap';
  panel.id = 'machine-import-panel';
  panel.innerHTML = `
    <div class="panel-head"><div><h2>استيراد الماكينات (CSV / Excel)</h2>
      <p class="muted">المطابقة بالكود الثابت مع تحديث الماكينات الموجودة والحفاظ على معرّفاتها؛ لا حذف ولا تفريغ للبيانات. التطبيق يحتاج تأكيد المعاينة ويسجّل عملية في سجل التدقيق.</p></div></div>
    <div class="form-grid">
      <label class="filter-field"><span>العميل</span><select id="machine-import-client" class="toolbar-control">
        ${activeClients.map((client) => `<option value="${escapeHtmlSafe(client.id)}">${escapeHtmlSafe(client.clientCode)} · ${escapeHtmlSafe(client.name)}</option>`).join('')}
      </select></label>
      <label class="filter-field"><span>ملف CSV أو XLSX</span><input id="machine-import-file" class="toolbar-control" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
      <label class="filter-field"><span>الصيغة</span><select id="machine-import-format" class="toolbar-control">
        <option value="">اكتشاف تلقائي</option><option value="csv">CSV</option><option value="xlsx">XLSX</option>
      </select></label>
      <label class="filter-field"><span>خيارات</span><span><input id="machine-import-deactivate" type="checkbox"> تعطيل الماكينات النشطة غير الموجودة في الملف</span></label>
      <div><button type="button" class="button button-primary" id="machine-import-preview">معاينة الاستيراد</button></div>
      <div><button type="button" class="button button-quiet" id="machine-import-apply" disabled>تطبيق الاستيراد</button></div>
    </div>
    <div id="machine-import-status" aria-live="polite"></div>
    <div id="machine-import-preview-results" class="v3-section-gap"></div>`;
  content.append(panel);
  const clientSelect = panel.querySelector('#machine-import-client');
  const fileInput = panel.querySelector('#machine-import-file');
  const formatSelect = panel.querySelector('#machine-import-format');
  const deactivateInput = panel.querySelector('#machine-import-deactivate');
  const previewButton = panel.querySelector('#machine-import-preview');
  const applyButton = panel.querySelector('#machine-import-apply');
  const statusEl = panel.querySelector('#machine-import-status');
  const previewResults = panel.querySelector('#machine-import-preview-results');
  let previewPayload = null;
  let previewOperationId = crypto.randomUUID();
  const setImportStatus = (message, isError = false) => {
    statusEl.replaceChildren();
    const p = document.createElement('p');
    p.className = isError ? 'inline-error' : 'success-note';
    p.textContent = message;
    statusEl.append(p);
  };
  const resetPreview = () => {
    previewPayload = null;
    previewOperationId = crypto.randomUUID();
    applyButton.disabled = true;
    previewResults.replaceChildren();
    statusEl.replaceChildren();
  };
  for (const control of [clientSelect, fileInput, formatSelect]) {
    control.addEventListener('change', resetPreview);
  }
  previewButton.addEventListener('click', async () => {
    const clientId = clientSelect.value;
    const file = fileInput.files?.[0];
    if (!clientId) { setImportStatus('اختر العميل أولًا.', true); return; }
    if (!file) { setImportStatus('اختر ملف CSV أو XLSX.', true); return; }
    previewButton.disabled = true;
    setImportStatus('جاري تحليل الملف وتجهيز المعاينة...');
    previewResults.replaceChildren();
    try {
      const contentBase64 = await readFileAsBase64(file);
      const format = formatSelect.value;
      const payload = { clientId, contentBase64, ...(format ? { format } : {}) };
      const result = await apiRequest('/api/v3/maintenance/machines/import/preview', {
        method: 'POST', body: JSON.stringify(payload)
      });
      previewPayload = payload;
      previewOperationId = crypto.randomUUID();
      const summary = result.summary ?? {};
      const errors = result.errors ?? [];
      const rows = result.rows ?? [];
      const candidates = result.deactivateCandidates ?? [];
      applyButton.disabled = errors.length > 0;
      previewResults.innerHTML = `
        <div class="table-head"><div><div class="table-title">معاينة استيراد ماكينات ${escapeHtmlSafe(result.client?.name || '')}</div>
          <div class="table-caption">إجمالي ${escapeHtmlSafe(summary.total ?? rows.length)} · جديد ${escapeHtmlSafe(summary.create ?? 0)} · تحديث ${escapeHtmlSafe(summary.update ?? 0)} · بدون تغيير ${escapeHtmlSafe(summary.unchanged ?? 0)} · أخطاء ${escapeHtmlSafe(summary.errors ?? errors.length)} · مرشحة للتعطيل ${escapeHtmlSafe(summary.deactivateCandidates ?? candidates.length)}</div></div></div>
        ${errors.length ? `<div class="v3-section-gap"><h3>صفوف غير صالحة (لازم تصحيحها قبل التطبيق)</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>الصف</th><th>الكود</th><th>الخطأ</th></tr></thead><tbody>${errors.map((error) => `<tr><td dir="ltr">${escapeHtmlSafe(error.rowNumber ?? '')}</td><td dir="ltr">${escapeHtmlSafe(error.code || '—')}</td><td>${escapeHtmlSafe(error.message || '')}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
        ${candidates.length ? `<div class="v3-section-gap"><h3>ماكينات نشطة غير موجودة في الملف${deactivateInput.checked ? ' (ستُعطّل عند التطبيق)' : ' (تظهر للمراجعة؛ فعّل الخيار لتعطيلها)'}</h3><p class="muted">${escapeHtmlSafe(candidates.map((item) => `${item.code} ${item.nameAr || ''}`.trim()).join('، '))}</p></div>` : ''}
        ${rows.length ? `<div class="table-wrap v3-section-gap"><table class="data-table"><thead><tr><th>الصف</th><th>الإجراء</th><th>الكود</th><th>الاسم بالعربي</th><th>الاسم بالإنجليزي</th><th>المنطقة</th><th>الموقع</th><th>الحالة</th></tr></thead><tbody>${rows.map((row) => `<tr>
          <td dir="ltr">${escapeHtmlSafe(row.rowNumber)}</td>
          <td>${escapeHtmlSafe(row.action === 'create' ? 'جديد' : row.action === 'update' ? 'تحديث' : 'بدون تغيير')}</td>
          <td dir="ltr">${escapeHtmlSafe(row.code)}</td>
          <td>${escapeHtmlSafe(row.nameAr || '—')}</td>
          <td>${escapeHtmlSafe(row.nameEn || '—')}</td>
          <td>${escapeHtmlSafe(row.area || '—')}</td>
          <td>${escapeHtmlSafe(row.site || '—')}</td>
          <td>${escapeHtmlSafe(row.status === 'active' ? 'نشط' : 'غير نشط')}</td>
        </tr>`).join('')}</tbody></table></div>` : ''}`;
      setImportStatus(errors.length ? `المعاينة وجدت ${errors.length} صف غير صالح؛ صحح الملف ثم أعد المعاينة.` : 'المعاينة جاهزة؛ راجع الصفوف ثم اضغط تطبيق الاستيراد.', errors.length > 0);
    } catch (error) {
      previewPayload = null;
      applyButton.disabled = true;
      setImportStatus(error.message || 'تعذر معاينة ملف الاستيراد.', true);
    } finally {
      if (previewButton.isConnected) previewButton.disabled = false;
    }
  });
  applyButton.addEventListener('click', async () => {
    if (!previewPayload) { setImportStatus('اعمل معاينة للملف قبل التطبيق.', true); return; }
    applyButton.disabled = true;
    setImportStatus('جاري تطبيق الاستيراد...');
    try {
      const result = await apiRequest('/api/v3/maintenance/machines/import/apply', {
        method: 'POST',
        body: JSON.stringify({
          ...previewPayload,
          operationId: previewOperationId,
          deactivateMissing: deactivateInput.checked
        })
      });
      const summary = result.summary ?? {};
      previewPayload = null;
      previewOperationId = crypto.randomUUID();
      previewResults.replaceChildren();
      setImportStatus(`تم التطبيق: ${summary.created ?? 0} جديد · ${summary.updated ?? 0} محدّث · ${summary.unchanged ?? 0} بدون تغيير · ${summary.deactivated ?? 0} معطّل.`);
      await loadReferenceLists();
      await loadDirectory();
    } catch (error) {
      setImportStatus(error.message || 'تعذر تطبيق الاستيراد.', true);
      if (applyButton.isConnected) applyButton.disabled = !previewPayload;
    }
  });
}

function updateHeader() {
  const meta = DIRECTORY[state.entity];
  document.querySelector('#page-title').textContent = meta.label;
  document.querySelector('#page-subtitle').textContent = meta.subtitle;
  document.querySelector('#create-label').textContent = meta.singular;
  updateBreadcrumb(meta.label);
}

async function resetAndLoad() {
  state.cursor = null; state.cursorStack = [];
  await loadDirectory();
}

async function loadDirectory() {
  const results = document.querySelector('#results');
  if (!results || state.section !== 'directory') return;
  document.querySelector('#service-banner').hidden = true;
  results.innerHTML = '<div class="loading-state"><span class="spinner" aria-hidden="true"></span><span>جاري تحميل السجلات…</span></div>';
  const filters = new URLSearchParams({ entity: state.entity, limit: '50' });
  if (state.search.trim()) filters.set('search', state.search.trim());
  if (state.clientId && state.entity !== 'clients') filters.set('clientId', state.clientId);
  if (state.areaId && ['sites', 'machines'].includes(state.entity)) filters.set('areaId', state.areaId);
  if (state.cursor) filters.set('cursor', state.cursor);
  try {
    state.page = await apiRequest('/api/v3/maintenance/directory?' + filters);
    renderResults();
  } catch (error) {
    document.querySelector('#service-banner').hidden = false;
    results.innerHTML = '';
    const box = document.createElement('div'); box.className = 'empty-state';
    box.innerHTML = '<div><div class="empty-mark">!</div><h3>تعذر تحميل دليل الصيانة</h3><p></p></div>';
    box.querySelector('p').textContent = error.message;
    results.append(box);
  }
}

function valueCell(row, fields) {
  const cell = document.createElement('td');
  const main = document.createElement('div'); main.className = 'record-primary'; main.textContent = fields[0] ?? '—';
  cell.append(main);
  if (fields[1]) { const second = document.createElement('div'); second.className = 'record-secondary'; second.textContent = fields[1]; cell.append(second); }
  return cell;
}

function renderResults() {
  const page = state.page;
  const results = document.querySelector('#results');
  results.replaceChildren();
  const head = document.createElement('div'); head.className = 'table-head';
  head.innerHTML = '<div><div class="table-title"></div><div class="table-caption"></div></div><div class="v3-toolbar"><span class="heading-kicker"><b>V3</b> بيانات محلية</span></div>';
  if (state.entity === 'clients') {
    const quickBtn = document.createElement('button'); quickBtn.type = 'button'; quickBtn.className = 'button button-primary'; quickBtn.id = 'clients-quick-add'; quickBtn.textContent = '＋ إضافة سريعة (اسم + موبايل)';
    quickBtn.addEventListener('click', openQuickClientDialog);
    const dupBtn = document.createElement('button'); dupBtn.type = 'button'; dupBtn.className = 'button button-quiet'; dupBtn.id = 'clients-dup-review'; dupBtn.textContent = 'مراجعة المكرر';
    dupBtn.addEventListener('click', async () => {
      try {
        const rep = await apiRequest('/api/v3/clients/duplicates-review');
        showToast(rep.totalGroups ? `تم رصد ${rep.totalGroups} مجموعة أرقام مكررة (مراجعة فقط دون دمج تلقائي).` : 'لا توجد أرقام مكررة في السجلات القديمة.');
      } catch (err) { showToast(err.message, true); }
    });
    head.querySelector('.v3-toolbar').prepend(quickBtn, dupBtn);
  }
  head.querySelector('.table-title').textContent = DIRECTORY[state.entity].label;
  head.querySelector('.table-caption').textContent = page.items.length ? `يعرض ${page.items.length} سجل في الصفحة` : 'لا توجد سجلات مطابقة للفلاتر.';
  results.append(head);
  if (!page.items.length) {
    const empty = document.createElement('div'); empty.className = 'empty-state';
    empty.innerHTML = '<div><div class="empty-mark">＋</div><h3>الدليل لسه فاضي</h3><p>أضف أول سجل من الزر أعلى الصفحة. كل السجلات الجديدة تروح لقاعدة V3 المحلية.</p></div>';
    results.append(empty);
  } else {
    const tableWrap = document.createElement('div'); tableWrap.className = 'table-scroll';
    const table = document.createElement('table');
    const thead = document.createElement('thead'); const header = document.createElement('tr');
    for (const label of columnsFor(state.entity)) { const th = document.createElement('th'); th.textContent = label; header.append(th); }
    thead.append(header); table.append(thead);
    const tbody = document.createElement('tbody');
    for (const row of page.items) tbody.append(renderRow(row));
    table.append(tbody); tableWrap.append(table); results.append(tableWrap);
  }
  const pagination = document.createElement('div'); pagination.className = 'pagination';
  const info = document.createElement('span'); info.textContent = 'الترتيب ثابت حسب معرّف السجل';
  const actions = document.createElement('div'); actions.className = 'pagination-actions';
  const prev = document.createElement('button'); prev.className = 'button button-quiet'; prev.textContent = 'السابق'; prev.disabled = state.cursorStack.length === 0;
  prev.addEventListener('click', async () => { state.cursor = state.cursorStack.pop() ?? null; await loadDirectory(); });
  const next = document.createElement('button'); next.className = 'button button-quiet'; next.textContent = 'التالي'; next.disabled = !page.hasMore || !page.nextCursor;
  next.addEventListener('click', async () => { state.cursorStack.push(state.cursor); state.cursor = page.nextCursor; await loadDirectory(); });
  actions.append(prev, next); pagination.append(info, actions); results.append(pagination);
}

function columnsFor(entity) {
  if (entity === 'clients') return ['الكود', 'اسم العميل', 'الحالة', 'النسخة', 'إجراء'];
  if (entity === 'areas') return ['العميل', 'المنطقة', 'الحالة', 'النسخة'];
  if (entity === 'sites') return ['العميل', 'الموقع', 'المنطقة', 'الإحداثيات'];
  return ['كود الماكينة', 'العميل', 'الموقع', 'الحالة', 'إجراء'];
}

function openQuickClientDialog() {
  document.querySelectorAll('.modal-backdrop').forEach((el) => el.remove());
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const card = document.createElement('div');
  card.className = 'modal-card';
  card.innerHTML = `
    <form id="quick-client-form" class="form-grid">
      <h3>إضافة عميل سريعة (الاسم والموبايل فقط)</h3>
      <label><span>اسم العميل</span><input name="name" class="input" type="text" required placeholder="شركة النيل"></label>
      <label><span>رقم الموبايل المصري</span><input name="phone" class="input" type="text" dir="ltr" required placeholder="01012345678 أو +2010..."></label>
      <label><span>اسم الفرع (اختياري)</span><input name="branchLabel" class="input" type="text" placeholder="الفرع الرئيسي"></label>
      <label><span>عنوان الفرع (اختياري)</span><input name="branchAddress" class="input" type="text" placeholder="العنوان النصي"></label>
      <p id="quick-client-err" class="inline-error"></p>
      <div class="v3-toolbar">
        <button type="submit" class="button button-primary">حفظ العميل</button>
        <button type="button" class="button button-quiet" id="quick-client-cancel">إلغاء</button>
      </div>
    </form>`;
  backdrop.append(card);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
  card.querySelector('#quick-client-cancel')?.addEventListener('click', () => backdrop.remove());
  card.querySelector('#quick-client-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errNode = card.querySelector('#quick-client-err');
    errNode.textContent = '';
    const fd = new FormData(e.currentTarget);
    const branches = [];
    const bl = String(fd.get('branchLabel') || '').trim();
    const ba = String(fd.get('branchAddress') || '').trim();
    if (bl && ba) branches.push({ label: bl, address: ba });
    try {
      const created = await apiRequest('/api/v3/clients/quick', {
        method: 'POST',
        body: JSON.stringify({ name: String(fd.get('name') || '').trim(), phone: String(fd.get('phone') || '').trim(), branches })
      });
      backdrop.remove();
      showToast(`تم حفظ العميل ${created.name} (${created.clientCode}).`);
      await loadReferenceLists();
      await loadDirectory();
    } catch (err) {
      errNode.textContent = err.message || 'تعذر حفظ العميل.';
    }
  });
  document.body.append(backdrop);
}

async function openClientUnifiedProfileDialog(clientId) {
  document.querySelectorAll('.modal-backdrop').forEach((el) => el.remove());
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const card = document.createElement('div');
  card.className = 'modal-card';
  card.innerHTML = '<div class="form-grid"><h3>الملف الموحد للعميل</h3><p class="muted">جاري التحميل…</p></div>';
  backdrop.append(card);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
  document.body.append(backdrop);

  const renderProfile = async () => {
    try {
      const p = await apiRequest(`/api/v3/clients/${encodeURIComponent(clientId)}/profile`);
      const c = p.client;
      const fin = p.finance;
      card.innerHTML = `
        <div class="form-grid">
          <h3>${escapeHtmlSafe(c.name)} (${escapeHtmlSafe(c.client_code)})</h3>
          ${fin?.balanceAlert?.hasBalance ? `<div class="cc-decision-card"><div class="cc-decision-head"><strong>تنبيه رصيد مستحق: ${fmtEgp(fin.balanceAlert.outstandingPiasters)}</strong><span class="badge is-warn">لا يعطّل الطلب</span></div></div>` : ''}
          <div><strong>الأرقام المسجلة (${p.phones.length}):</strong> ${p.phones.length ? p.phones.map((ph) => `<span class="badge">${escapeHtmlSafe(ph.raw_phone)}${ph.label ? ` · ${escapeHtmlSafe(ph.label)}` : ''}</span>`).join(' ') : escapeHtmlSafe(c.phone || '—')}</div>
          <button type="button" class="button button-quiet" id="cp-phone-history">سجل تغيير الأرقام والدمج</button>
          <div id="cp-history" hidden></div>
          <form id="cp-primary-phone" class="cc-toolbar">
            <input name="phone" class="input" dir="ltr" placeholder="الرقم الأساسي الجديد" required>
            <input name="reason" class="input" placeholder="سبب التغيير" minlength="3" required>
            <button type="submit" class="button button-quiet">تغيير الأساسي مع حفظ السابق</button>
          </form>
          <div><strong>الفروع والعناوين (${p.branches.length}):</strong> ${p.branches.length ? p.branches.map((br) => `<div>• <strong>${escapeHtmlSafe(br.label)}:</strong> ${escapeHtmlSafe(br.address)}</div>`).join('') : 'لا توجد فروع مضافة.'}</div>
          <div><strong>عروض الأسعار (${p.quotations.length}):</strong> ${p.quotations.length ? p.quotations.map((q) => escapeHtmlSafe(q.display_number)).join('، ') : 'لا توجد'}</div>
          <div><strong>دورات الصيانة (${p.maintenanceCycles.length}):</strong> ${p.maintenanceCycles.length ? p.maintenanceCycles.map((m) => escapeHtmlSafe(`${m.month} (${m.order_count})`)).join('، ') : 'لا توجد'}</div>
          ${fin ? `<div><strong>الفواتير (${fin.invoices.length}) / السندات (${fin.payments.length}):</strong> الرصيد المستحق ${fmtEgp(fin.outstandingPiasters)}</div>` : ''}
          <form id="cp-add-phone" class="cc-toolbar">
            <input name="phone" class="input" type="text" dir="ltr" placeholder="إضافة رقم إضافي" required>
            <input name="label" class="input" type="text" placeholder="تسمية">
            <button type="submit" class="button button-quiet">＋ رقم</button>
          </form>
          <form id="cp-add-branch" class="cc-toolbar">
            <input name="label" class="input" type="text" placeholder="اسم الفرع" required>
            <input name="address" class="input" type="text" placeholder="العنوان النصي" required>
            <button type="submit" class="button button-quiet">＋ فرع</button>
          </form>
          <form id="cp-merge" class="cc-toolbar">
            <select name="source" class="input" required><option value="">اختار العميل المكرر للدمج هنا</option></select>
            <input name="reason" class="input" placeholder="سبب الدمج" minlength="3" required>
            <label><input type="checkbox" name="confirm" required> أوافق على نقل مستندات العميل المكرر</label>
            <button type="submit" class="button button-quiet">اعتماد الدمج</button>
          </form>
          <p id="cp-err" class="inline-error"></p>
          <div class="v3-toolbar"><button type="button" class="button button-quiet" id="cp-close">إغلاق</button></div>
        </div>`;
      card.querySelector('#cp-close')?.addEventListener('click', () => backdrop.remove());
      card.querySelector('#cp-phone-history')?.addEventListener('click',async()=>{
        const box=card.querySelector('#cp-history');
        try {
          const h=await apiRequest(`/api/v3/clients/${encodeURIComponent(clientId)}/phone-history`);
          box.textContent=(h.mergeHistory||[]).map(e=>`${String(e.occurred_at).slice(0,10)} · ${JSON.stringify(e.before_data)} ← ${JSON.stringify(e.after_data)}`).join(' | ')||'لا توجد تغييرات مسجلة.';
          box.hidden=false;
        } catch(err){card.querySelector('#cp-err').textContent=err.message;}
      });
      card.querySelector('#cp-primary-phone')?.addEventListener('submit',async ev=>{
        ev.preventDefault();const fd=new FormData(ev.currentTarget);
        try {
          await apiRequest(`/api/v3/clients/${encodeURIComponent(clientId)}/primary-phone`,{method:'POST',
            body:JSON.stringify({phone:fd.get('phone'),reason:fd.get('reason'),expectedVersion:Number(c.version)})});
          await renderProfile();
        } catch(err){card.querySelector('#cp-err').textContent=err.message;}
      });
      const mergeForm=card.querySelector('#cp-merge');
      try {
        const candidates=(await apiRequest('/api/v3/sales/clients')).clients||[];
        const select=mergeForm?.querySelector('[name="source"]');
        for(const candidate of candidates.filter(x=>x.id!==clientId)) {
          const option=document.createElement('option');option.value=candidate.id;option.textContent=candidate.name+' · '+(candidate.client_code||'');
          select?.append(option);
        }
      } catch(err){card.querySelector('#cp-err').textContent=err.message;}
      mergeForm?.addEventListener('submit',async ev=>{
        ev.preventDefault();const fd=new FormData(ev.currentTarget);
        if(!fd.get('confirm'))return;
        try {
          await apiRequest(`/api/v3/clients/${encodeURIComponent(clientId)}/merge`,{method:'POST',
            body:JSON.stringify({sourceClientId:fd.get('source'),reason:fd.get('reason'),confirmed:true})});
          await renderProfile();await loadDirectory();
        } catch(err){
          const labels={area:'منطقة',branch:'فرع',maintenance_cycle:'دورة صيانة',machine:'ماكينة',report:'تقرير',revenue:'إيراد',phone:'رقم هاتف',unsupported:'سجل'};
          const conflicts=err.details?.mergeConflicts ?? [];
          card.querySelector('#cp-err').textContent=err.message+(conflicts.length?' '+conflicts.map(c=>
            (labels[c.kind]||c.kind)+' · '+c.label+' ('+[c.sourceId,c.targetId].filter(Boolean).join(' / ')+')').join(' | '):'');
        }
      });
      card.querySelector('#cp-add-phone')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.currentTarget);
        try {
          await apiRequest(`/api/v3/clients/${encodeURIComponent(clientId)}/phones`, {
            method: 'POST', body: JSON.stringify({ phone: fd.get('phone'), label: fd.get('label') })
          });
          await renderProfile();
        } catch (err) { card.querySelector('#cp-err').textContent = err.message; }
      });
      card.querySelector('#cp-add-branch')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.currentTarget);
        try {
          await apiRequest(`/api/v3/clients/${encodeURIComponent(clientId)}/branches`, {
            method: 'POST', body: JSON.stringify({ label: fd.get('label'), address: fd.get('address') })
          });
          await renderProfile();
        } catch (err) { card.querySelector('#cp-err').textContent = err.message; }
      });
    } catch (err) {
      card.innerHTML = `<div class="form-grid"><h3>الملف الموحد</h3><p class="inline-error">${escapeHtmlSafe(err.message)}</p><button type="button" class="button button-quiet" id="cp-close">إغلاق</button></div>`;
      card.querySelector('#cp-close')?.addEventListener('click', () => backdrop.remove());
    }
  };
  await renderProfile();
}

function statusPill(status) {
  const cell = document.createElement('td'); const pill = document.createElement('span'); pill.className = 'status-pill';
  pill.textContent = status === 'active' ? 'نشط' : status === 'inactive' ? 'غير نشط' : status;
  cell.append(pill); return cell;
}

function renderRow(row) {
  const tr = document.createElement('tr');
  if (state.entity === 'clients') {
    tr.append(valueCell(row, [row.clientCode, 'معرّف V3: ' + row.id]), valueCell(row, [row.name, row.nameAr || row.nameEn]), statusPill(row.status), valueCell(row, ['نسخة ' + row.version]));
    const actions = document.createElement('td');
    const group = document.createElement('div'); group.className = 'row-actions';
    const profileBtn = document.createElement('button'); profileBtn.className = 'row-action'; profileBtn.textContent = 'الملف الموحد';
    profileBtn.addEventListener('click', () => void openClientUnifiedProfileDialog(row.id));
    group.append(profileBtn); actions.append(group); tr.append(actions);
  } else if (state.entity === 'areas') {
    tr.append(valueCell(row, [row.clientCode, row.clientName]), valueCell(row, [row.name, 'معرّف V3: ' + row.id]), statusPill(row.status), valueCell(row, ['نسخة ' + row.version]));
  } else if (state.entity === 'sites') {
    tr.append(valueCell(row, [row.clientCode, row.clientName]), valueCell(row, [row.name, row.address]), valueCell(row, [row.areaName]), valueCell(row, [row.latitude === null || row.latitude === undefined ? '—' : `${row.latitude}, ${row.longitude}`]));
  } else {
    tr.append(valueCell(row, [row.code, row.nameAr || row.nameEn || '']), valueCell(row, [row.clientCode, row.clientName]), valueCell(row, [row.siteName || 'بدون موقع', row.areaName]), statusPill(row.status));
    const actions = document.createElement('td'); const group = document.createElement('div'); group.className = 'row-actions';
    const code = document.createElement('button'); code.className = 'row-action'; code.textContent = 'تغيير الكود'; code.addEventListener('click', () => openMachineChange(row, 'code'));
    const site = document.createElement('button'); site.className = 'row-action'; site.textContent = 'تغيير الموقع'; site.addEventListener('click', () => openMachineChange(row, 'site'));
    const history = document.createElement('button'); history.className = 'row-action'; history.textContent = 'سجل الهوية'; history.addEventListener('click', () => openMachineHistory(row));
    group.append(code, site, history); actions.append(group); tr.append(actions);
  }
  return tr;
}

async function initialize() {
  try {
    await apiRequest('/api/v3/health');
    try {
      const setup = await apiRequest('/api/v3/setup/status');
      if (setup.setupRequired === true) {
        localStorage.removeItem(SESSION_TOKEN_KEY);
        localStorage.removeItem(ACTIVE_SECTION_KEY);
        state.token = null;
        renderFirstAdmin();
        return;
      }
    } catch { /* A server without local runtime DB still serves the login shell. */ }

    const savedToken = localStorage.getItem(SESSION_TOKEN_KEY);
    if (savedToken) {
      state.token = savedToken;
      let deniedMessage = '';
      try {
        const { profile } = await apiRequest('/api/v3/auth/me');
        const outcome = await completeWebSignIn(profile, { initial: true });
        if (outcome.ok) return;
        deniedMessage = outcome.message;
      } catch (error) {
        deniedMessage = error?.status === 401 ? SESSION_EXPIRED_MESSAGE : '';
      }
      localStorage.removeItem(SESSION_TOKEN_KEY);
      localStorage.removeItem(ACTIVE_SECTION_KEY);
      state.token = null;
      state.profile = null;
      renderLogin(deniedMessage);
      return;
    }
    renderLogin();
  } catch (error) {
    renderLogin(error.message);
  }
}

document.addEventListener('keydown', handleGlobalKeys);
window.addEventListener('popstate', () => { void handleHistoryNavigation(); });
window.addEventListener('hashchange', () => { void handleHistoryNavigation(); });
window.addEventListener('resize', () => { if (window.innerWidth > 960) closeSidebar(false); });

initialize();








function fmtEgp(piasters) {
  const num = Number(piasters || 0) / 100;
  return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ج.م';
}

function escapeHtmlSafe(v) {
  return String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

// Keep an uncertain receipt identity across retries and dialog reopening.
const pendingPaymentReceipts = new Map();
async function openSalesPaymentAllocationDialog(clientId, clientName) {
  const paymentUserId = state.profile?.userId;
  const paymentRetryKey = `madar-payment-retry:${paymentUserId || 'session'}:${clientId}`;
  let recovery = pendingPaymentReceipts.get(paymentRetryKey);
  if (!recovery && paymentUserId) {
    try { recovery = JSON.parse(sessionStorage.getItem(paymentRetryKey) || 'null'); } catch { /* memory fallback */ }
  }
  let recoveredPayload;
  try { recoveredPayload = recovery ? JSON.parse(recovery.fingerprint) : null; } catch { /* invalid local state */ }
  const all = await apiRequest('/api/v3/sales/invoices?limit=100');
  const invoices = (all.invoices ?? [])
    .filter((row) => row.client_id === clientId && ['issued', 'partially_paid'].includes(row.status)
      && Number(row.remaining_piasters) > 0)
    .sort((a, b) => String(a.due_date || '9999-12-31').localeCompare(String(b.due_date || '9999-12-31'))
      || String(a.issued_at || '').localeCompare(String(b.issued_at || ''))
      || String(a.document_number).localeCompare(String(b.document_number)));
  if (recoveredPayload?.clientId === clientId) {
    // A committed receipt may already have removed its paid invoice from the open list.
    for (const allocation of recoveredPayload.allocations ?? []) {
      if (!invoices.some(row=>row.id===allocation.invoiceId)) {
        const prior=(all.invoices ?? []).find(row=>row.id===allocation.invoiceId && row.client_id===clientId);
        invoices.push(prior ?? {id:allocation.invoiceId,document_number:'فاتورة قيد تأكيد التحصيل',status:'pending',remaining_piasters:0});
      }
    }
  }
  if (!invoices.length) { alert('لا توجد فواتير مستحقة لهذا العميل.'); return; }
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const dialog = document.createElement('div');
  dialog.className = 'modal-card';
  const form = document.createElement('form');
  form.id = 'sales-payment-allocation-form';
  form.className = 'form-grid';
  form.innerHTML =
    '<h3>تحصيل وتوزيع على الفواتير — ' + escapeHtmlSafe(clientName) + '</h3>' +
    '<p class="muted">اختر الفواتير وحدد مبلغ التخصيص لكل فاتورة. يجب أن يساوي مجموع التخصيص إجمالي التحصيل.</p>' +
    '<label><span>تاريخ التحصيل</span><input name="receivedDate" class="input" type="date" required value="' +
      escapeHtmlSafe(recoveredPayload?.receivedDate || new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' })) + '"></label>' +
    '<div class="table-wrap"><table class="data-table"><thead><tr><th>الفاتورة (أقدم أولًا)</th><th>الاستحقاق</th><th>المتبقي</th><th>تخصيص التحصيل (ج.م)</th></tr></thead><tbody>' +
      invoices.map((row, index) =>
        '<tr><td>' + escapeHtmlSafe(row.document_number) + '<br><span class="muted">' + escapeHtmlSafe(row.status) + '</span></td>' +
        '<td>' + escapeHtmlSafe(String(row.due_date || '—').slice(0, 10)) + '</td>' +
        '<td>' + fmtEgp(row.remaining_piasters) + '</td><td><input class="input" type="number" min="0" step="0.01" ' +
          'name="allocation-' + index + '" data-invoice-id="' + escapeHtmlSafe(row.id) + '" data-remaining="' + escapeHtmlSafe(row.remaining_piasters) + '" value="' +
          escapeHtmlSafe(String((recoveredPayload?.allocations ?? []).find(a=>a.invoiceId===row.id)?.amountPiasters / 100 || 0)) + '"></td></tr>'
      ).join('') +
    '</tbody></table></div>' +
    '<label><span>إجمالي التحصيل النقدي (ج.م)</span><input name="amountEgp" class="input" type="number" min="0.01" step="0.01" required value="' +
      escapeHtmlSafe(String((recoveredPayload?.amountPiasters ?? 0) / 100 || '')) + '"></label>' +
    '<p class="inline-error" data-role="err" hidden></p>' +
    '<div class="v3-toolbar"><button id="sales-payment-allocation-submit" type="submit" class="button button-primary">تسجيل سند التحصيل والتوزيع</button>' +
      '<button type="button" class="button button-quiet" data-role="cancel">إلغاء</button></div>';
  dialog.append(form);
  backdrop.append(dialog);
  document.body.append(backdrop);
  const closeModal = () => { backdrop.remove(); document.removeEventListener('keydown', onEsc); };
  const onEsc = (ev) => { if (ev.key === 'Escape') closeModal(); };
  document.addEventListener('keydown', onEsc);
  backdrop.addEventListener('click', (ev) => { if (ev.target === backdrop) closeModal(); });
  form.querySelector('[data-role="cancel"]').addEventListener('click', closeModal);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const err = form.querySelector('[data-role="err"]');
    err.hidden = true;
    try {
      const amountPiasters = Math.round(Number(form.elements.amountEgp.value) * 100);
      if (!Number.isSafeInteger(amountPiasters) || amountPiasters <= 0) throw new Error('أدخل مبلغ تحصيل صحيحًا أكبر من صفر.');
      const allocations = [];
      let allocated = 0;
      form.querySelectorAll('[data-invoice-id]').forEach((input) => {
        const piasters = Math.round(Number(input.value || 0) * 100);
        if (!Number.isSafeInteger(piasters) || piasters < 0) throw new Error('تخصيص إحدى الفواتير غير صحيح.');
        if (piasters > 0) {
          allocations.push({ invoiceId: input.getAttribute('data-invoice-id'), amountPiasters: piasters });
          allocated += piasters;
        }
      });
      if (allocations.length === 0 || allocated !== amountPiasters) throw new Error('إجمالي التخصيص يجب أن يساوي مبلغ التحصيل بالكامل.');
      const payload = { clientId, receivedDate: form.elements.receivedDate.value, amountPiasters, allocations };
      const userId = paymentUserId;
      const key = paymentRetryKey;
      let pending = pendingPaymentReceipts.get(key);
      if (!pending && userId) {
        try { pending = JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { /* memory fallback */ }
      }
      const fingerprint = JSON.stringify(payload);
      if (pending && pending.fingerprint !== fingerprint) {
        throw new Error('فيه تحصيل سابق لم يتأكد استلامه. أعد إرسال نفس البيانات أولًا.');
      }
      if (!pending) pending = { fingerprint, entityId: crypto.randomUUID(), operationId: crypto.randomUUID(), occurredAt: new Date().toISOString() };
      pendingPaymentReceipts.set(key, pending);
      if (userId) { try { sessionStorage.setItem(key, JSON.stringify(pending)); } catch { /* memory fallback */ } }
      const clearPending = () => {
        pendingPaymentReceipts.delete(key);
        if (userId) { try { sessionStorage.removeItem(key); } catch { /* memory fallback */ } }
      };
      let response;
      try {
        response = await submitV3SyncOperation('sales.payment.collect', 'payment', pending.entityId, payload, null, pending);
      } catch (error) {
        if (error.definitiveRejection) clearPending();
        throw error;
      }
      if (response?.status !== 'applied') throw new Error('تعذر تسجيل التحصيل: ' + (response?.errorCode || 'خطأ غير معروف'));
      clearPending();
      showToast('تم تسجيل سند التحصيل وتوزيعه على ' + allocations.length + ' فاتورة.');
      backdrop.remove();
      await renderInvoicesConsole();
    } catch (error) {
      err.textContent = error.message || 'تعذر تسجيل التحصيل.';
      err.hidden = false;
    }
  });
}

const CC_WORKSHOP_OPEN_KEY = 'madar-v3-cc-workshop-open';

function readCcWorkshopOpen(fallback = false) {
  try {
    const v = sessionStorage.getItem(CC_WORKSHOP_OPEN_KEY);
    if (v === '1') return true;
    if (v === '0') return false;
  } catch { /* ignore */ }
  return fallback;
}

function writeCcWorkshopOpen(open) {
  try { sessionStorage.setItem(CC_WORKSHOP_OPEN_KEY, open ? '1' : '0'); } catch { /* ignore */ }
}

function ccFmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function setTopbarDecisionCount(count) {
  const button = document.querySelector('#topbar-decisions');
  const badge = button?.querySelector('#topbar-decisions-count');
  if (!button || !badge) return;
  const n = Math.max(0, Number(count || 0));
  badge.hidden = n <= 0;
  badge.textContent = n > 0 ? n.toLocaleString('en-US') : '';
  button.setAttribute('aria-label', n > 0 ? `القرارات المعلقة (${n})` : 'القرارات المعلقة');
}

function navigateFromOverview(section, options = {}) {
  if (options.adminTab) state.adminTab = options.adminTab;
  state.overviewReturnHint = true;
  void openResolvedSection(section, options);
}

function openLayoutCustomizerDialog({ activeLayout, layouts, defaultLayout, deviceScope, onSaved }) {
  const working = structuredClone(activeLayout?.layout ?? defaultLayout);
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const card = document.createElement('div');
  card.className = 'modal-card';
  const renderEditor = () => {
    const widgets = [...(working.widgets ?? [])].sort((a, b) => a.order - b.order);
    card.innerHTML = `
      <div class="form-grid">
        <h3>تخصيص وحفظ واجهة القيادة</h3>
        <label><span>اسم الواجهة</span><input id="cc-layout-name" class="input" type="text" maxlength="80" value="${escapeHtmlSafe(activeLayout?.name || 'واجهتي المخصصة')}"></label>
        <div class="cc-widget-editor">
          ${widgets.map((w, idx) => `
            <div class="cc-widget-editor-row" data-widget-id="${escapeHtmlSafe(w.id)}">
              <label class="cc-toolbar"><input type="checkbox" data-w-visible="${escapeHtmlSafe(w.id)}" ${w.hidden ? '' : 'checked'}> <span>${escapeHtmlSafe(w.label)}</span></label>
              <div class="cc-toolbar">
                <select class="input" data-w-size="${escapeHtmlSafe(w.id)}" aria-label="حجم ${escapeHtmlSafe(w.label)}">
                  <option value="sm" ${w.size === 'sm' ? 'selected' : ''}>صغير</option>
                  <option value="md" ${w.size === 'md' ? 'selected' : ''}>متوسط</option>
                  <option value="lg" ${w.size === 'lg' ? 'selected' : ''}>عريض</option>
                </select>
                <button type="button" class="button button-quiet" data-w-up="${idx}" ${idx === 0 ? 'disabled' : ''} aria-label="أعلى">↑</button>
                <button type="button" class="button button-quiet" data-w-down="${idx}" ${idx === widgets.length - 1 ? 'disabled' : ''} aria-label="أسفل">↓</button>
              </div>
            </div>`).join('')}
        </div>
        <div class="v3-toolbar">
          <button type="button" class="button button-primary" id="cc-layout-save-new">حفظ كواجهة جديدة</button>
          ${activeLayout ? `<button type="button" class="button button-quiet" id="cc-layout-update">تحديث الحالية</button>` : ''}
          ${activeLayout ? `<button type="button" class="button button-quiet" id="cc-layout-dup">نسخ</button>` : ''}
          ${activeLayout ? `<button type="button" class="button button-quiet" id="cc-layout-del">حذف</button>` : ''}
          <button type="button" class="button button-quiet" id="cc-layout-reset">استعادة الافتراضي</button>
          <button type="button" class="button button-quiet" id="cc-layout-close">إغلاق</button>
        </div>
        ${layouts.length ? `<div class="cc-layout-list">${layouts.map((l) => `
          <div class="cc-layout-row">
            <span><strong>${escapeHtmlSafe(l.name)}</strong> ${l.isActive ? '<span class="badge is-success">نشطة</span>' : ''}</span>
            <button type="button" class="button button-quiet" data-layout-activate="${escapeHtmlSafe(l.id)}">تفعيل</button>
          </div>`).join('')}</div>` : ''}
      </div>`;
    const syncWorking = () => {
      card.querySelectorAll('[data-w-visible]').forEach((cb) => {
        const w = working.widgets.find((item) => item.id === cb.getAttribute('data-w-visible'));
        if (w) w.hidden = !cb.checked;
      });
      card.querySelectorAll('[data-w-size]').forEach((sel) => {
        const w = working.widgets.find((item) => item.id === sel.getAttribute('data-w-size'));
        if (w) w.size = sel.value;
      });
    };
    card.querySelectorAll('[data-w-up]').forEach((btn) => btn.addEventListener('click', () => {
      syncWorking();
      const idx = Number(btn.getAttribute('data-w-up'));
      const sorted = [...working.widgets].sort((a, b) => a.order - b.order);
      if (idx <= 0) return;
      [sorted[idx - 1], sorted[idx]] = [sorted[idx], sorted[idx - 1]];
      sorted.forEach((w, i) => { w.order = i; });
      working.widgets = sorted;
      renderEditor();
    }));
    card.querySelectorAll('[data-w-down]').forEach((btn) => btn.addEventListener('click', () => {
      syncWorking();
      const idx = Number(btn.getAttribute('data-w-down'));
      const sorted = [...working.widgets].sort((a, b) => a.order - b.order);
      if (idx >= sorted.length - 1) return;
      [sorted[idx], sorted[idx + 1]] = [sorted[idx + 1], sorted[idx]];
      sorted.forEach((w, i) => { w.order = i; });
      working.widgets = sorted;
      renderEditor();
    }));
    card.querySelector('#cc-layout-close')?.addEventListener('click', () => backdrop.remove());
    card.querySelector('#cc-layout-save-new')?.addEventListener('click', async () => {
      syncWorking();
      const name = card.querySelector('#cc-layout-name')?.value?.trim() || 'واجهتي المخصصة';
      await apiRequest('/api/v3/dashboard/layouts', {
        method: 'POST',
        body: JSON.stringify({ name, deviceScope, layout: working, isActive: true })
      });
      backdrop.remove();
      showToast('تم حفظ الواجهة وتفعيلها على هذا الجهاز.');
      await onSaved();
    });
    card.querySelector('#cc-layout-update')?.addEventListener('click', async () => {
      syncWorking();
      const name = card.querySelector('#cc-layout-name')?.value?.trim() || activeLayout.name;
      await apiRequest(`/api/v3/dashboard/layouts/${encodeURIComponent(activeLayout.id)}`, {
        method: 'PUT',
        body: JSON.stringify({ name, deviceScope, layout: working, expectedVersion: activeLayout.version, isActive: true })
      });
      backdrop.remove();
      showToast('تم تحديث الواجهة المحفوظة.');
      await onSaved();
    });
    card.querySelector('#cc-layout-dup')?.addEventListener('click', async () => {
      await apiRequest(`/api/v3/dashboard/layouts/${encodeURIComponent(activeLayout.id)}/duplicate`, {
        method: 'POST',
        body: JSON.stringify({ deviceScope })
      });
      backdrop.remove();
      showToast('تم إنشاء نسخة من الواجهة.');
      await onSaved();
    });
    card.querySelector('#cc-layout-del')?.addEventListener('click', async () => {
      await apiRequest(`/api/v3/dashboard/layouts/${encodeURIComponent(activeLayout.id)}?deviceScope=${encodeURIComponent(deviceScope)}`, { method: 'DELETE' });
      backdrop.remove();
      showToast('تم حذف الواجهة.');
      await onSaved();
    });
    card.querySelector('#cc-layout-reset')?.addEventListener('click', async () => {
      await apiRequest('/api/v3/dashboard/layouts/reset', {
        method: 'POST',
        body: JSON.stringify({ deviceScope })
      });
      backdrop.remove();
      showToast('تمت استعادة الواجهة الافتراضية.');
      await onSaved();
    });
    card.querySelectorAll('[data-layout-activate]').forEach((btn) => btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-layout-activate');
      await apiRequest(`/api/v3/dashboard/layouts/${encodeURIComponent(id)}/activate`, {
        method: 'POST',
        body: JSON.stringify({ deviceScope })
      });
      backdrop.remove();
      showToast('تم تفعيل الواجهة المختارة.');
      await onSaved();
    }));
  };
  renderEditor();
  backdrop.append(card);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
  document.body.append(backdrop);
}

async function renderOverviewConsole() {
  const content = document.querySelector('.content');
  if (!content) return;
  updateBreadcrumb('مركز القيادة والقرارات');
  state.overviewReturnHint = false;
  const createButton = document.querySelector('#create-button');
  if (createButton) createButton.hidden = true;
  content.innerHTML = '<section class="panel"><div class="panel-head"><div><p class="eyebrow">MADAR V3</p><h2>مركز القيادة والقرارات</h2></div></div><p class="muted">جاري تحميل المؤشرات والقرارات…</p></section>';
  try {
    const deviceScope = getInstallationId();
    const requestingUser = state.profile?.userId;
    const data = await apiRequest(`/api/v3/dashboard/command-center?deviceScope=${encodeURIComponent(deviceScope)}`);
    if (!requestingUser || state.profile?.userId !== requestingUser) { commandSourceStatus.clear(); return; }
    const sources = commandSourceStatus.update(state.profile.userId, data.sources);
    const finSrc = sources.finance ?? { status: 'unavailable' };
    const wkSrc = sources.workshop ?? { status: 'unavailable' };
    const mntSrc = sources.maintenance ?? { status: 'unavailable' };
    const decSrc = sources.decisions ?? { status: 'unavailable' };
    const fin = finSrc.data;
    const wk = wkSrc.data;
    const mnt = mntSrc.data;
    const attention = Array.isArray(data.attention) ? data.attention : [];
    const layouts = Array.isArray(data.layouts) ? data.layouts : [];
    const activeLayout = layouts.find((l) => l.isActive) ?? null;
    const layoutDef = activeLayout?.layout ?? data.defaultLayout ?? { widgets: [], filters: { workshopExpanded: false } };
    const widgets = [...(layoutDef.widgets ?? [])].sort((a, b) => a.order - b.order);
    const workshopExpanded = readCcWorkshopOpen(Boolean(layoutDef.filters?.workshopExpanded));

    setTopbarDecisionCount(decSrc.status === 'ok' ? data.decisionBadgeCount : null);

    const unavailableBlock = (label, src) => `<div class="cc-unavailable">بيانات غير متاحة (${escapeHtmlSafe(label)}) · آخر قراءة ناجحة بتوقيت القاهرة: <span class="font-num">${escapeHtmlSafe(formatCommandSourceTime(src?.lastSuccessAt))}</span></div>`;

    const widgetHtml = (w) => {
      if (w.hidden) return '';
      const sizeClass = w.size === 'sm' ? ' cc-size-sm' : w.size === 'md' ? ' cc-size-md' : '';
      if (w.id === 'summary') {
        return `<section class="panel cc-widget${sizeClass}" data-cc-widget="summary">
          <div class="panel-head">
            <div><p class="eyebrow">ملخص الشركة</p><h2>الموقف المالي والتشغيلي</h2></div>
            <span class="cc-meta-time">آخر قراءة ناجحة بتوقيت القاهرة: ${escapeHtmlSafe(formatCommandSourceTime(finSrc.lastSuccessAt))}</span>
          </div>
          ${finSrc.status === 'ok' && fin ? `
            <div class="cc-kpi-row">
              <button type="button" class="cc-kpi-link" data-cc-go="invoices">
                <span class="cc-kpi-label">إجمالي المبيعات (الفواتير النشطة)</span>
                <strong class="cc-kpi-value">${fmtEgp(fin.invoiceTotalPiasters)}</strong>
                <span class="cc-kpi-sub">${escapeHtmlSafe(fin.invoiceCount)} فاتورة · ملغاة: ${escapeHtmlSafe(fin.cancelledCount)}</span>
              </button>
              <button type="button" class="cc-kpi-link" data-cc-go="invoices" data-cc-filter="paid">
                <span class="cc-kpi-label">التحصيل الفعلي</span>
                <strong class="cc-kpi-value">${fmtEgp(fin.invoicePaidPiasters)}</strong>
                <span class="cc-kpi-sub">سندات مقيدة وموزّعة</span>
              </button>
              <button type="button" class="cc-kpi-link" data-cc-go="invoices" data-cc-filter="issued">
                <span class="cc-kpi-label">المديونيات المتبقية</span>
                <strong class="cc-kpi-value">${fmtEgp(fin.receivablesPiasters)}</strong>
                <span class="cc-kpi-sub">متأخر: ${escapeHtmlSafe(fin.overdueCount)} (${fmtEgp(fin.overduePiasters)})${Array.isArray(fin.debtAlertThresholds) && fin.debtAlertThresholds.length ? ` · عتبات: ${escapeHtmlSafe(fin.debtAlertThresholds.join('/'))}ي` : ''}</span>
              </button>
              <button type="button" class="cc-kpi-link" data-cc-go="treasury">
                <span class="cc-kpi-label">صافي الخزنة</span>
                <strong class="cc-kpi-value">${fmtEgp(fin.treasuryNetPiasters)}</strong>
                <span class="cc-kpi-sub">وارد ${fmtEgp(fin.treasuryInPiasters)} · منصرف ${fmtEgp(fin.treasuryOutPiasters)}</span>
              </button>
              ${fin.workshopTargetKpi ? `
              <button type="button" class="cc-kpi-link" data-cc-go="v5-workflows">
                <span class="cc-kpi-label">صافي مبيعات الورشة (${escapeHtmlSafe(fin.selectedMonth || '')})</span>
                <strong class="cc-kpi-value">${fmtEgp(fin.workshopTargetKpi.netWorkshopSalesPiasters)}</strong>
                <span class="cc-kpi-sub">استبعاد شحن/ضريبة (${fmtEgp(fin.workshopTargetKpi.taxExcludedPiasters)}) · التحقق ${escapeHtmlSafe(fin.workshopTargetKpi.achievementPercent ?? 0)}%</span>
              </button>` : ''}
            </div>` : unavailableBlock('المالية', finSrc)}
        </section>`;
      }
      if (w.id === 'attention') {
        return `<section class="panel cc-widget${sizeClass}" data-cc-widget="attention">
          <div class="panel-head">
            <div><p class="eyebrow">القرارات والتنبيهات</p><h2>يحتاج تدخلي (${decSrc.status === 'ok' ? attention.length : 'غير متاح'})</h2></div>
            <button type="button" class="button button-quiet" data-cc-go="admin" data-cc-admin-tab="approvals">كل الاعتمادات</button>
          </div>
          ${decSrc.status !== 'ok' ? unavailableBlock('القرارات', decSrc) : attention.length ? `
            <div class="cc-decision-list">
              ${attention.map((item) => `
                <article class="cc-decision-card ${item.severity === 'critical' ? 'is-critical' : item.severity === 'info' ? 'is-info' : ''}">
                  <div class="cc-decision-head">
                    <h3 class="cc-decision-title">${escapeHtmlSafe(item.title)}</h3>
                    <span class="badge ${item.severity === 'critical' ? 'is-danger' : item.severity === 'info' ? '' : 'is-warn'}">${escapeHtmlSafe(item.source)}</span>
                  </div>
                  <div class="cc-decision-meta">
                    <div><strong>السبب:</strong> ${escapeHtmlSafe(item.reason)}</div>
                    <div><strong>الحد:</strong> ${escapeHtmlSafe(item.limit)}</div>
                    <div><strong>القيمة:</strong> ${escapeHtmlSafe(item.valueType === 'money' ? fmtEgp(item.value) : item.value)}</div>
                    <div><strong>الأثر:</strong> ${escapeHtmlSafe(item.impact)}</div>
                  </div>
                  <div class="cc-toolbar">
                    ${item.kind === 'approval' ? `
                      <button type="button" class="button button-primary" data-cc-approve="${escapeHtmlSafe(item.id)}">اعتماد</button>
                      <button type="button" class="button button-quiet" data-cc-reject="${escapeHtmlSafe(item.id)}">رفض</button>
                    ` : `<button type="button" class="button button-quiet" data-cc-go="${escapeHtmlSafe(item.targetSection || 'admin')}" ${item.targetTab ? `data-cc-admin-tab="${escapeHtmlSafe(item.targetTab)}"` : ''}>مراجعة التفاصيل</button>`}
                  </div>
                </article>`).join('')}
            </div>` : '<p class="empty-state">مفيش قرارات أو تنبيهات معلقة حاليًا.</p>'}
        </section>`;
      }
      if (w.id === 'normal') {
        const chips = [];
        if (decSrc.status === 'ok' && decSrc.data.pendingApprovals === 0) chips.push('لا توجد اعتمادات معلقة');
        if (decSrc.status === 'ok' && decSrc.data.pendingConflicts === 0) chips.push('لا توجد تعارضات مزامنة');
        if (finSrc.status === 'ok' && fin.overdueCount === 0) chips.push('لا توجد فواتير متأخرة');
        if (wkSrc.status === 'ok' && wk.qualityReview === 0) chips.push('لا توجد أوامر عالقة في الجودة');
        if (mntSrc.status === 'ok') chips.push(`${mnt.activeCycles} دورة صيانة نشطة`);
        return `<section class="panel cc-widget${sizeClass}" data-cc-widget="normal">
          <div class="panel-head"><div><p class="eyebrow">المؤشرات السليمة</p><h2>ماشي طبيعي</h2></div></div>
          ${chips.length ? `<div class="cc-normal-grid">${chips.map((c) => `<span class="cc-normal-chip">✓ ${escapeHtmlSafe(c)}</span>`).join('')}</div>` : '<p class="muted">لا توجد مؤشرات سليمة مؤكدة بعد.</p>'}
        </section>`;
      }
      if (w.id === 'workshop') {
        return `<section class="panel cc-widget${sizeClass}" data-cc-widget="workshop">
          <div class="panel-head">
            <div><p class="eyebrow">التشغيل الداخلي</p><h2>داشبورد الورشة</h2></div>
            <div class="cc-toolbar">
              <button type="button" class="button button-quiet" id="cc-workshop-toggle" aria-expanded="${workshopExpanded ? 'true' : 'false'}" aria-controls="cc-workshop-body">${workshopExpanded ? 'طي تفاصيل الورشة' : 'فتح تفاصيل الورشة'}</button>
              <button type="button" class="button button-quiet" data-cc-go="workshop">أوامر الشغل</button>
            </div>
          </div>
          <div id="cc-workshop-body" class="cc-workshop-body" ${workshopExpanded ? '' : 'hidden'}>
            ${wkSrc.status === 'ok' && wk ? `
              <div class="cc-kpi-row">
                <button type="button" class="cc-kpi-link" data-cc-go="workshop"><span class="cc-kpi-label">انتظار</span><strong class="cc-kpi-value">${escapeHtmlSafe(wk.queued)}</strong></button>
                <button type="button" class="cc-kpi-link" data-cc-go="workshop"><span class="cc-kpi-label">قيد التنفيذ</span><strong class="cc-kpi-value">${escapeHtmlSafe(wk.inProgress)}</strong></button>
                <button type="button" class="cc-kpi-link" data-cc-go="workshop"><span class="cc-kpi-label">جاهز للتسليم</span><strong class="cc-kpi-value">${escapeHtmlSafe(wk.ready)}</strong></button>
                <button type="button" class="cc-kpi-link" data-cc-go="workshop"><span class="cc-kpi-label">تم التسليم</span><strong class="cc-kpi-value">${escapeHtmlSafe(wk.delivered)}</strong></button>
              </div>` : unavailableBlock('الورشة', wkSrc)}
          </div>
        </section>`;
      }
      if (w.id === 'maintenance') {
        return `<section class="panel cc-widget${sizeClass}" data-cc-widget="maintenance">
          <div class="panel-head">
            <div><p class="eyebrow">قسم الصيانة الميدانية</p><h2>ملخص الصيانة والمندوبين</h2></div>
            <button type="button" class="button button-quiet" data-cc-go="cycles">دورات الصيانة</button>
          </div>
          ${mntSrc.status === 'ok' && mnt ? `
            <div class="cc-kpi-row cc-cols-3">
              <button type="button" class="cc-kpi-link" data-cc-go="clients"><span class="cc-kpi-label">العملاء</span><strong class="cc-kpi-value">${escapeHtmlSafe(mnt.clients)}</strong></button>
              <button type="button" class="cc-kpi-link" data-cc-go="areas"><span class="cc-kpi-label">المناطق</span><strong class="cc-kpi-value">${escapeHtmlSafe(mnt.areas)}</strong></button>
              <button type="button" class="cc-kpi-link" data-cc-go="machines"><span class="cc-kpi-label">الماكينات</span><strong class="cc-kpi-value">${escapeHtmlSafe(mnt.machines)}</strong></button>
              <button type="button" class="cc-kpi-link" data-cc-go="cycles"><span class="cc-kpi-label">الكروت المفتوحة</span><strong class="cc-kpi-value">${escapeHtmlSafe(mnt.openCards)}</strong></button>
              <button type="button" class="cc-kpi-link" data-cc-go="reports"><span class="cc-kpi-label">الزيارات المكتملة</span><strong class="cc-kpi-value">${escapeHtmlSafe(mnt.completedVisits)}</strong></button>
              <button type="button" class="cc-kpi-link" data-cc-go="supervisor"><span class="cc-kpi-label">مندوبون نشطون اليوم</span><strong class="cc-kpi-value">${escapeHtmlSafe(mnt.activeRepsToday)}</strong></button>
              <button type="button" class="cc-kpi-link" data-cc-go="cycles"><span class="cc-kpi-label">تنفيذ الدورات النشطة</span><strong class="cc-kpi-value">${escapeHtmlSafe(mnt.executionCompleted)} / ${escapeHtmlSafe(mnt.executionTotal)} · ${escapeHtmlSafe(mnt.executionPercent)}%</strong></button>
            </div>` : unavailableBlock('الصيانة', mntSrc)}
        </section>`;
      }
      if (w.id === 'targets') {
        return `<div id="cc-targets-slot" class="cc-widget${sizeClass}" data-cc-widget="targets"></div>`;
      }
      return '';
    };

    content.innerHTML = `
      <div class="cc-stack">
        <section class="page-heading">
          <div>
            <p class="eyebrow">مركز القيادة والقرارات</p>
            <h1 id="page-title">نظرة المالك التنفيذية</h1>
            <p id="page-subtitle">الواجهة النشطة: <strong>${escapeHtmlSafe(activeLayout?.name || 'الافتراضية')}</strong> · آخر تحديث: <span class="font-num">${escapeHtmlSafe(ccFmtTime(data.generatedAt))}</span></p>
          </div>
          <div class="cc-toolbar">
            <select id="cc-layout-select" class="input" aria-label="اختيار واجهة محفوظة">
              <option value="">الافتراضية</option>
              ${layouts.map((l) => `<option value="${escapeHtmlSafe(l.id)}" ${l.isActive ? 'selected' : ''}>${escapeHtmlSafe(l.name)}</option>`).join('')}
            </select>
            <button type="button" class="button button-quiet" id="cc-layout-customize">تخصيص الواجهة</button>
            <button type="button" class="button button-quiet" id="overview-refresh">تحديث</button>
          </div>
        </section>
        <div class="cc-grid">${widgets.map(widgetHtml).join('')}</div>
      </div>`;

    document.querySelector('#overview-refresh')?.addEventListener('click', renderOverviewConsole);
    document.querySelector('#cc-workshop-toggle')?.addEventListener('click', (ev) => {
      const body = document.querySelector('#cc-workshop-body');
      const btn = ev.currentTarget;
      if (!body) return;
      const nextOpen = body.hidden;
      body.hidden = !nextOpen;
      writeCcWorkshopOpen(nextOpen);
      btn.setAttribute('aria-expanded', String(nextOpen));
      btn.textContent = nextOpen ? 'طي تفاصيل الورشة' : 'فتح تفاصيل الورشة';
    });
    document.querySelector('#cc-layout-select')?.addEventListener('change', async (ev) => {
      const id = ev.target.value;
      if (!id) {
        await apiRequest('/api/v3/dashboard/layouts/reset', { method: 'POST', body: JSON.stringify({ deviceScope }) });
      } else {
        await apiRequest(`/api/v3/dashboard/layouts/${encodeURIComponent(id)}/activate`, { method: 'POST', body: JSON.stringify({ deviceScope }) });
      }
      await renderOverviewConsole();
    });
    document.querySelector('#cc-layout-customize')?.addEventListener('click', () => {
      openLayoutCustomizerDialog({
        activeLayout, layouts, defaultLayout: data.defaultLayout, deviceScope,
        onSaved: () => renderOverviewConsole()
      });
    });
    content.querySelectorAll('[data-cc-go]').forEach((btn) => btn.addEventListener('click', () => {
      const section = btn.getAttribute('data-cc-go');
      const adminTab = btn.getAttribute('data-cc-admin-tab');
      if (section) navigateFromOverview(section, { adminTab });
    }));
    const decideApproval = async (approvalId, decision) => {
      const reason = window.prompt(decision === 'approved' ? 'سبب الاعتماد:' : 'سبب الرفض:', decision === 'approved' ? 'اعتماد من مركز القيادة' : 'رفض من مركز القيادة');
      if (!reason || reason.trim().length < 3) return;
      try {
        await apiRequest(`/api/v3/admin/approvals/${encodeURIComponent(approvalId)}/decision`, {
          method: 'POST',
          body: JSON.stringify({ decision, reason: reason.trim() })
        });
        showToast(decision === 'approved' ? 'تم اعتماد الطلب.' : 'تم رفض الطلب.');
      } catch (err) {
        showToast(err.message || 'تعذر تنفيذ القرار (ربما تغيّر المصدر).', true);
      }
      await renderOverviewConsole();
    };
    content.querySelectorAll('[data-cc-approve]').forEach((btn) => btn.addEventListener('click', () => void decideApproval(btn.getAttribute('data-cc-approve'), 'approved')));
    content.querySelectorAll('[data-cc-reject]').forEach((btn) => btn.addEventListener('click', () => void decideApproval(btn.getAttribute('data-cc-reject'), 'rejected')));

    const targetsSlot = document.querySelector('#cc-targets-slot');
    if (targetsSlot) void appendTargetsPanel(targetsSlot, erpPanelContext());
  } catch (err) {
    content.innerHTML = `<section class="panel"><h2>مركز القيادة والقرارات</h2><p class="inline-error">بيانات غير متاحة — ${escapeHtmlSafe(err.message)}</p><button type="button" class="button button-quiet" id="overview-retry">إعادة المحاولة</button></section>`;
    document.querySelector('#overview-retry')?.addEventListener('click', renderOverviewConsole);
  }
}

function printSyntheticSection(section) {
  if(!window.madarPreviewMode) return;
  const sheet=document.createElement('section');sheet.className='preview-print-document';
  sheet.append(section.cloneNode(true));sheet.querySelectorAll('button').forEach(b=>b.remove());
  document.body.append(sheet);document.body.classList.add('preview-printing');
  try { window.print(); } finally { document.body.classList.remove('preview-printing');sheet.remove(); }
}
// Local document preview. It never creates a PDF or sends a document externally.
function openSyntheticDocumentPreview(row,kind) {
  if(!window.madarPreviewMode || !row) return;
  const esc=escapeHtmlSafe, items=row.items||[], title=kind==='quote'?'عرض سعر':'فاتورة';
  const body=`<h2>${title} ${esc(row.display_number||row.document_number||'')}</h2><p>العميل ${esc(row.client_name||'')}</p>`+
    `<table class="data-table"><thead><tr><th>البند</th><th>الكمية</th><th>سعر الوحدة</th><th>الإجمالي</th></tr></thead><tbody>`+
    items.map(i=>`<tr><td>${esc(i.description)}</td><td>${esc(i.quantity)}</td><td>${fmtEgp(i.unit_price_piasters)}</td><td>${fmtEgp(i.line_total_piasters??Math.round(Number(i.quantity)*Number(i.unit_price_piasters)))}</td></tr>`).join('')+
    `</tbody></table><p>الشحن ${fmtEgp(row.shipping_piasters||0)} · الضريبة ${fmtEgp(row.tax_piasters||0)}</p>`+
    `<p>الإجمالي ${fmtEgp(row.total_piasters??row.line_total_piasters)} </p>`+
    (kind==='invoice'?`<p>المدفوع ${fmtEgp(row.paid_piasters||0)} · المتبقي ${fmtEgp(row.remaining_piasters||0)}</p>`:'');
  const backdrop=document.createElement('div');backdrop.className='modal-backdrop';
  const card=document.createElement('div');card.className='modal-card';card.innerHTML=body;
  const print=document.createElement('button');print.type='button';print.className='button button-primary';print.textContent='طباعة';
  const close=document.createElement('button');close.type='button';close.className='button button-quiet';close.textContent='إغلاق';
  close.addEventListener('click',()=>backdrop.remove());
  print.addEventListener('click',()=>{
    const section=document.createElement('section');section.innerHTML=body;printSyntheticSection(section);
  });
  card.append(print,close);backdrop.append(card);document.body.append(backdrop);
}

async function renderInvoicesConsole(statusFilter = '') {
  const content = document.querySelector('.content');
  if (!content) return;
  updateBreadcrumb('الفواتير والتحصيل');
  const createButton = document.querySelector('#create-button');
  if (createButton) createButton.hidden = true;
  content.innerHTML = '<section class="panel"><h2>المبيعات والفواتير</h2><p class="muted">جاري التحميل...</p></section>';
  try {
    const query = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
    const data = await apiRequest('/api/v3/sales/invoices' + query);
    const rows = data.invoices ?? [];
    let clients = [];
    try { clients = (await apiRequest('/api/v3/sales/clients')).clients ?? []; } catch { clients = []; }
    content.innerHTML = `
      <section class="panel v3-printable">
        <div class="panel-head">
          <div><p class="eyebrow">المبيعات والفواتير</p><h2>سجل الفواتير (${rows.length})</h2></div>
          <div class="v3-toolbar">
            <select id="inv-status-filter" class="input">
              <option value="">كل الحالات</option>
              <option value="issued" ${statusFilter === 'issued' ? 'selected' : ''}>صادرة</option>
              <option value="partially_paid" ${statusFilter === 'partially_paid' ? 'selected' : ''}>مدفوعة جزئيًا</option>
              <option value="paid" ${statusFilter === 'paid' ? 'selected' : ''}>مدفوعة</option>
              <option value="overpaid" ${statusFilter === 'overpaid' ? 'selected' : ''}>زائدة التحصيل</option>
              <option value="cancelled" ${statusFilter === 'cancelled' ? 'selected' : ''}>ملغاة</option>
            </select>
            <button type="button" class="button button-primary" id="inv-new">＋ فاتورة بيع جديدة</button>
            <button type="button" class="button button-quiet" id="inv-overdue">المتأخرات والتذكيرات</button>
            <button type="button" class="button button-quiet" id="inv-client-statement">كشف حساب عميل</button>
            <button type="button" class="button button-quiet" id="inv-number-ranges">نطاقات الأرقام</button>
            <button type="button" class="button button-quiet" id="inv-print">طباعة A4</button>
          </div>
        </div>
        <div class="table-wrap"><table class="data-table" data-pref-table="invoices">
          <thead><tr><th data-col-key="displayNumber">رقم الفاتورة</th><th data-col-key="client">العميل</th><th data-col-key="source">المصدر</th><th data-col-key="status">الحالة</th><th data-col-key="total">الإجمالي</th><th data-col-key="paid">المدفوع</th><th data-col-key="remaining">المتبقي / الدائن</th><th data-col-key="dueDate">الاستحقاق</th><th data-col-key="actions">إجراء</th></tr></thead>
          <tbody>
            ${rows.length ? rows.map((r) => `<tr>
              <td data-col-key="displayNumber">${escapeHtmlSafe(r.document_number)}</td>
              <td data-col-key="client">${escapeHtmlSafe(r.client_name ?? '—')}</td>
              <td data-col-key="source">${r.quotation_number ? 'عرض ' + escapeHtmlSafe(r.quotation_number) : (r.extra_cost_id ? 'تكلفة إضافية' : (r.work_order_id ? 'أمر ورشة' : 'بيع مباشر'))}</td>
              <td data-col-key="status"><span class="badge">${escapeHtmlSafe(({ issued: 'غير مدفوعة', partially_paid: 'جزئية', paid: 'مدفوعة', overpaid: 'زائدة', cancelled: 'ملغاة', reversed: 'معكوسة' })[r.status] ?? r.status)}</span></td>
              <td data-col-key="total">${fmtEgp(r.total_piasters)}</td>
              <td data-col-key="paid">${fmtEgp(r.paid_piasters)}</td>
              <td data-col-key="remaining">${fmtEgp(r.remaining_piasters)}</td>
              <td data-col-key="dueDate">${escapeHtmlSafe(String(r.due_date ?? '—').slice(0, 10))}</td>
              <td data-col-key="actions">
                <div class="row-actions">
                  ${['issued', 'partially_paid'].includes(r.status)
                    ? `<button type="button" class="button button-primary" data-inv-pay="${escapeHtmlSafe(r.id)}" data-inv-client="${escapeHtmlSafe(r.client_id ?? '')}">تحصيل وتوزيع</button>`
                    : ''}
                  ${window.madarPreviewMode ? `<button type="button" class="button button-quiet" data-preview-invoice="${escapeHtmlSafe(r.id)}">عرض وطباعة الفاتورة</button>` : `<button type="button" class="button button-quiet" data-inv-pdf="${escapeHtmlSafe(r.id)}" data-inv-number="${escapeHtmlSafe(r.document_number)}">PDF</button>`}
                  <details class="action-menu">
                    <summary class="button button-quiet">المزيد ▾</summary>
                    <div class="action-menu-list">
                      <button type="button" class="button button-quiet" data-inv-versions="${escapeHtmlSafe(r.id)}" data-inv-number="${escapeHtmlSafe(r.document_number)}">إصدارات المستند</button>
                      <button type="button" class="button button-quiet" data-inv-files="${escapeHtmlSafe(r.id)}" data-inv-number="${escapeHtmlSafe(r.document_number)}">المرفقات</button>
                      ${r.client_id ? `<button type="button" class="button button-quiet" data-inv-statement="${escapeHtmlSafe(r.client_id)}" data-inv-client-name="${escapeHtmlSafe(r.client_name ?? 'عميل')}">كشف العميل PDF</button>` : ''}
                      <button type="button" class="button button-quiet" data-inv-resend="${escapeHtmlSafe(r.id)}" data-inv-number="${escapeHtmlSafe(r.document_number)}">إعادة إرسال</button>
                      ${['issued', 'partially_paid', 'paid', 'overpaid'].includes(r.status)
                        ? `<button type="button" class="button button-quiet" data-inv-cancel="${escapeHtmlSafe(r.id)}" data-inv-number="${escapeHtmlSafe(r.document_number)}" data-inv-paid="${escapeHtmlSafe(r.paid_piasters ?? 0)}">إلغاء / مردود</button>`
                        : ''}
                      ${['paid', 'overpaid'].includes(r.status)
                        ? `<button type="button" class="button button-quiet" data-inv-additional="${escapeHtmlSafe(r.id)}" data-inv-number="${escapeHtmlSafe(r.document_number)}">فاتورة إضافية مرتبطة</button><button type="button" class="button button-quiet" data-inv-revise="${escapeHtmlSafe(r.id)}" data-inv-number="${escapeHtmlSafe(r.document_number)}">إصدار مراجعة موثق</button>`
                        : ''}
                    </div>
                  </details>
                </div>
              </td>
            </tr>`).join('') : '<tr><td colspan="9">لا توجد فواتير مطابقة.</td></tr>'}
          </tbody>
        </table></div>
        <div id="inv-overdue-report" class="v3-section-gap"></div>
      </section>`;
    document.querySelector('#inv-status-filter')?.addEventListener('change', (e) => renderInvoicesConsole(e.target.value));
    content.querySelectorAll('[data-preview-invoice]').forEach(button=>button.addEventListener('click',()=>
      openSyntheticDocumentPreview(rows.find(r=>r.id===button.getAttribute('data-preview-invoice')),'invoice')));
    void applySavedTablePrefs('invoices', content.querySelector('[data-pref-table="invoices"]'));
    content.querySelectorAll('.action-menu').forEach((menu) => {
      menu.addEventListener('toggle', () => {
        if (menu.open) {
          content.querySelectorAll('.action-menu[open]').forEach((other) => { if (other !== menu) other.open = false; });
        }
      });
    });
    document.querySelector('#inv-print')?.addEventListener('click', () => window.print());
    content.querySelectorAll('[data-inv-files]').forEach((button) => button.addEventListener('click', async () => {
      try { await openInvoiceFilesDialog(button.getAttribute('data-inv-files'), button.getAttribute('data-inv-number')); }
      catch (error) { alert(error.message || 'تعذر فتح مرفقات الفاتورة.'); }
    }));
    content.querySelectorAll('[data-inv-cancel]').forEach((button) => button.addEventListener('click', () => {
      const invoiceId = button.getAttribute('data-inv-cancel');
      const collectedEgp = (Number(button.getAttribute('data-inv-paid')) / 100).toFixed(2);
      openSimpleActionDialog({
        title: 'إلغاء فاتورة ' + button.getAttribute('data-inv-number') + ' مع تحديد المردود',
        submitLabel: 'تأكيد الإلغاء والقيد العكسي',
        fields: [
          { name: 'cancellationDate', label: 'تاريخ الإلغاء', type: 'date', value: new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }) },
          { name: 'refundedEgp', label: 'المبلغ المردود نقدًا (ج.م) — المقبوض ' + collectedEgp, type: 'number', value: collectedEgp },
          { name: 'reason', label: 'سبب الإلغاء', type: 'text' }
        ],
        onSubmit: async (values) => {
          const refundedPiasters = Math.round(Number(values.refundedEgp) * 100);
          if (!Number.isSafeInteger(refundedPiasters) || refundedPiasters < 0) throw new Error('أدخل مبلغ مردود صحيحًا.');
          const response = await submitV3SyncOperation('sales.invoice.cancel', 'invoice', invoiceId, {
            cancellationDate: values.cancellationDate,
            refundedPiasters,
            reason: values.reason
          });
          if (response?.status !== 'applied') throw new Error('تعذر إلغاء الفاتورة: ' + (response?.errorCode || 'خطأ غير معروف'));
          showToast('تم الإلغاء: مردود ' + fmtEgp(response.refundedPiasters) + '، محتفظ به ' +
            fmtEgp(response.retainedPiasters) + '، تكلفة فعلية ' + fmtEgp(response.actualCostPiasters) +
            '، أثر الربح ' + fmtEgp(response.orderProfitImpactPiasters) + '.');
          await renderInvoicesConsole(statusFilter);
        }
      });
    }));
    content.querySelectorAll('[data-inv-additional]').forEach((button) => button.addEventListener('click', () => {
      const invoiceId = button.getAttribute('data-inv-additional');
      const fields = [
        { name: 'invoiceDate', label: 'تاريخ الفاتورة الإضافية', type: 'date', value: new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }) },
        { name: 'dueDate', label: 'تاريخ الاستحقاق (اختياري)', type: 'date', required: false },
        { name: 'description', label: 'وصف الإضافة', type: 'text' },
        { name: 'quantity', label: 'الكمية', type: 'number', value: '1' },
        { name: 'unitPriceEgp', label: 'سعر الوحدة (ج.م)', type: 'number' },
        { name: 'discountEgp', label: 'خصم على الإجمالي (ج.م، اختياري)', type: 'number', required: false },
        { name: 'taxPercent', label: 'ضريبة القيمة المضافة % (اختياري، بلا نسبة افتراضية)', type: 'number', required: false }
      ];
      openSimpleActionDialog({
        title: 'فاتورة إضافية مرتبطة بـ' + button.getAttribute('data-inv-number'),
        submitLabel: 'إصدار فاتورة إضافية جديدة',
        fields,
        onSubmit: async (values) => {
          const unitPricePiasters = Math.round(Number(values.unitPriceEgp) * 100);
          const discountPiasters = values.discountEgp === '' ? undefined : Math.round(Number(values.discountEgp) * 100);
          const taxRateBps = values.taxPercent === '' ? undefined : Math.round(Number(values.taxPercent) * 100);
          const quantity = String(values.quantity || '').trim();
          if (!Number.isSafeInteger(unitPricePiasters) || unitPricePiasters <= 0
              || (discountPiasters !== undefined && (!Number.isSafeInteger(discountPiasters) || discountPiasters < 0))
              || (taxRateBps !== undefined && (!Number.isSafeInteger(taxRateBps) || taxRateBps < 0 || taxRateBps > 10_000))) {
            throw new Error('راجع السعر والخصم ونسبة الضريبة المدخلة.');
          }
          const payload = {
            sourceInvoiceId: invoiceId, invoiceDate: values.invoiceDate,
            items: [{ description: values.description, quantity, unitPricePiasters }]
          };
          if (values.dueDate) payload.dueDate = values.dueDate;
          if (discountPiasters !== undefined) payload.discountPiasters = discountPiasters;
          if (taxRateBps !== undefined) payload.taxRateBps = taxRateBps;
          const result = await submitV3SyncOperation('sales.invoice.additional-issue', 'invoice', crypto.randomUUID(), payload);
          if (result?.status !== 'applied' || !result.invoiceId) throw new Error('تعذر إصدار الفاتورة الإضافية.');
          showToast('صدرت فاتورة إضافية جديدة ' + result.documentNumber + ' مرتبطة بالأصل؛ لم يُعدّل المستند المسدد.');
          await renderInvoicesConsole(statusFilter);
        }
      });
    }));
    content.querySelectorAll('[data-inv-revise]').forEach((button) => button.addEventListener('click', async () => {
      const invoiceId = button.getAttribute('data-inv-revise');
      try {
        const original = await apiRequest('/api/v3/sales/invoices/' + encodeURIComponent(invoiceId) + '/document');
        const fields = [
          { name: 'reason', label: 'سبب إصدار المراجعة', type: 'text' },
          ...(original.items ?? []).map((item, index) => ({
            name: 'description-' + index, label: 'وصف البند ' + (index + 1) + ' (الكمية والسعر ثابتان)', type: 'text', value: item.description
          }))
        ];
        openSimpleActionDialog({
          title: 'إصدار مراجعة موثق للفاتورة ' + button.getAttribute('data-inv-number'),
          submitLabel: 'حفظ المراجعة دون تغيير القيم المالية',
          fields,
          onSubmit: async (values) => {
            const itemDescriptions = (original.items ?? []).map((_, index) => values['description-' + index]);
            const result = await submitV3SyncOperation('sales.invoice.document-revise', 'invoice', invoiceId, {
              reason: values.reason, itemDescriptions
            }, original.entityVersion);
            if (result?.status !== 'applied') throw new Error('تعذر حفظ إصدار المراجعة.');
            showToast('حُفظ إصدار مراجعة ' + result.version + ' مع بقاء القيم المالية كما هي. يمكن تنزيله مع رقم الإصدار.');
            await renderInvoicesConsole(statusFilter);
          }
        });
      } catch (error) { alert(error.message || 'تعذر تحميل تفاصيل الفاتورة لإصدار مراجعة.'); }
    }));
    document.querySelector('#inv-overdue')?.addEventListener('click', async () => {
      const box = document.querySelector('#inv-overdue-report');
      if (!box) return;
      box.innerHTML = '<p class="muted">جاري مراجعة الفواتير المستحقة والمتأخرة...</p>';
      try {
        const data = await apiRequest('/api/v3/sales/overdue?limit=200');
        const overdue = data.invoices ?? [];
        box.innerHTML =
          '<div class="panel-head"><div><p class="eyebrow">تذكير محلي للأدمن</p><h3>الفواتير المتأخرة (' + overdue.length + ')</h3>' +
          '<p class="muted">سجّل تذكيرًا داخليًا مرة واحدة لكل فاتورة متأخرة؛ لا ترسل رسائل أو إشعارات خارجية تلقائيًا.</p></div>' +
          '<button type="button" class="button button-primary" id="inv-generate-overdue-reminders">تسجيل التذكيرات محليًا</button></div>' +
          '<div class="table-wrap"><table class="data-table"><thead><tr><th>العميل</th><th>الفاتورة</th><th>الاستحقاق</th><th>الإجمالي</th><th>المتبقي</th><th>الإجراء</th></tr></thead><tbody>' +
          (overdue.length ? overdue.map((row) =>
            '<tr><td>' + escapeHtmlSafe(row.clientName) + '</td><td>' + escapeHtmlSafe(row.documentNumber) + '</td><td>' +
            escapeHtmlSafe(row.dueDate) + '</td><td>' + fmtEgp(row.totalPiasters) + '</td><td>' + fmtEgp(row.remainingPiasters) +
            '</td><td><button type="button" class="button button-quiet" data-overdue-statement="' + escapeHtmlSafe(row.clientId) + '" data-overdue-name="' + escapeHtmlSafe(row.clientName) + '">كشف العميل PDF</button></td></tr>'
          ).join('') : '<tr><td colspan="6">لا توجد فواتير متأخرة بمبالغ مستحقة.</td></tr>') +
          '</tbody></table></div>';
        box.querySelectorAll('[data-overdue-statement]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const clientId = btn.getAttribute('data-overdue-statement');
            const clientName = btn.getAttribute('data-overdue-name');
            try {
              await downloadAuthorizedFile('/api/v3/sales/customers/' + encodeURIComponent(clientId) + '/statement/pdf',
                'MADAR-V3-customer-statement-' + clientId + '.pdf', 'تم تجهيز كشف العميل ' + clientName + ' PDF.');
            } catch (err) { alert(err.message || 'تعذر تحميل كشف الحساب.'); }
          });
        });
        box.querySelector('#inv-generate-overdue-reminders')?.addEventListener('click', async (event) => {
          const button = event.currentTarget;
          button.disabled = true;
          try {
            const result = await submitV3SyncOperation(
              'sales.overdue.reminders.generate', 'sales_reminder_batch', crypto.randomUUID(), {}
            );
            if (result?.status !== 'applied') throw new Error('تعذر تسجيل التذكيرات محليًا.');
            showToast(`تم تسجيل ${result.generatedCount ?? 0} تذكير محلي للأدمن؛ لم يُرسل أي إشعار خارجي.`);
          } catch (err) {
            button.disabled = false;
            alert(err.message || 'تعذر تسجيل التذكيرات.');
          }
        });
      } catch (err) {
        box.innerHTML = '<p class="inline-error">' + escapeHtmlSafe(err.message) + '</p>';
      }
    });
    const showCustomerStatement = async (clientId, clientName) => {
      const box = document.querySelector('#inv-overdue-report');
      if (!box) return;
      box.innerHTML = '<p class="muted">جاري تحميل كشف حساب العميل...</p>';
      try {
        const st = await apiRequest(`/api/v3/sales/customers/${encodeURIComponent(clientId)}/statement`);
        const lines = st.invoices ?? st.entries ?? [];
        const totals = st.totals ?? {};
        box.innerHTML =
          '<div class="panel-head"><div><p class="eyebrow">كشف حساب العميل</p><h3>' + escapeHtmlSafe(st.client?.name ?? clientName ?? 'عميل') + '</h3></div>' +
          '<button type="button" class="button button-primary" id="inv-st-pdf">' + (window.madarPreviewMode?'طباعة الكشف':'تحميل PDF') + '</button></div>' +
          '<div class="v3-kpi-grid">' +
            '<article class="v3-kpi-card"><span class="v3-kpi-label">إجمالي الفواتير</span><strong class="v3-kpi-value">' + fmtEgp(totals.invoicedPiasters ?? st.totalInvoicedPiasters ?? 0) + '</strong></article>' +
            '<article class="v3-kpi-card"><span class="v3-kpi-label">المحصّل</span><strong class="v3-kpi-value">' + fmtEgp(totals.paidPiasters ?? st.totalPaidPiasters ?? 0) + '</strong></article>' +
            '<article class="v3-kpi-card"><span class="v3-kpi-label">المردود</span><strong class="v3-kpi-value">' + fmtEgp(totals.refundedPiasters ?? st.totalRefundedPiasters ?? 0) + '</strong></article>' +
            '<article class="v3-kpi-card"><span class="v3-kpi-label">الرصيد المتبقي</span><strong class="v3-kpi-value">' + fmtEgp(totals.remainingPiasters ?? st.totalRemainingPiasters ?? 0) + '</strong></article>' +
          '</div>' +
          '<div class="table-wrap"><table class="data-table"><thead><tr><th>المستند</th><th>التاريخ</th><th>الحالة</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th></tr></thead><tbody>' +
          (lines.length ? lines.map((row) =>
            '<tr><td>' + escapeHtmlSafe(row.documentNumber ?? row.document_number ?? '—') + '</td><td>' +
            escapeHtmlSafe(String(row.invoiceDate ?? row.invoice_date ?? row.date ?? '—').slice(0, 10)) + '</td><td>' +
            escapeHtmlSafe(row.status ?? '—') + '</td><td>' + fmtEgp(row.totalPiasters ?? row.total_piasters ?? 0) + '</td><td>' +
            fmtEgp(row.paidPiasters ?? row.paid_piasters ?? 0) + '</td><td>' + fmtEgp(row.remainingPiasters ?? row.remaining_piasters ?? 0) + '</td></tr>'
          ).join('') : '<tr><td colspan="6">لا توجد حركات مسجلة لهذا العميل.</td></tr>') +
          '</tbody></table></div>';
        box.querySelector('#inv-st-pdf')?.addEventListener('click', async () => {
          if(window.madarPreviewMode) return printSyntheticSection(box);
          await downloadAuthorizedFile('/api/v3/sales/customers/' + encodeURIComponent(clientId) + '/statement/pdf',
            'MADAR-V3-customer-statement-' + clientId + '.pdf', 'تم تجهيز كشف العميل PDF.');
        });
      } catch (err) {
        box.innerHTML = '<p class="inline-error">' + escapeHtmlSafe(err.message || 'تعذر تحميل كشف الحساب.') + '</p>';
      }
    };
    document.querySelector('#inv-client-statement')?.addEventListener('click', () => {
      if (!clients.length) { showToast('لا يوجد عملاء لعرض كشف الحساب.', true); return; }
      openSimpleActionDialog({
        title: 'عرض كشف حساب عميل', submitLabel: 'عرض الكشف',
        fields: [{ name: 'clientId', label: 'العميل', type: 'select', options: clients.map((c) => ({ value: c.id, label: `${c.code} — ${c.name}` })) }],
        onSubmit: async (vals) => {
          const found = clients.find((c) => c.id === vals.clientId);
          await showCustomerStatement(vals.clientId, found?.name || 'عميل');
        }
      });
    });
    document.querySelector('#inv-number-ranges')?.addEventListener('click', async () => {
      try {
        const devRes = await apiRequest('/api/v3/admin/devices');
        const winDevices = (devRes.devices ?? []).filter((d) => d.app_code === 'windows' && d.status === 'approved');
        if (!winDevices.length) { showToast('لا توجد أجهزة Windows معتمدة لحجز نطاق أرقام لها.', true); return; }
        const year = new Date().getFullYear();
        openSimpleActionDialog({
          title: 'حجز نطاق أرقام فواتير Offline لجهاز Windows', submitLabel: 'حجز النطاق',
          fields: [
            { name: 'targetDeviceId', label: 'جهاز Windows المعتمد', type: 'select', options: winDevices.map((d) => ({ value: d.id, label: `${d.device_name || d.id.slice(0, 8)} (${d.owner_name || 'أدمن'})` })) },
            { name: 'year', label: 'السنة', type: 'number', value: String(year) },
            { name: 'firstNumber', label: 'من رقم', type: 'number', value: '1001' },
            { name: 'lastNumber', label: 'إلى رقم', type: 'number', value: '1500' }
          ],
          onSubmit: async (vals) => {
            await submitV3SyncOperation('invoice.number-range.reserve', 'number_range', crypto.randomUUID(), {
              targetDeviceId: vals.targetDeviceId,
              documentKind: 'invoice',
              year: Number(vals.year),
              firstNumber: Number(vals.firstNumber),
              lastNumber: Number(vals.lastNumber)
            });
            showToast(`تم حجز نطاق الفواتير ${vals.firstNumber}–${vals.lastNumber} لسنة ${vals.year}.`);
          }
        });
      } catch (err) {
        alert(err.message || 'تعذر تحميل الأجهزة لحجز النطاق.');
      }
    });
    content.querySelectorAll('[data-inv-statement]').forEach((btn) => btn.addEventListener('click', async () => {
      const clientId = btn.getAttribute('data-inv-statement');
      const clientName = btn.getAttribute('data-inv-client-name');
      await showCustomerStatement(clientId, clientName);
    }));
    document.querySelector('#inv-new')?.addEventListener('click', () => {
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
      document.querySelectorAll('.modal-backdrop').forEach((el) => el.remove());
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop';
      const dialog = document.createElement('div');
      dialog.className = 'modal-card';
      const form = document.createElement('form');
      form.className = 'form-grid';
      const clientOptions = '<option value="">عميل نقدي (Walk-in)</option>' +
        clients.map((c) => '<option value="' + escapeHtmlSafe(c.id) + '">' + escapeHtmlSafe(`${c.code} — ${c.name}`) + '</option>').join('');
      form.innerHTML =
        '<h3 class="full">إصدار فاتورة بيع مباشرة (متعددة البنود)</h3>' +
        '<label><span>العميل</span><select name="clientId" class="input">' + clientOptions + '</select></label>' +
        '<label><span>تاريخ الفاتورة</span><input name="invoiceDate" class="input" type="date" required value="' + escapeHtmlSafe(today) + '"></label>' +
        '<label><span>تاريخ الاستحقاق (اختياري)</span><input name="dueDate" class="input" type="date"></label>' +
        '<div class="full"><strong>بنود الفاتورة</strong>' +
          '<div id="inv-items-list" class="form-grid mt-8"></div>' +
          '<div class="v3-toolbar mt-8"><button type="button" class="button button-quiet" id="inv-add-item">＋ إضافة بند</button></div>' +
        '</div>' +
        '<label><span>نوع الخصم</span><select name="discountType" class="input"><option value="none">بدون خصم</option><option value="fixed">مبلغ ثابت (ج.م)</option><option value="percent">نسبة مئوية (%)</option></select></label>' +
        '<label><span>قيمة الخصم</span><input name="discountValue" class="input" type="number" step="0.01" min="0" value="0"></label>' +
        '<label><span>نسبة الضريبة % (اختياري)</span><input name="taxPercent" class="input" type="number" step="0.01" min="0" max="100" value="0"></label>' +
        '<div class="full"><strong id="inv-live-total">الإجمالي التقديري: 0.00 ج.م</strong></div>' +
        '<p class="inline-error full" data-role="err" hidden></p>' +
        '<div class="v3-toolbar full">' +
          '<button type="submit" class="button button-primary">إصدار الفاتورة</button>' +
          '<button type="button" class="button button-quiet" data-role="cancel">إلغاء</button>' +
        '</div>';
      dialog.append(form);
      backdrop.append(dialog);
      document.body.append(backdrop);

      const itemsHost = form.querySelector('#inv-items-list');
      const totalEl = form.querySelector('#inv-live-total');
      const updateTotal = () => {
        let subtotal = 0;
        itemsHost.querySelectorAll('[data-inv-row]').forEach((row) => {
          const q = Number(row.querySelector('[data-field="qty"]').value || 0);
          const p = Number(row.querySelector('[data-field="price"]').value || 0);
          if (Number.isFinite(q) && Number.isFinite(p) && q > 0 && p > 0) subtotal += Math.round(q * Math.round(p * 100));
        });
        const dType = form.querySelector('[name="discountType"]').value;
        const dVal = Number(form.querySelector('[name="discountValue"]').value || 0);
        const taxPct = Number(form.querySelector('[name="taxPercent"]').value || 0);
        const disc = dType === 'fixed' ? Math.round(dVal * 100) : (dType === 'percent' ? Math.round(subtotal * (dVal / 100)) : 0);
        const net = Math.max(0, subtotal - disc);
        const tax = taxPct > 0 ? Math.round(net * (taxPct / 100)) : 0;
        totalEl.textContent = 'الإجمالي التقديري: ' + fmtEgp(net + tax);
      };
      const addItemRow = () => {
        const row = document.createElement('div');
        row.setAttribute('data-inv-row', '1');
        row.className = 'v3-toolbar full';
        row.innerHTML =
          '<input class="input line-item-desc" data-field="desc" type="text" required placeholder="وصف الصنف / الخدمة">' +
          '<input class="input line-item-qty" data-field="qty" type="number" step="any" min="0.01" required value="1">' +
          '<input class="input line-item-price" data-field="price" type="number" step="0.01" min="0.01" required placeholder="سعر الوحدة (ج.م)">' +
          '<button type="button" class="button button-quiet" data-remove-row title="حذف البند">✕</button>';
        row.querySelectorAll('input').forEach((inp) => inp.addEventListener('input', updateTotal));
        row.querySelector('[data-remove-row]').addEventListener('click', () => {
          if (itemsHost.querySelectorAll('[data-inv-row]').length > 1) { row.remove(); updateTotal(); }
        });
        itemsHost.append(row);
        updateTotal();
      };
      addItemRow();
      form.querySelector('#inv-add-item').addEventListener('click', addItemRow);
      ['discountType', 'discountValue', 'taxPercent'].forEach((n) => form.querySelector(`[name="${n}"]`).addEventListener('input', updateTotal));
      form.querySelector('[data-role="cancel"]').addEventListener('click', () => backdrop.remove());
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = form.querySelector('[data-role="err"]');
        errEl.hidden = true;
        try {
          const fd = new FormData(form);
          const items = [];
          itemsHost.querySelectorAll('[data-inv-row]').forEach((row) => {
            const description = String(row.querySelector('[data-field="desc"]').value || '').trim();
            const qty = Number(row.querySelector('[data-field="qty"]').value);
            const unitPiasters = Math.round(Number(row.querySelector('[data-field="price"]').value) * 100);
            if (!description) throw new Error('وصف كل بند مطلوب.');
            if (!Number.isFinite(qty) || qty <= 0) throw new Error('الكمية لازم تكون أكبر من صفر.');
            if (!Number.isSafeInteger(unitPiasters) || unitPiasters <= 0) throw new Error('سعر الوحدة لازم يكون أكبر من صفر.');
            items.push({ description, quantity: Number.isInteger(qty) ? qty : Number(qty.toFixed(4)), unitPricePiasters: unitPiasters });
          });
          const payload = {
            invoiceDate: String(fd.get('invoiceDate') || today),
            dueDate: fd.get('dueDate') ? String(fd.get('dueDate')) : null,
            items
          };
          if (fd.get('clientId')) payload.clientId = String(fd.get('clientId'));
          const dType = String(fd.get('discountType') || 'none');
          const dVal = Number(fd.get('discountValue') || 0);
          if (dType === 'fixed' && dVal > 0) payload.discountPiasters = Math.round(dVal * 100);
          if (dType === 'percent' && dVal > 0) payload.discountRateBps = Math.round(dVal * 100);
          const taxPercent = Number(fd.get('taxPercent') || 0);
          if (taxPercent > 0) payload.taxRateBps = Math.round(taxPercent * 100);
          const response = await submitV3SyncOperation('sales.invoice.quick-issue', 'invoice', crypto.randomUUID(), payload);
          backdrop.remove();
          showToast(`تم إصدار الفاتورة ${response?.details?.documentNumber || ''} برقم نهائي.`);
          await renderInvoicesConsole(statusFilter);
        } catch (err) {
          errEl.textContent = err.message || 'تعذر إصدار الفاتورة.';
          errEl.hidden = false;
        }
      });
    });
    content.querySelectorAll('[data-inv-pdf]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await downloadInvoicePdf(btn.getAttribute('data-inv-pdf'), btn.getAttribute('data-inv-number'));
        } catch (err) {
          alert(err.message || 'تعذر تحميل ملف الفاتورة.');
        } finally {
          btn.disabled = false;
        }
      });
    });
    content.querySelectorAll('[data-inv-versions]').forEach((btn) => btn.addEventListener('click', async () => {
      const invoiceId = btn.getAttribute('data-inv-versions');
      const documentNumber = btn.getAttribute('data-inv-number');
      btn.disabled = true;
      try {
        const result = await apiRequest(`/api/v3/sales/invoices/${encodeURIComponent(invoiceId)}/versions`);
        const versions = result.versions ?? [];
        if (!versions.length) throw new Error('لا توجد إصدارات محفوظة لهذا المستند.');
        openSimpleActionDialog({
          title: 'الإصدارات المحفوظة · ' + documentNumber,
          submitLabel: 'تنزيل PDF لهذا الإصدار',
          fields: [{
            name: 'version', label: 'الإصدار (كل إصدار يحتفظ بنسخته)', type: 'select',
            options: versions.map((entry) => ({
              value: String(entry.version),
              label: `إصدار ${entry.version} · ${entry.reason} · ${new Date(entry.changedAt).toLocaleString('ar-EG-u-nu-latn')}`
            }))
          }],
          onSubmit: async (values) => {
            const selected = Number(values.version);
            if (!versions.some((entry) => entry.version === selected)) throw new Error('الإصدار المطلوب غير موجود.');
            await downloadInvoicePdf(invoiceId, documentNumber, selected);
          }
        });
      } catch (err) {
        alert(err.message || 'تعذر تحميل قائمة الإصدارات.');
      } finally { btn.disabled = false; }
    }));
    content.querySelectorAll('[data-inv-resend]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await resendInvoiceManually(btn.getAttribute('data-inv-resend'), btn.getAttribute('data-inv-number'));
        } catch (err) {
          alert(err.message || 'تعذر تسجيل إعادة إرسال الفاتورة.');
        } finally {
          btn.disabled = false;
        }
      });
    });
    content.querySelectorAll('[data-inv-pay]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const clientId = btn.getAttribute('data-inv-client');
        const clientName = btn.closest('tr')?.children?.[1]?.textContent?.trim() || 'العميل';
        openSalesPaymentAllocationDialog(clientId, clientName).catch((err) => alert(err.message || 'تعذر فتح شاشة التحصيل.'));
      });
    });
  } catch (err) {
    content.innerHTML = `<section class="panel"><h2>المبيعات والفواتير</h2><p class="inline-error">${escapeHtmlSafe(err.message)}</p></section>`;
  }
}

async function renderTreasuryConsole() {
  const content = document.querySelector('.content');
  if (!content) return;
  updateBreadcrumb('الخزنة');
  const createButton = document.querySelector('#create-button');
  if (createButton) createButton.hidden = true;
  content.innerHTML = '<section class="panel"><h2>الخزنة والمالية</h2><p class="muted">جاري التحميل...</p></section>';
  try {
    const data = await apiRequest('/api/v3/treasury/overview');
    const t = data.totals ?? {};
    const rows = data.entries ?? [];
    content.innerHTML = `
      <section class="panel">
        <div class="panel-head">
          <div><p class="eyebrow">الخزنة والدفتر</p><h2>حركة الخزنة والمالية</h2></div>
          <div class="v3-toolbar">
            <button type="button" class="button button-quiet" id="tr-refund-obligations">مستحقات رد الأموال</button>
            <button type="button" class="button button-primary" id="tr-new-receipt">＋ إيراد نقدي</button>
            <button type="button" class="button button-quiet" id="tr-new-expense">＋ مصروف</button>
            <button type="button" class="button button-quiet" id="tr-transfer">تحويل حساب رئيسي</button>
            <button type="button" class="button button-quiet" id="tr-cib-revenue">إيراد صيانة CIB</button>
            <button type="button" class="button button-quiet" id="tr-profitability">تقارير الربحية والفترات</button>
            <button type="button" class="button button-quiet" id="tr-refresh">تحديث</button>
          </div>
        </div>
        <div class="v3-kpi-grid">
          <article class="v3-kpi-card"><span class="v3-kpi-label">إجمالي الوارد</span><strong class="v3-kpi-value">${fmtEgp(t.totalInPiasters)}</strong></article>
          <article class="v3-kpi-card"><span class="v3-kpi-label">إجمالي المنصرف</span><strong class="v3-kpi-value">${fmtEgp(t.totalOutPiasters)}</strong></article>
          <article class="v3-kpi-card"><span class="v3-kpi-label">صافي الرصيد</span><strong class="v3-kpi-value">${fmtEgp(t.netPiasters)}</strong></article>
          <article class="v3-kpi-card"><span class="v3-kpi-label">عدد الحركات</span><strong class="v3-kpi-value">${escapeHtmlSafe(t.totalEntries ?? 0)}</strong></article>
        </div>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>الاتجاه</th><th>النوع</th><th>المبلغ</th><th>الحالة</th><th>التاريخ</th></tr></thead>
          <tbody>
            ${rows.map((r) => `<tr><td>${r.direction === 'in' ? 'وارد' : 'منصرف'}</td><td>${escapeHtmlSafe(r.kind)}</td><td>${fmtEgp(r.amount_piasters)}</td><td><span class="badge">${escapeHtmlSafe(r.status)}</span></td><td>${escapeHtmlSafe(String(r.occurred_at ?? '').slice(0, 10))}</td></tr>`).join('')}
          </tbody>
        </table></div>
        <div id="finance-profitability-report" class="v3-section-gap"></div>
      </section>`;
    document.querySelector('#tr-refresh')?.addEventListener('click', renderTreasuryConsole);
    void appendServiceExpensesPanel(content, erpPanelContext());
    document.querySelector('#tr-profitability')?.addEventListener('click', () => {
      openSimpleActionDialog({
        title: 'تقرير الربحية والفترات',
        submitLabel: 'عرض التقرير',
        fields: [
          { name: 'fromMonth', label: 'من شهر (YYYY-MM)', type: 'text', value: new Date().toISOString().slice(0, 7) },
          { name: 'toMonth', label: 'إلى شهر (YYYY-MM)', type: 'text', value: new Date().toISOString().slice(0, 7) }
        ],
        onSubmit: async (vals) => {
          const fromMonth = String(vals.fromMonth || '').trim();
          const toMonth = String(vals.toMonth || '').trim();
          const report = await apiRequest('/api/v3/finance/profitability?fromMonth=' + encodeURIComponent(fromMonth) + '&toMonth=' + encodeURIComponent(toMonth));
          const box = document.querySelector('#finance-profitability-report');
          if (!box) return;
          const pnl = report.profitAndLoss ?? {};
          const treasury = report.treasury ?? {};
          const receivables = report.receivables ?? {};
          const centers = report.costCenters ?? [];
          const orders = report.orderProfitability ?? [];
          const percent = (value) => value === null || value === undefined ? 'غير متاح' : escapeHtmlSafe(value) + '%';
          box.innerHTML =
            '<div class="panel-head"><div><p class="eyebrow">تقرير مالي منفصل</p><h3>نتائج الفترة ' + escapeHtmlSafe(fromMonth) + ' — ' + escapeHtmlSafe(toMonth) + '</h3></div></div>' +
            '<div class="v3-toolbar"><button type="button" class="button button-quiet" id="finance-save-snapshot">حفظ نسخة مؤرخة</button><button type="button" class="button button-quiet" id="finance-history">عرض النسخ السابقة</button></div><div id="finance-history-list"></div>' +
            '<h4>الأرباح والخسائر (قيود مرحلة)</h4>' +
            '<div class="v3-kpi-grid">' +
              '<article class="v3-kpi-card"><span class="v3-kpi-label">الإيرادات</span><strong class="v3-kpi-value">' + fmtEgp(pnl.revenuePiasters) + '</strong></article>' +
              '<article class="v3-kpi-card"><span class="v3-kpi-label">المصروفات</span><strong class="v3-kpi-value">' + fmtEgp(pnl.expensePiasters) + '</strong></article>' +
              '<article class="v3-kpi-card"><span class="v3-kpi-label">صافي الربح</span><strong class="v3-kpi-value">' + fmtEgp(pnl.netProfitPiasters) + '</strong></article>' +
              '<article class="v3-kpi-card"><span class="v3-kpi-label">هامش الربح / الزيادة على التكلفة</span><strong class="v3-kpi-value">' + percent(pnl.profitMarginPercent) + ' / ' + percent(pnl.markupOnCostPercent) + '</strong></article>' +
            '</div>' +
            '<h4>تسوية التشغيل والمصروفات</h4><p>مصروف ثابت مصنف ' + fmtEgp(report.overheadReconciliation?.classifiedFixedExpensePiasters) +
              ' · تحميل الأوامر المعتمد ' + fmtEgp(report.overheadReconciliation?.approvedOrderAllocationPiasters) +
              ' · فرق الثابت عن التحميل ' + fmtEgp(report.overheadReconciliation?.fixedLessAllocationPiasters) + '</p>' +
            '<p class="muted">المصروف غير المصنف ' + fmtEgp(report.overheadReconciliation?.unclassifiedExpensePiasters) +
              ' · عدد القيود غير المصنفة ' + escapeHtmlSafe(report.overheadReconciliation?.unclassifiedLineCount ?? 0) +
              '. يتأثر التقرير بتصنيف البنود لكل الفترات. صافي الشركة يخصم المصروفات المرحلة مرة واحدة.</p>' +
            '<h4>حركة الخزنة (نقد فعلي)</h4><p>وارد ' + fmtEgp(treasury.inflowPiasters) + ' — منصرف ' + fmtEgp(treasury.outflowPiasters) + ' — الصافي ' + fmtEgp(treasury.netMovementPiasters) + '</p>' +
            '<h4>المستحقات (فواتير البيع وتخصيصات التحصيل)</h4><p>فواتير ' + fmtEgp(receivables.invoicedPiasters) + ' — مخصص للتحصيل ' + fmtEgp(receivables.allocatedPiasters) + ' — متبقي ' + fmtEgp(receivables.remainingPiasters) + ' — رصيد دائن للعميل ' + fmtEgp(receivables.customerCreditPiasters) + '</p>' +
            '<h4>ربحية الأقسام قبل/بعد التوزيع الإداري</h4>' +
            '<div class="table-wrap"><table class="data-table"><thead><tr><th>المركز</th><th>الإيراد</th><th>التكلفة شاملة الأجور</th><th>توزيع إداري</th><th>الربح قبل</th><th>الربح بعد</th><th>الهامش قبل/بعد</th></tr></thead><tbody>' +
              (centers.length ? centers.map((row) => '<tr><td>' + escapeHtmlSafe(row.name) + '</td><td>' + fmtEgp(row.revenuePiasters) + '</td><td>' + fmtEgp(row.expensePiasters) + '</td><td>' + fmtEgp(row.allocatedAdminPiasters) + '</td><td>' + fmtEgp(row.profitBeforeAdminPiasters) + '</td><td>' + fmtEgp(row.profitAfterAdminPiasters) + '</td><td>' + percent(row.profitMarginPercent) + ' / ' + percent(row.profitMarginAfterAdminPercent) + '</td></tr>').join('') : '<tr><td colspan="7">لا توجد مراكز تكلفة نشطة.</td></tr>') +
            '</tbody></table></div>' +
            '<h4>ربحية أوامر الورشة</h4>' +
            '<div class="table-wrap"><table class="data-table"><thead><tr><th>الأمر</th><th>الحالة</th><th>إيراد الفواتير قبل الضريبة</th><th>تكلفة خامة/إضافية</th><th>الربح المباشر</th><th>تشغيل معتمد</th><th>ربح بعد التسوية المعتمدة</th><th>الهامش المباشر</th></tr></thead><tbody>' +
              (orders.length ? orders.map((row) => '<tr><td>' + escapeHtmlSafe(row.displayNumber) + '</td><td>' + escapeHtmlSafe(row.status) + '</td><td>' + fmtEgp(row.revenuePiasters) + '</td><td>' + fmtEgp(row.directCostPiasters) + '</td><td>' + fmtEgp(row.directProfitPiasters) + '</td><td>' + (row.allocatedOverheadPiasters == null ? 'لم يعتمد' : fmtEgp(row.allocatedOverheadPiasters)) + '</td><td>' + (row.profitAfterAllocationPiasters == null ? 'لم يعتمد' : fmtEgp(row.profitAfterAllocationPiasters)) + '</td><td>' + percent(row.profitMarginPercent) + '</td></tr>').join('') : '<tr><td colspan="8">لا توجد أوامر ذات تكاليف مباشرة مرحلة أو فواتير مرتبطة ضمن الفترة.</td></tr>') +
            '</tbody></table></div>';
          box.querySelector('#finance-save-snapshot').addEventListener('click',()=>openSimpleActionDialog({
            title:'حفظ نسخة التقرير الحالية',submitLabel:'حفظ النسخة',fields:[{name:'reason',label:'سبب الحفظ'}],
            onSubmit:async (v)=>{
              await submitV3SyncOperation('finance.report.snapshot','financial_report_snapshot',crypto.randomUUID(),
                {filters:{fromMonth,toMonth},reason:v.reason});
              showToast('تم حفظ نسخة مؤرخة من التقرير الحالي.');
            }
          }));
          box.querySelector('#finance-history').addEventListener('click',async ()=>{
            const target=box.querySelector('#finance-history-list');
            try {
              const data=await apiRequest('/api/v3/finance/report-snapshots');
              const versions=(data.snapshots || []).filter(s=>s.filters?.fromMonth===fromMonth && s.filters?.toMonth===toMonth && !s.filters?.workshopOrderId);
              target.innerHTML=versions.length ? versions.map(s=>{
                const old=s.report_json?.profitAndLoss || {}, delta=Number(pnl.netProfitPiasters||0)-Number(old.netProfitPiasters||0);
                return '<details><summary>'+escapeHtmlSafe(s.created_at)+' · '+escapeHtmlSafe(s.reason)+'</summary><p>الربح المحفوظ '+fmtEgp(old.netProfitPiasters)+
                  ' · الفرق عن التقرير المعروض '+fmtEgp(delta)+'</p><p>الإيراد '+fmtEgp(old.revenuePiasters)+' · المصروفات '+fmtEgp(old.expensePiasters)+'</p>'+
                  '<ul>'+((s.report_json?.orderProfitability || []).map(o=>'<li>'+escapeHtmlSafe(o.displayNumber)+' · '+fmtEgp(o.directProfitPiasters)+'</li>').join(''))+'</ul></details>';
              }).join('') : '<p>لا توجد نسخ محفوظة لهذه الفترة.</p>';
            } catch(e) { showToast(e.message || 'تعذر تحميل النسخ.'); }
          });
          showToast('تم تحميل التقرير؛ النقد والمستحقات والربح معروضة كمقاييس منفصلة.');
        }
      });
    });
    document.querySelector('#tr-refund-obligations')?.addEventListener('click', () => { state.v5InitialTab = 'refunds'; void openResolvedSection('v5-workflows'); });
    document.querySelector('#tr-new-receipt')?.addEventListener('click', () => {
      openSimpleActionDialog({
        title: 'تسجيل إيراد نقدي في الخزنة',
        submitLabel: 'تسجيل الإيراد',
        fields: [
          { name: 'amountEgp', label: 'المبلغ (ج.م)', type: 'number', placeholder: '1000' },
          { name: 'note', label: 'البيان', type: 'text', placeholder: 'تحصيل عام' }
        ],
        onSubmit: async (vals) => {
          const piasters = Math.round(Number(vals.amountEgp) * 100);
          if (!Number.isSafeInteger(piasters) || piasters <= 0) throw new Error('أدخل مبلغًا صحيحًا أكبر من صفر.');
          await submitV3SyncOperation('treasury.receipt.create', 'treasury_entry', crypto.randomUUID(), {
            amountPiasters: piasters,
            description: String(vals.note || '').trim() || 'إيراد نقدي',
            occurredAt: new Date().toISOString()
          });
          await renderTreasuryConsole();
        }
      });
    });
    document.querySelector('#tr-new-expense')?.addEventListener('click', () => {
      openSimpleActionDialog({
        title: 'تسجيل مصروف من الخزنة',
        submitLabel: 'تسجيل المصروف',
        fields: [
          { name: 'amountEgp', label: 'المبلغ (ج.م)', type: 'number', placeholder: '250' },
          { name: 'category', label: 'التصنيف', type: 'text', placeholder: 'نثريات تشغيل' },
          { name: 'note', label: 'البيان', type: 'text', placeholder: 'تفاصيل المصروف' }
        ],
        onSubmit: async (vals) => {
          const piasters = Math.round(Number(vals.amountEgp) * 100);
          if (!Number.isSafeInteger(piasters) || piasters <= 0) throw new Error('أدخل مبلغًا صحيحًا أكبر من صفر.');
          await submitV3SyncOperation('treasury.expense.create', 'treasury_entry', crypto.randomUUID(), {
            amountPiasters: piasters,
            category: String(vals.category || '').trim() || 'operating',
            description: String(vals.note || '').trim() || 'مصروف خزنة',
            occurredAt: new Date().toISOString()
          });
          await renderTreasuryConsole();
        }
      });
    });
    document.querySelector('#tr-transfer')?.addEventListener('click', () => {
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
      openSimpleActionDialog({
        title: 'تحويل مالي بين الخزنة والحساب الرئيسي', submitLabel: 'تنفيذ التحويل',
        fields: [
          { name: 'direction', label: 'اتجاه التحويل', type: 'select', options: [
            { value: 'in', label: 'تمويل للخزنة من الحساب الرئيسي (in)' },
            { value: 'out', label: 'رد من الخزنة للحساب الرئيسي (out)' }
          ] },
          { name: 'amountEgp', label: 'المبلغ (ج.م)', type: 'number', placeholder: '5000' },
          { name: 'transferDate', label: 'تاريخ التحويل', type: 'date', value: today },
          { name: 'reference', label: 'رقم المرجع / البيان', type: 'text', placeholder: 'TR-2026-01' }
        ],
        onSubmit: async (vals) => {
          const piasters = Math.round(Number(vals.amountEgp) * 100);
          if (!Number.isSafeInteger(piasters) || piasters <= 0) throw new Error('أدخل مبلغًا صحيحًا أكبر من صفر.');
          await submitV3SyncOperation('treasury.transfer.create', 'treasury_transfer', crypto.randomUUID(), {
            direction: vals.direction,
            amountPiasters: piasters,
            transferDate: vals.transferDate || today,
            reference: String(vals.reference || '').trim()
          });
          showToast('تم تسجيل التحويل والقيد المتوازن.');
          await renderTreasuryConsole();
        }
      });
    });
    document.querySelector('#tr-cib-revenue')?.addEventListener('click', async () => {
      let cibClients = [];
      try { cibClients = (await apiRequest('/api/v3/sales/clients')).clients ?? []; } catch { cibClients = []; }
      if (!cibClients.length) { showToast('لا يوجد عملاء نشطون لتسجيل إيراد CIB.', true); return; }
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
      openSimpleActionDialog({
        title: 'تسجيل وتوزيع إيراد صيانة CIB', submitLabel: 'تسجيل وتوزيع الإيراد',
        fields: [
          { name: 'clientId', label: 'العميل', type: 'select', options: cibClients.map((c) => ({ value: c.id, label: `${c.code} — ${c.name}` })) },
          { name: 'month', label: 'شهر التوزيع (YYYY-MM)', type: 'text', value: today.slice(0, 7) },
          { name: 'receivedDate', label: 'تاريخ الاستلام', type: 'date', value: today },
          { name: 'destination', label: 'الوجهة', type: 'select', options: [
            { value: 'main_account', label: 'الحساب البنكي الرئيسي' },
            { value: 'operating_treasury', label: 'خزنة التشغيل' }
          ] },
          { name: 'amountEgp', label: 'المبلغ (ج.م)', type: 'number', placeholder: '10000' },
          { name: 'sourceReference', label: 'مرجع التحصيل', type: 'text', placeholder: 'CIB-REF-01' }
        ],
        onSubmit: async (vals) => {
          const piasters = Math.round(Number(vals.amountEgp) * 100);
          if (!Number.isSafeInteger(piasters) || piasters <= 0) throw new Error('أدخل مبلغًا صحيحًا أكبر من صفر.');
          await submitV3SyncOperation('maintenance.cib-revenue.record', 'maintenance_revenue', crypto.randomUUID(), {
            clientId: vals.clientId,
            month: String(vals.month || '').trim(),
            receivedDate: vals.receivedDate || today,
            destination: vals.destination,
            amountPiasters: piasters,
            sourceReference: String(vals.sourceReference || '').trim()
          });
          showToast('تم تسجيل إيراد صيانة CIB وتوزيعه على الماكينات المكتملة.');
          await renderTreasuryConsole();
        }
      });
    });
  } catch (err) {
    content.innerHTML = `<section class="panel"><h2>الخزنة والمالية</h2><p class="inline-error">${escapeHtmlSafe(err.message)}</p></section>`;
  }
}

async function renderWorkshopConsole(statusFilter = '') {
  const content = document.querySelector('.content');
  if (!content) return;
  updateBreadcrumb('أوامر الشغل');
  const createButton = document.querySelector('#create-button');
  if (createButton) createButton.hidden = true;
  content.innerHTML = '<section class="panel"><h2>أوامر الورشة</h2><p class="muted">جاري التحميل...</p></section>';
  try {
    const query = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
    const data = await apiRequest('/api/v3/workshop/orders/admin' + query);
    const rows = data.orders ?? [];
    let assignableEmployees = [];
    let workshopMaterials = [];
    try {
      const inv = await apiRequest('/api/v3/inventory/overview');
      assignableEmployees = (inv.references?.employees ?? []).filter(e=>!window.madarPreviewMode || e.departmentName==='الورشة' && e.status==='active');
      workshopMaterials = inv.references?.materials ?? [];
    } catch {}
    const isWorkshopAdmin = state.profile?.role === 'admin' && (state.profile?.permissionCodes ?? []).some((p) => p === 'finance.manage' || p === 'users.manage');
    let extraCosts = [];
    if (isWorkshopAdmin) {
      try { extraCosts = (await apiRequest('/api/v3/workshop/extra-costs?limit=100')).extraCosts ?? []; } catch { extraCosts = []; }
    }
    const deliveryLeadDays = Number(data.deliveryAlertLeadDays) || 1;
    const canPlan = ['admin', 'operations'].includes(state.profile?.role);
    const alertLabel = { overdue: 'متأخر', due_soon: 'قريب', on_track: 'في الموعد', none: 'بدون موعد' };
    const lateCount = rows.filter((r) => r.deliveryAlert === 'overdue').length;
    const dueSoonCount = rows.filter((r) => r.deliveryAlert === 'due_soon').length;
    content.innerHTML = `
      <section class="panel">
        <div class="panel-head">
          <div><p class="eyebrow">التشغيل والإنتاج</p><h2>أوامر الورشة (${rows.length})</h2></div>
          <div class="v3-toolbar">
            <select id="wk-status-filter" class="input">
              <option value="">كل الحالات</option>
              <option value="queued" ${statusFilter === 'queued' ? 'selected' : ''}>في الانتظار</option>
              <option value="in_progress" ${statusFilter === 'in_progress' ? 'selected' : ''}>قيد التنفيذ</option>
              <option value="ready" ${statusFilter === 'ready' ? 'selected' : ''}>جاهز للتسليم</option>
              <option value="delivered" ${statusFilter === 'delivered' ? 'selected' : ''}>تم التسليم</option>
            </select>
            <button type="button" class="button button-quiet" id="wk-cut-plan">تخطيط القص (SVG + DXF)</button>
            <button type="button" class="button button-quiet" id="wk-open-changes">أوامر التغيير والفروق</button>
            <button type="button" class="button button-quiet" id="wk-open-defects">حالات العيوب</button>
            ${isWorkshopAdmin ? '<button type="button" class="button button-primary" id="wk-new-extra-cost">＋ مصروف إضافي</button>' : ''}
          </div>
        </div>
        <div class="v3-toolbar v3-section-gap">
          <span class="badge ${lateCount ? 'is-danger' : ''}">متأخرة: ${lateCount}</span>
          <span class="badge ${dueSoonCount ? 'is-warning' : ''}">موعدها قريب: ${dueSoonCount}</span>
          <span class="muted">تذكير التسليم قبل ${escapeHtmlSafe(deliveryLeadDays)} يوم</span>
        </div>
        <div class="table-wrap"><table class="data-table" data-pref-table="workshop_orders">
          <thead><tr><th data-col-key="displayNumber">رقم الأمر</th><th data-col-key="description">الوصف</th><th data-col-key="quantity">الكمية</th><th data-col-key="employee">الموظف</th><th data-col-key="status">الحالة</th><th data-col-key="deadline">موعد التسليم</th><th data-col-key="priority">الأولوية والتوقف</th><th data-col-key="actions">إجراء</th></tr></thead>
          <tbody>
            ${rows.length ? rows.map((r) => {
              const active = !['delivered', 'cancelled'].includes(r.status);
              const alertText = alertLabel[r.deliveryAlert] || 'بدون موعد';
              const deadlineCell = r.deliveryDeadline
                ? `${escapeHtmlSafe(r.deliveryDeadline)} <span class="badge ${r.deliveryAlert === 'overdue' ? 'is-danger' : r.deliveryAlert === 'due_soon' ? 'is-warning' : ''}">${alertText}</span>${r.deliveryAlert !== 'none' && Number.isFinite(Number(r.daysRemaining)) ? ` <span class="muted">(${Number(r.daysRemaining) < 0 ? 'متأخر ' + Math.abs(Number(r.daysRemaining)) + ' يوم' : 'باقي ' + Number(r.daysRemaining) + ' يوم'})</span>` : ''}`
                : '<span class="muted">لم يُحدد</span>';
              const priorityCell = [
                r.isUrgent ? '<span class="badge is-danger">عاجل</span>' : '',
                r.onHold ? `<span class="badge is-warning">متوقف${r.pendingHold ? ' · اقتراح تأجيل ' + escapeHtmlSafe(r.pendingHold.proposedDeadline) : ''}</span>` : ''
              ].filter(Boolean).join(' ') || '<span class="muted">عادي</span>';
              const planActions = canPlan && active ? [
                isWorkshopAdmin && ['queued','in_progress','quality_review'].includes(r.status) && !(r.saved_cut_plan?.settled||[]).length
                  ? `<button type="button" class="button button-quiet" data-wk-action="cut-plan-save" data-wk-id="${escapeHtmlSafe(r.id)}">حفظ إصدار مخطط القص</button>` : '',
                r.saved_cut_plan?.status==='selected' && ['in_progress','quality_review'].includes(r.status)
                  ? `<button type="button" class="button button-quiet" data-wk-action="cut-plan-review" data-wk-id="${escapeHtmlSafe(r.id)}">معاينة وتأكيد القص</button>` : '',
                isWorkshopAdmin && r.saved_cut_plan?.status==='selected' && !(r.saved_cut_plan?.settled||[]).length
                  ? `<button type="button" class="button button-quiet" data-wk-action="cut-plan-reject" data-wk-id="${escapeHtmlSafe(r.id)}">رفض مخطط القص</button>` : '',
                ['in_progress','quality_review','ready'].includes(r.status)
                  ? `<button type="button" class="button button-quiet" data-wk-action="production" data-wk-id="${escapeHtmlSafe(r.id)}">تسجيل الإنتاج وإعادة التصنيع</button>` : '',
                isWorkshopAdmin && (r.production_changes||[]).some(c=>!c.itemId)
                  ? `<button type="button" class="button button-quiet" data-wk-action="production-scope" data-wk-id="${escapeHtmlSafe(r.id)}">ربط تعديل بمنتج</button>` : '',
                isWorkshopAdmin && (r.production_cycles||[]).some(c=>c.closed&&!c.reviewed)
                  ? `<button type="button" class="button button-quiet" data-wk-action="rework-cost" data-wk-id="${escapeHtmlSafe(r.id)}">مراجعة تكلفة إعادة التصنيع</button>` : '',
                isWorkshopAdmin && (r.production_excess||[]).length
                  ? `<button type="button" class="button button-quiet" data-wk-action="production-excess" data-wk-id="${escapeHtmlSafe(r.id)}">مراجعة زيادة الإنتاج</button>` : '',
                ['in_progress','quality_review','ready'].includes(r.status)
                  ? `<button type="button" class="button button-quiet" data-wk-action="quality-photo" data-wk-id="${escapeHtmlSafe(r.id)}" data-wk-ver="${escapeHtmlSafe(r.version ?? 1)}">${window.madarPreviewMode?'إضافة صورة جودة تجريبية':'إرفاق صورة الجودة'}</button>` : '',
                r.status === 'quality_review' || r.status === 'ready'
                  ? `<button type="button" class="button button-quiet" data-wk-action="quality" data-wk-id="${escapeHtmlSafe(r.id)}" data-wk-ver="${escapeHtmlSafe(r.version ?? 1)}">مراجعة الجودة</button>` : '',
                `<button type="button" class="button button-quiet" data-wk-action="deadline" data-wk-id="${escapeHtmlSafe(r.id)}" data-wk-ver="${escapeHtmlSafe(r.version ?? 1)}" data-wk-deadline="${escapeHtmlSafe(r.deliveryDeadline ?? '')}">موعد التسليم</button>`,
                `<button type="button" class="button button-quiet" data-wk-action="urgency" data-wk-id="${escapeHtmlSafe(r.id)}" data-wk-ver="${escapeHtmlSafe(r.version ?? 1)}" data-wk-urgent="${r.isUrgent ? 'false' : 'true'}">${r.isUrgent ? 'إلغاء العاجل' : 'تعيين عاجل'}</button>`,
                !r.onHold && r.deliveryDeadline
                  ? `<button type="button" class="button button-quiet" data-wk-action="hold" data-wk-id="${escapeHtmlSafe(r.id)}" data-wk-ver="${escapeHtmlSafe(r.version ?? 1)}">طلب توقف</button>`
                  : '',
                r.pendingHold && isWorkshopAdmin
                  ? `<button type="button" class="button button-primary" data-wk-hold-decide="approve" data-wk-hold-id="${escapeHtmlSafe(r.pendingHold.id)}" data-wk-id="${escapeHtmlSafe(r.id)}" data-wk-ver="${escapeHtmlSafe(r.version ?? 1)}">اعتماد التأجيل</button>`
                    + `<button type="button" class="button button-quiet" data-wk-hold-decide="reject" data-wk-hold-id="${escapeHtmlSafe(r.pendingHold.id)}" data-wk-id="${escapeHtmlSafe(r.id)}" data-wk-ver="${escapeHtmlSafe(r.version ?? 1)}">رفض التأجيل</button>`
                  : ''
              ].filter(Boolean).join('') : '';
              const reconciliationActions=isWorkshopAdmin ? (r.material_issues ?? []).filter(i=>i.status==='open').map(i=>
                `<button type="button" class="button button-quiet" data-wk-action="issue-reconcile" data-wk-id="${escapeHtmlSafe(i.id)}" data-wk-material="${escapeHtmlSafe(i.materialName)}">تسوية ${escapeHtmlSafe(i.materialName)}</button>`).join('') : '';
              const stateActions = ['queued', 'approved'].includes(r.status)
                ? (!window.madarPreviewMode || isWorkshopAdmin ? '<button type="button" class="button button-quiet" data-wk-action="assign" data-wk-id="' + escapeHtmlSafe(r.id) + '" data-wk-ver="' + escapeHtmlSafe(r.version ?? 1) + '">تعيين عامل</button>' : '') +
                  '<button type="button" class="button button-primary" data-wk-action="' + (r.received_at ? 'start' : 'accept') + '" data-wk-id="' + escapeHtmlSafe(r.id) + '" data-wk-ver="' + escapeHtmlSafe(r.version ?? 1) + '">' + (r.received_at ? 'بدء التصنيع وصرف الخامات' : 'استلام') + '</button>' +
                  (isWorkshopAdmin ? '<button type="button" class="button button-quiet" data-wk-action="cancel" data-wk-id="' + escapeHtmlSafe(r.id) + '" data-wk-ver="' + escapeHtmlSafe(r.version ?? 1) + '" data-wk-phase="before">إلغاء ورد</button>' : '')
                : r.status === 'in_progress'
                  ? '<button type="button" class="button button-quiet" data-wk-timer="' + escapeHtmlSafe(r.id) + '" data-wk-ver="' + escapeHtmlSafe(r.version ?? 1) + '">المؤقت</button>' +
                    '<button type="button" class="button button-quiet" data-wk-stage="' + escapeHtmlSafe(r.id) + '" data-wk-ver="' + escapeHtmlSafe(r.version ?? 1) + '">المراحل</button>' +
                    '<button type="button" class="button button-primary" data-wk-action="complete" data-wk-id="' + escapeHtmlSafe(r.id) + '" data-wk-ver="' + escapeHtmlSafe(r.version ?? 1) + '">إنهاء</button>' +
                    (isWorkshopAdmin ? '<button type="button" class="button button-quiet" data-wk-action="cancel" data-wk-id="' + escapeHtmlSafe(r.id) + '" data-wk-ver="' + escapeHtmlSafe(r.version ?? 1) + '" data-wk-phase="after">إلغاء وتسوية</button>' : '')
                  : r.status === 'ready'
                    ? (!window.madarPreviewMode || isWorkshopAdmin ? '<button type="button" class="button button-primary" data-wk-action="deliver" data-wk-id="' + escapeHtmlSafe(r.id) + '" data-wk-ver="' + escapeHtmlSafe(r.version ?? 1) + '" data-wk-qty="' + escapeHtmlSafe(r.accepted_scope?.quantity ?? 1) + '">تأكيد التسليم</button>' : '') +
                      (isWorkshopAdmin ? '<button type="button" class="button button-quiet" data-wk-action="cancel" data-wk-id="' + escapeHtmlSafe(r.id) + '" data-wk-ver="' + escapeHtmlSafe(r.version ?? 1) + '" data-wk-phase="after">إلغاء وتسوية</button>' : '')
                    : '—';
              const previewCostAction=window.madarPreviewMode && isWorkshopAdmin && ['ready','delivered'].includes(r.status) && r.previewEstimatedCostPiasters!=null && !r.previewFinalCost
                ? `<button type="button" class="button button-quiet" data-wk-action="preview-cost" data-wk-id="${escapeHtmlSafe(r.id)}" data-wk-ver="${escapeHtmlSafe(r.version ?? 1)}">اعتماد تكلفة المعاينة</button>` : '';
              const previewProgress=window.madarPreviewMode ? `<small>${(r.production_items||[]).map(i=>`${escapeHtmlSafe(i.description)} ${escapeHtmlSafe(i.good||0)}/${escapeHtmlSafe(i.required)}`).join(' · ')}</small>` : '';
              return `<tr><td data-col-key="displayNumber">${escapeHtmlSafe(r.display_number)}</td><td data-col-key="description">${escapeHtmlSafe(r.accepted_scope?.itemDescription ?? '—')}${previewProgress}</td><td data-col-key="quantity">${escapeHtmlSafe(r.accepted_scope?.quantity ?? '—')}</td><td data-col-key="employee">${escapeHtmlSafe(r.employee_name ?? 'غير معين')}</td><td data-col-key="status"><span class="badge">${escapeHtmlSafe(r.status)}</span>${r.shipment ? `<small>${escapeHtmlSafe(r.shipment.carrierName)} · ${escapeHtmlSafe(r.shipment.trackingNumber || 'بدون تتبع')} · تكلفة ${fmtEgp(r.shipment.costPiasters)} · تحصيل معلن ${fmtEgp(r.shipment.collectedPiasters)}</small>` : ''}</td><td data-col-key="deadline">${deadlineCell}</td><td data-col-key="priority">${priorityCell}</td><td data-col-key="actions"><div class="v3-toolbar">${planActions}${reconciliationActions}${stateActions}${previewCostAction}</div></td></tr>`;
            }).join('') : '<tr><td colspan="8">لا توجد أوامر مطابقة.</td></tr>'}
          </tbody>
        </table></div>
        ${isWorkshopAdmin ? `
        <div class="panel-head v3-section-gap"><div><p class="eyebrow">المصروفات الإضافية وتوزيع التكلفة</p><h3>تكاليف إضافية (${extraCosts.length})</h3></div></div>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>أمر الورشة</th><th>التصنيف</th><th>المبلغ</th><th>نصيب العميل</th><th>نصيب الشركة / أثر الربح</th><th>الفاتورة الإضافية</th><th>إجراء</th></tr></thead>
          <tbody>
            ${extraCosts.length ? extraCosts.map((ec) => `<tr>
              <td>${escapeHtmlSafe(ec.workOrderNumber ?? '—')}</td>
              <td>${escapeHtmlSafe(ec.category ?? '—')}</td>
              <td>${fmtEgp(ec.amountPiasters)}</td>
              <td>${ec.approved ? fmtEgp(ec.customerSharePiasters ?? 0) : 'بانتظار الاعتماد'}</td>
              <td>${ec.approved ? `${fmtEgp(ec.companySharePiasters ?? 0)} <span class="muted">(الأثر ${fmtEgp(ec.profitImpactPiasters ?? 0)})</span>` : '—'}</td>
              <td>${ec.additionalInvoiceId ? `${escapeHtmlSafe(ec.additionalInvoiceNumber ?? '—')} <button type="button" class="button button-quiet" data-ec-pdf="${escapeHtmlSafe(ec.additionalInvoiceId)}" data-ec-number="${escapeHtmlSafe(ec.additionalInvoiceNumber ?? '')}">PDF</button>` : '—'}</td>
              <td>${ec.approved ? 'تم الاعتماد' : ec.rejected ? `مرفوض: ${escapeHtmlSafe(ec.rejectionReason ?? '—')}` :
                `<button type="button" class="button button-primary" data-ec-approve="${escapeHtmlSafe(ec.id)}" data-ec-amount="${escapeHtmlSafe(ec.amountPiasters ?? 0)}">اعتماد وتوزيع</button>
                 <button type="button" class="button button-quiet" data-ec-reject="${escapeHtmlSafe(ec.id)}">رفض</button>`}</td>
            </tr>`).join('') : '<tr><td colspan="7">لا توجد مصروفات إضافية مسجلة.</td></tr>'}
          </tbody>
        </table></div>` : ''}
      </section>`;
    document.querySelector('#wk-status-filter')?.addEventListener('change', (e) => renderWorkshopConsole(e.target.value));
    document.querySelector('#wk-open-changes')?.addEventListener('click', () => { state.v5InitialTab = 'changes'; void openResolvedSection('v5-workflows'); });
    document.querySelector('#wk-open-defects')?.addEventListener('click', () => { state.v5InitialTab = 'defects'; void openResolvedSection('v5-workflows'); });
    void applySavedTablePrefs('workshop_orders', content.querySelector('[data-pref-table="workshop_orders"]'));
    void appendWorkshopErpPanels(content, erpPanelContext());
    document.querySelector('#wk-new-extra-cost')?.addEventListener('click', () => {
      if (!rows.length) { showToast('لا توجد أوامر ورشة لتسجيل مصروف عليها.', true); return; }
      openSimpleActionDialog({
        title: 'تسجيل مصروف إضافي على أمر ورشة', submitLabel: 'تسجيل المصروف',
        fields: [
          { name: 'workOrderId', label: 'أمر الورشة', type: 'select', options: rows.map((r) => ({ value: r.id, label: `${r.display_number} · ${r.status}` })) },
          { name: 'category', label: 'التصنيف / السبب', type: 'text', placeholder: 'نقل خاص / خامة إضافية' },
          { name: 'amountEgp', label: 'المبلغ (ج.م)', type: 'number', placeholder: '150' }
        ],
        onSubmit: async (vals) => {
          const amountPiasters = Math.round(Number(vals.amountEgp) * 100);
          if (!Number.isSafeInteger(amountPiasters) || amountPiasters < 0) throw new Error('المبلغ لازم يكون رقمًا صحيحًا.');
          await submitV3SyncOperation('workshop.extra-cost.submit', 'workshop_order', vals.workOrderId, {
            category: String(vals.category || '').trim(),
            amountPiasters
          });
          showToast('تم تسجيل المصروف الإضافي بانتظار اعتماد الإدارة المالية.');
          await renderWorkshopConsole(statusFilter);
        }
      });
    });
    document.querySelector('#wk-cut-plan')?.addEventListener('click', () => {
      if (!workshopMaterials.length) { showToast('لا توجد خامات نشطة لتخطيط القص.', true); return; }
      document.querySelectorAll('.modal-backdrop').forEach((el) => el.remove());
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop';
      const dialog = document.createElement('div');
      dialog.className = 'modal-card';
      const matOptions = workshopMaterials.map((m) => '<option value="' + escapeHtmlSafe(m.id) + '">' + escapeHtmlSafe(`${m.code} · ${m.name}`) + '</option>').join('');
      const cutPartRow = (number) => '<div class="form-grid full" data-cut-part>' +
        '<label><span>اسم القطعة</span><input data-field="id" class="input" required value="PART-' + number + '"></label>' +
        '<label><span>العرض (مم)</span><input data-field="width" class="input" type="number" min="1" required value="400"></label>' +
        '<label><span>الطول (مم)</span><input data-field="length" class="input" type="number" min="1" required value="600"></label>' +
        '<label><span>الكمية</span><input data-field="quantity" class="input" type="number" min="1" required value="4"></label>' +
        '<span class="muted">اتجاه القطعة ثابت</span>' +
        '<button type="button" class="button button-quiet" data-remove-cut-part>حذف القطعة</button></div>';
      let nextCutPart = 2;
      dialog.innerHTML =
        '<form class="form-grid" id="wk-cut-form">' +
          '<h3 class="full">تخطيط قص الألواح (مراجعة هندسية SVG + DXF R12)</h3>' +
          '<label class="full"><span>الخامة</span><select name="materialId" class="input">' + matOptions + '</select></label>' +
          '<label><span>عرض اللوح (مم)</span><input name="sheetW" class="input" type="number" min="1" required value="1220"></label>' +
          '<label><span>طول اللوح (مم)</span><input name="sheetL" class="input" type="number" min="1" required value="2440"></label>' +
          '<label><span>عدد الألواح</span><input name="sheetQty" class="input" type="number" min="1" required value="1"></label>' +
          '<label><span>سُمك الشفرة Kerf (مم)</span><input name="kerfMm" class="input" type="number" min="0" value="3"></label>' +
          '<div class="full" data-cut-parts>' + cutPartRow(1) + '</div>' +
          '<button type="button" class="button button-quiet full" data-add-cut-part>إضافة مقاس آخر</button>' +
          '<p class="inline-error full" data-role="err" hidden></p>' +
          '<div class="v3-toolbar full">' +
            '<button type="submit" class="button button-primary">حساب ومعاينة القص</button>' +
            '<button type="button" class="button button-quiet" data-role="cancel">إغلاق</button>' +
          '</div>' +
        '</form>' +
        '<div id="wk-cut-result" class="v3-section-gap"></div>';
      backdrop.append(dialog);
      document.body.append(backdrop);
      dialog.querySelector('[data-role="cancel"]').addEventListener('click', () => backdrop.remove());
      const cutParts = dialog.querySelector('[data-cut-parts]');
      dialog.querySelector('[data-add-cut-part]').addEventListener('click', () => {
        cutParts.insertAdjacentHTML('beforeend', cutPartRow(nextCutPart++));
      });
      cutParts.addEventListener('click', (event) => {
        const remove = event.target.closest('[data-remove-cut-part]');
        if (remove && cutParts.querySelectorAll('[data-cut-part]').length > 1) remove.closest('[data-cut-part]').remove();
      });
      dialog.querySelector('#wk-cut-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = dialog.querySelector('[data-role="err"]');
        const resHost = dialog.querySelector('#wk-cut-result');
        errEl.hidden = true;
        resHost.innerHTML = '<p class="muted">جاري توليد المخطط...</p>';
        try {
          const fd = new FormData(e.target);
          const materialId = String(fd.get('materialId'));
          const payload = {
            kerfMm: Number(fd.get('kerfMm') || 0),
            sheets: [{
              materialId,
              widthMm: Number(fd.get('sheetW')),
              lengthMm: Number(fd.get('sheetL')),
              quantity: Number(fd.get('sheetQty'))
            }],
            offcuts: [],
            parts: Array.from(cutParts.querySelectorAll('[data-cut-part]'), (row) => ({
              partId: row.querySelector('[data-field="id"]').value.trim(), materialId,
              widthMm: Number(row.querySelector('[data-field="width"]').value),
              lengthMm: Number(row.querySelector('[data-field="length"]').value),
              quantity: Number(row.querySelector('[data-field="quantity"]').value),
              allowRotation: false
            }))
          };
          const plan = await apiRequest('/api/v3/workshop/cut-plans/propose', { method: 'POST', body: JSON.stringify(payload) });
          const previews = plan.previews ?? [];
          const dxfs = plan.dxfReviewFiles ?? [];
          resHost.innerHTML = '<p class="muted">معاينة هندسية فقط (مم) — يلزم التحقق قبل التشغيل الفعلي.</p>';
          previews.forEach((svg, idx) => {
            const box = document.createElement('div');
            box.className = 'panel v3-section-gap';
            const img = document.createElement('img');
            img.alt = `مخطط لوح ${idx + 1}`;
            img.className = 'cut-plan-preview';
            img.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
            box.append(img);
            const remainder = document.createElement('p');
            const sheet = plan.sheets?.[idx];
            remainder.textContent = sheet?.remainderDisposition === 'scrap'
              ? 'استخدام 85% أو أكثر، باقي اللوح هالك حسب سياسة التسعير.'
              : 'بواقي مستطيلة للمراجعة: ' + (sheet?.remainderCandidates ?? []).map((r) =>
                `${r.widthMm} × ${r.lengthMm} مم عند (${r.xMm}, ${r.yMm})`).join(' ، ');
            box.append(remainder);
            if (dxfs[idx]) {
              const dl = document.createElement('a');
              dl.className = 'button button-quiet';
              dl.textContent = `تحميل DXF R12 (لوح ${idx + 1})`;
              dl.href = URL.createObjectURL(new Blob([dxfs[idx]], { type: 'application/dxf' }));
              dl.download = `cut-sheet-${idx + 1}.dxf`;
              box.append(dl);
            }
            resHost.append(box);
          });
        } catch (err) {
          resHost.innerHTML = '';
          errEl.textContent = err.message || 'تعذر توليد مخطط القص.';
          errEl.hidden = false;
        }
      });
    });
    content.querySelectorAll('[data-wk-timer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-wk-timer');
        const ver = Number(btn.getAttribute('data-wk-ver')) || 1;
        openSimpleActionDialog({
          title: 'مؤقت تشغيل أمر الورشة', submitLabel: 'تنفيذ',
          fields: [{ name: 'op', label: 'إجراء المؤقت', type: 'select', options: [
            { value: 'workshop.session.start', label: 'بدء المؤقت' },
            { value: 'workshop.session.pause', label: 'إيقاف مؤقت' },
            { value: 'workshop.session.resume', label: 'استئناف المؤقت' }
          ] }],
          onSubmit: async (vals) => {
            await submitV3SyncOperation(vals.op, 'workshop_order', id, {}, ver);
            showToast('تم تحديث حالة المؤقت.');
            await renderWorkshopConsole(statusFilter);
          }
        });
      });
    });
    content.querySelectorAll('[data-wk-stage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-wk-stage');
        const ver = Number(btn.getAttribute('data-wk-ver')) || 1;
        openSimpleActionDialog({
          title: 'إدارة مراحل الإنتاج', submitLabel: 'تنفيذ',
          fields: [
            { name: 'stageName', label: 'المرحلة', type: 'select', options: [
              { value: 'design', label: 'التصميم (design)' },
              { value: 'cut', label: 'القص (cut)' },
              { value: 'assembly', label: 'التجميع (assembly)' },
              { value: 'finishing', label: 'التشطيب (finishing)' },
              { value: 'packaging', label: 'التغليف (packaging)' }
            ] },
            { name: 'op', label: 'الإجراء', type: 'select', options: [
              { value: 'workshop.stage.start', label: 'بدء المرحلة' },
              { value: 'workshop.stage.complete', label: 'إنهاء المرحلة' }
            ] }
          ],
          onSubmit: async (vals) => {
            await submitV3SyncOperation(vals.op, 'workshop_order', id, { stageName: vals.stageName }, ver);
            showToast('تم تحديث مرحلة الإنتاج.');
            await renderWorkshopConsole(statusFilter);
          }
        });
      });
    });
    content.querySelectorAll('[data-wk-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const action = btn.getAttribute('data-wk-action');
        const id = btn.getAttribute('data-wk-id');
        const ver = Number(btn.getAttribute('data-wk-ver')) || 1;
        if(['cut-plan-save','cut-plan-review','cut-plan-reject'].includes(action)) {
          const order=rows.find(r=>r.id===id);if(!order) return;
          const send=async(command,payload)=>{await submitV3SyncOperation(command,'workshop_order',id,payload,ver);await renderWorkshopConsole(statusFilter);};
          if(action==='cut-plan-save') openWorkshopCutPlanEditor(order,payload=>send('workshop.cut-plan.save',payload));
          if(action==='cut-plan-review') openWorkshopCutPlanReview(order,data.offcutWarehouses||[],isWorkshopAdmin,send);
          if(action==='cut-plan-reject') openSimpleActionDialog({title:'رفض مخطط القص',fields:[{name:'reason',label:'سبب الرفض',type:'text'}],submitLabel:'تأكيد الرفض',
            onSubmit:v=>send('workshop.cut-plan.reject',{planId:order.saved_cut_plan.id,reason:v.reason})});
          return;
        }
        if (['production','production-scope','rework-cost','production-excess'].includes(action)) {
          const currentOrder=rows.find(r=>r.id===id);
          if (!currentOrder) return;
          const items=currentOrder.production_items||[], cycles=currentOrder.production_cycles||[];
          const itemOptions=items.map(i=>({value:i.id,label:`${i.description} · مطلوب ${i.quantity} · سليم ${i.good}`}));
          const reasonField={name:'reason',label:'سبب التسجيل',type:'text'};
          let fields, command, build;
          if (action==='production') {
            fields=[{name:'quoteItemId',label:'المنتج',type:'select',options:itemOptions},
              {name:'kind',label:'الإجراء',type:'select',options:[{value:'produced',label:'إنتاج سليم جديد'},{value:'rework_open',label:'فتح إعادة تصنيع'},{value:'rework_close',label:'إغلاق إعادة تصنيع'}]},
              {name:'quantity',label:'الكمية',type:'number'},
              {name:'cycleId',label:'دورة الإغلاق فقط',type:'select',options:[{value:'',label:'غير مطبق'},...cycles.filter(c=>!c.closed).map(c=>({value:c.cycleId,label:`${c.cycleId} · ${c.quantity}`}))]},reasonField];
            command='workshop.production.record'; build=v=>({quoteItemId:v.quoteItemId,kind:v.kind,quantity:v.quantity,reason:v.reason,...(v.kind==='rework_close'?{cycleId:v.cycleId}:{})});
          } else if (action==='production-scope') {
            fields=[{name:'changeOrderId',label:'أمر التغيير',type:'select',options:(currentOrder.production_changes||[]).filter(c=>!c.itemId).map(c=>({value:c.id,label:`${c.id} · ${c.delta}`}))},
              {name:'quoteItemId',label:'المنتج المعتمد',type:'select',options:itemOptions},reasonField];
            command='workshop.production.scope';build=v=>v;
          } else if (action==='production-excess') {
            fields=[{name:'eventId',label:'زيادة الإنتاج',type:'select',options:(currentOrder.production_excess||[]).map(e=>({value:e.eventId,label:`${e.quantity} · ${e.eventId}`}))},reasonField];
            command='workshop.production.excess.review';build=v=>v;
          } else if (action==='rework-cost') {
            fields=[{name:'cycleId',label:'دورة مكتملة',type:'select',options:cycles.filter(c=>c.closed&&!c.reviewed).map(c=>({value:c.cycleId,label:`${c.cycleId} · ${c.quantity}`}))},
              {name:'allocationId',label:'معرّف تحميل التكلفة الفعلي، أو فارغ لاعتماد عدم وجود تكلفة إضافية',type:'text',required:false},reasonField];
            command='workshop.rework.cost.review';build=v=>v;
          }
          openSimpleActionDialog({title:'تسجيل وتسوية الورشة',fields,submitLabel:'حفظ',onSubmit:async v=>{
            await submitV3SyncOperation(command,'workshop_order',id,build(v),ver);await renderWorkshopConsole(statusFilter);
          }});
          return;
        }
        if (action === 'issue-reconcile') {
          openSimpleActionDialog({title:'تسوية '+(btn.dataset.wkMaterial || 'الخامة'),submitLabel:'اعتماد التسوية',fields:[
            {name:'consumed',label:'المستهلك بوحدة الخامة',type:'number',value:'0'},
            {name:'scrap',label:'الهالك بوحدة الخامة',type:'number',value:'0'},
            {name:'returned',label:'المرتجع الكامل بوحدة الخامة',type:'number',value:'0'},
            {name:'offcutIds',label:'معرّفات البواقي المرحلة مفصولة بفاصلة',type:'text',required:false},
            ...(window.madarPreviewMode ? [
              {name:'offcutWidth',label:'عرض باقي مستطيل تجريبي بالملم (اختياري)',type:'number',required:false},
              {name:'offcutLength',label:'طول الباقي بالملم',type:'number',required:false},
              {name:'offcutX',label:'إحداثي X من أول اللوح بالملم',type:'number',value:'0',required:false},
              {name:'offcutY',label:'إحداثي Y من أول اللوح بالملم',type:'number',value:'0',required:false}
            ] : []),
            {name:'reason',label:'سبب التسوية',type:'text'}],onSubmit:async v=>{
              await submitV3SyncOperation('workshop.material-issue.reconcile','workshop_material_issue',id,{
                consumed:v.consumed,scrap:v.scrap,returned:v.returned,reason:v.reason,
                offcutIds:String(v.offcutIds || '').split(',').map(s=>s.trim()).filter(Boolean),
                ...(window.madarPreviewMode && (v.offcutWidth || v.offcutLength) ? {previewOffcut:{
                  width:v.offcutWidth,length:v.offcutLength,x:v.offcutX||0,y:v.offcutY||0}} : {})
              },ver);
              await renderWorkshopConsole(statusFilter);
            }});
          return;
        }
        if (action === 'quality-photo') {
          if (window.madarPreviewMode) {
            try {
              await submitV3SyncOperation('workshop.preview.quality-photo','workshop_order',id,{},ver);
              showToast('أضيفت صورة صناعية للمعاينة المحلية فقط.');
              await renderWorkshopConsole(statusFilter);
            } catch(error) { showToast(error.message,true); }
            return;
          }
          openSimpleActionDialog({
            title: 'إرفاق صورة الجودة النهائية', submitLabel: 'رفع الصورة',
            fields: [{ name: 'photo', label: 'صورة الجودة', type: 'file' }],
            onSubmit: async ({ photo }) => {
              if (!(photo instanceof File) || !['image/jpeg','image/png','image/webp'].includes(photo.type)) {
                throw new Error('اختار صورة JPEG أو PNG أو WebP.');
              }
              await uploadLinkedFile(photo, 'workshop_order', id, 'quality_final');
              showToast('تم ربط الصورة. راجع سلامة الملف قبل اعتماد الجودة.');
              await renderWorkshopConsole(statusFilter);
            }
          });
          return;
        }
        if (action === 'preview-cost' && window.madarPreviewMode) {
          openSimpleActionDialog({title:'اعتماد تكلفة المعاينة',submitLabel:'اعتماد التكلفة',
            note:'أدخل تكلفة التشغيل وباقي المصروفات الفعلية بما فيها تكلفة الشحن. تكلفة الخامات من التسوية المحفوظة.',
            fields:[{name:'otherCost',label:'التكاليف الأخرى بالجنيه',type:'number'},
              {name:'reason',label:'سبب اعتماد التكلفة',type:'text'}],onSubmit:async v=>{
                await submitV3SyncOperation('workshop.preview.cost-approve','workshop_order',id,
                  {otherCostPiasters:Math.round(Number(v.otherCost)*100),reason:v.reason},ver);
                await renderWorkshopConsole(statusFilter);
              }});
          return;
        }
        if (action === 'quality') {
          let links;
          try {
            links=(await apiRequest('/api/v3/files/links?entityType=workshop_order&entityId='+encodeURIComponent(id))).links ?? [];
          } catch (error) { showToast(error.message || 'تعذر تحميل صور الجودة.',true); return; }
          const photos=links.filter(f=>f.role==='quality_final' && f.downloadable);
          openSimpleActionDialog({
            title: 'مراجعة جودة أمر الورشة', submitLabel: 'حفظ قرار الجودة',
            fields: [
              { name: 'decision', label: 'القرار', type: 'select', options: [
                { value: 'approved', label: 'اعتماد الجودة' }, { value: 'rework', label: 'إعادة التشغيل' }
              ] },
              { name: 'photoFileId', label:'صورة الجودة المراجعة',type:'select',required:false,options:[
                {value:'',label:'اختر صورة معتمدة'},...photos.map(f=>({value:f.fileId,label:f.displayName || 'صورة جودة'}))] },
              { name: 'reason', label: 'سبب القرار', type: 'text' }
            ],
            onSubmit: async (values) => {
              if (values.decision==='approved' && !values.photoFileId) throw new Error('اختر صورة جودة تم فحصها أولًا.');
              await submitV3SyncOperation('workshop.quality.decide', 'workshop_order', id,
                { decision: values.decision, reason: String(values.reason || '').trim(),
                  ...(values.photoFileId ? {photoFileId:values.photoFileId} : {}) }, ver);
              showToast('تم تسجيل قرار الجودة.');
              await renderWorkshopConsole(statusFilter);
            }
          });
          const qualityForm=document.querySelector('.modal-card form');
          if (qualityForm && photos.length) {
            const view=document.createElement('button'); view.type='button'; view.className='button button-quiet'; view.textContent=window.madarPreviewMode?'عرض الصورة الصناعية':'تنزيل الصورة المختارة للمراجعة';
            view.addEventListener('click',async()=>{
              const selected=photos.find(f=>f.fileId===qualityForm.querySelector('[name="photoFileId"]').value);
              if (!selected) { showToast('اختر الصورة أولًا.',true); return; }
              try {
                if(window.madarPreviewMode) {
                  const image=document.createElement('img');image.alt='صورة جودة صناعية';
                  image.src=window.madarPreviewQualityImage(selected.fileId,id);image.style.maxWidth='100%';
                  qualityForm.append(image);
                } else await downloadLinkedFile(selected,'workshop_order',id);
              } catch (error) { showToast(error.message,true); }
            });
            qualityForm.append(view);
          }
          return;
        }
        if (action === 'deadline') {
          openSimpleActionDialog({
            title: 'تحديد موعد تسليم أمر الورشة', submitLabel: 'حفظ الموعد',
            fields: [{ name: 'deliveryDeadline', label: 'موعد التسليم (اتركه فارغًا لإلغاء الموعد)', type: 'date', value: btn.getAttribute('data-wk-deadline') || '', required: false }],
            onSubmit: async (values) => {
              const deliveryDeadline = String(values.deliveryDeadline || '').trim() || null;
              await submitV3SyncOperation('workshop.order.deadline.set', 'workshop_order', id, { workOrderId: id, deliveryDeadline }, ver);
              showToast('تم تحديث موعد تسليم الأمر.');
              await renderWorkshopConsole(statusFilter);
            }
          });
          return;
        }
        if (action === 'urgency') {
          const isUrgent = btn.getAttribute('data-wk-urgent') === 'true';
          try {
            await submitV3SyncOperation('workshop.order.urgency.change', 'workshop_order', id, { workOrderId: id, isUrgent }, ver);
            showToast(isUrgent ? 'تم تعيين الطلب كعاجل.' : 'تم إلغاء أولوية العاجل.');
            await renderWorkshopConsole(statusFilter);
          } catch (err) {
            alert(err.message || 'تعذر تغيير أولوية الأمر.');
          }
          return;
        }
        if (action === 'hold') {
          openSimpleActionDialog({
            title: 'طلب توقف/تأجيل بطلب العميل', submitLabel: 'رفع الطلب للمالك',
            note: 'يُسجَّل السبب والمدة ويُقترح موعد جديد، ولا يُطبَّق التأجيل إلا بعد اعتماد المالك.',
            fields: [
              { name: 'reason', label: 'سبب التوقف', type: 'text', placeholder: 'مثال: العميل طلب تأجيل التسليم' },
              { name: 'holdDays', label: 'عدد أيام التأجيل المقترحة', type: 'number', value: '3' }
            ],
            onSubmit: async (values) => {
              await submitV3SyncOperation('workshop.order.hold.request', 'workshop_order', id, {
                workOrderId: id,
                reason: String(values.reason || '').trim(),
                holdDays: Number(values.holdDays)
              }, ver);
              showToast('تم تسجيل طلب التوقف ورفع الموعد المقترح لاعتماد المالك.');
              await renderWorkshopConsole(statusFilter);
            }
          });
          return;
        }
        if (action === 'assign') {
          if (!assignableEmployees.length) { showToast('تعذر تحميل قائمة الموظفين النشطين.', true); return; }
          openSimpleActionDialog({
            title: 'تعيين عامل لأمر الورشة', submitLabel: 'حفظ التعيين',
            fields: [{ name: 'employeeId', label: 'العامل النشط', type: 'select', options: assignableEmployees.map((employee) => ({ value: employee.id, label: `${employee.code} · ${employee.name}` })) }],
            onSubmit: async (values) => {
              await submitV3SyncOperation('workshop.order.assign', 'workshop_order', id, { workOrderId: id, employeeId: values.employeeId }, ver);
              await renderWorkshopConsole(statusFilter);
            }
          });
          return;
        }
        if (action === 'deliver') {
          const defaultQty = btn.getAttribute('data-wk-qty') || '1';
          const deliveryItems = rows.find(r => r.id === id)?.production_items ?? [];
          openSimpleActionDialog({
            title: 'تأكيد تسليم أمر الورشة',
            submitLabel: 'اعتماد التسليم',
            note: 'التسليم منفصل عن التحصيل المالي (يُسمح بالتسليم حتى مع وجود مديونية). صورة الجودة النهائية مطلوبة افتراضيًا قبل الإغلاق.',
            fields: [
              ...(deliveryItems.length ? deliveryItems.map((item, i) => ({ name: 'deliveredItem' + i,
                label: 'كمية ' + item.description, type: 'number', value: item.required || item.quantity, required: true })) :
                [{ name: 'deliveredQuantity', label: 'الكمية المسلّمة', type: 'number', value: defaultQty, required: true }]),
              { name: 'customerAccepted', label: 'استلام وقبول العميل / الناقل', type: 'select', options: [{ value: 'true', label: 'نعم — تم الاستلام' }, { value: 'false', label: 'لا — تسليم قيد المراجعة' }] },
              { name: 'shipmentMethod', label: 'طريقة التسليم', type: 'select', options: [{ value: 'pickup', label: 'استلام من الورشة' }, { value: 'carrier', label: 'شركة شحن' }] },
              { name: 'carrierName', label: 'شركة الشحن عند اختيارها', type: 'text' },
              { name: 'carrierCost', label: 'تكلفة الشحن بالجنيه', type: 'number' },
              { name: 'carrierCollected', label: 'المبلغ المحصل للشحن بالجنيه (يسجل النقد منفصلًا)', type: 'number' },
              { name: 'trackingNumber', label: 'رقم التتبع إن توفر', type: 'text' }
            ],
            onSubmit: async (values) => {
              const payload = {
                deliveredQuantity: String(values.deliveredQuantity || defaultQty).trim(),
                customerAccepted: values.customerAccepted !== 'false'
              };
              if (deliveryItems.length) {
                payload.deliveredItems = deliveryItems.map((item, i) => ({ quoteItemId: item.id, quantity: String(values['deliveredItem' + i] ?? '').trim() }));
                const scaled = value => { const m = /^(\d{1,10})(?:\.(\d{1,4}))?$/.exec(value); if (!m) throw new Error('كمية التسليم غير صالحة.'); return BigInt(m[1]) * 10000n + BigInt((m[2] || '').padEnd(4, '0')); };
                const total = payload.deliveredItems.reduce((sum, item) => sum + scaled(item.quantity), 0n);
                payload.deliveredQuantity = `${total / 10000n}.${String(total % 10000n).padStart(4, '0')}`;
              }
              const fileId = String(values.evidenceFileId || '').trim();
              if (values.shipmentMethod === 'carrier') payload.shipment = {
                method: 'carrier', carrierName: String(values.carrierName || '').trim(),
                costPiasters: Math.round(Number(values.carrierCost) * 100),
                collectedPiasters: Math.round(Number(values.carrierCollected) * 100),
                trackingNumber: String(values.trackingNumber || '').trim() || null
              };
              if (fileId) payload.evidenceFileId = fileId;
              await submitV3SyncOperation('workshop.delivery.confirm', 'workshop_order', id, payload, ver);
              showToast('تم تأكيد تسليم الأمر بنجاح.');
              await renderWorkshopConsole(statusFilter);
            }
          });
          return;
        }
        if (action === 'cancel') {
          const phase = btn.getAttribute('data-wk-phase') === 'before' ? 'before' : 'after';
          const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
          openSimpleActionDialog({
            title: phase === 'before' ? 'إلغاء أمر قبل البدء (رد كامل)' : 'إلغاء أمر بعد البدء (تسوية واحتفاظ بالمدفوع)',
            submitLabel: 'تأكيد الإلغاء والتسوية',
            note: phase === 'before'
              ? 'قبل البدء: يُرد 100% من المدفوع بسند عكسي وتُحرر البواقي المحجوزة وتُلغى الفاتورة المرتبطة.'
              : 'بعد البدء: يُحتفظ بجميع المدفوعات دون رد نقدي، وتُصفّى المديونية المتبقية إلى صفر بتسوية موثقة.',
            fields: [
              { name: 'cancellationDate', label: 'تاريخ الإلغاء والتسوية', type: 'date', value: today, required: true },
              { name: 'reason', label: 'سبب الإلغاء (مطلوب للتدقيق)', type: 'text', required: true, placeholder: 'مثال: طلب العميل إلغاء الأمر' }
            ],
            onSubmit: async (values) => {
              const res = await submitV3SyncOperation('workshop.order.cancel', 'workshop_order', id, {
                cancellationDate: String(values.cancellationDate || today),
                reason: String(values.reason || '').trim()
              }, ver);
              const d = res?.details ?? res;
              showToast(d?.phase === 'after_start'
                ? `تم الإلغاء بعد البدء: احتفاظ بـ ${fmtEgp(d.retainedPiasters ?? 0)} وتصفية متبقي ${fmtEgp(d.waivedRemainingPiasters ?? 0)}.`
                : `تم الإلغاء قبل البدء: رد ${fmtEgp(d?.refundedPiasters ?? 0)} وتحرير ${d?.releasedOffcutsCount ?? 0} بواقي.`);
              await renderWorkshopConsole(statusFilter);
            }
          });
          return;
        }
        const cmd = action === 'accept' ? 'workshop.order.accept' : action === 'start' ? 'workshop.order.start' : 'workshop.order.complete';
        try {
          await submitV3SyncOperation(cmd, 'workshop_order', id, { workOrderId: id }, ver);
          await renderWorkshopConsole(statusFilter);
        } catch (err) {
          alert(err.message || 'تعذر تنفيذ إجراء أمر الورشة.');
        }
      });
    });
    content.querySelectorAll('[data-wk-hold-decide]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const decision = btn.getAttribute('data-wk-hold-decide');
        const holdId = btn.getAttribute('data-wk-hold-id');
        const id = btn.getAttribute('data-wk-id');
        const ver = Number(btn.getAttribute('data-wk-ver')) || 1;
        openSimpleActionDialog({
          title: decision === 'approve' ? 'اعتماد تأجيل موعد التسليم' : 'رفض طلب تأجيل التسليم',
          submitLabel: decision === 'approve' ? 'اعتماد التأجيل' : 'رفض الطلب',
          fields: [{ name: 'note', label: 'ملاحظة القرار (اختيارية)', type: 'text', required: false }],
          onSubmit: async (values) => {
            const note = String(values.note || '').trim();
            await submitV3SyncOperation('workshop.order.hold.decide', 'workshop_order', id, {
              holdId, decision, ...(note ? { note } : {})
            }, ver);
            showToast(decision === 'approve' ? 'تم اعتماد الموعد الجديد للتسليم.' : 'تم رفض طلب التأجيل والإبقاء على الموعد الحالي.');
            await renderWorkshopConsole(statusFilter);
          }
        });
      });
    });
    content.querySelectorAll('[data-ec-approve]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ecId = btn.getAttribute('data-ec-approve');
        const maxEgp = (Number(btn.getAttribute('data-ec-amount')) || 0) / 100;
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
        openSimpleActionDialog({
          title: 'اعتماد المصروف الإضافي وتوزيع التكلفة',
          submitLabel: 'اعتماد',
          fields: [
            { name: 'customerShareEgp', label: `نصيب العميل من المبلغ (حتى ${maxEgp.toFixed(2)} ج.م)`, type: 'number', value: '0' },
            { name: 'invoiceDate', label: 'تاريخ الاعتماد / الفاتورة الإضافية', type: 'date', value: today }
          ],
          onSubmit: async (vals) => {
            const customerShare = Math.round(Number(vals.customerShareEgp) * 100);
            const maxPiasters = Number(btn.getAttribute('data-ec-amount')) || 0;
            if (!Number.isSafeInteger(customerShare) || customerShare < 0) throw new Error('نصيب العميل لازم يكون مبلغًا صحيحًا غير سالب.');
            if (customerShare > maxPiasters) throw new Error('نصيب العميل أكبر من قيمة المصروف الإضافي.');
            const response = await submitV3SyncOperation('workshop.extra-cost.approve', 'order_extra_cost', ecId, {
              extraCostId: ecId,
              customerSharePiasters: customerShare,
              invoiceDate: vals.invoiceDate || today
            });
            const d = response?.details;
            showToast(d?.additionalInvoiceDocumentNumber
              ? `تم الاعتماد وإصدار الفاتورة الإضافية ${d.additionalInvoiceDocumentNumber}.`
              : 'تم اعتماد المصروف الإضافي وتحميله على الشركة.');
            await renderWorkshopConsole(statusFilter);
          }
        });
      });
    });
    content.querySelectorAll('[data-ec-pdf]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await downloadInvoicePdf(btn.getAttribute('data-ec-pdf'), btn.getAttribute('data-ec-number'));
        } catch (err) {
          alert(err.message || 'تعذر تحميل ملف الفاتورة الإضافية.');
        } finally {
          btn.disabled = false;
        }
      });
    });
    content.querySelectorAll('[data-ec-reject]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ecId = btn.getAttribute('data-ec-reject');
        openSimpleActionDialog({
          title: 'رفض المصروف الإضافي', submitLabel: 'تأكيد الرفض',
          fields: [{ name: 'reason', label: 'سبب الرفض', type: 'text', placeholder: 'اكتب سبب رفض المصروف الإضافي' }],
          onSubmit: async (values) => {
            await submitV3SyncOperation('workshop.extra-cost.reject', 'order_extra_cost', ecId, { extraCostId: ecId, reason: values.reason });
            showToast('تم رفض المصروف مع حفظ السبب وسجل المراجعة.');
            await renderWorkshopConsole(statusFilter);
          }
        });
      });
    });
  } catch (err) {
    content.innerHTML = `<section class="panel"><h2>أوامر الورشة</h2><p class="inline-error">${escapeHtmlSafe(err.message)}</p></section>`;
  }
}

async function renderHealthCenterConsole() {
  const content = document.querySelector('.content');
  if (!content) return;
  updateBreadcrumb('صحة النظام');
  const createButton = document.querySelector('#create-button');
  if (createButton) createButton.hidden = true;
  content.innerHTML = '<section class="panel"><h2>مركز صحة النظام</h2><p class="muted">جاري الفحص...</p></section>';
  try {
    const data = await apiRequest('/api/v3/admin/health-center');
    let emergency = null;
    try { emergency = await apiRequest('/api/v3/admin/emergency/status'); } catch { emergency = null; }
    const checks = data.checks ?? [];
    content.innerHTML = `
      <section class="panel">
        <div class="panel-head">
          <div><p class="eyebrow">المرحلة 27 · وضع معزول</p><h2>مركز صحة النظام: ${escapeHtmlSafe(data.status)}</h2></div>
          <button type="button" class="button button-quiet" id="hc-refresh">إعادة الفحص</button>
        </div>
        <div class="v3-kpi-grid">
          <article class="v3-kpi-card"><span class="v3-kpi-label">قاعدة البيانات</span><strong class="v3-kpi-value">${escapeHtmlSafe(data.database?.name ?? '—')}</strong></article>
          <article class="v3-kpi-card"><span class="v3-kpi-label">زمن الاستجابة</span><strong class="v3-kpi-value">${escapeHtmlSafe(data.database?.latencyMs ?? 0)} ms</strong></article>
          <article class="v3-kpi-card"><span class="v3-kpi-label">إصدار المخطط</span><strong class="v3-kpi-value">v${escapeHtmlSafe(data.database?.schemaVersion ?? '—')}</strong></article>
          <article class="v3-kpi-card"><span class="v3-kpi-label">المراقبة الخارجية</span><strong class="v3-kpi-value">معطلة (آمن)</strong></article>
        </div>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>الفحص</th><th>الحالة</th><th>التفاصيل</th></tr></thead>
          <tbody>
            ${checks.map((c) => `<tr><td>${escapeHtmlSafe(c.label)}</td><td><span class="badge">${escapeHtmlSafe(c.status)}</span></td><td>${escapeHtmlSafe(c.detail)}</td></tr>`).join('')}
          </tbody>
        </table></div>
        ${data.storageInventory ? (
          '<div class="panel-head v3-section-gap"><div><p class="eyebrow">المرحلة 27 · جرد المخزن والمفاتيح</p><h3>جرد الملفات المشفرة ومفاتيح DPAPI ووجهات النسخ</h3></div></div>' +
          '<div class="v3-kpi-grid">' +
          '<article class="v3-kpi-card"><span class="v3-kpi-label">إجمالي الملفات المفهرسة</span><strong class="v3-kpi-value">' + escapeHtmlSafe(data.storageInventory.totalFiles ?? 0) + '</strong></article>' +
          '<article class="v3-kpi-card"><span class="v3-kpi-label">ملفات مشفرة محققة</span><strong class="v3-kpi-value">' + escapeHtmlSafe(data.storageInventory.verifiedEncryptedFiles ?? 0) + '</strong></article>' +
          '<article class="v3-kpi-card"><span class="v3-kpi-label">حماية المفاتيح</span><strong class="v3-kpi-value">' + escapeHtmlSafe(data.storageInventory.keyProtection?.provider ?? '—') + '</strong></article>' +
          '<article class="v3-kpi-card"><span class="v3-kpi-label">وجهات النسخ الاحتياطي</span><strong class="v3-kpi-value">' + escapeHtmlSafe((data.storageInventory.backupDestinations ?? []).length) + '</strong></article>' +
          '</div>'
        ) : ''}
        ${emergency ? (
          '<div class="panel-head v3-section-gap"><div><p class="eyebrow">المرحلة 24 · الطوارئ والشبكة المحلية</p><h3>منسق الطوارئ (LAN)</h3></div>' +
          '<button type="button" class="button button-quiet" id="hc-emergency-reconcile">تخطيط المصالحة الطارئة</button></div>' +
          '<div class="v3-kpi-grid">' +
          '<article class="v3-kpi-card"><span class="v3-kpi-label">وضع التشغيل</span><strong class="v3-kpi-value">' + escapeHtmlSafe(emergency.mode) + '</strong></article>' +
          '<article class="v3-kpi-card"><span class="v3-kpi-label">هدف المزامنة</span><strong class="v3-kpi-value">' + escapeHtmlSafe(emergency.syncTarget) + '</strong></article>' +
          '<article class="v3-kpi-card"><span class="v3-kpi-label">الأجهزة النشطة</span><strong class="v3-kpi-value">' + escapeHtmlSafe(emergency.activePeerCount ?? 0) + '</strong></article>' +
          '<article class="v3-kpi-card"><span class="v3-kpi-label">حالة الحصة والمساحة</span><strong class="v3-kpi-value">' + escapeHtmlSafe(emergency.quota?.mode ?? "normal") + '</strong></article>' +
          '</div>' +
          '<div id="hc-emergency-reconcile-result" aria-live="polite"></div>'
        ) : ''}
        <div class="panel-head v3-section-gap">
          <div><p class="eyebrow">المرحلة 07 · فحص وسلة المرفقات</p><h3>سلامة المخزن والمرفقات المحذوفة</h3></div>
          <div class="v3-toolbar">
            <button type="button" class="button button-quiet" id="hc-file-integrity">فحص سلامة المخزن</button>
            <button type="button" class="button button-quiet" id="hc-deleted-links">المرفقات المحذوفة</button>
          </div>
        </div>
        <div id="hc-file-integrity-results" aria-live="polite"></div>
        <div id="hc-deleted-links-results" aria-live="polite"></div>
        <div class="panel-head v3-section-gap">
          <div><p class="eyebrow">المرحلة 07 · معاينة فقط</p><h3>سجلات ملفات غير مرتبطة</h3></div>
          <button type="button" class="button button-quiet" id="unlinked-files-preview">معاينة السجلات</button>
        </div>
        <p class="muted">يعرض سجلات الفهرس التي لا ترتبط بسجلات أعمال معروفة. لا يفحص ملفات القرص ولا يحذف أو يغيّر أي ملف.</p>
        <div id="unlinked-files-results" aria-live="polite"><p class="muted">اضغط «معاينة السجلات» لقراءة قائمة محدودة.</p></div>
        <div class="panel-head v3-section-gap">
          <div><p class="eyebrow">المرحلة 07 · حجر قابل للاسترجاع</p><h3>جرد الملفات المشفرة اليتيمة</h3></div>
          <button type="button" class="button button-quiet" id="orphan-blobs-preview">جرد الملفات</button>
        </div>
        <p class="muted">لا ينقل النظام ملفًا له سجل فهرس أو نقل نشط. الحجر لا يحذف البايتات؛ كل نقل واسترجاع يسجل في سجل التدقيق. راجع البصمة قبل تأكيد أي حجر.</p>
        <div id="orphan-blobs-results" aria-live="polite"><p class="muted">الجرد لا يبدأ إلا بطلب صريح.</p></div>
        <div class="panel-head v3-section-gap">
          <div><h3>ملفات في الحجر</h3></div>
          <button type="button" class="button button-quiet" id="quarantine-blobs-refresh">تحديث الحجر</button>
        </div>
        <div id="quarantine-blobs-results" aria-live="polite"><p class="muted">اضغط «تحديث الحجر» لعرض العناصر القابلة للاسترجاع.</p></div>
        <div class="panel-head v3-section-gap">
          <div><p class="eyebrow">مراجعة محلية موثوقة</p><h3>فحص محتوى الملفات المعلقة</h3></div>
          <button type="button" class="button button-quiet" id="file-review-refresh">تحديث القائمة</button>
        </div>
        <p class="muted">يستخدم Microsoft Defender عبر AMSI على هذا الجهاز. لا يُقبل الملف ولا يصبح قابلًا للتنزيل إلا بعد نتيجة نظيفة مسجلة؛ تعذر الفحص يُبقيه محجوبًا.</p>
        <div id="file-review-status" aria-live="polite"></div>
        <div id="file-review-results" aria-live="polite"><p class="muted">جاري تحميل الملفات المعلقة...</p></div>
      </section>`;
    document.querySelector('#hc-refresh')?.addEventListener('click', renderHealthCenterConsole);
    void appendOpsErpPanels(content, erpPanelContext());
    document.querySelector('#hc-emergency-reconcile')?.addEventListener('click', async () => {
      const box = document.querySelector('#hc-emergency-reconcile-result');
      if (!box) return;
      box.innerHTML = '<p class="muted">جاري فحص خطة المصالحة الطارئة...</p>';
      try {
        const plan = await apiRequest('/api/v3/admin/emergency/reconcile', {
          method: 'POST',
          body: JSON.stringify({ localOperations: [], knownServerOperationIds: [], serverEntityVersions: {} })
        });
        box.innerHTML = `<p class="muted">خطة المصالحة جاهزة: عمليات لإعادة الإرسال (${escapeHtmlSafe((plan.replayOperations ?? []).length)}) · تعارضات (${escapeHtmlSafe((plan.conflicts ?? []).length)}).</p>`;
      } catch (err) {
        box.innerHTML = `<p class="inline-error">${escapeHtmlSafe(err.message || 'تعذر تخطيط المصالحة.')}</p>`;
      }
    });
    document.querySelector('#hc-file-integrity')?.addEventListener('click', async () => {
      const box = document.querySelector('#hc-file-integrity-results');
      if (!box) return;
      box.innerHTML = '<p class="muted">جاري فحص سلامة المخزن...</p>';
      try {
        const res = await apiRequest('/api/v3/admin/files/integrity?limit=50');
        const issues = res.issues ?? [];
        box.innerHTML = issues.length
          ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>الملف</th><th>المشكلة</th><th>الحالة</th></tr></thead><tbody>${issues.map((i) => `<tr><td>${escapeHtmlSafe(i.fileId ?? i.id ?? '—')}</td><td>${escapeHtmlSafe(i.issue ?? i.reason ?? '—')}</td><td>${escapeHtmlSafe(i.state ?? '—')}</td></tr>`).join('')}</tbody></table></div>`
          : '<p class="muted">سلامة مخزن الملفات المشفر سليمة (0 مشاكل مسجلة).</p>';
      } catch (err) {
        box.innerHTML = `<p class="inline-error">${escapeHtmlSafe(err.message || 'تعذر فحص سلامة المخزن.')}</p>`;
      }
    });
    document.querySelector('#hc-deleted-links')?.addEventListener('click', async () => {
      const box = document.querySelector('#hc-deleted-links-results');
      if (!box) return;
      box.innerHTML = '<p class="muted">جاري تحميل المرفقات المحذوفة...</p>';
      try {
        const res = await apiRequest('/api/v3/admin/files/links/deleted?limit=50');
        const links = res.links ?? [];
        box.innerHTML = links.length
          ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>الكيان</th><th>الدور</th><th>الملف</th><th>تاريخ الحذف</th></tr></thead><tbody>${links.map((l) => `<tr><td>${escapeHtmlSafe(l.entityType)} · ${escapeHtmlSafe(l.entityId)}</td><td>${escapeHtmlSafe(l.role)}</td><td>${escapeHtmlSafe(l.displayName ?? l.fileId)}</td><td>${escapeHtmlSafe(String(l.deletedAt ?? '').slice(0, 10))}</td></tr>`).join('')}</tbody></table></div>`
          : '<p class="muted">سلة المرفقات المحذوفة فارغة.</p>';
      } catch (err) {
        box.innerHTML = `<p class="inline-error">${escapeHtmlSafe(err.message || 'تعذر تحميل المرفقات المحذوفة.')}</p>`;
      }
    });
    document.querySelector('#unlinked-files-preview')?.addEventListener('click', async (event) => {
      const button = event.currentTarget;
      const results = document.querySelector('#unlinked-files-results');
      if (!button || !results) return;
      button.disabled = true;
      results.innerHTML = '<p class="muted">جاري قراءة المعاينة...</p>';
      try {
        const preview = await apiRequest('/api/v3/admin/files/unlinked?limit=100');
        const files = Array.isArray(preview.files) ? preview.files : [];
        results.innerHTML = files.length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>اسم الملف</th><th>الحجم</th><th>فحص المحتوى</th><th>تاريخ السجل</th><th>التصنيف</th></tr></thead>
            <tbody>${files.map((file) => `<tr>
              <td>${escapeHtmlSafe(file.displayName)}<br><small>${escapeHtmlSafe(file.fileId)}</small></td>
              <td>${escapeHtmlSafe(formatBytes(file.byteSize))}</td>
              <td>${escapeHtmlSafe(file.scanState)}</td>
              <td>${escapeHtmlSafe(formatDateTime(file.createdAt))}</td>
              <td>${escapeHtmlSafe(file.classification)}</td>
            </tr>`).join('')}</tbody>
          </table></div>
          <p class="muted">عدد النتائج: ${files.length} · فحص التخزين: غير منفذ · الحذف: غير متاح.</p>
        ` : '<p class="empty-state">لا توجد سجلات ملفات غير مرتبطة ضمن هذه المعاينة.</p>';
      } catch (error) {
        results.innerHTML = `<p class="inline-error">${escapeHtmlSafe(error.message || 'تعذر تحميل المعاينة.')}</p>`;
      } finally {
        button.disabled = false;
      }
    });
    const orphanResults = document.querySelector('#orphan-blobs-results');
    const quarantineResults = document.querySelector('#quarantine-blobs-results');
    const refreshQuarantinedBlobs = async () => {
      if (!quarantineResults) return;
      quarantineResults.innerHTML = '<p class="muted">جاري قراءة قائمة الحجر...</p>';
      try {
        const result = await apiRequest('/api/v3/admin/files/quarantine');
        const blobs = Array.isArray(result.blobs) ? result.blobs : [];
        quarantineResults.innerHTML = blobs.length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>SHA-256</th><th>الحجم المشفر</th><th>الحالة</th><th>الإجراء</th></tr></thead>
            <tbody>${blobs.map((blob) => `<tr>
              <td><code>${escapeHtmlSafe(blob.sha256)}</code><br><small>${escapeHtmlSafe(blob.quarantineId)}</small></td>
              <td>${escapeHtmlSafe(formatBytes(blob.encryptedByteSize))}</td>
              <td>${blob.hasIndexReference ? 'ظهر مرجع فهرس' : 'قابل للاسترجاع'}</td>
              <td>${blob.restorable ? `<button type="button" class="button button-quiet" data-orphan-restore="${escapeHtmlSafe(blob.quarantineId)}">استرجاع</button>` : 'موقوف للمراجعة'}</td>
            </tr>`).join('')}</tbody>
          </table></div>
        ` : '<p class="empty-state">لا توجد ملفات في الحجر.</p>';
        quarantineResults.querySelectorAll('[data-orphan-restore]').forEach((restoreButton) => {
          restoreButton.addEventListener('click', async () => {
            const quarantineId = restoreButton.getAttribute('data-orphan-restore');
            if (!window.confirm('سيُعاد الملف المشفر إلى مفتاحه الأصلي دون استبدال ملف موجود. هل تريد المتابعة؟')) return;
            restoreButton.disabled = true;
            try {
              await apiRequest(`/api/v3/admin/files/quarantine/${encodeURIComponent(quarantineId)}/restore`, {
                method: 'POST', body: JSON.stringify({})
              });
              await refreshQuarantinedBlobs();
              if (orphanResults) orphanResults.innerHTML = '<p class="success-note">تم الاسترجاع وتسجيله في سجل التدقيق.</p>';
            } catch (error) {
              restoreButton.disabled = false;
              if (orphanResults) orphanResults.innerHTML = `<p class="inline-error">${escapeHtmlSafe(error.message || 'تعذر الاسترجاع.')}</p>`;
            }
          });
        });
      } catch (error) {
        quarantineResults.innerHTML = `<p class="inline-error">${escapeHtmlSafe(error.message || 'تعذر قراءة قائمة الحجر.')}</p>`;
      }
    };
    document.querySelector('#orphan-blobs-preview')?.addEventListener('click', async (event) => {
      const button = event.currentTarget;
      if (!button || !orphanResults) return;
      button.disabled = true;
      orphanResults.innerHTML = '<p class="muted">جاري مطابقة ملفات القرص مع فهرس قاعدة البيانات...</p>';
      try {
        const result = await apiRequest('/api/v3/admin/files/blobs/orphans?limit=100');
        const blobs = Array.isArray(result.blobs) ? result.blobs : [];
        orphanResults.innerHTML = blobs.length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>SHA-256</th><th>الحجم المشفر</th><th>التصنيف</th><th>الإجراء</th></tr></thead>
            <tbody>${blobs.map((blob) => `<tr>
              <td><code>${escapeHtmlSafe(blob.sha256)}</code></td>
              <td>${escapeHtmlSafe(formatBytes(blob.encryptedByteSize))}</td>
              <td>${escapeHtmlSafe(blob.classification)}</td>
              <td>${blob.quarantineEligible ? `<button type="button" class="button button-quiet" data-orphan-quarantine="${escapeHtmlSafe(blob.sha256)}">حجر</button>` : 'محمي بمرجع أو نقل'}</td>
            </tr>`).join('')}</tbody>
          </table></div>
          <p class="muted">المعاينة لا تغيّر الملفات. تحقّق من البصمة قبل الحجر.</p>
        ` : '<p class="empty-state">لا توجد blobs محلية ضمن الجرد.</p>';
        orphanResults.querySelectorAll('[data-orphan-quarantine]').forEach((quarantineButton) => {
          quarantineButton.addEventListener('click', async () => {
            const sha256 = quarantineButton.getAttribute('data-orphan-quarantine');
            if (!window.confirm(`سيُعاد فحص المراجع ثم يُنقل الملف المشفر ${sha256} إلى حجر قابل للاسترجاع. متابعة؟`)) return;
            quarantineButton.disabled = true;
            try {
              await apiRequest(`/api/v3/admin/files/blobs/${encodeURIComponent(sha256)}/quarantine`, {
                method: 'POST', body: JSON.stringify({})
              });
              await refreshQuarantinedBlobs();
              button.click();
            } catch (error) {
              quarantineButton.disabled = false;
              orphanResults.insertAdjacentHTML('afterbegin', `<p class="inline-error">${escapeHtmlSafe(error.message || 'تعذر حجر الملف.')}</p>`);
            }
          });
        });
      } catch (error) {
        orphanResults.innerHTML = `<p class="inline-error">${escapeHtmlSafe(error.message || 'تعذر جرد الملفات المحلية.')}</p>`;
      } finally {
        button.disabled = false;
      }
    });
    document.querySelector('#quarantine-blobs-refresh')?.addEventListener('click', refreshQuarantinedBlobs);
    const reviewResults = document.querySelector('#file-review-results');
    const reviewStatus = document.querySelector('#file-review-status');
    const refreshPendingReviews = async () => {
      if (!reviewResults) return;
      reviewResults.innerHTML = '<p class="muted">جاري تحميل الملفات المعلقة...</p>';
      try {
        const result = await apiRequest('/api/v3/admin/files/pending-scan?limit=100');
        const files = Array.isArray(result.files) ? result.files : [];
        reviewResults.innerHTML = files.length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>الملف</th><th>الحجم</th><th>روابط نشطة</th><th>الحالة</th><th>الإجراء</th></tr></thead>
            <tbody>${files.map((file) => `<tr>
              <td>${escapeHtmlSafe(file.displayName)}<br><small>${escapeHtmlSafe(file.fileId)}</small></td>
              <td>${escapeHtmlSafe(formatBytes(file.byteSize))}</td>
              <td>${escapeHtmlSafe(file.activeLinkCount)}</td>
              <td>${escapeHtmlSafe(file.scanState)}</td>
              <td><button type="button" class="button button-quiet" data-file-content-scan="${escapeHtmlSafe(file.fileId)}">فحص الآن</button></td>
            </tr>`).join('')}</tbody>
          </table></div>
          <p class="muted">المعروض ${files.length} كحد أقصى. الملفات غير المدرجة لا تُقبل تلقائيًا.</p>
        ` : '<p class="empty-state">لا توجد ملفات محلية معلقة للفحص.</p>';
        reviewResults.querySelectorAll('[data-file-content-scan]').forEach((scanButton) => {
          scanButton.addEventListener('click', async () => {
            scanButton.disabled = true;
            if (reviewStatus) reviewStatus.innerHTML = '<p class="muted">جاري فحص البايتات المفكوكة في الذاكرة محليًا...</p>';
            try {
              const fileId = scanButton.getAttribute('data-file-content-scan');
              const scanned = await apiRequest(`/api/v3/admin/files/${encodeURIComponent(fileId)}/scan`, {
                method: 'POST',
                body: JSON.stringify({})
              });
              if (reviewStatus) {
                const accepted = scanned.scanState === 'accepted';
                reviewStatus.innerHTML = `<p class="${accepted ? 'success-note' : 'inline-error'}">${accepted ? 'نتيجة نظيفة؛ تم قبول الملف وتسجيل المراجعة.' : 'تم عزل الملف بعد اكتشاف محتوى مرفوض.'} · ${escapeHtmlSafe(scanned.engine)} · تعريف ${escapeHtmlSafe(scanned.signatureVersion)}</p>`;
              }
              await refreshPendingReviews();
            } catch (error) {
              if (reviewStatus) reviewStatus.innerHTML = `<p class="inline-error">${escapeHtmlSafe(error.message || 'تعذر فحص الملف؛ سيظل محجوبًا.')}</p>`;
              scanButton.disabled = false;
            }
          });
        });
      } catch (error) {
        reviewResults.innerHTML = `<p class="inline-error">${escapeHtmlSafe(error.message || 'تعذر تحميل الملفات المعلقة.')}</p>`;
      }
    };
    document.querySelector('#file-review-refresh')?.addEventListener('click', refreshPendingReviews);
    await refreshPendingReviews();
  } catch (err) {
    content.innerHTML = `<section class="panel"><h2>مركز صحة النظام</h2><p class="inline-error">${escapeHtmlSafe(err.message)}</p></section>`;
  }
}


function showAccountMappingReview(mappingKey,mappingLabel,anchor=null) {
  if(state.profile?.role!=='admin'||typeof mappingKey!=='string'||!/^[a-z][a-z0-9_]{1,63}$/.test(mappingKey)) return;
  const active=document.activeElement, modal=active?.closest('.modal-card');
  const host=anchor?.parentElement||modal||active?.closest('form')?.parentElement||document.querySelector('#main-content');
  if(!host) return;
  host.querySelector('[data-account-mapping-review]')?.remove();
  const banner=document.createElement('div');banner.dataset.accountMappingReview='true';banner.className='status-banner';
  banner.setAttribute('role','alert');
  const message=document.createElement('span');message.textContent='الحركة لم تُرحّل. راجع ربط '+(typeof mappingLabel==='string'?mappingLabel.slice(0,120):'الحساب المطلوب')+' من دليل الحسابات ثم أعد المحاولة. ';
  const link=document.createElement('button');link.type='button';link.className='button button-quiet';link.textContent='فتح ربط الحساب المطلوب';
  link.addEventListener('click',()=>{
    state.v5InitialTab='accounts';state.v5MappingKey=mappingKey;
    modal?.closest('.modal-backdrop')?.remove();
    void openResolvedSection('v5-workflows');
  });
  banner.append(message,link);if(anchor) anchor.before(banner);else host.prepend(banner);
}

async function submitV3SyncOperation(command, entityType, entityId, payload, baseVersion = null, retryEnvelope = null, reviewAnchor = null) {
  window.madarPreviewCheck?.(command, payload);
  const result = await apiRequest('/api/v3/sync/push', {
    method: 'POST',
    body: JSON.stringify({
      operations: [{
        command,
        envelope: {
          operationId: retryEnvelope?.operationId || crypto.randomUUID(),
          entityType,
          entityId: entityId || crypto.randomUUID(),
          schemaVersion: 1,
          baseVersion: baseVersion === null ? null : Number(baseVersion),
          occurredAt: retryEnvelope?.occurredAt || new Date().toISOString()
        },
        payload
      }]
    })
  });
  const first = result?.results?.[0];
  if (!first || first.error) {
    throw new Error(first?.error?.message || 'تعذر تنفيذ العملية.');
  }
  const response = first.response;
  if (!response || response.status === 'rejected' || response.status === 'conflict' || response.error || (response.status && response.status !== 'applied')) {
    const error = new Error(response?.error?.message || response?.message || response?.errorCode || 'لم تُقبل العملية من الخادم.');
    if(response?.errorCode==='FINANCE_ACCOUNT_MAPPING_REQUIRED' && response.mappingKey) {
      error.mappingKey=response.mappingKey;
      showAccountMappingReview(response.mappingKey,response.mappingLabel,reviewAnchor);
    }
    error.definitiveRejection = response?.status === 'rejected' || response?.status === 'conflict';
    throw error;
  }
  return response;
}

function renderCutSourceOutline(source) {
  const path=ring=>Array.isArray(ring)&&ring.length>=3&&ring.every(p=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isSafeInteger(Number(v))))
    ? 'M '+ring.map(p=>Number(p[0])+' '+Number(p[1])).join(' L ')+' Z' : '';
  const outline=path(source.shape?.outlineMm),holes=(source.shape?.holesMm||[]).map(path).filter(Boolean);
  if(!outline)return '';
  return '<svg class="cut-plan-preview" viewBox="0 0 '+Number(source.widthMm)+' '+Number(source.lengthMm)+'" role="img" aria-label="رسم الباقي">'+
    '<path d="'+[outline,...holes].join(' ')+'" fill-rule="evenodd" fill="#75b9a5" stroke="#24584c"/></svg>';
}

function openWorkshopCutPlanEditor(order,onSubmit) {
  const sources=order.sheet_sources||[], components=(order.production_items||[]).flatMap(i=>(i.components||[]).filter(c=>!c.customerOwned));
  const materials=[...new Set(sources.map(s=>s.materialId))];
  const backdrop=document.createElement('div');backdrop.className='modal-backdrop';
  const card=document.createElement('div');card.className='modal-card';
  const rows=materials.map((id,i)=>{
    const choices=sources.filter(s=>s.materialId===id), d=components.find(c=>c.materialId===id)?.dimensions||{};
    return '<fieldset class="form-grid full" data-source-row><legend>'+escapeHtmlSafe(choices[0].materialName)+'</legend>'+
      '<label>شراء المصدر<select class="input" data-purchase>'+choices.map(s=>'<option value="'+escapeHtmlSafe(s.id)+'">'+escapeHtmlSafe(s.id)+' · '+escapeHtmlSafe(s.quantity)+'</option>').join('')+'</select></label>'+
      ['start','count','width','length'].map(k=>'<label>'+({start:'أول رقم لوح من صفر',count:'عدد الألواح',width:'العرض مم',length:'الطول مم'})[k]+
        '<input class="input" data-field="'+k+'" type="number" step="1" min="'+(['start','count'].includes(k)?0:1)+'" required value="'+escapeHtmlSafe(({start:0,count:1,width:d.sheetWidthMm||'',length:d.sheetLengthMm||''})[k])+'"></label>').join('')+'</fieldset>';
  }).join('');
  const offcutRows=(order.plan_offcut_sources||[]).map(o=>{
    const choices=components.filter(c=>c.materialId===o.materialId);
    return '<fieldset class="form-grid full" data-offcut-row data-id="'+escapeHtmlSafe(o.id)+'" data-version="'+Number(o.version)+'" data-geometry="'+escapeHtmlSafe(o.shape.geometry)+'">'+
      '<legend>'+escapeHtmlSafe(o.materialName)+' · '+escapeHtmlSafe(o.widthMm+' × '+o.lengthMm)+'</legend>'+renderCutSourceOutline(o)+
      '<label><input type="checkbox" data-use-offcut> استخدام الباقي '+escapeHtmlSafe(o.id)+'</label>'+
      (o.shape.geometry==='irregular' ? '<label>القطعة<select class="input" data-component>'+choices.map(c=>'<option value="'+escapeHtmlSafe(c.id)+'">'+escapeHtmlSafe(c.id)+'</option>').join('')+'</select></label>'+
      ['copyIndex','xMm','yMm'].map(k=>'<label>'+({copyIndex:'رقم القطعة',xMm:'X مم',yMm:'Y مم'})[k]+'<input class="input" data-manual="'+k+'" type="number" min="'+(k==='copyIndex'?1:0)+'" step="1" value="'+(k==='copyIndex'?1:0)+'"></label>').join('')+
      '<label><input type="checkbox" data-manual-confirm> راجعت الموضع داخل الرسم والفتحات دون تدوير</label>' : '')+'</fieldset>';
  }).join('');
  card.innerHTML='<form class="form-grid"><h3>حفظ مخطط قص للأمر</h3><p class="muted full">اتجاه القطع ثابت حسب العرض. حجز البواقي قبل بدء التصنيع. لا يحدث صرف عند الحفظ. اجعل عدد ألواح الشراء صفرًا عند الاكتفاء بالبواقي.</p>'+rows+offcutRows+
    ['kerfMm','marginMm','gapMm'].map(k=>'<label>'+({kerfMm:'سُمك القص مم',marginMm:'هامش مم',gapMm:'مسافة إضافية مم'})[k]+'<input class="input" name="'+k+'" type="number" min="0" step="1" value="0" required></label>').join('')+
    '<label>سبب الإصدار<input class="input" name="reason" minlength="3" required></label><p data-error class="inline-error full" hidden></p>'+
    '<button class="button button-primary" type="submit">حفظ الإصدار</button><button class="button button-quiet" type="button" data-close>إلغاء</button></form>';
  backdrop.append(card);document.body.append(backdrop);const form=card.querySelector('form');
  form.querySelector('[data-close]').onclick=()=>backdrop.remove();
  form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector('[type=submit]'),err=form.querySelector('[data-error]');if(button.disabled)return;button.disabled=true;
    try {
      const fd=new FormData(form), sources=[];
      for(const row of form.querySelectorAll('[data-source-row]')) {
        const n=k=>Number(row.querySelector('[data-field="'+k+'"]').value), purchaseId=row.querySelector('[data-purchase]').value;
        if(n('count')>200) throw new Error('الحد الأقصى 200 لوح.');
        for(let i=0;i<n('count');i++) sources.push({purchaseId,sheetIndex:n('start')+i,widthMm:n('width'),lengthMm:n('length')});
      }
      for(const row of form.querySelectorAll('[data-offcut-row]')) {
        if(!row.querySelector('[data-use-offcut]').checked)continue;
        const source={type:'offcut',offcutId:row.dataset.id,expectedVersion:Number(row.dataset.version)};
        if(row.dataset.geometry==='irregular') source.manual={componentId:row.querySelector('[data-component]').value,
          ...Object.fromEntries(['copyIndex','xMm','yMm'].map(k=>[k,Number(row.querySelector('[data-manual="'+k+'"]').value)])),
          confirmed:row.querySelector('[data-manual-confirm]').checked};
        sources.push(source);
      }
      await onSubmit({sources,expectedRevision:order.saved_cut_plan?.revision||0,reason:String(fd.get('reason')).trim(),
        ...Object.fromEntries(['kerfMm','marginMm','gapMm'].map(k=>[k,Number(fd.get(k))]))});backdrop.remove();
    } catch(error){err.textContent=error.message;err.hidden=false;} finally{button.disabled=false;}
  };
}

function openWorkshopCutPlanReview(order,warehouses,isAdmin,send) {
  const saved=order.saved_cut_plan;if(!saved?.plan?.sheets?.length)return;
  const backdrop=document.createElement('div');backdrop.className='modal-backdrop';
  const card=document.createElement('div');card.className='modal-card';backdrop.append(card);document.body.append(backdrop);
  const sheets=saved.plan.sheets, labels=new Map((order.production_items||[]).flatMap(i=>(i.components||[]).map(c=>[c.id,i.description])));
  card.innerHTML='<form class="form-grid"><h3>مراجعة مخطط القص · إصدار '+escapeHtmlSafe(saved.revision)+'</h3>'+
    '<label>اللوح<select class="input" name="sheet">'+sheets.map(s=>'<option value="'+s.sheetIndex+'">لوح '+(s.sheetIndex+1)+'</option>').join('')+'</select></label>'+
    '<div class="full" data-preview></div><div class="full" data-controls></div><p class="inline-error full" data-error hidden></p>'+
    '<button class="button button-quiet" type="button" data-close>إغلاق</button></form>';
  const form=card.querySelector('form'), field=n=>form.elements.namedItem(n), preview=form.querySelector('[data-preview]'), controls=form.querySelector('[data-controls]');
  const overlaps=(a,b)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.length&&a.y+a.length>b.y;
  const ringPath=ring=>Array.isArray(ring)&&ring.length>=3&&ring.every(p=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isSafeInteger(Number(v))))
    ? 'M '+ring.map(p=>Number(p[0])+' '+Number(p[1])).join(' L ')+' Z' : '';
  const shapePath=(outer,holes=[])=>[ringPath(outer),...(Array.isArray(holes)?holes.map(ringPath):[])].filter(Boolean).join(' ');
  function render() {
    const s=sheets.find(x=>x.sheetIndex===Number(field('sheet').value));if(!s)return;
    const parts=s.placements.map(p=>({componentId:p.componentId,x:p.xMm,y:p.yMm,width:p.widthMm,length:p.lengthMm}));
    preview.innerHTML='<svg class="cut-plan-preview" viewBox="0 0 '+s.widthMm+' '+s.lengthMm+'" role="img" aria-label="معاينة القص">'+
      (s.outlineMm ? '<path d="'+shapePath(s.outlineMm,s.holesMm)+'" fill-rule="evenodd" fill="#e8edf3" stroke="#475569"/>' :
        '<rect width="'+Number(s.widthMm)+'" height="'+Number(s.lengthMm)+'" fill="#e8edf3" stroke="#475569"/>')+parts.map(p=>
        '<rect x="'+p.x+'" y="'+p.y+'" width="'+p.width+'" height="'+p.length+'" fill="#75b9a5" stroke="#24584c"/>').join('')+'</svg>'+
      '<p class="muted">'+escapeHtmlSafe(s.widthMm+' × '+s.lengthMm+' مم · '+parts.map(p=>labels.get(p.componentId)+' '+p.width+'×'+p.length+' ('+p.x+','+p.y+')').join(' · '))+'</p>';
    const confirmed=(saved.confirmed||[]).includes(s.sheetIndex), settled=(saved.settled||[]).includes(s.sheetIndex);
    if(settled) {controls.textContent='تمت تسوية اللوح.';form.onsubmit=e=>e.preventDefault();return;}
    if(!confirmed) {
      controls.innerHTML='<div class="form-grid"><label>العرض الفعلي مم<input class="input" name="width" type="number" min="1" required value="'+s.widthMm+'"></label>'+
        '<label>الطول الفعلي مم<input class="input" name="length" type="number" min="1" required value="'+s.lengthMm+'"></label>'+
        s.placements.map((p,i)=>'<fieldset class="form-grid full" data-measure="'+i+'"><legend>'+escapeHtmlSafe(labels.get(p.componentId)||'قطعة')+' · '+(i+1)+'</legend>'+
          ['xMm','yMm','widthMm','lengthMm'].map(k=>'<label>'+({xMm:'X',yMm:'Y',widthMm:'العرض',lengthMm:'الطول'})[k]+'<input class="input" data-dim="'+k+'" type="number" step="1" min="'+(['xMm','yMm'].includes(k)?0:1)+'" required value="'+Number(p[k])+'"></label>').join('')+'</fieldset>').join('')+
        '<label><input name="pieces" type="checkbox" required> راجعت اتجاه ومقاسات ومواضع كل القطع</label><button class="button button-primary" type="submit">تأكيد مسؤول الورشة</button></div>';
      form.onsubmit=async e=>{e.preventDefault();await run('workshop.cut-plan.confirm',{planId:saved.id,revision:saved.revision,sheetIndex:s.sheetIndex,
        widthMm:Number(field('width').value),lengthMm:Number(field('length').value),piecesConfirmed:field('pieces').checked,confirmed:true,
        measurements:Array.from(controls.querySelectorAll('[data-measure]'),(row,i)=>({componentId:s.placements[i].componentId,copyIndex:s.placements[i].copyIndex,
          ...Object.fromEntries(['xMm','yMm','widthMm','lengthMm'].map(k=>[k,Number(row.querySelector('[data-dim="'+k+'"]').value)]))}))});};
    } else if(isAdmin && s.source?.type==='offcut') {
      const candidates=(s.remainderCandidates||[]).map(r=>({outlineMm:[[r.xMm,r.yMm],[r.xMm+r.widthMm,r.yMm],
        [r.xMm+r.widthMm,r.yMm+r.lengthMm],[r.xMm,r.yMm+r.lengthMm]],holesMm:[]}));
      controls.innerHTML='<div class="form-grid"><p class="muted full">وثّق البواقي الفعلية داخل رسم المصدر. تظل معزولة حتى اعتماد الأدمن. أي مساحة غير موثقة تسجل فقدًا.</p>'+
        '<label class="full">رسوم البواقي بالمليمتر بصيغة JSON<textarea class="input" name="residuals" required>'+escapeHtmlSafe(JSON.stringify(candidates))+'</textarea></label>'+
        '<button type="button" class="button button-quiet" data-draw>معاينة البواقي</button><div class="full" data-residual-preview></div>'+
        '<label><input type="checkbox" name="loss" required> راجعت البواقي والفتحات والفقد الفعلي</label>'+
        '<label>سبب التسوية<input name="reason" class="input" minlength="3" required></label><button class="button button-primary" type="submit">ترحيل تسوية الباقي</button></div>';
      controls.querySelector('[data-draw]').onclick=()=>{
        const host=controls.querySelector('[data-residual-preview]');
        try {
          const rs=JSON.parse(field('residuals').value);
          if(!Array.isArray(rs)||rs.some(r=>!ringPath(r.outlineMm)||(r.holesMm||[]).some(h=>!ringPath(h))))throw new Error('راجع نقاط الرسم.');
          host.innerHTML='<svg class="cut-plan-preview" viewBox="0 0 '+Number(s.widthMm)+' '+Number(s.lengthMm)+'">'+
            rs.map(r=>'<path d="'+shapePath(r.outlineMm,r.holesMm)+'" fill-rule="evenodd" fill="#75b9a5" stroke="#24584c"/>').join('')+'</svg>';
        } catch(error){host.textContent=error.message;}
      };
      form.onsubmit=async e=>{e.preventDefault();try {
        const remainders=JSON.parse(field('residuals').value);
        await run('workshop.cut-plan.offcut.settle',{planId:saved.id,revision:saved.revision,planSheetIndex:s.sheetIndex,
          remainders,lossConfirmed:field('loss').checked,reason:field('reason').value});
      } catch(error){const err=form.querySelector('[data-error]');err.textContent=error.message;err.hidden=false;}};
    } else if(isAdmin) {
      const candidates=s.remainderCandidates||[];
      controls.innerHTML='<div class="form-grid"><label>مخزن البواقي<select class="input" name="warehouse" required>'+warehouses.map(w=>'<option value="'+escapeHtmlSafe(w.id)+'">'+escapeHtmlSafe(w.name)+'</option>').join('')+'</select></label>'+
        candidates.map((r,i)=>'<label><input type="checkbox" data-rem="'+i+'"> باقي صالح '+escapeHtmlSafe(r.widthMm+'×'+r.lengthMm+' عند '+r.xMm+','+r.yMm)+'</label>').join('')+
        '<label>سبب التسوية<input name="reason" class="input" minlength="3" required></label><button class="button button-primary" type="submit">ترحيل تسوية اللوح</button></div>';
      form.onsubmit=async e=>{e.preventDefault();const remainders=Array.from(controls.querySelectorAll('[data-rem]:checked'),el=>{
        const r=candidates[Number(el.dataset.rem)];return {x:r.xMm,y:r.yMm,width:r.widthMm,length:r.lengthMm};});
        await run('workshop.sheet.settle',{planId:saved.id,revision:saved.revision,planSheetIndex:s.sheetIndex,purchaseId:s.source.purchaseId,
          sheetIndex:s.source.sheetIndex,warehouseId:field('warehouse').value,width:s.widthMm,length:s.lengthMm,parts,remainders,reason:field('reason').value});};
    } else {controls.textContent='تم تأكيد المقاسات، وفي انتظار التسوية المالية.';form.onsubmit=e=>e.preventDefault();}
  }
  async function run(command,payload) {
    const button=controls.querySelector('[type=submit]'),err=form.querySelector('[data-error]');if(button?.disabled)return;if(button)button.disabled=true;
    try{await send(command,payload);backdrop.remove();}catch(error){err.textContent=error.message;err.hidden=false;}finally{if(button)button.disabled=false;}
  }
  field('sheet').onchange=render;form.querySelector('[data-close]').onclick=()=>backdrop.remove();render();
}

function openSimpleActionDialog({ title, fields, submitLabel, onSubmit, note }) {
  document.querySelectorAll('.modal-backdrop').forEach((el) => el.remove());
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const dialog = document.createElement('div');
  dialog.className = 'modal-card';
  const form = document.createElement('form');
  form.className = 'form-grid';
  form.innerHTML = '<h3>' + escapeHtmlSafe(title) + '</h3>' +
    (note ? '<p class="muted full">' + escapeHtmlSafe(note) + '</p>' : '') +
    fields.map((f) =>
      '<label><span>' + escapeHtmlSafe(f.label) + '</span>' +
      (f.type === 'select'
        ? '<select name="' + escapeHtmlSafe(f.name) + '" class="input">' +
            f.options.map((o) => '<option value="' + escapeHtmlSafe(o.value) + '">' + escapeHtmlSafe(o.label) + '</option>').join('') +
          '</select>'
        : f.type === 'textarea' ? '<textarea name="' + escapeHtmlSafe(f.name) + '" class="input"' +
          (f.required !== false ? ' required' : '') + '>' + escapeHtmlSafe(f.value ?? '') + '</textarea>'
        : '<input name="' + escapeHtmlSafe(f.name) + '" class="input" type="' + escapeHtmlSafe(f.type || 'text') + '"' +
          (f.type === 'number' ? ' step="any"' : '') +
          (f.required !== false ? ' required' : '') +
          (f.placeholder ? ' placeholder="' + escapeHtmlSafe(f.placeholder) + '"' : '') +
          (f.value !== undefined ? ' value="' + escapeHtmlSafe(f.value) + '"' : '') + '>') +
      '</label>'
    ).join('') +
    '<p class="inline-error" data-role="err" hidden></p>' +
    '<div class="v3-toolbar"><button type="submit" class="button button-primary">' + escapeHtmlSafe(submitLabel || 'حفظ') + '</button>' +
    '<button type="button" class="button button-quiet" data-role="cancel">إلغاء</button></div>';
  dialog.append(form);
  backdrop.append(dialog);
  document.body.append(backdrop);
  form.querySelector('[data-role="cancel"]').addEventListener('click', () => backdrop.remove());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = form.querySelector('[data-role="err"]');
    const submit = form.querySelector('button[type="submit"]');
    if (submit.disabled) return;
    submit.disabled = true;
    errEl.hidden = true;
    const values = Object.fromEntries(new FormData(form).entries());
    try {
      await onSubmit(values);
      backdrop.remove();
    } catch (err) {
      errEl.textContent = err.message || 'تعذر حفظ العملية.';
      errEl.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });
}


async function renderQuotationsConsole(statusFilter = '') {
  const content = document.querySelector('.content');
  if (!content) return;
  updateBreadcrumb('عروض الأسعار');
  const createButton = document.querySelector('#create-button');
  if (createButton) createButton.hidden = true;
  content.innerHTML = '<section class="panel"><h2>عروض الأسعار</h2><p class="muted">جاري التحميل...</p></section>';
  try {
    const query = statusFilter ? '?status=' + encodeURIComponent(statusFilter) : '';
    const [data, dirData] = await Promise.all([
      apiRequest('/api/v3/sales/quotations' + query),
      apiRequest('/api/v3/sales/clients').catch(() => ({ clients: [] }))
    ]);
    const rows = data.quotations ?? [];
    const clients = dirData.clients ?? [];
    content.innerHTML =
      '<section class="panel">' +
        '<div class="panel-head">' +
          '<div><p class="eyebrow">المبيعات والورشة</p><h2>عروض الأسعار (' + rows.length + ')</h2></div>' +
          '<div class="v3-toolbar">' +
            '<select id="qt-status-filter" class="input">' +
              '<option value="">كل الحالات</option>' +
              '<option value="draft"' + (statusFilter === 'draft' ? ' selected' : '') + '>مسودة</option>' +
              '<option value="presented"' + (statusFilter === 'presented' ? ' selected' : '') + '>مقدّم للعميل</option>' +
              '<option value="converted"' + (statusFilter === 'converted' ? ' selected' : '') + '>محوّل لأمر ورشة</option>' +
              '<option value="rejected"' + (statusFilter === 'rejected' ? ' selected' : '') + '>مرفوض</option>' +
              '<option value="approved"' + (statusFilter === 'approved' ? ' selected' : '') + '>معتمد</option>' +
            '</select>' +
            '<button type="button" class="button button-quiet" id="qt-owner-v2-calc">حاسبة المالك (85% · ×3)</button>' +
            '<button type="button" class="button button-quiet" id="qt-pricing-calc">حاسبة التسعير</button>' +
            '<button type="button" class="button button-quiet" id="qt-packaging-calc">حاسبة التغليف</button>' +
            '<button type="button" class="button button-quiet" id="qt-open-multi">منشئ متعدد المنتجات</button>' +
            '<button type="button" class="button button-primary" id="qt-new">＋ عرض سعر جديد</button>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap"><table class="data-table" data-pref-table="quotations">' +
          '<thead><tr><th data-col-key="displayNumber">رقم العرض</th><th data-col-key="client">العميل</th><th data-col-key="description">الوصف</th><th data-col-key="quantity">الكمية</th><th data-col-key="total">الإجمالي</th><th data-col-key="validUntil">الصلاحية</th><th data-col-key="status">الحالة</th><th data-col-key="workOrder">أمر الورشة</th><th data-col-key="document">مستند العرض</th><th data-col-key="invoice">الفاتورة</th><th data-col-key="actions">إجراء</th></tr></thead>' +
          '<tbody>' +
            (rows.length ? rows.map((r) => {
              const statusLabel = { draft: 'مسودة', presented: 'مقدّم للعميل', approved: 'معتمد', rejected: 'مرفوض', converted: 'محوّل لأمر ورشة', expired: 'منتهي', cancelled: 'ملغي' }[r.status] || r.status;
              const clientCell = r.client_id
                ? escapeHtmlSafe(r.client_name ?? '—')
                : '<span class="badge is-warning">غير محدد</span>';
              const actions = [];
              if (r.status === 'draft') actions.push('<button type="button" class="button button-quiet" data-qt-edit-client="' + escapeHtmlSafe(r.id) + '">تعديل العميل</button>');
              if (r.status === 'draft') actions.push('<button type="button" class="button button-quiet" data-qt-edit-draft="' + escapeHtmlSafe(r.id) + '">تعديل البنود والتسعير</button>');
              if (['draft', 'presented'].includes(r.status)) actions.push('<button type="button" class="button button-quiet" data-qt-reject="' + escapeHtmlSafe(r.id) + '">تسجيل الرفض</button>');
              if (['presented', 'rejected'].includes(r.status)) actions.push('<button type="button" class="button button-quiet" data-qt-revise="' + escapeHtmlSafe(r.id) + '">نسخة جديدة</button>');
              actions.push('<button type="button" class="button button-quiet" data-qt-clone="' + escapeHtmlSafe(r.id) + '">نسخ العرض</button>');
              const primaryAction = !r.work_order_id && (r.status === 'presented'||(['draft','rejected'].includes(r.status)&&(r.versions||[]).some(v=>v.presentedAt&&v.status==='superseded')))
                ? '<button type="button" class="button button-primary" data-qt-approve="' + escapeHtmlSafe(r.id) + '">اعتماد وتحويل</button>'
                : (r.work_order_id ? '<span class="muted">تم التحويل</span>' : '');
              return '<tr>' +
                '<td data-col-key="displayNumber">' + escapeHtmlSafe(r.display_number) + (r.cloned_from_id ? ' <span class="badge">نسخة</span>' : '') + '</td>' +
                '<td data-col-key="client">' + clientCell + '</td>' +
                '<td data-col-key="description">' + escapeHtmlSafe(r.item_description ?? '—') + (Number(r.items_count) > 1 ? ' <span class="muted">(' + escapeHtmlSafe(r.items_count) + ' بنود)</span>' : '') + '</td>' +
                '<td data-col-key="quantity">' + escapeHtmlSafe(r.quantity ?? '—') + '</td>' +
                '<td data-col-key="total">' + fmtEgp(r.line_total_piasters) + '</td>' +
                '<td data-col-key="validUntil">' + escapeHtmlSafe(r.valid_until ? String(r.valid_until).slice(0, 10) : '—') + '</td>' +
                '<td data-col-key="status"><span class="badge' + (r.status === 'rejected' ? ' is-danger' : r.status === 'draft' ? ' is-warning' : '') + '">' + escapeHtmlSafe(statusLabel) + '</span>' + (r.rejection_reason ? '<div class="muted">' + escapeHtmlSafe(r.rejection_reason) + '</div>' : '') + (r.status === 'draft' && r.policy_change ? '<div class="muted">تغير التسعير من ' + fmtEgp(r.policy_change.oldTotalPiasters) + ' إلى ' + fmtEgp(r.policy_change.newTotalPiasters) + '</div>' : '') + (r.status === 'draft' && r.material_price_change ? '<div class="muted">تغير سعر الخامة · إجمالي العرض من ' + fmtEgp(r.material_price_change.oldTotalPiasters) + ' إلى ' + fmtEgp(r.material_price_change.newTotalPiasters) + '</div>' : '') + '</td>' +
                '<td data-col-key="workOrder">' + escapeHtmlSafe(r.work_order_number ?? '—') + '</td>' +
                '<td data-col-key="document">' + (r.status === 'draft'
                  ? '<button type="button" class="button button-quiet" data-qt-present="' + escapeHtmlSafe(r.id) + '"' + (r.client_id ? '' : ' disabled title="اختر العميل أولًا"') + '>' + (window.madarPreviewMode?'تقديم العرض':'تقديم + PDF') + '</button>'
                  : (['presented', 'approved', 'converted'].includes(r.status)
                    ? (window.madarPreviewMode ? '<button type="button" class="button button-quiet" data-preview-quote="'+escapeHtmlSafe(r.id)+'">عرض وطباعة العرض</button>' : '<button type="button" class="button button-quiet" data-qt-pdf="' + escapeHtmlSafe(r.id) + '">PDF العرض</button>')
                    : '—')) + '</td>' +
                '<td data-col-key="invoice">' + (r.invoice_id
                  ? escapeHtmlSafe(r.invoice_number ?? '—') +
                    (window.madarPreviewMode ? '' : ' <button type="button" class="button button-quiet" data-qt-invoice-pdf="' + escapeHtmlSafe(r.invoice_id) + '" data-qt-number="' + escapeHtmlSafe(r.invoice_number ?? '') + '">PDF</button>' +
                    ' <button type="button" class="button button-quiet" data-qt-resend="' + escapeHtmlSafe(r.invoice_id) + '" data-qt-number="' + escapeHtmlSafe(r.invoice_number ?? '') + '">إعادة إرسال</button>')
                  : '—') + '</td>' +
                '<td data-col-key="actions">' +
                  '<div class="v3-toolbar">' +
                    primaryAction +
                    actions.join('') +
                    '<button type="button" class="button button-quiet" data-qt-versions="' + escapeHtmlSafe(r.id) + '">الإصدارات والمرفقات</button>' +
                    '<button type="button" class="button button-quiet" data-qt-ref-diff="' + escapeHtmlSafe(r.id) + '" data-qt-num="' + escapeHtmlSafe(r.display_number) + '">فروق المرجع</button>' +
                    (r.sheet_pricing ? '<button type="button" class="button button-quiet" data-qt-sheet-view="' + escapeHtmlSafe(r.id) + '">تفاصيل حساب الخامات</button>' : '') +
                  '</div>' +
                '</td>' +
              '</tr>';
            }).join('') : '<tr><td colspan="11">لا توجد عروض أسعار مطابقة.</td></tr>') +
          '</tbody>' +
        '</table></div>' +
      '</section>';
    content.querySelectorAll('[data-qt-versions]').forEach(btn=>btn.addEventListener('click',async()=>{
      const quote=rows.find(r=>r.id===btn.dataset.qtVersions);if(!quote)return;
      const backdrop=document.createElement('div');backdrop.className='modal-backdrop';
      const card=document.createElement('div');card.className='modal-card';backdrop.append(card);document.body.append(backdrop);
      card.innerHTML='<div class="form-grid"><h3>إصدارات العرض</h3><select class="input" data-version>'+
        (quote.versions||[]).map(v=>'<option value="'+escapeHtmlSafe(v.id)+'">'+escapeHtmlSafe('نسخة '+v.version+' · '+v.status+' · '+fmtEgp(v.pricePiasters))+'</option>').join('')+
        '</select><div data-version-files></div><button type="button" data-version-close>إغلاق</button></div>';
      const select=card.querySelector('[data-version]'),host=card.querySelector('[data-version-files]');
      let refreshSequence=0;
      const refresh=async()=>{
        const sequence=++refreshSequence;
        const version=(quote.versions||[]).find(v=>v.id===select.value);if(!version)return;
        const links=(await apiRequest('/api/v3/files/links?entityType=quotation_version&entityId='+encodeURIComponent(version.id))).links||[];
        if(sequence!==refreshSequence||select.value!==version.id)return;
        host.innerHTML='<p>التكلفة التقديرية '+(version.costPiasters==null?'غير مسجلة':fmtEgp(version.costPiasters))+'</p>'+
          links.map((l,i)=>'<div><button type="button" data-file="'+i+'">'+escapeHtmlSafe(l.displayName)+'</button> · '+
            escapeHtmlSafe(l.scanState)+(version.status==='draft'?'<button type="button" data-detach="'+i+'">إزالة من المسودة</button>':'')+'</div>').join('')+
          (version.status==='draft'?'<input type="file" data-upload><button type="button" data-upload-btn>إرفاق للنسخة</button>':'')+'<p data-file-error class="inline-error"></p>';
        host.querySelectorAll('[data-file]').forEach(b=>b.onclick=async()=>{
          try {await downloadLinkedFile(links[Number(b.dataset.file)],'quotation_version',version.id);}
          catch(e){host.querySelector('[data-file-error]').textContent=e.message;}
        });
        host.querySelectorAll('[data-detach]').forEach(b=>b.onclick=async()=>{
          try {b.disabled=true;await apiRequest('/api/v3/files/links/'+encodeURIComponent(links[Number(b.dataset.detach)].linkId)+'/detach',
            {method:'POST',body:JSON.stringify({operationId:crypto.randomUUID()})});await refresh();}
          catch(e){host.querySelector('[data-file-error]').textContent=e.message;b.disabled=false;}
        });
        const upload=host.querySelector('[data-upload-btn]');
        if(upload)upload.onclick=async()=>{try{const file=host.querySelector('[data-upload]').files[0];if(!file)return;
          upload.disabled=true;await uploadLinkedFile(file,'quotation_version',version.id,'attachment');await refresh();
        }catch(e){host.querySelector('[data-file-error]').textContent=e.message;}finally{upload.disabled=false;}};
      };
      const load=()=>refresh().catch(e=>{host.textContent=e.message;});
      select.onchange=load;card.querySelector('[data-version-close]').onclick=()=>backdrop.remove();await load();
    }));
    document.querySelector('#qt-status-filter')?.addEventListener('change', (e) => renderQuotationsConsole(e.target.value));
    document.querySelector('#qt-open-multi')?.addEventListener('click', () => { state.v5InitialTab = 'pricing'; void openResolvedSection('v5-workflows'); });
    void applySavedTablePrefs('quotations', content.querySelector('[data-pref-table="quotations"]'));
    content.querySelectorAll('[data-qt-sheet-view]').forEach((button) => {
      button.addEventListener('click', async () => {
        const quote = rows.find((r) => r.id === button.dataset.qtSheetView);
        if (!quote?.sheet_pricing || !quote.sheet_calculation) return;
        let materials = [];
        try { materials = (await apiRequest('/api/v3/inventory/overview')).references?.materials ?? []; } catch {}
        const backdrop = document.createElement('div');
        backdrop.className = 'modal-backdrop';
        const card = document.createElement('div');
        card.className = 'modal-card';
        const calc = quote.sheet_calculation;
        card.innerHTML = '<h3>تفاصيل حساب ' + escapeHtmlSafe(quote.display_number) + '</h3>' +
          quote.sheet_pricing.materials.map((m, index) => {
            const grid = calc.grids[index];
            const name = materials.find((item) => item.id === m.materialId)?.name || m.materialId;
            return '<p><strong>' + escapeHtmlSafe(name) + '</strong> · ' +
              escapeHtmlSafe(m.sheetWidthMm + ' × ' + m.sheetLengthMm) + ' مم · سعة ' + escapeHtmlSafe(grid.piecesPerSheet) +
              ' قطعة/لوح · سحب ' + escapeHtmlSafe(grid.pulledSheets) + ' لوح · محمل ' + escapeHtmlSafe(grid.billedSheetsEquivalent) +
              ' لوح · تكلفة ' + fmtEgp(grid.materialChargePiasters) + '</p>';
          }).join('') +
          '<p>التشغيل ' + fmtEgp(calc.price.overheadPiasters) + ' · التكلفة التقديرية ' + fmtEgp(calc.price.estimatedCostPiasters) +
          ' · الربح التقديري ' + fmtEgp(calc.price.estimatedProfitPiasters) + ' · الهامش ' + escapeHtmlSafe(calc.price.marginPercent) + '%</p>' +
          '<p>قبل الضريبة ' + fmtEgp(calc.netPiasters) + ' · الإجمالي بعد الضريبة ' + fmtEgp(calc.totalPiasters) + '</p>' +
          '<button type="button" class="button button-quiet" data-close>إغلاق</button>';
        backdrop.append(card);
        document.body.append(backdrop);
        card.querySelector('[data-close]').addEventListener('click', () => backdrop.remove());
        backdrop.addEventListener('click', (event) => { if (event.target === backdrop) backdrop.remove(); });
      });
    });
    document.querySelector('#qt-owner-v2-calc')?.addEventListener('click', () => {
      document.querySelectorAll('.modal-backdrop').forEach((el) => el.remove());
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop';
      const card = document.createElement('div');
      card.className = 'modal-card';
      card.innerHTML = `
        <form id="v2-calc-form" class="form-grid v2-calc-grid">
          <h3>حاسبة المالك V2 (حد 85% شامل · ×3 افتراضي)</h3>
          <label><span>عرض اللوح (مم)</span><input name="sheetWidthMm" class="input" type="number" value="2000" required></label>
          <label><span>طول اللوح (مم)</span><input name="sheetLengthMm" class="input" type="number" value="800" required></label>
          <label><span>عرض القطعة (مم)</span><input name="partWidthMm" class="input" type="number" value="400" required></label>
          <label><span>طول القطعة (مم)</span><input name="partLengthMm" class="input" type="number" value="400" required></label>
          <label><span>الكمية المطلوبة</span><input name="quantity" class="input" type="number" value="5" required></label>
          <label><span>سعر اللوح (ج.م)</span><input name="sheetCostEgp" class="input" type="number" step="0.01" value="1000" required></label>
          <label><span>التغليف (ج.م)</span><input name="packagingEgp" class="input" type="number" step="0.01" value="25"></label>
          <label><span>مخصص التشغيل (ج.م)</span><input name="overheadEgp" class="input" type="number" step="0.01" value="200"></label>
          <label><span>الخصم (ج.م)</span><input name="discountEgp" class="input" type="number" step="0.01" value="0"></label>
          <label><span>شحن محصّل (ج.م)</span><input name="shippingCollectedEgp" class="input" type="number" step="0.01" value="0"></label>
          <label><span>تكلفة الشحن الفعلية (ج.م)</span><input name="shippingCostEgp" class="input" type="number" step="0.01" value="0"></label>
          <label><span>ضريبة (%)</span><input name="taxRatePercent" class="input" type="number" step="0.01" value="0"></label>
          <label class="cc-toolbar"><input name="overheadPassthrough" type="checkbox"> <span>استثناء التشغيل (×1)</span></label>
          <div class="v3-toolbar">
            <button type="submit" class="button button-primary">احسب (خادم V3)</button>
            <button type="button" class="button button-quiet" id="v2-calc-close">إغلاق</button>
          </div>
          <div id="v2-calc-out"></div>
        </form>`;
      backdrop.append(card);
      backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
      card.querySelector('#v2-calc-close')?.addEventListener('click', () => backdrop.remove());
      card.querySelector('#v2-calc-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.currentTarget);
        const out = card.querySelector('#v2-calc-out');
        out.innerHTML = '<p class="muted">جاري الحساب…</p>';
        try {
          const grid = await apiRequest('/api/v3/workshop/cut-grid-v2', {
            method: 'POST',
            body: JSON.stringify({
              sheetWidthMm: Number(fd.get('sheetWidthMm')),
              sheetLengthMm: Number(fd.get('sheetLengthMm')),
              partWidthMm: Number(fd.get('partWidthMm')),
              partLengthMm: Number(fd.get('partLengthMm')),
              quantity: Number(fd.get('quantity')),
              sheetUnitCostPiasters: Math.round(Number(fd.get('sheetCostEgp')) * 100)
            })
          });
          const price = await apiRequest('/api/v3/pricing/calculate-v2', {
            method: 'POST',
            body: JSON.stringify({
              materialRefPiasters: Number(grid.materialChargePiasters),
              packagingPiasters: Math.round(Number(fd.get('packagingEgp') || 0) * 100),
              overheadPiasters: Math.round(Number(fd.get('overheadEgp') || 0) * 100),
              discountPiasters: Math.round(Number(fd.get('discountEgp') || 0) * 100),
              shippingCollectedPiasters: Math.round(Number(fd.get('shippingCollectedEgp') || 0) * 100),
              shippingActualCostPiasters: Math.round(Number(fd.get('shippingCostEgp') || 0) * 100),
              taxRatePercent: String(fd.get('taxRatePercent') || '0'),
              lineExceptions: fd.get('overheadPassthrough') ? { overhead: 'passthrough' } : {}
            })
          });
          out.innerHTML = `<div class="cc-decision-card ${price.ownerApprovalRequired ? 'is-critical' : ''}">
            <strong>النتيجة (${escapeHtmlSafe(grid.policyVersion)} · ${escapeHtmlSafe(price.formulaVersion)})</strong>
            <div>السعة: ${grid.piecesPerSheet} قطعة/لوح · سحب ${grid.pulledSheets} ألواح · المحمّل ${escapeHtmlSafe(grid.billedSheetsEquivalent)} لوح · خامة ${fmtEgp(grid.materialChargePiasters)}</div>
            <div>مستهلكات (5%): ${fmtEgp(price.suppliesPiasters)} · التكلفة المقدرة: ${fmtEgp(price.estimatedCostPiasters)}</div>
            <div><strong>صافي البيع قبل الضريبة: ${fmtEgp(price.netSaleBeforeTaxPiasters)}</strong> · الضريبة: ${fmtEgp(price.taxPiasters)} · الإجمالي: ${fmtEgp(price.grandTotalWithTaxPiasters)}</div>
            <div><strong>الربح التقديري: ${fmtEgp(price.estimatedProfitPiasters)} · الهامش: ${escapeHtmlSafe(price.marginPercent)}%</strong> ${price.ownerApprovalRequired ? '<span class="badge is-danger">أقل من 25% — يتطلب اعتماد المالك</span>' : '<span class="badge is-success">هامش مقبول</span>'}</div>
            <div class="v3-toolbar mt-8"><button type="button" class="button button-primary" id="v2-calc-apply-quote">تطبيق في عرض سعر جديد</button></div>
          </div>`;
          out.querySelector('#v2-calc-apply-quote')?.addEventListener('click', () => {
            const qty = Math.max(1, Number(fd.get('quantity') || 1));
            const totalBeforeTax = Number(price.netSaleBeforeTaxPiasters || 0);
            const unitPriceEgp = (totalBeforeTax / qty / 100).toFixed(2);
            const note = price.ownerApprovalRequired ? 'تحذير: الهامش أقل من 25% — يتطلب اعتماد المالك الموثق.' : '';
            backdrop.remove();
            openNewQuotationDialog({
              description: `تشغيل لوح ${fd.get('sheetWidthMm')}×${fd.get('sheetLengthMm')}مم — قطعة ${fd.get('partWidthMm')}×${fd.get('partLengthMm')}مم (${grid.billedSheetsEquivalent} لوح)`,
              quantity: String(qty),
              price: unitPriceEgp,
              warning: note
            });
          });
        } catch (err) {
          out.innerHTML = `<p class="inline-error">${escapeHtmlSafe(err.message)}</p>`;
        }
      });
      document.body.append(backdrop);
    });
    const ensureInventoryLoaded = async () => {
      if (!state.inventoryOverview) {
        state.inventoryOverview = await apiRequest('/api/v3/inventory/overview');
      }
    };
    document.querySelector('#qt-pricing-calc')?.addEventListener('click', async () => {
      try {
        await ensureInventoryLoaded();
        openInventoryDialog('calculate-price');
      } catch (err) {
        alert(err.message || 'تعذر فتح حاسبة التسعير.');
      }
    });
    document.querySelector('#qt-packaging-calc')?.addEventListener('click', async () => {
      try {
        await ensureInventoryLoaded();
        openInventoryDialog('estimate-packaging');
      } catch (err) {
        alert(err.message || 'تعذر فتح حاسبة التغليف.');
      }
    });
    content.querySelectorAll('[data-qt-ref-diff]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const qId = btn.getAttribute('data-qt-ref-diff');
        const qNum = btn.getAttribute('data-qt-num') || '';
        btn.disabled = true;
        try {
          const diff = await apiRequest(`/api/v3/pricing/quotes/${encodeURIComponent(qId)}/reference-changes`);
          const changed = diff.changedMaterials ?? [];
          if (!changed.length) {
            showToast(`العرض ${qNum}: لا توجد فروق في الأسعار المرجعية للخامات.`);
          } else {
            showToast(`العرض ${qNum}: ${changed.length} خامة متغيرة السعر المرجعي · الأثر التقديري ${fmtEgp(diff.impactPiasters)}.`);
          }
        } catch (err) {
          alert(err.message || 'تعذر فحص فروق السعر المرجعي.');
        } finally {
          btn.disabled = false;
        }
      });
    });
    function bindQuoteBranches(form,initial='') {
      const client=form.querySelector('[name="clientId"]'),branch=form.querySelector('[name="clientBranchId"]');
      if(!client||!branch)return;
      let request=0;
      const load=async()=>{
        const seq=++request,id=client.value;branch.innerHTML='<option value="">المقر الرئيسي</option>';branch.disabled=Boolean(id);
        if(!id)return;
        try {
          const profile=await apiRequest('/api/v3/clients/'+encodeURIComponent(id)+'/profile');
          if(seq!==request)return;
          for(const b of (profile.branches||[]).filter(b=>b.active)) {
            const option=document.createElement('option');option.value=b.id;option.textContent=b.label+' · '+b.address;branch.append(option);
          }
          if(initial)branch.value=initial;
        } finally {if(seq===request){branch.disabled=false;initial='';}}
      };
      client.onchange=()=>{initial='';void load().catch(e=>showToast(e.message,true));};
      void load().catch(e=>showToast(e.message,true));
    }
    const openNewQuotationDialog = (defaults = null) => {
      const draft=defaults?.draftQuote;
      document.querySelectorAll('.modal-backdrop').forEach((el) => el.remove());
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop';
      const dialog = document.createElement('div');
      dialog.className = 'modal-card';
      const form = document.createElement('form');
      form.className = 'form-grid';
      const clientOptions = '<option value="">عميل نقدي / غير محدد</option>' +
        clients.map((c) => '<option value="' + escapeHtmlSafe(c.id) + '">' + escapeHtmlSafe((c.client_code ? c.client_code + ' · ' : '') + c.name) + '</option>').join('');
      form.innerHTML =
        '<h3>'+(draft?'تعديل مسودة العرض':'إنشاء عرض سعر جديد (متعدد البنود)')+'</h3>' +
        (defaults?.warning ? '<div class="inline-error full">' + escapeHtmlSafe(defaults.warning) + '</div>' : '') +
        '<label><span>العميل</span><select name="clientId" class="input">' + clientOptions + '</select></label>' +
        '<label>فرع العميل<select name="clientBranchId" class="input"><option value="">المقر الرئيسي</option></select></label>' +
        '<label><span>رقم العرض</span><input name="displayNumber" class="input" type="text" required placeholder="Q-2026-101"></label>' +
        '<label><span>صالح حتى (اختياري)</span><input name="validUntil" class="input" type="date"></label>' +
        '<div class="full"><strong>بنود العرض</strong>' +
          '<div id="qt-items-list" class="form-grid mt-8"></div>' +
          '<div class="v3-toolbar mt-8">' +
            '<button type="button" class="button button-quiet" id="qt-add-item">＋ إضافة بند</button>' +
            '<button type="button" class="button button-quiet" id="qt-sheet-toggle">تسعير متعدد الخامات</button>' +
            '<span class="muted" id="qt-items-total">الإجمالي التقديري: 0.00 ج.م</span>' +
          '</div>' +
          '<div id="qt-sheet-panel" hidden class="panel mt-8">' +
            '<p class="muted">اربط كل خامة ببندها. يمكن تجميع القص المتوافق من غير تدوير، والحساب يشمل العرض كله.</p>' +
            '<label><input type="checkbox" id="qt-share-sheets" checked> تجميع القص المتوافق</label>' +
            '<div id="qt-sheet-rows"></div>' +
            '<button type="button" class="button button-quiet" id="qt-sheet-add">＋ خامة</button>' +
            '<div class="form-grid mt-8">' +
              '<label>مخصص التشغيل اليدوي (فارغ = تلقائي)<input class="input" data-sheet-cost="overheadPiasters" type="number" min="0" step=".01" placeholder="تلقائي"></label>' +
              '<label>مصاريف الشركة الشهرية<input class="input" id="qt-monthly-cost" type="number" min="0" step=".01" value="500000"></label>' +
              '<label>مستهدف المبيعات الشهري<input class="input" id="qt-monthly-target" type="number" min=".01" step=".01" value="1500000"></label>' +
              '<label>مستهدف الربح الشهري<input class="input" id="qt-monthly-profit" type="number" min="0" step=".01" value="500000"></label>' +
              '<label>تكلفة التغليف اليدوية بعد المراجعة<input class="input" data-sheet-cost="packagingPiasters" type="number" min="0" step=".01" placeholder="أدخل 0 لو بدون تغليف"></label>' +
              '<label>الشحن المحصل<input class="input" data-sheet-cost="shippingCollectedPiasters" type="number" min="0" step=".01" value="0"></label>' +
              '<label>تكلفة الشحن<input class="input" data-sheet-cost="shippingActualCostPiasters" type="number" min="0" step=".01" value="0"></label>' +
              '<label>نوع خصم العرض<select class="input" id="qt-discount-kind"><option value="amount">مبلغ</option><option value="percent">نسبة %</option></select></label>' +
              '<label>خصم العرض<input class="input" id="qt-discount-value" type="number" min="0" step=".01" value="0"></label>' +
              '<label>معامل التسعير<input class="input" id="qt-sheet-mult" type="number" min="1" step="any" value="3"></label>' +
              '<label>الضريبة %<input class="input" id="qt-sheet-tax" type="number" min="0" max="100" step="any" value="0"></label>' +
              '<label><input type="checkbox" id="qt-sheet-overhead-pass"> استثناء التشغيل من المضاعف</label>' +
              '<label><input type="checkbox" data-sheet-pass="material"> استثناء الخامات</label>' +
              '<label><input type="checkbox" data-sheet-pass="supplies"> استثناء المستهلكات</label>' +
              '<label><input type="checkbox" data-sheet-pass="packaging"> استثناء التغليف</label>' +
            '</div>' +
            '<label><input type="checkbox" id="qt-auto-packaging"> حساب التغليف تلقائيًا حسب أبعاد المنتجات وحد الطرد</label>' +
            '<details class="mt-8"><summary>إعدادات التغليف الفعلية</summary><div class="form-grid">' +
              [['lengthMm','أقصى طول الطرد'],['widthMm','أقصى عرض الطرد'],['heightMm','أقصى ارتفاع الطرد']].map(([k,l])=>
                '<label>'+l+' مم<input class="input" type="number" min="1" step="1" data-parcel-max="'+k+'"></label>').join('') +
              ['bubble','stretch'].map(kind=>'<fieldset data-pack-roll="'+kind+'"><legend>'+(kind==='bubble'?'فقاعات':'استرتش')+'</legend>' +
                '<label><input type="checkbox" data-roll-enabled> استخدام الرول</label>' +
                [['price','سعر الرول ج.م'],['usableLengthMm','طول الرول مم'],['usableWidthMm','عرض الرول مم'],['overlapMm','التداخل مم'],
                 ['layers','عدد الطبقات'],['seamAllowanceMm','سماح الوصلة مم'],['endCoverageMm','تغطية الأطراف مم']].map(([k,l])=>
                  '<label>'+l+'<input class="input" type="number" min="0" step="'+(k==='price'?'.01':'1')+'" data-roll-field="'+k+'" '+
                  (['overlapMm','seamAllowanceMm','endCoverageMm'].includes(k)?'value="0"':k==='layers'?'value="1"':'')+'></label>').join('')+'</fieldset>').join('') +
            '</div></details>' +
            '<label><input type="checkbox" id="qt-margin-approval"> اعتماد المالك عند انخفاض الهامش</label>' +
            '<label>سبب اعتماد الهامش<input class="input" id="qt-margin-reason" type="text"></label>' +
            '<label><input type="checkbox" id="qt-estimate-approval"> اعتماد المالك للأسعار التقديرية للخامات غير المسعرة</label>' +
            '<label>سبب اعتماد السعر التقديري<input class="input" id="qt-estimate-reason" type="text"></label>' +
            '<button type="button" class="button button-primary" id="qt-sheet-calculate">احسب وطبّق على العرض</button>' +
            '<div id="qt-sheet-result" aria-live="polite"></div>' +
          '</div>' +
        '</div>' +
        '<p class="inline-error full" data-role="err" hidden></p>' +
        '<div class="v3-toolbar full">' +
          '<button type="submit" class="button button-primary">حفظ عرض السعر</button>' +
          '<button type="button" class="button button-quiet" data-role="cancel">إلغاء</button>' +
        '</div>';
      dialog.append(form);
      if(draft) {
        form.querySelector('[name="clientId"]').value=draft.client_id||'';
        const number=form.querySelector('[name="displayNumber"]');number.value=draft.display_number;number.readOnly=true;
        form.querySelector('[name="validUntil"]').value=draft.valid_until?.slice(0,10)||'';
      }
      bindQuoteBranches(form,draft?.client_branch_id||'');
      backdrop.append(dialog);
      document.body.append(backdrop);

      const itemsHost = form.querySelector('#qt-items-list');
      const totalEl = form.querySelector('#qt-items-total');
      let appliedSheetPricing = null;
      let appliedSheetUnitPrice = null;
      let appliedSheetTotals = null;
      let appliedSheetExpected = null;
      let sheetRevision = 0;
      const sheetPanel = form.querySelector('#qt-sheet-panel');
      const sheetRows = form.querySelector('#qt-sheet-rows');
      const sheetResult = form.querySelector('#qt-sheet-result');
      const addSheetRow = (materials) => {
        const row = document.createElement('div');
        row.className = 'form-grid panel mt-8';
        row.setAttribute('data-sheet-row', '');
        row.innerHTML = '<label>بند العرض<select class="input" data-sheet-product></select></label>' +
          '<label>الخامة<select class="input" data-sheet-material><option value="">اختر لوحًا</option>' +
          materials.map((m) => '<option value="' + escapeHtmlSafe(m.id) + '">' + escapeHtmlSafe(m.name) + '</option>').join('') + '</select></label>' +
          '<label><input type="checkbox" data-sheet-owned> خامة العميل</label>' +
          [['sheetWidthMm','عرض اللوح مم'],['sheetLengthMm','طول اللوح مم'],['partWidthMm','عرض القطعة مم'],['partLengthMm','طول القطعة مم'],
           ['partsPerProduct','عدد الأجزاء لكل منتج'],['reference','سعر اللوح المرجعي'],['actual','تكلفة اللوح الفعلية'],
           ['marginMm','هامش اللوح مم'],['kerfMm','مسافة القص مم']].map(([key, label]) =>
            '<label>' + label + '<input class="input" data-sheet-field="' + key + '" type="number" min="0" step="' + (['reference','actual'].includes(key) ? '.01' : '1') + '" value="' +
            (key === 'partsPerProduct' ? '1' : ['marginMm','kerfMm'].includes(key) ? '0' : '') + '"></label>').join('') +
          '<button type="button" class="button button-quiet" data-sheet-remove>حذف الخامة</button>';
        row.querySelector('[data-sheet-material]').addEventListener('change', (event) => {
          const id = event.target.value;
          const overview = state.inventoryOverview;
          const mat = materials.find((m) => m.id === id);
          const set = (key, value) => { row.querySelector('[data-sheet-field="' + key + '"]').value = value ?? ''; };
          set('sheetWidthMm', mat?.sheetWidthMm ?? (Number(mat?.width) || ''));
          set('sheetLengthMm', mat?.sheetLengthMm ?? (Number(mat?.length) || ''));
          const ref = overview?.lastReferencePrices?.find((p) => p.materialId === id)?.pricePiasters;
          const actual = overview?.lastActualPrices?.find((p) => p.materialId === id)?.pricePiasters;
          set('reference', ref == null ? '' : (Number(ref) / 100).toFixed(2));
          set('actual', actual == null ? '' : (Number(actual) / 100).toFixed(2));
        });
        row.querySelector('[data-sheet-remove]').addEventListener('click', () => {
          row.remove(); invalidateSheet();
        });
        sheetRows.append(row);
        refreshSheetProducts();
      };
      const invalidateSheet = () => {
        sheetRevision++;
        if (appliedSheetPricing) {
          appliedSheetPricing = null;
          appliedSheetUnitPrice = null;
          appliedSheetTotals = null;
          appliedSheetExpected = null;
          itemsHost.querySelectorAll('[data-unified-price]').forEach(field=>{field.value='';delete field.dataset.unifiedPrice;});
          updateTotal();
        }
        sheetResult.textContent = '';
      };
      let sheetMaterials = [];
      form.querySelector('#qt-sheet-toggle').addEventListener('click', async () => {
        sheetPanel.hidden = !sheetPanel.hidden;
        itemsHost.querySelectorAll('[data-sheet-product-options]').forEach(el=>{el.hidden=sheetPanel.hidden;});
        if (sheetPanel.hidden || sheetRows.children.length) return;
        try {
          await ensureInventoryLoaded();
          sheetMaterials = (state.inventoryOverview.references?.materials ?? []).filter((m) => m.unit === 'sheet' && (!m.status || m.status === 'active'));
          addSheetRow(sheetMaterials);
        } catch (error) { sheetResult.textContent = error.message; }
      });
      form.querySelector('#qt-sheet-add').addEventListener('click', () => { addSheetRow(sheetMaterials); invalidateSheet(); });
      const onSheetInput = event => {
        if (!event.target.matches('#qt-margin-approval,#qt-margin-reason')) invalidateSheet();
      };
      sheetPanel.addEventListener('input', onSheetInput);
      sheetPanel.addEventListener('change', onSheetInput);
      function refreshSheetProducts() {
        const products=[...itemsHost.querySelectorAll('[data-qt-row]')];
        sheetRows.querySelectorAll('[data-sheet-product]').forEach(select=>{
          const previous=select.value;
          select.replaceChildren(...products.map((row,i)=>new Option(
            (i+1)+' · '+(row.querySelector('[data-field="desc"]').value || 'بند جديد'),row.dataset.productKey)));
          if (products.some(row=>row.dataset.productKey===previous)) select.value=previous;
        });
      }
      form.querySelector('#qt-sheet-calculate').addEventListener('click', async () => {
        const revision=sheetRevision;
        sheetResult.textContent='جاري الحساب…';
        try {
          const rows=[...itemsHost.querySelectorAll('[data-qt-row]')];
          const products=rows.map(row=>({
            description:row.querySelector('[data-field="desc"]').value.trim(),
            quantity:Number(row.querySelector('[data-field="qty"]').value),materials:[]
          }));
          rows.forEach((row,i)=>{
            const kind=row.querySelector('[data-field="discount-kind"]').value;
            const value=row.querySelector('[data-field="discount-value"]').value || '0';
            products[i].discount=kind==='percent' ? {ratePercent:value} : {fixedPiasters:Math.round(Number(value)*100)};
            const multiplier=row.querySelector('[data-field="multiplier"]').value;
            if (multiplier) products[i].lineExceptions=Object.fromEntries(['material','supplies','packaging','service','overhead','external'].map(k=>[k,multiplier]));
          });
          if (products.some(p=>!p.description || !Number.isSafeInteger(p.quantity) || p.quantity<1)) {
            throw new Error('اكتب وصفًا وكمية صحيحة لكل منتج.');
          }
          for (const row of sheetRows.querySelectorAll('[data-sheet-row]')) {
            const index=rows.findIndex(r=>r.dataset.productKey===row.querySelector('[data-sheet-product]').value);
            const value=key=>Number(row.querySelector('[data-sheet-field="'+key+'"]').value);
            const materialId=row.querySelector('[data-sheet-material]').value;
            const customerOwned=row.querySelector('[data-sheet-owned]').checked;
            if (index<0 || !materialId || (!customerOwned && (!row.querySelector('[data-sheet-field="reference"]').value
                || !row.querySelector('[data-sheet-field="actual"]').value))) throw new Error('اختر البند والخامة وأسعارها.');
            products[index].materials.push({materialId,sheetWidthMm:value('sheetWidthMm'),sheetLengthMm:value('sheetLengthMm'),
              partWidthMm:value('partWidthMm'),partLengthMm:value('partLengthMm'),partsPerProduct:value('partsPerProduct'),
              marginMm:value('marginMm'),kerfMm:value('kerfMm'),customerOwned,referenceUnitPricePiasters:Math.round(value('reference')*100),
              actualUnitCostPiasters:Math.round(value('actual')*100)});
          }
          rows.forEach((row,i)=>{
            const service=Math.round(Number(row.querySelector('[data-field="service-cost"]').value || 0)*100);
            if (!Number.isSafeInteger(service) || service<0) throw new Error('تكلفة الخدمة غير صالحة.');
            products[i].serviceCostPiasters=service;
            const externalCost=row.querySelector('[data-field="external-cost"]').value;
            const externalCharge=row.querySelector('[data-field="external-charge"]').value;
            const override=row.querySelector('[data-field="sale-override"]').value;
            const reason=row.querySelector('[data-field="sale-reason"]').value.trim();
            const amount=value=>{
              const piasters=Math.round(Number(value)*100);
              if (!Number.isSafeInteger(piasters) || piasters<0) throw new Error('المبلغ غير صالح.');
              return piasters;
            };
            if (externalCost!=='') products[i].externalActualCostPiasters=amount(externalCost);
            if (externalCharge!=='') products[i].externalChargePiasters=amount(externalCharge);
            if (override!=='') {
              if (reason.length<3 || reason.length>500) throw new Error('اكتب سبب تعديل السعر من ٣ إلى ٥٠٠ حرف.');
              products[i].manualSaleOverridePiasters=amount(override);
              products[i].manualOverrideReason=reason;
            }
          });
          const autoPackaging=sheetPanel.querySelector('#qt-auto-packaging').checked;
          if (autoPackaging) {
            const readInt=(host,selector)=>{
              const text=host.querySelector(selector).value;
              if (text==='') throw new Error('أكمل مقاسات وإعدادات التغليف أو استخدم تكلفة يدوية بعد المراجعة.');
              const value=Number(text);
              if (!Number.isSafeInteger(value) || value<0) throw new Error('مقاسات التغليف غير صالحة.');
              return value;
            };
            const dimensions=['lengthMm','widthMm','heightMm'];
            const maxParcel=Object.fromEntries(dimensions.map(k=>[k,readInt(sheetPanel,'[data-parcel-max="'+k+'"]')]));
            const rolls=[...sheetPanel.querySelectorAll('[data-pack-roll]')].filter(r=>r.querySelector('[data-roll-enabled]').checked).map(r=>{
              const roll={kind:r.dataset.packRoll};
              for (const k of ['usableLengthMm','usableWidthMm','overlapMm','layers','seamAllowanceMm','endCoverageMm']) roll[k]=readInt(r,'[data-roll-field="'+k+'"]');
              const price=r.querySelector('[data-roll-field="price"]').value;
              if (price==='') throw new Error('سعر رول التغليف مطلوب.');
              roll.rollPricePiasters=String(Math.round(Number(price)*100));
              return roll;
            });
            if (!rolls.length) throw new Error('اختار رول تغليف واحد على الأقل.');
            rows.forEach((row,i)=>{
              const unit=Object.fromEntries(dimensions.map(k=>[k,readInt(row,'[data-field="pack-'+k+'"]')]));
              products[i].packagingPlan={unit,maxParcel,rolls};
            });
          }
          if (products.some(p=>!p.materials.length && !p.serviceCostPiasters && !p.externalActualCostPiasters)) throw new Error('أضف خامة أو تكلفة خدمة لكل منتج.');
          const costs={};
          sheetPanel.querySelectorAll('[data-sheet-cost]').forEach(el=>{costs[el.dataset.sheetCost]=Math.round(Number(el.value || 0)*100);});
          const exceptions={};
          sheetPanel.querySelectorAll('[data-sheet-pass]:checked').forEach(el=>{exceptions[el.dataset.sheetPass]='passthrough';});
          if (form.querySelector('#qt-sheet-overhead-pass').checked) exceptions.overhead='passthrough';
          products.forEach(p=>{p.lineExceptions={...exceptions,...(p.lineExceptions ?? {})};});
          if (!autoPackaging) {
            products[0].packagingPiasters=costs.packagingPiasters || 0;
            products[0].packagingReviewRequired=sheetPanel.querySelector('[data-sheet-cost="packagingPiasters"]').value==='';
          }
          const pricing={products,shareCompatibleSheets:form.querySelector('#qt-share-sheets').checked,
            defaultMultiplier:form.querySelector('#qt-sheet-mult').value,taxRatePercent:form.querySelector('#qt-sheet-tax').value,
            quoteDiscount:form.querySelector('#qt-discount-kind').value==='percent'
              ? {ratePercent:form.querySelector('#qt-discount-value').value || '0'}
              : {fixedPiasters:Math.round(Number(form.querySelector('#qt-discount-value').value || 0)*100)},
            shippingCollectedPiasters:costs.shippingCollectedPiasters || 0,shippingActualCostPiasters:costs.shippingActualCostPiasters || 0};
          const manual=sheetPanel.querySelector('[data-sheet-cost="overheadPiasters"]').value;
          if (manual!=='') products[0].overheadPiasters=costs.overheadPiasters || 0;
          else pricing.overheadBasis={method:'historical-or-monthly',
            monthlyFixedExpensePiasters:Math.round(Number(form.querySelector('#qt-monthly-cost').value)*100),
            monthlySalesTargetPiasters:Math.round(Number(form.querySelector('#qt-monthly-target').value)*100),
            monthlyProfitTargetPiasters:Math.round(Number(form.querySelector('#qt-monthly-profit').value)*100)};
          const result=await apiRequest('/api/v3/pricing/calculate-unified',{method:'POST',body:JSON.stringify(pricing)});
          if (revision!==sheetRevision) throw new Error('تغيرت بيانات الحساب. اضغط احسب مرة أخرى.');
          result.products.forEach((p,i)=>{
            const field=rows[i].querySelector('[data-field="price"]');
            const total=BigInt(p.finalNetSalePiasters), qty=BigInt(products[i].quantity);
            field.value=(Number((total+qty/2n)/qty)/100).toFixed(2); field.dataset.unifiedPrice='true';
          });
          appliedSheetPricing=pricing; appliedSheetUnitPrice=result.products.map(p=>p.finalNetSalePiasters);
          appliedSheetTotals=result.grandTotalWithTaxPiasters;
          appliedSheetExpected={estimatedCostPiasters:result.estimatedCostPiasters,
            netSaleBeforeTaxPiasters:result.netSaleBeforeTaxPiasters,grandTotalWithTaxPiasters:result.grandTotalWithTaxPiasters,
            shippingContributionPiasters:result.shippingContributionPiasters,workshopSalesKpiPiasters:result.workshopSalesKpiPiasters};
          updateTotal();
          sheetResult.innerHTML='<p>التكلفة التقديرية '+fmtEgp(result.estimatedCostPiasters)+' · الربح '+fmtEgp(result.estimatedProfitPiasters)+
            ' · الهامش '+escapeHtmlSafe(result.marginPercent)+'% · صافي البيع '+fmtEgp(result.netSaleBeforeTaxPiasters)+
            ' · الضريبة '+fmtEgp(result.taxPiasters)+' · الإجمالي '+fmtEgp(result.grandTotalWithTaxPiasters)+'</p>'+
            (result.overheadBasisSource?'<p class="muted">أساس التشغيل: '+(result.overheadBasisSource==='approved-order-history'?'أوامر معتمدة سابقة':'المستهدف الشهري')+'</p>':'')+
            (result.ownerApprovalRequired?'<p class="inline-error">الهامش أقل من ٢٥٪، يلزم اعتماد المالك وسبب الاعتماد.</p>':'')+
            result.products.map(p=>'<p>'+escapeHtmlSafe(p.description)+' · خامات '+fmtEgp(p.materialRefPiasters)+
              ' · تشغيل '+fmtEgp(p.overheadPiasters)+
              (p.packagingEstimate?' · طرود '+p.packagingEstimate.parcelCount+' · تغليف '+fmtEgp(p.packagingPiasters):'')+
              (p.packagingReviewRequired?' · التغليف يحتاج مراجعة لعدم إدخال تكلفة':'')+
              (p.proposedSalePiasters!==undefined?' · السعر المقترح '+fmtEgp(p.proposedSalePiasters):'')+
              (p.manualOverrideReason?' · فرق التعديل '+fmtEgp(BigInt(p.grossSalePiasters)-BigInt(p.proposedSalePiasters))+' · '+escapeHtmlSafe(p.manualOverrideReason):'')+
              ' · صافي '+fmtEgp(p.finalNetSalePiasters)+'</p>').join('');
        } catch (error) { sheetResult.textContent=error.message || 'تعذر الحساب.'; }
      });
      const updateTotal = () => {
        if (appliedSheetPricing && appliedSheetTotals!==null) {
          totalEl.textContent='إجمالي العرض شامل الضريبة: '+fmtEgp(appliedSheetTotals); return;
        }
        let total = 0;
        itemsHost.querySelectorAll('[data-qt-row]').forEach((row) => {
          const q = Number(row.querySelector('[data-field="qty"]').value || 0);
          const p = Number(row.querySelector('[data-field="price"]').value || 0);
          if (Number.isFinite(q) && Number.isFinite(p) && q > 0 && p > 0) total += Math.round(q * Math.round(p * 100));
        });
        totalEl.textContent = 'الإجمالي التقديري: ' + fmtEgp(total);
      };
      const addItemRow = (rowDefaults = {}) => {
        const row = document.createElement('div');
        row.dataset.productKey=crypto.randomUUID();
        row.setAttribute('data-qt-row', '1');
        row.className = 'v3-toolbar full';
        row.innerHTML =
          '<input class="input line-item-desc" data-field="desc" type="text" required placeholder="وصف البند" value="' + escapeHtmlSafe(rowDefaults.description || '') + '">' +
          '<input class="input line-item-qty" data-field="qty" type="number" step="any" min="0.01" required placeholder="الكمية" value="' + escapeHtmlSafe(rowDefaults.quantity || '1') + '">' +
          '<input class="input line-item-price" data-field="price" type="number" step="0.01" min="0.01" required placeholder="سعر الوحدة (ج.م)" value="' + escapeHtmlSafe(rowDefaults.price || '') + '">' +
          '<button type="button" class="button button-quiet" data-remove-row title="حذف البند">✕</button>' +
          '<details class="full" data-sheet-product-options '+(sheetPanel.hidden ? 'hidden' : '')+'><summary>تسعير وخصم المنتج</summary><div class="form-grid">' +
          '<label>تكلفة الخدمة للبند<input class="input" type="number" min="0" step=".01" value="0" data-field="service-cost"></label>' +
          '<label>تكلفة المورد الخارجي<input class="input" type="number" min="0" step=".01" data-field="external-cost"></label>' +
          '<label>المبلغ المحمّل على العميل للمورد (فارغ = تلقائي)<input class="input" type="number" min="0" step=".01" data-field="external-charge"></label>' +
          '<label>تعديل سعر البند قبل الخصم (إجمالي الكمية)<input class="input" type="number" min="0" step=".01" data-field="sale-override"></label>' +
          '<label>سبب تعديل السعر<input class="input" maxlength="500" data-field="sale-reason"></label>' +
          [['lengthMm','طول المنتج'],['widthMm','عرض المنتج'],['heightMm','ارتفاع المنتج']].map(([key,label])=>
            '<label>'+label+' للتغليف مم<input class="input" type="number" min="1" step="1" data-field="pack-'+key+'"></label>').join('') +
          '<label>نوع الخصم<select class="input" data-field="discount-kind"><option value="amount">مبلغ</option><option value="percent">نسبة %</option></select></label>' +
          '<label>قيمة الخصم<input class="input" type="number" min="0" step="any" value="0" data-field="discount-value"></label>' +
          '<label>معامل المنتج (فارغ = الافتراضي)<input class="input" type="number" min="0.000001" step="any" data-field="multiplier"></label></div></details>';
        row.querySelectorAll('input').forEach((inp) => inp.addEventListener('input', ()=>{
          invalidateSheet();
          refreshSheetProducts(); updateTotal();
        }));
        row.querySelectorAll('select').forEach(el=>el.addEventListener('change',()=>{invalidateSheet();updateTotal();}));
        row.querySelector('[data-remove-row]').addEventListener('click', () => {
          if (itemsHost.querySelectorAll('[data-qt-row]').length > 1) {
            row.remove();
            invalidateSheet();
            refreshSheetProducts();
            updateTotal();
          }
        });
        itemsHost.append(row);
        invalidateSheet();
        refreshSheetProducts();
        updateTotal();
      };
      if(draft) {
        for(const item of draft.quote_items||[]) addItemRow({description:item.description,quantity:String(item.quantity),
          price:(Number(item.lineTotalPiasters)/Number(item.quantity)/100).toFixed(2)});
        if(draft.unified_pricing||draft.sheet_pricing) {
          const note=document.createElement('p');note.className='inline-error full';
          note.textContent='أعد إدخال تسعير الخامات والتشغيل واحسبه قبل حفظ التعديل. النسخة المرسلة تظل محفوظة.';
          form.prepend(note);
          form.querySelector('#qt-sheet-toggle').click();
        }
      } else addItemRow(defaults ?? { quantity: '10' });
      form.querySelector('#qt-add-item').addEventListener('click', () => addItemRow({ quantity: '1' }));
      form.querySelector('[data-role="cancel"]').addEventListener('click', () => backdrop.remove());
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = form.querySelector('[data-role="err"]');
        errEl.hidden = true;
        try {
          const fd = new FormData(form);
          const items = [];
          itemsHost.querySelectorAll('[data-qt-row]').forEach((row) => {
            const description = String(row.querySelector('[data-field="desc"]').value || '').trim();
            const quantity = Number(row.querySelector('[data-field="qty"]').value);
            const unitPricePiasters = Math.round(Number(row.querySelector('[data-field="price"]').value) * 100);
            if (!description) throw new Error('وصف كل بند مطلوب.');
            if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('الكمية لازم تكون أكبر من صفر.');
            if (!Number.isSafeInteger(unitPricePiasters) || unitPricePiasters <= 0) throw new Error('سعر الوحدة لازم يكون أكبر من صفر.');
            items.push({ description, quantity, unitPricePiasters });
          });
          const qId = draft?.id||crypto.randomUUID();
          if(draft&&(draft.unified_pricing||draft.sheet_pricing)&&!appliedSheetPricing)
            throw new Error('أعد حساب تكلفة المسودة قبل حفظها.');
          if (!sheetPanel.hidden && !appliedSheetPricing) throw new Error('احسب تسعير الخامات قبل حفظ العرض.');
          if (appliedSheetPricing && (items.length !== appliedSheetPricing.products.length || items.some((item,i)=>
              item.quantity !== appliedSheetPricing.products[i].quantity || item.description !== appliedSheetPricing.products[i].description))) {
            throw new Error('أعد حساب الخامات بعد تعديل الكمية أو البنود.');
          }
          const marginApproved=form.querySelector('#qt-margin-approval').checked;
          const marginReason=form.querySelector('#qt-margin-reason').value.trim();
          const estimateApproved=form.querySelector('#qt-estimate-approval').checked;
          const estimateReason=form.querySelector('#qt-estimate-reason').value.trim();
          if(estimateApproved&&estimateReason.length<3) throw new Error('اكتب سبب اعتماد السعر التقديري.');
          if (marginApproved && marginReason.length<3) throw new Error('اكتب سبب اعتماد الهامش.');
          const saved = await submitV3SyncOperation(draft?'quotation.draft.save':'quotation.create', 'quotation', qId, {
            ...(draft?{quotationId:qId,expectedVersion:Number(draft.version)}:{}),
            clientId: String(fd.get('clientId') || '').trim() || null,
            clientBranchId: String(fd.get('clientBranchId') || '').trim() || null,
            displayNumber: String(fd.get('displayNumber') || '').trim(),
            validUntil: String(fd.get('validUntil') || '').trim() || null,
            items,
            ...(appliedSheetPricing ? { unifiedPricing: appliedSheetPricing } : {}),
            ...(appliedSheetExpected ? { expectedTotals: appliedSheetExpected } : {}),
            ...(marginApproved ? {lowMarginApproval:{approved:true,reason:marginReason}} : {})
            ,...(estimateApproved ? {estimatedPriceApproval:{approved:true,reason:estimateReason}} : {})
          });
          if (saved?.status !== 'applied') throw new Error(saved?.errorCode || 'تعذر حفظ عرض السعر. راجع بيانات الحساب.');
          backdrop.remove();
          await renderQuotationsConsole(statusFilter);
        } catch (err) {
          errEl.textContent = err.message || 'تعذر حفظ عرض السعر.';
          errEl.hidden = false;
        }
      });
    };
    document.querySelector('#qt-new')?.addEventListener('click', () => openNewQuotationDialog(null));
    content.querySelectorAll('[data-qt-edit-draft]').forEach(btn=>btn.addEventListener('click',()=>{
      const draft=rows.find(r=>r.id===btn.getAttribute('data-qt-edit-draft'));
      if(draft)openNewQuotationDialog({draftQuote:draft});
    }));
    content.querySelectorAll('[data-qt-present]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const qId = btn.getAttribute('data-qt-present');
        const quote = rows.find((r) => r.id === qId);
        const present = async (lowMarginApproval = null) => {
          await submitV3SyncOperation('quotation.present', 'quotation', qId, { quotationId: qId, ...(lowMarginApproval ? {lowMarginApproval} : {}) });
          if (!window.madarPreviewMode) window.open(`/api/v3/sales/quotations/${encodeURIComponent(qId)}/pdf`, '_blank', 'noopener');
          showToast(window.madarPreviewMode ? 'تم تقديم العرض التجريبي. إنشاء PDF غير متاح في المعاينة.' : 'تم تقديم العرض. PDF للعرض والمراجعة فقط، دون إنشاء فاتورة أو حركة مالية.');
          await renderQuotationsConsole(statusFilter);
        };
        if (quote?.unified_calculation?.ownerApprovalRequired && !quote?.low_margin_approval?.approved) {
          openSimpleActionDialog({title:'اعتماد هامش الربح قبل تقديم العرض',submitLabel:'اعتماد وتقديم',
            fields:[{name:'reason',label:'سبب اعتماد الهامش المنخفض'}],
            onSubmit:async (v) => present({approved:true,reason:v.reason})});
          return;
        }
        btn.disabled = true;
        try {
          await present();
        } catch (err) {
          btn.disabled = false;
          alert(err.message || 'تعذر تقديم العرض.');
        }
      });
    });
    content.querySelectorAll('[data-qt-edit-client]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qId = btn.getAttribute('data-qt-edit-client');
        if (!clients.length) { showToast('لا يوجد عملاء نشطون لتحديد العميل.', true); return; }
        openSimpleActionDialog({
          title: 'تعديل عميل عرض السعر (مسودة فقط)', submitLabel: 'حفظ العميل',
          fields: [{ name: 'clientId', label: 'العميل', type: 'select', options: clients.map((c) => ({ value: c.id, label: `${c.client_code ? c.client_code + ' · ' : ''}${c.name}` })) },
            {name:'clientBranchId',label:'الفرع',type:'select',options:[{value:'',label:'المقر الرئيسي'}]}],
          onSubmit: async (values) => {
            await submitV3SyncOperation('quotation.client.change', 'quotation', qId, { quotationId: qId, clientId: values.clientId,clientBranchId:values.clientBranchId||null });
            showToast('تم تحديث عميل العرض.');
            await renderQuotationsConsole(statusFilter);
          }
        });
        const form=document.querySelector('.modal-card form'),q=rows.find(r=>r.id===qId);
        if(form&&q){form.querySelector('[name="clientId"]').value=q.client_id||clients[0].id;bindQuoteBranches(form,q.client_branch_id||'');}
      });
    });
    content.querySelectorAll('[data-qt-reject]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qId = btn.getAttribute('data-qt-reject');
        openSimpleActionDialog({
          title: 'تسجيل رفض العميل للعرض', submitLabel: 'تسجيل الرفض',
          note: 'يُحفظ سبب الرفض وتظل البنود والنسخة الأصلية محفوظة لإصدار نسخة منقحة.',
          fields: [{ name: 'reason', label: 'سبب الرفض', type: 'text', placeholder: 'مثال: السعر أعلى من الميزانية' }],
          onSubmit: async (values) => {
            await submitV3SyncOperation('quotation.reject', 'quotation', qId, { quotationId: qId, reason: String(values.reason || '').trim() });
            showToast('تم تسجيل رفض العرض مع الحفاظ على سجله.');
            await renderQuotationsConsole(statusFilter);
          }
        });
      });
    });
    content.querySelectorAll('[data-qt-revise]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qId = btn.getAttribute('data-qt-revise');
        openSimpleActionDialog({
          title: 'إصدار نسخة مسودة جديدة من العرض', submitLabel: 'إصدار النسخة',
          fields: [{ name: 'validUntil', label: 'صلاحية النسخة الجديدة (اختياري)', type: 'date', required: false }],
          onSubmit: async (values) => {
            const validUntil = String(values.validUntil || '').trim();
            await submitV3SyncOperation('quotation.revise', 'quotation', qId, { quotationId: qId, ...(validUntil ? { validUntil } : {}) });
            showToast('تم إصدار نسخة جديدة مع الحفاظ على النسخة الأصلية.');
            await renderQuotationsConsole(statusFilter);
          }
        });
      });
    });
    content.querySelectorAll('[data-qt-clone]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qId = btn.getAttribute('data-qt-clone');
        const source = rows.find((r) => r.id === qId);
        openSimpleActionDialog({
          title: 'نسخ عرض السعر كمسودة مستقلة', submitLabel: 'إنشاء النسخة',
          fields: [
            { name: 'displayNumber', label: 'رقم العرض الجديد', type: 'text', value: source ? source.display_number + '-COPY' : '' },
            { name: 'priceMode', label: 'أسعار النسخة', type: 'select', options: [
              { value: 'old', label: 'الأسعار التاريخية للعرض الأصلي' },
              { value: 'current', label: 'إعادة التسعير بأسعار الخامات الحالية' }
            ] },
            { name: 'validUntil', label: 'الصلاحية (اختياري)', type: 'date', required: false }
          ],
          onSubmit: async (values) => {
            const validUntil = String(values.validUntil || '').trim();
            await submitV3SyncOperation('quotation.clone', 'quotation', crypto.randomUUID(), {
              sourceQuotationId: qId,
              displayNumber: String(values.displayNumber || '').trim(),
              priceMode: values.priceMode,
              ...(validUntil ? { validUntil } : {})
            });
            showToast('تم إنشاء نسخة مستقلة من العرض.');
            await renderQuotationsConsole(statusFilter);
          }
        });
      });
    });
    content.querySelectorAll('[data-qt-approve]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qId = btn.getAttribute('data-qt-approve');
        const quote=rows.find(r=>r.id===qId),versions=quote?.versions||[],latest=versions[0];
        const eligible=versions.filter(v=>v.presentedAt&&['presented','superseded'].includes(v.status));
        openSimpleActionDialog({
          title: 'اعتماد وتحويل العرض (أمر ورشة + فاتورة + عربون)',
          submitLabel: 'اعتماد وتحويل الآن',
          note: 'تُنفَّذ العملية داخل معاملة واحدة: أمر تشغيل + فاتورة + سند قبض للعربون (أو استثناء موثق بدون عربون).',
          fields: [
            ...(eligible.length?[{name:'quoteVersionId',label:'النسخة التي وافق عليها العميل',type:'select',options:eligible.map(v=>({
              value:v.id,label:'نسخة '+v.version+' · '+(v.clientName||'عميل غير محدد')+' · '+(v.branchName||'المقر الرئيسي')+' · السعر '+fmtEgp(v.pricePiasters)+
              (v.id!==latest?.id?' · فرق السعر للأحدث '+fmtEgp(Number(latest.pricePiasters)-Number(v.pricePiasters))+
                ' · فرق التكلفة '+(v.costPiasters!=null&&latest.costPiasters!=null?fmtEgp(Number(latest.costPiasters)-Number(v.costPiasters)):'غير معلوم'):'')
            }))}]:[]),
            { name: 'depositEgp', label: 'العربون النقدي (ج.م — اتركه 0 للاستثناء)', type: 'number', value: '0' },
            { name: 'depositExemptionReason', label: 'سبب الاستثناء بدون عربون (عند إدخال 0)', type: 'text', required: false, placeholder: 'مثال: عميل معتمد بالآجل' }
          ],
          onSubmit: async (values) => {
            const depositAmountPiasters = Math.round(Number(values.depositEgp || 0) * 100);
            if (!Number.isSafeInteger(depositAmountPiasters) || depositAmountPiasters < 0) {
              throw new Error('قيمة العربون غير صالحة.');
            }
            const payload = { quotationId: qId, depositAmountPiasters };
            if(values.quoteVersionId) {
              payload.quoteVersionId=values.quoteVersionId;
              if(values.quoteVersionId!==latest?.id || quote?.status!=='presented') {
                if(!window.confirm('العميل وافق على نسخة سابقة. هل تعتمد السعر المتفق عليه بعد مراجعة فروق السعر والتكلفة؟'))
                  throw new Error('لم يتم اعتماد النسخة السابقة.');
                payload.acknowledgePreviousVersion=true;
              }
            }
            const exemption = String(values.depositExemptionReason || '').trim();
            if (depositAmountPiasters === 0 && !exemption) throw new Error('سجل سبب الاستثناء عند التحويل بدون عربون.');
            if (depositAmountPiasters === 0 && exemption) payload.depositExemptionReason = exemption;
            const response = await submitV3SyncOperation('quotation.approve', 'quotation', qId, payload);
            const invoiceNumber = response?.details?.documentNumber;
            const receiptNumber = response?.details?.depositReceiptNumber;
            showToast(invoiceNumber
              ? `تم اعتماد العرض وإنشاء الفاتورة ${invoiceNumber}${receiptNumber ? ` وسند العربون ${receiptNumber}` : ''}.`
              : 'تم اعتماد العرض.');
            await renderQuotationsConsole(statusFilter);
          }
        });
      });
    });
    content.querySelectorAll('[data-preview-quote]').forEach(btn=>btn.addEventListener('click',()=>
      openSyntheticDocumentPreview(rows.find(r=>r.id===btn.getAttribute('data-preview-quote')),'quote')));
    content.querySelectorAll('[data-qt-pdf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (window.madarPreviewMode) return showToast('إنشاء PDF غير متاح في المعاينة المعزولة.', true);
        window.open(`/api/v3/sales/quotations/${encodeURIComponent(btn.getAttribute('data-qt-pdf'))}/pdf`, '_blank', 'noopener');
      });
    });
    content.querySelectorAll('[data-qt-invoice-pdf]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await downloadInvoicePdf(btn.getAttribute('data-qt-invoice-pdf'), btn.getAttribute('data-qt-number'));
        } catch (err) {
          alert(err.message || 'تعذر تحميل ملف الفاتورة.');
        } finally {
          btn.disabled = false;
        }
      });
    });
    content.querySelectorAll('[data-qt-resend]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await resendInvoiceManually(btn.getAttribute('data-qt-resend'), btn.getAttribute('data-qt-number'));
        } catch (err) {
          alert(err.message || 'تعذر تسجيل إعادة إرسال الفاتورة.');
        } finally {
          btn.disabled = false;
        }
      });
    });
  } catch (err) {
    content.innerHTML = '<section class="panel"><h2>عروض الأسعار</h2><p class="inline-error">' + escapeHtmlSafe(err.message) + '</p></section>';
  }
}


const payrollRecoveryAttempts = new Map();
async function renderPayrollConsole() {
  const content = document.querySelector('.content');
  if (!content) return;
  updateBreadcrumb('الرواتب والسُلف');
  const createButton = document.querySelector('#create-button');
  if (createButton) createButton.hidden = true;
  content.innerHTML = '<section class="panel"><h2>الرواتب والسُلف</h2><p class="muted">جاري التحميل...</p></section>';
  try {
    const data = await apiRequest('/api/v3/payroll/overview');
    const runs = data.runs ?? [];
    const advances = data.advances ?? [];
    const employees = data.employees ?? [];
    const exits = data.exits ?? [];
    content.innerHTML =
      '<section class="panel">' +
        '<div class="panel-head">' +
          '<div><p class="eyebrow">شؤون الموظفين والأجور</p><h2>مسير الرواتب الشهري (' + runs.length + ')</h2></div>' +
          '<div class="v3-toolbar">' +
            '<button type="button" class="button button-primary" id="pay-new-run">＋ تحضير مسير شهر</button>' +
            '<button type="button" class="button button-quiet" id="pay-new-adv">＋ صرف سُلفة</button>' +
            '<button type="button" class="button button-quiet" id="pay-new-salary">＋ سجل أجر</button>' +
            '<button type="button" class="button button-quiet" id="pay-new-adjustment">＋ حركة أجر</button>' +
            '<button type="button" class="button button-quiet" id="pay-cost-centers">تقرير مراكز التكلفة</button>' +
            '<button type="button" class="button button-quiet" id="pay-refresh">تحديث</button>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap"><table class="data-table">' +
          '<thead><tr><th>الشهر</th><th>عدد الموظفين</th><th>الصافي</th><th>المدفوع</th><th>الحالة</th><th>إجراء</th></tr></thead>' +
          '<tbody>' +
            (runs.length ? runs.map((r) =>
              '<tr>' +
                '<td>' + escapeHtmlSafe(r.month) + '</td>' +
                '<td>' + escapeHtmlSafe(r.line_count ?? 0) + '</td>' +
                '<td>' + fmtEgp(r.total_net_piasters) + '</td>' +
                '<td>' + fmtEgp(r.total_paid_piasters) + '</td>' +
                '<td><span class="badge">' + escapeHtmlSafe(r.settled_without_cash ? 'تمت التسوية بدون صرف' : r.status) + '</span></td>' +
                '<td><div class="v3-toolbar">' +
                  (r.status === 'prepared'
                    ? '<button type="button" class="button button-primary" data-pay-approve="' + escapeHtmlSafe(r.id) + '">اعتماد المسير</button>'
                    : '') +
                  '<button type="button" class="button button-quiet" data-pay-report="' + escapeHtmlSafe(r.id) + '">تفاصيل ودفع</button>' +
                  '<button type="button" class="button button-quiet" data-pay-pdf="' + escapeHtmlSafe(r.id) + '" data-pay-month="' + escapeHtmlSafe(r.month) + '">PDF</button>' +
                  '<button type="button" class="button button-quiet" data-pay-xlsx="' + escapeHtmlSafe(r.id) + '" data-pay-month="' + escapeHtmlSafe(r.month) + '">Excel</button>' +
                '</div></td>' +
              '</tr>'
            ).join('') : '<tr><td colspan="6">لا توجد مسيرات رواتب مسجلة.</td></tr>') +
          '</tbody>' +
        '</table></div>' +
        '<div id="pay-run-detail" class="v3-section-gap"></div>' +
        '<div class="panel-head v3-section-gap"><h3>تسويات نهاية الخدمة</h3></div>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>الموظف</th><th>التاريخ</th><th>السلف المتبقية</th><th>الحالة</th><th>إجراء</th></tr></thead><tbody>' +
          exits.map(x=>'<tr><td>'+escapeHtmlSafe(x.full_name)+'</td><td>'+escapeHtmlSafe(x.exit_date)+'</td><td>'+fmtEgp(x.balance)+'</td><td>'+
            escapeHtmlSafe(x.status==='pending'?'بانتظار التسوية':x.status==='closed'?'مغلق':'معتمد')+'</td><td>'+
            (x.status!=='closed'?'<button type="button" class="button button-quiet" data-exit-decide="'+escapeHtmlSafe(x.id)+'">تحديد طريقة التسوية</button>':'')+
            (x.status==='approved'?'<button type="button" class="button button-quiet" data-exit-close="'+escapeHtmlSafe(x.id)+'">إغلاق نهاية الخدمة</button>':'')+'</td></tr>').join('')+
          '</tbody></table></div>' +
        '<div class="panel-head v3-section-gap"><div><p class="eyebrow">السُلف المفتوحة</p><h3>سجل السُلف (' + advances.length + ')</h3></div></div>' +
        '<div class="table-wrap"><table class="data-table">' +
          '<thead><tr><th>الموظف</th><th>المبلغ</th><th>الحالة</th><th>تاريخ الصرف</th><th>إجراء</th></tr></thead>' +
          '<tbody>' +
            (advances.length ? advances.map((adv) =>
              '<tr><td>' + escapeHtmlSafe(adv.employee_name ?? '—') + '</td><td>' + fmtEgp(adv.principal_piasters) + '</td><td><span class="badge">' + escapeHtmlSafe(adv.status) + '</span></td><td>' + escapeHtmlSafe(String(adv.issued_at ?? '').slice(0, 10)) + '</td><td><button type="button" class="button button-quiet" data-advance-revise="' + escapeHtmlSafe(adv.id) + '">إعادة جدولة</button></td></tr>'
            ).join('') : '<tr><td colspan="4">لا توجد سُلف مسجلة.</td></tr>') +
          '</tbody>' +
        '</table></div>' +
        '<div class="panel-head v3-section-gap"><div><p class="eyebrow">ملفات الموظفين</p><h3>الموظفون النشطون (' + employees.length + ')</h3></div></div>' +
        '<div class="table-wrap"><table class="data-table">' +
          '<thead><tr><th>الكود</th><th>الاسم</th><th>إجراءات</th></tr></thead>' +
          '<tbody>' +
            (employees.length ? employees.map((emp) =>
              '<tr><td>' + escapeHtmlSafe(emp.employee_code) + '</td><td>' + escapeHtmlSafe(emp.full_name) + '</td>' +
              '<td><div class="v3-toolbar">' +
                '<button type="button" class="button button-quiet" data-pay-file="' + escapeHtmlSafe(emp.id) + '">ملف الموظف</button>' +
                '<button type="button" class="button button-quiet" data-pay-salary="' + escapeHtmlSafe(emp.id) + '">سجل أجر</button>' +
                '<button type="button" class="button button-quiet" data-pay-adjust="' + escapeHtmlSafe(emp.id) + '">حركة أجر</button>' +
                '<button type="button" class="button button-quiet" data-pay-exit="' + escapeHtmlSafe(emp.id) + '">طلب نهاية خدمة</button>' +
              '</div></td></tr>'
            ).join('') : '<tr><td colspan="3">لا يوجد موظفون نشطون.</td></tr>') +
          '</tbody>' +
        '</table></div>' +
        '<div id="pay-employee-file" class="v3-section-gap"></div>' +
        '<div id="pay-cost-center-report" class="v3-section-gap"></div>' +
      '</section>';
    document.querySelector('#pay-refresh')?.addEventListener('click', renderPayrollConsole);
    document.querySelectorAll('[data-pay-exit]').forEach(btn=>btn.addEventListener('click',()=>openSimpleActionDialog({
      title:'طلب نهاية خدمة',submitLabel:'تسجيل الطلب',fields:[
        {name:'date',label:'تاريخ نهاية الخدمة',type:'date'},{name:'reason',label:'السبب',type:'text'}],
      onSubmit:async v=>{await submitV3SyncOperation('payroll.employee-exit.request','employee_exit',crypto.randomUUID(),{
        employeeId:btn.dataset.payExit,exitDate:v.date,reason:v.reason});await renderPayrollConsole();}
    })));
    document.querySelectorAll('[data-exit-decide]').forEach(btn=>btn.addEventListener('click',()=>openSimpleActionDialog({
      title:'اعتماد طريقة تسوية السلف',submitLabel:'اعتماد',fields:[{name:'method',label:'الطريقة',type:'select',options:[
        {value:'no_outstanding',label:'لا توجد سلف متبقية'},{value:'cash_return',label:'رد السلف نقدًا للخزنة'},
        {value:'final_salary_deduction',label:'خصم من الراتب النهائي'}]}],
      onSubmit:async v=>{await submitV3SyncOperation('payroll.employee-exit.decide','employee_exit',btn.dataset.exitDecide,
        {exitId:btn.dataset.exitDecide,method:v.method});await renderPayrollConsole();}
    })));
    document.querySelectorAll('[data-exit-close]').forEach(btn=>btn.addEventListener('click',async()=>{
      if (!confirm('تأكيد إغلاق نهاية الخدمة بعد تسوية الراتب؟')) return;
      try { await submitV3SyncOperation('payroll.employee-exit.close','employee_exit',btn.dataset.exitClose,{exitId:btn.dataset.exitClose});
        await renderPayrollConsole(); } catch(error) { alert(error.message); }
    }));
    document.querySelectorAll('[data-advance-revise]').forEach(btn=>btn.addEventListener('click',()=>{
      const advanceId=btn.dataset.advanceRevise;
      openSimpleActionDialog({title:'إعادة جدولة السلفة',submitLabel:'اعتماد الجدول',fields:[
        {name:'month',label:'أول شهر للقسط (YYYY-MM)',type:'text',value:new Date().toISOString().slice(0,7)},
        {name:'count',label:'عدد الأقساط المتبقية',type:'number',value:'1'},
        {name:'reason',label:'سبب إعادة الجدولة',type:'text'}],onSubmit:async v=>{
          await submitV3SyncOperation('payroll.advance.schedule.revise','advance_revision',crypto.randomUUID(),{
            advanceId,firstDueMonth:String(v.month).trim(),installmentCount:Number(v.count),reason:String(v.reason).trim()});
          await renderPayrollConsole();
        }});
    }));
    document.querySelector('#pay-new-run')?.addEventListener('click', () => {
      openSimpleActionDialog({
        title: 'تحضير مسير رواتب شهر',
        submitLabel: 'تحضير المسير',
        fields: [{ name: 'month', label: 'الشهر (YYYY-MM)', type: 'text', value: new Date().toISOString().slice(0, 7) },
          {name:'manualReview',label:'مراجعة استحقاق يدوي عند الحاجة',type:'select',options:[
            {value:'no',label:'حساب تلقائي'},{value:'yes',label:'إدخال قيم معتمدة للمراجعة'}]}],
        onSubmit: async (vals) => {
          const month=String(vals.month||'').trim();
          const special=employees.filter(e=>String(e.start_date||'')===month+'-31');
          const prepare=async (manual,salary={},reason='')=>{
            await submitV3SyncOperation('payroll.run.prepare','payroll_run',crypto.randomUUID(),{
              month,manualEntitlementHalfDaysByEmployee:manual,manualSalaryEntitlementsByEmployee:salary,manualSalaryReviewReason:reason});
            await renderPayrollConsole();
          };
          if (!special.length && vals.manualReview!=='yes') return prepare({});
          openSimpleActionDialog({title:'مراجعة الاستحقاق',submitLabel:'تحضير المسير',
            fields:[...special.map(e=>({name:'half_'+e.id,label:e.full_name+' · عدد أنصاف الأيام (0–60)',type:'number'})),
            ...(vals.manualReview==='yes'?[...employees.map(e=>({name:'salary_'+e.id,label:e.full_name+' · استحقاق الفترة المعتمد (ج.م)',type:'number',required:false})),
              {name:'salaryReason',label:'سبب مراجعة الاستحقاق',type:'text',required:false}]:[])],
            onSubmit:async values=>{
              const manual={}; for (const e of special) { const n=Number(values['half_'+e.id]);
                if (!Number.isInteger(n)||n<0||n>60) throw new Error('راجع عدد أنصاف الأيام.'); manual[e.id]=n; }
              const salary={}; for (const e of employees) if (values['salary_'+e.id]?.trim()) {
                const n=Math.round(Number(values['salary_'+e.id])*100); if (!Number.isSafeInteger(n)||n<0) throw new Error('راجع مبلغ الاستحقاق.'); salary[e.id]=n;
              }
              await prepare(manual,salary,String(values.salaryReason||'').trim());
            }});
        }
      });
    });
    document.querySelector('#pay-new-adv')?.addEventListener('click', () => {
      if (!employees.length) { alert('لا يوجد موظفون نشطون لصرف سُلفة.'); return; }
      openSimpleActionDialog({
        title: 'صرف سُلفة موظف',
        submitLabel: 'تسجيل السُلفة',
        fields: [
          { name: 'employeeId', label: 'الموظف', type: 'select', options: employees.map((e) => ({ value: e.id, label: e.full_name + ' (' + e.employee_code + ')' })) },
          { name: 'amountEgp', label: 'المبلغ (ج.م)', type: 'number', placeholder: '1000' },
          { name: 'firstDueMonth', label: 'شهر أول استحقاق (YYYY-MM)', type: 'text', value: new Date().toISOString().slice(0, 7) },
          { name: 'mode', label: 'طريقة السداد', type: 'select', options: [
            { value: 'first_available_salary', label: 'خصم كامل من أول راتب' },
            { value: 'fixed_installment_count', label: 'تقسيط على عدد أشهر' }
          ] },
          { name: 'installments', label: 'عدد الأقساط (لو التقسيط)', type: 'number', value: '1' }
        ],
        onSubmit: async (vals) => {
          const piasters = Math.round(Number(vals.amountEgp) * 100);
          if (!Number.isSafeInteger(piasters) || piasters <= 0) throw new Error('أدخل مبلغًا صحيحًا أكبر من صفر.');
          const mode = String(vals.mode || 'first_available_salary');
          const existing=Number(employees.find(e=>e.id===vals.employeeId)?.advance_balance_piasters??0);
          if (existing>0 && !confirm('إجمالي السلف القائمة ' + fmtEgp(existing) + '. هل تعتمد سلفة جديدة؟')) return;
          const payload = {
            employeeId: vals.employeeId,
            amountPiasters: piasters,
            firstDueMonth: String(vals.firstDueMonth || '').trim(),
            mode, acknowledgeExisting:existing>0,
            ...(vals.reason ? { reason: String(vals.reason).trim() } : {})
          };
          if (mode === 'fixed_installment_count') payload.installmentCount = Math.max(1, Math.round(Number(vals.installments) || 1));
          const response = await submitV3SyncOperation('employee.advance.issue', 'advance', crypto.randomUUID(), payload);
          if (response?.status !== 'applied') throw new Error('تعذر تسجيل السُلفة: ' + (response?.errorCode || 'خطأ غير معروف'));
          showToast('تم تسجيل صرف السُلفة.');
          await renderPayrollConsole();
        }
      });
    });
    const findEmployee = (id) => employees.find((e) => e.id === id) || null;
    const openSalaryDialog = (employeeId) => {
      const known = findEmployee(employeeId);
      openSimpleActionDialog({
        title: known ? ('اعتماد سجل أجر — ' + known.full_name) : 'اعتماد سجل أجر موظف',
        submitLabel: 'اعتماد الأجر',
        fields: [
          ...(known ? [] : [{ name: 'employeeId', label: 'الموظف', type: 'select', options: employees.map((e) => ({ value: e.id, label: e.full_name + ' (' + e.employee_code + ')' })) }]),
          { name: 'effectiveDate', label: 'تاريخ سريان الأجر', type: 'date', value: new Date().toISOString().slice(0, 10) },
          { name: 'basicEgp', label: 'الأجر الأساسي (ج.م)', type: 'number', placeholder: '6000' },
          { name: 'reason', label: 'السبب / ملاحظة', type: 'text', value: 'اعتماد عقد' }
        ],
        onSubmit: async (vals) => {
          const targetEmployeeId = known ? known.id : vals.employeeId;
          const piasters = Math.round(Number(vals.basicEgp) * 100);
          if (!Number.isSafeInteger(piasters) || piasters <= 0) throw new Error('أدخل أجرًا صحيحًا أكبر من صفر.');
          const response = await submitV3SyncOperation('payroll.salary.approve', 'salary_history', crypto.randomUUID(), {
            employeeId: targetEmployeeId,
            effectiveMonth: String(vals.effectiveDate || '').slice(0,7), effectiveDate:String(vals.effectiveDate||''),
            basicPiasters: piasters,
            reason: String(vals.reason || '').trim()
          });
          if (response?.status !== 'applied') throw new Error('تعذر اعتماد سجل الأجر: ' + (response?.errorCode || 'خطأ غير معروف'));
          showToast('تم اعتماد سجل الأجر.');
          await renderPayrollConsole();
        }
      });
    };
    const openAdjustmentDialog = (employeeId) => {
      const known = findEmployee(employeeId);
      openSimpleActionDialog({
        title: known ? ('تسجيل حركة أجر — ' + known.full_name) : 'تسجيل حركة أجر',
        submitLabel: 'تسجيل الحركة',
        fields: [
          ...(known ? [] : [{ name: 'employeeId', label: 'الموظف', type: 'select', options: employees.map((e) => ({ value: e.id, label: e.full_name + ' (' + e.employee_code + ')' })) }]),
          { name: 'adjustmentDate', label: 'التاريخ (YYYY-MM-DD)', type: 'text', value: new Date().toISOString().slice(0, 10) },
          { name: 'kind', label: 'نوع الحركة', type: 'select', options: [
            { value: 'bonus', label: 'مكافأة' }, { value: 'deduction', label: 'خصم نقدي' },
            { value: 'overtime', label: 'ساعات إضافية' }, { value: 'absence', label: 'غياب (أيام)' }
          ] },
          { name: 'amountEgp', label: 'المبلغ المعتمد للمكافأة أو الخصم أو الإضافي (ج.م)', type: 'text', required: false, placeholder: '300' },
          { name: 'hours', label: 'الساعات الإضافية', type: 'text', required: false, placeholder: '9' },
          { name: 'days', label: 'أيام الغياب (نصف يوم مسموح)', type: 'text', required: false, placeholder: '1.5' },
          { name: 'reason', label: 'السبب', type: 'text', placeholder: 'مكافأة أداء' }
        ],
        onSubmit: async (vals) => {
          const targetEmployeeId = known ? known.id : vals.employeeId;
          const kind = String(vals.kind || '');
          const payload = {
            employeeId: targetEmployeeId,
            adjustmentDate: String(vals.adjustmentDate || '').trim(),
            kind,
            reason: String(vals.reason || '').trim()
          };
          if (kind === 'bonus' || kind === 'deduction') {
            const piasters = Math.round(Number(vals.amountEgp) * 100);
            if (!Number.isSafeInteger(piasters) || piasters <= 0) throw new Error('أدخل مبلغًا صحيحًا أكبر من صفر.');
            payload.amountPiasters = piasters;
          } else if (kind === 'overtime') {
            const hours = Number(vals.hours);
            if (!Number.isSafeInteger(hours) || hours <= 0) throw new Error('أدخل عدد ساعات صحيحًا أكبر من صفر.');
            payload.hours = hours;
            const amount=Math.round(Number(vals.amountEgp)*100);
            if (!Number.isSafeInteger(amount)||amount<=0) throw new Error('أدخل قيمة مقابل الإضافي المعتمدة.');
            payload.amountPiasters=amount;
          } else if (kind === 'absence') {
            const days = Number(vals.days);
            if (!Number.isFinite(days) || days <= 0) throw new Error('أدخل أيام غياب صحيحة أكبر من صفر.');
            payload.days = days;
          }
          const response = await submitV3SyncOperation('payroll.adjustment.record', 'payroll_adjustment', crypto.randomUUID(), payload);
          if (response?.status !== 'applied') throw new Error('تعذر تسجيل حركة الأجر: ' + (response?.errorCode || 'خطأ غير معروف'));
          showToast('تم تسجيل حركة الأجر.');
          await renderPayrollConsole();
        }
      });
    };
    const openRunDetail = async (runId) => {
      const box = document.querySelector('#pay-run-detail');
      if (!box) return;
      box.innerHTML = '<p class="muted">جاري تحميل تفاصيل المسير...</p>';
      try {
        const report = await apiRequest('/api/v3/payroll/runs/' + encodeURIComponent(runId) + '/report');
        const run = report.run;
        const lines = report.lines ?? [];
        box.innerHTML =
          '<div class="panel-head"><div><p class="eyebrow">تفاصيل مسير ' + escapeHtmlSafe(run.month) + '</p>' +
          '<h3>سطور الرواتب (' + lines.length + ') — ' + escapeHtmlSafe(run.statusLabel || run.status) + '</h3></div>' +
          '<div class="v3-toolbar">' +
            '<button type="button" class="button button-quiet" data-run-pdf="' + escapeHtmlSafe(runId) + '" data-month="' + escapeHtmlSafe(run.month) + '">PDF</button>' +
            '<button type="button" class="button button-quiet" data-run-xlsx="' + escapeHtmlSafe(runId) + '" data-month="' + escapeHtmlSafe(run.month) + '">Excel</button>' +
          '</div></div>' +
          '<div class="table-wrap"><table class="data-table">' +
            '<thead><tr><th>الموظف</th><th>القسم / مركز التكلفة</th><th>الأساسي</th><th>الإضافي</th><th>الخصومات</th><th>السلف</th><th>الصافي</th><th>المدفوع</th><th>التسوية</th><th>المتبقي</th><th>إجراء</th></tr></thead>' +
            '<tbody>' +
              (lines.length ? lines.map((line) =>
                '<tr>' +
                  '<td>' + escapeHtmlSafe(line.employeeName) + ' <span class="muted">(' + escapeHtmlSafe(line.employeeCode) + ')</span></td>' +
                  '<td>' + escapeHtmlSafe(line.departmentName) + ' / ' + escapeHtmlSafe(line.costCenterName) + '</td>' +
                  '<td>' + fmtEgp(line.basicPiasters) + '</td>' +
                  '<td>' + fmtEgp(line.additionsPiasters) + '</td>' +
                  '<td>' + fmtEgp(line.deductionsPiasters) + '</td>' +
                  '<td>' + fmtEgp(line.advancePiasters) + '</td>' +
                  '<td>' + fmtEgp(line.netPiasters) + '</td>' +
                  '<td>' + fmtEgp(line.paidPiasters) + '</td>' +
                  '<td>' + fmtEgp(line.settledPiasters) + '</td>' +
                  '<td>' + fmtEgp(line.remainingPiasters) + '</td>' +
                  '<td><div class="v3-toolbar">' +
                    (line.remainingPiasters > 0 && ['approved', 'partially_paid'].includes(run.status)
                      ? '<button type="button" class="button button-primary" data-line-pay="' + escapeHtmlSafe(line.id) + '" data-line-remaining="' + escapeHtmlSafe(line.remainingPiasters) + '" data-line-name="' + escapeHtmlSafe(line.employeeName) + '">دفع</button>' : '') +
                    (line.remainingPiasters > 0 && line.settledPiasters === 0 && ['approved', 'partially_paid'].includes(run.status)
                      ? '<button type="button" class="button button-quiet" data-line-settle="' + escapeHtmlSafe(line.id) + '" data-line-remaining="' + escapeHtmlSafe(line.remainingPiasters) + '" data-line-name="' + escapeHtmlSafe(line.employeeName) + '">تسوية نهائية</button>' : '') +
                    (line.paidPiasters + line.settledPiasters > 0 ? '<button type="button" class="button button-quiet" data-line-recovery="' + escapeHtmlSafe(line.id) + '" data-line-name="' + escapeHtmlSafe(line.employeeName) + '">تسوية زيادة راتب</button>' : '') +
                    '<button type="button" class="button button-quiet" data-payslip-pdf="' + escapeHtmlSafe(line.employeeId) + '" data-payslip-month="' + escapeHtmlSafe(run.month) + '" data-payslip-name="' + escapeHtmlSafe(line.employeeCode) + '">كشف PDF</button>' +
                    '<button type="button" class="button button-quiet" data-payslip-xlsx="' + escapeHtmlSafe(line.employeeId) + '" data-payslip-month="' + escapeHtmlSafe(run.month) + '" data-payslip-name="' + escapeHtmlSafe(line.employeeCode) + '">كشف Excel</button>' +
                  '</div></td>' +
                '</tr>'
              ).join('') : '<tr><td colspan="11">لا توجد سطور في المسير.</td></tr>') +
            '</tbody>' +
          '</table></div>';
        box.querySelectorAll('[data-run-pdf]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-run-pdf');
            const month = btn.getAttribute('data-month');
            try { await downloadAuthorizedFile('/api/v3/payroll/runs/' + encodeURIComponent(id) + '/report/pdf', 'MADAR-V3-payroll-' + month + '.pdf', 'تم تجهيز مسير الرواتب PDF.'); }
            catch (err) { alert(err.message || 'تعذر تحميل PDF.'); }
          });
        });
        box.querySelectorAll('[data-run-xlsx]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-run-xlsx');
            const month = btn.getAttribute('data-month');
            try { await downloadAuthorizedFile('/api/v3/payroll/runs/' + encodeURIComponent(id) + '/report/xlsx', 'MADAR-V3-payroll-' + month + '.xlsx', 'تم تجهيز مسير الرواتب Excel.'); }
            catch (err) { alert(err.message || 'تعذر تحميل Excel.'); }
          });
        });
        box.querySelectorAll('[data-line-recovery]').forEach(btn => {
          btn.addEventListener('click', () => {
            const lineId = btn.getAttribute('data-line-recovery'), name = btn.getAttribute('data-line-name');
            openSimpleActionDialog({ title:'تسوية زيادة راتب — ' + name, submitLabel:'اعتماد التسوية', fields:[
              { name:'amount', label:'الزيادة (ج.م)', type:'number' },
              { name:'method', label:'طريقة الاسترداد', type:'select', options:[
                {value:'future_salary_deduction',label:'خصم من راتب لاحق'}, {value:'cash_return_to_treasury',label:'رد نقدي للخزنة'}] },
              { name:'month', label:'شهر الخصم (YYYY-MM)', type:'text', value:new Date().toISOString().slice(0,7) },
              { name:'date', label:'تاريخ التسوية (YYYY-MM-DD)', type:'text', value:new Date().toISOString().slice(0,10) },
              { name:'reason', label:'سبب الزيادة والتسوية', type:'text' }
            ], onSubmit:async vals => {
              const amount = Math.round(Number(vals.amount)*100);
              if (!Number.isSafeInteger(amount) || amount<=0) throw new Error('أدخل مبلغًا صحيحًا.');
              const payload = { payrollLineId:lineId, amountPiasters:amount, method:vals.method,
                effectiveMonth:String(vals.month).trim(), correctionDate:String(vals.date).trim(), reason:String(vals.reason).trim() };
              const signature = JSON.stringify(payload);
              let attempt = payrollRecoveryAttempts.get(lineId);
              if (attempt && attempt.signature !== signature) throw new Error('راجع نتيجة المحاولة السابقة قبل تغيير البيانات.');
              if (!attempt) {
                attempt = {signature, entityId:crypto.randomUUID(), envelope:{operationId:crypto.randomUUID(),occurredAt:new Date().toISOString()}};
                payrollRecoveryAttempts.set(lineId,attempt);
              }
              try { await submitV3SyncOperation('payroll.overpayment.create','payroll_overpayment',attempt.entityId,payload,null,attempt.envelope); }
              catch (error) { if (error.definitiveRejection) payrollRecoveryAttempts.delete(lineId); throw error; }
              payrollRecoveryAttempts.delete(lineId);
              showToast('تم اعتماد تسوية زيادة الراتب.'); await renderPayrollConsole();
            }});
          });
        });
        box.querySelectorAll('[data-line-pay]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const lineId = btn.getAttribute('data-line-pay');
            const remaining = Number(btn.getAttribute('data-line-remaining'));
            const name = btn.getAttribute('data-line-name');
            openSimpleActionDialog({
              title: 'تسجيل دفعة راتب — ' + name,
              submitLabel: 'تسجيل الدفعة',
              fields: [{ name: 'amountEgp', label: 'المبلغ (ج.م)', type: 'number', value: String(remaining / 100) }],
              onSubmit: async (vals) => {
                const piasters = Math.round(Number(vals.amountEgp) * 100);
                if (!Number.isSafeInteger(piasters) || piasters <= 0) throw new Error('أدخل مبلغًا صحيحًا أكبر من صفر.');
                const response = await submitV3SyncOperation('payroll.payment.create', 'payroll_payment', crypto.randomUUID(), {
                  payrollLineId: lineId, amountPiasters: piasters
                });
                if (response?.status !== 'applied') throw new Error('تعذر تسجيل الدفعة: ' + (response?.errorCode || 'خطأ غير معروف'));
                showToast('تم تسجيل دفعة الراتب.');
                await renderPayrollConsole();
              }
            });
          });
        });
        box.querySelectorAll('[data-line-settle]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const lineId = btn.getAttribute('data-line-settle');
            const remaining = Number(btn.getAttribute('data-line-remaining'));
            const name = btn.getAttribute('data-line-name');
            openSimpleActionDialog({
              title: 'تسوية نهائية لراتب — ' + name,
              submitLabel: 'اعتماد التسوية النهائية',
              fields: [
                { name: 'amountEgp', label: 'المبلغ (ج.م)', type: 'number', value: String(remaining / 100) },
                { name: 'notes', label: 'ملاحظات التسوية', type: 'text', value: 'تسوية نهائية' }
              ],
              onSubmit: async (vals) => {
                const piasters = Math.round(Number(vals.amountEgp) * 100);
                if (!Number.isSafeInteger(piasters) || piasters <= 0) throw new Error('أدخل مبلغًا صحيحًا أكبر من صفر.');
                const response = await submitV3SyncOperation('payroll.line.settle', 'payroll_settlement', crypto.randomUUID(), {
                  payrollLineId: lineId, amountPiasters: piasters, notes: String(vals.notes || '').trim()
                });
                if (response?.status !== 'applied') throw new Error('تعذر تنفيذ التسوية النهائية: ' + (response?.errorCode || 'خطأ غير معروف'));
                showToast('تمت التسوية النهائية لسطر الراتب.');
                await renderPayrollConsole();
              }
            });
          });
        });
        box.querySelectorAll('[data-payslip-pdf]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const employeeId = btn.getAttribute('data-payslip-pdf');
            const month = btn.getAttribute('data-payslip-month');
            const code = btn.getAttribute('data-payslip-name');
            try { await downloadAuthorizedFile('/api/v3/payroll/employees/' + encodeURIComponent(employeeId) + '/payslips/' + encodeURIComponent(month) + '/pdf', 'MADAR-V3-payslip-' + code + '-' + month + '.pdf', 'تم تجهيز كشف الراتب PDF.'); }
            catch (err) { alert(err.message || 'تعذر تحميل كشف الراتب.'); }
          });
        });
        box.querySelectorAll('[data-payslip-xlsx]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const employeeId = btn.getAttribute('data-payslip-xlsx');
            const month = btn.getAttribute('data-payslip-month');
            const code = btn.getAttribute('data-payslip-name');
            try { await downloadAuthorizedFile('/api/v3/payroll/employees/' + encodeURIComponent(employeeId) + '/payslips/' + encodeURIComponent(month) + '/xlsx', 'MADAR-V3-payslip-' + code + '-' + month + '.xlsx', 'تم تجهيز كشف الراتب Excel.'); }
            catch (err) { alert(err.message || 'تعذر تحميل كشف الراتب Excel.'); }
          });
        });
      } catch (err) {
        box.innerHTML = '<p class="inline-error">' + escapeHtmlSafe(err.message) + '</p>';
      }
    };
    const openEmployeeFile = async (employeeId) => {
      const box = document.querySelector('#pay-employee-file');
      if (!box) return;
      box.innerHTML = '<p class="muted">جاري تحميل ملف الموظف...</p>';
      try {
        const file = await apiRequest('/api/v3/payroll/employees/' + encodeURIComponent(employeeId) + '/file');
        const emp = file.employee;
        const salaries = file.salaryHistory ?? [];
        const adjustments = file.adjustments ?? [];
        const lines = file.payrollLines ?? [];
        const settlements = file.settlements ?? [];
        const advancesList = file.advances ?? [];
        box.innerHTML =
          '<div class="panel-head"><div><p class="eyebrow">ملف موظف</p><h3>' + escapeHtmlSafe(emp.fullName) + ' (' + escapeHtmlSafe(emp.code) + ')</h3>' +
          '<p class="muted">' + escapeHtmlSafe(emp.departmentName) + ' / مركز التكلفة: ' + escapeHtmlSafe(emp.costCenterName) + ' (' + escapeHtmlSafe(emp.costCenterCode) + ') — تاريخ التعيين: ' + escapeHtmlSafe(emp.startDate || '—') + '</p></div></div>' +
          '<h4>سجل الأجور (' + salaries.length + ')</h4>' +
          '<div class="table-wrap"><table class="data-table"><thead><tr><th>شهر السريان</th><th>الأساسي الشهري</th><th>اعتمده</th><th>تاريخ الاعتماد</th></tr></thead><tbody>' +
            (salaries.length ? salaries.map((row) =>
              '<tr><td>' + escapeHtmlSafe(row.effectiveDate || row.effectiveMonth) + '</td><td>' + fmtEgp(row.basicPiasters) + '</td><td>' + escapeHtmlSafe(row.approvedByLogin || '—') + '</td><td>' + escapeHtmlSafe(String(row.createdAt || '').slice(0, 10)) + '</td></tr>'
            ).join('') : '<tr><td colspan="4">لا يوجد سجل أجور معتمد.</td></tr>') +
          '</tbody></table></div>' +
          '<h4>حركات الأجر (' + adjustments.length + ')</h4>' +
          '<div class="table-wrap"><table class="data-table"><thead><tr><th>التاريخ</th><th>النوع</th><th>المبلغ</th><th>أيام</th><th>ساعات</th><th>السبب</th></tr></thead><tbody>' +
            (adjustments.length ? adjustments.map((row) =>
              '<tr><td>' + escapeHtmlSafe(row.adjustmentDate) + '</td><td>' + escapeHtmlSafe(row.kindLabel) + '</td><td>' + fmtEgp(row.amountPiasters) + '</td><td>' + escapeHtmlSafe(row.days ?? '—') + '</td><td>' + escapeHtmlSafe(row.hours ?? '—') + '</td><td>' + escapeHtmlSafe(row.reason) + '</td></tr>'
            ).join('') : '<tr><td colspan="6">لا توجد حركات أجر.</td></tr>') +
          '</tbody></table></div>' +
          '<h4>كشوف الرواتب الشهرية (' + lines.length + ')</h4>' +
          '<div class="table-wrap"><table class="data-table"><thead><tr><th>الشهر</th><th>الأساسي</th><th>الإضافي</th><th>الخصومات</th><th>السلف</th><th>الصافي</th><th>المدفوع</th><th>التسوية</th><th>المتبقي</th><th>كشف الراتب</th></tr></thead><tbody>' +
            (lines.length ? lines.map((row) =>
              '<tr><td>' + escapeHtmlSafe(row.month) + '</td><td>' + fmtEgp(row.basicPiasters) + '</td><td>' + fmtEgp(row.additionsPiasters) + '</td><td>' + fmtEgp(row.deductionsPiasters) + '</td><td>' + fmtEgp(row.advancePiasters) + '</td><td>' + fmtEgp(row.netPiasters) + '</td><td>' + fmtEgp(row.paidPiasters) + '</td><td>' + fmtEgp(row.settledPiasters) + '</td><td>' + fmtEgp(row.remainingPiasters) + '</td>' +
              '<td><div class="v3-toolbar">' +
                '<button type="button" class="button button-quiet" data-emp-payslip-pdf="' + escapeHtmlSafe(emp.id) + '" data-emp-month="' + escapeHtmlSafe(row.month) + '" data-emp-code="' + escapeHtmlSafe(emp.code) + '">PDF</button>' +
                '<button type="button" class="button button-quiet" data-emp-payslip-xlsx="' + escapeHtmlSafe(emp.id) + '" data-emp-month="' + escapeHtmlSafe(row.month) + '" data-emp-code="' + escapeHtmlSafe(emp.code) + '">Excel</button>' +
              '</div></td></tr>'
            ).join('') : '<tr><td colspan="10">لا توجد كشوف رواتب محسوبة.</td></tr>') +
          '</tbody></table></div>' +
          '<h4>السُلف (' + advancesList.length + ') والتسويات النهائية (' + settlements.length + ')</h4>' +
          '<div class="table-wrap"><table class="data-table"><thead><tr><th>تاريخ الصرف</th><th>قيمة السلفة</th><th>المجدول</th><th>المسدد/المخصوم</th><th>المتبقي</th><th>السبب</th></tr></thead><tbody>' +
            (advancesList.length ? advancesList.map((row) =>
              '<tr><td>' + escapeHtmlSafe(String(row.issuedAt || '').slice(0, 10)) + '</td><td>' + fmtEgp(row.issuedPiasters) + '</td><td>' + fmtEgp(row.scheduledPiasters) + '</td><td>' + fmtEgp(row.appliedPiasters) + '</td><td>' + fmtEgp(row.remainingPiasters) + '</td><td>' + escapeHtmlSafe(row.reason || '—') + '</td></tr>'
            ).join('') : '<tr><td colspan="6">لا توجد سُلف.</td></tr>') +
          '</tbody></table></div>';
        box.querySelectorAll('[data-emp-payslip-pdf]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const empId = btn.getAttribute('data-emp-payslip-pdf');
            const month = btn.getAttribute('data-emp-month');
            const code = btn.getAttribute('data-emp-code');
            try { await downloadAuthorizedFile('/api/v3/payroll/employees/' + encodeURIComponent(empId) + '/payslips/' + encodeURIComponent(month) + '/pdf', 'MADAR-V3-payslip-' + code + '-' + month + '.pdf', 'تم تجهيز كشف الراتب PDF.'); }
            catch (err) { alert(err.message || 'تعذر تحميل كشف الراتب.'); }
          });
        });
        box.querySelectorAll('[data-emp-payslip-xlsx]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const empId = btn.getAttribute('data-emp-payslip-xlsx');
            const month = btn.getAttribute('data-emp-month');
            const code = btn.getAttribute('data-emp-code');
            try { await downloadAuthorizedFile('/api/v3/payroll/employees/' + encodeURIComponent(empId) + '/payslips/' + encodeURIComponent(month) + '/xlsx', 'MADAR-V3-payslip-' + code + '-' + month + '.xlsx', 'تم تجهيز كشف الراتب Excel.'); }
            catch (err) { alert(err.message || 'تعذر تحميل كشف الراتب Excel.'); }
          });
        });
      } catch (err) {
        box.innerHTML = '<p class="inline-error">' + escapeHtmlSafe(err.message) + '</p>';
      }
    };
    const loadCostCenters = async (month) => {
      const box = document.querySelector('#pay-cost-center-report');
      if (!box) return;
      box.innerHTML = '<p class="muted">جاري تحميل تقرير مراكز التكلفة...</p>';
      try {
        const query = month ? ('?month=' + encodeURIComponent(month)) : '';
        const report = await apiRequest('/api/v3/payroll/cost-centers' + query);
        const rows = report.costCenters ?? [];
        const totals = report.totals ?? {};
        box.innerHTML =
          '<div class="panel-head"><div><p class="eyebrow">تكلفة الموظفين حسب المركز</p><h3>تقرير الرواتب حسب مراكز التكلفة' + (report.month ? ' — ' + escapeHtmlSafe(report.month) : '') + '</h3></div>' +
          '<div class="v3-toolbar">' +
            '<button type="button" class="button button-quiet" data-cc-pdf="' + escapeHtmlSafe(report.month || '') + '">PDF</button>' +
            '<button type="button" class="button button-quiet" data-cc-xlsx="' + escapeHtmlSafe(report.month || '') + '">Excel</button>' +
          '</div></div>' +
          '<div class="table-wrap"><table class="data-table"><thead><tr><th>كود المركز</th><th>المركز</th><th>الموظفون</th><th>الأساسي</th><th>الإضافي</th><th>الخصومات</th><th>السلف</th><th>الصافي</th></tr></thead><tbody>' +
            (rows.length ? rows.map((row) =>
              '<tr><td>' + escapeHtmlSafe(row.costCenterCode) + '</td><td>' + escapeHtmlSafe(row.costCenterName) + '</td><td>' + escapeHtmlSafe(row.employeeCount) + '</td><td>' + fmtEgp(row.basicPiasters) + '</td><td>' + fmtEgp(row.additionsPiasters) + '</td><td>' + fmtEgp(row.deductionsPiasters) + '</td><td>' + fmtEgp(row.advancePiasters) + '</td><td>' + fmtEgp(row.netPiasters) + '</td></tr>'
            ).join('') + '<tr><td colspan="2"><strong>الإجمالي</strong></td><td><strong>' + escapeHtmlSafe(totals.employeeCount ?? 0) + '</strong></td><td><strong>' + fmtEgp(totals.basicPiasters) + '</strong></td><td><strong>' + fmtEgp(totals.additionsPiasters) + '</strong></td><td><strong>' + fmtEgp(totals.deductionsPiasters) + '</strong></td><td><strong>' + fmtEgp(totals.advancePiasters) + '</strong></td><td><strong>' + fmtEgp(totals.netPiasters) + '</strong></td></tr>'
              : '<tr><td colspan="8">لا توجد بيانات رواتب.</td></tr>') +
          '</tbody></table></div>';
        const dl = async (suffix) => {
          const q = report.month ? ('?month=' + encodeURIComponent(report.month)) : '';
          try { await downloadAuthorizedFile('/api/v3/payroll/cost-centers/' + suffix + q, 'MADAR-V3-payroll-cost-centers' + (report.month ? '-' + report.month : '') + '.' + suffix, 'تم تجهيز تقرير مراكز التكلفة.'); }
          catch (err) { alert(err.message || 'تعذر تحميل التقرير.'); }
        };
        box.querySelectorAll('[data-cc-pdf]').forEach((btn) => btn.addEventListener('click', () => dl('pdf')));
        box.querySelectorAll('[data-cc-xlsx]').forEach((btn) => btn.addEventListener('click', () => dl('xlsx')));
      } catch (err) {
        box.innerHTML = '<p class="inline-error">' + escapeHtmlSafe(err.message) + '</p>';
      }
    };
    document.querySelector('#pay-new-salary')?.addEventListener('click', () => {
      if (!employees.length) { alert('لا يوجد موظفون نشطون لتسجيل الأجور.'); return; }
      openSalaryDialog(null);
    });
    document.querySelector('#pay-new-adjustment')?.addEventListener('click', () => {
      if (!employees.length) { alert('لا يوجد موظفون نشطون لتسجيل الحركات.'); return; }
      openAdjustmentDialog(null);
    });
    document.querySelector('#pay-cost-centers')?.addEventListener('click', () => {
      openSimpleActionDialog({
        title: 'تقرير مراكز التكلفة',
        submitLabel: 'عرض التقرير',
        fields: [{ name: 'month', label: 'الشهر (YYYY-MM) أو اتركه فارغًا لكل الفترات', type: 'text', required: false, value: new Date().toISOString().slice(0, 7) }],
        onSubmit: async (vals) => { await loadCostCenters(String(vals.month || '').trim()); }
      });
    });
    content.querySelectorAll('[data-pay-report]').forEach((btn) => btn.addEventListener('click', () => openRunDetail(btn.getAttribute('data-pay-report'))));
    content.querySelectorAll('[data-pay-pdf]').forEach((btn) => btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-pay-pdf');
      const month = btn.getAttribute('data-pay-month');
      try { await downloadAuthorizedFile('/api/v3/payroll/runs/' + encodeURIComponent(id) + '/report/pdf', 'MADAR-V3-payroll-' + month + '.pdf', 'تم تجهيز مسير الرواتب PDF.'); }
      catch (err) { alert(err.message || 'تعذر تحميل PDF.'); }
    }));
    content.querySelectorAll('[data-pay-xlsx]').forEach((btn) => btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-pay-xlsx');
      const month = btn.getAttribute('data-pay-month');
      try { await downloadAuthorizedFile('/api/v3/payroll/runs/' + encodeURIComponent(id) + '/report/xlsx', 'MADAR-V3-payroll-' + month + '.xlsx', 'تم تجهيز مسير الرواتب Excel.'); }
      catch (err) { alert(err.message || 'تعذر تحميل Excel.'); }
    }));
    content.querySelectorAll('[data-pay-salary]').forEach((btn) => btn.addEventListener('click', () => openSalaryDialog(btn.getAttribute('data-pay-salary'))));
    content.querySelectorAll('[data-pay-adjust]').forEach((btn) => btn.addEventListener('click', () => openAdjustmentDialog(btn.getAttribute('data-pay-adjust'))));
    content.querySelectorAll('[data-pay-file]').forEach((btn) => btn.addEventListener('click', () => openEmployeeFile(btn.getAttribute('data-pay-file'))));
    content.querySelectorAll('[data-pay-approve]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const runId = btn.getAttribute('data-pay-approve');
        btn.disabled = true;
        try {
          await submitV3SyncOperation('payroll.run.approve', 'payroll_run', runId, { payrollRunId: runId });
          await renderPayrollConsole();
        } catch (err) {
          btn.disabled = false;
          alert(err.message || 'تعذر اعتماد مسير الرواتب.');
        }
      });
    });
  } catch (err) {
    content.innerHTML = '<section class="panel"><h2>الرواتب والسُلف</h2><p class="inline-error">' + escapeHtmlSafe(err.message) + '</p></section>';
  }
}
