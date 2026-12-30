/**
 * Shared navigation contract for the MADAR V3 web shell.
 *
 * This module is intentionally DOM-free so the role entry points, legacy
 * section aliases and deep-link route parsing can be unit-tested without a
 * browser. The shell in app.mjs remains the source of truth for the nine hub
 * definitions (stage-01 inventory depends on that layout).
 */

export const ROLE_LABELS = Object.freeze({
  admin: 'مالك',
  operations: 'موظف ورشة',
  rep: 'مندوب'
});

/**
 * One entry point per role. Admin lands on the command overview, workshop
 * operations land on workshop orders, and the field rep has no web entry
 * (rep accounts are scoped to rep-android by the server).
 */
export const ROLE_ENTRY = Object.freeze({
  admin: Object.freeze({ role: 'admin', section: 'overview', hubId: 'overview', label: 'الرئيسية' }),
  operations: Object.freeze({ role: 'operations', section: 'workshop', hubId: 'workshop-hub', label: 'أوامر الشغل' }),
  rep: Object.freeze({ role: 'rep', section: null, hubId: null, label: null })
});

export const REP_WEB_DENIED_MESSAGE = 'حساب المندوب بيشتغل من تطبيق MADAR الميداني على أندرويد، ومفيش شاشة ويب متاحة له.';
export const ROLE_DENIED_MESSAGE = 'مفيش شاشة متاحة لهذا الحساب في نسخة واجهة الويب الحالية.';
export const SESSION_EXPIRED_MESSAGE = 'انتهت الجلسة أو تم سحب اعتماد الجهاز. سجّل الدخول من جديد.';
export const FORBIDDEN_SECTION_MESSAGE = 'الشاشة دي مش متاحة لصلاحيات حسابك الحالية.';

/**
 * Old web routes and their canonical section targets. Keep old bookmarks
 * working while `resolveSectionAndTab` also keeps mapping `directory` to the
 * active directory entity.
 */
export const LEGACY_SECTION_MAP = Object.freeze({
  'archive-employees': 'archive',
  'maintenance-reports': 'reports',
  'gps-routes': 'gps',
  'health-center': 'health',
  'admin-users': 'admin'
});

export const ROUTE_SECTION_ALIASES = Object.freeze({
  ...LEGACY_SECTION_MAP,
  home: 'overview',
  dashboard: 'overview'
});

const KNOWN_ROLES = new Set(['admin', 'operations', 'rep']);

export function getRoleEntry(profile) {
  if (!profile || !KNOWN_ROLES.has(profile.role)) return null;
  if (profile.role === 'admin') return ROLE_ENTRY.admin;
  if (profile.role === 'operations') {
    const permissions = Array.isArray(profile.permissionCodes) ? profile.permissionCodes : [];
    return permissions.includes('workshop.production') ? ROLE_ENTRY.operations : null;
  }
  return null;
}

export function roleDeniedMessage(profile) {
  return profile?.role === 'rep' ? REP_WEB_DENIED_MESSAGE : ROLE_DENIED_MESSAGE;
}

export function canonicalSectionTarget(rawSection) {
  if (typeof rawSection !== 'string') return null;
  const trimmed = rawSection.trim().toLowerCase();
  if (!trimmed) return null;
  return ROUTE_SECTION_ALIASES[trimmed] || trimmed;
}

/**
 * Read the deep-link target from a location-like object. Supports:
 *  - path routes:      /workshop, /clients, /maintenance-detail?orderId=...
 *  - hash routes:      #/workshop, #workshop, #/archive-employees
 *  - legacy query:     /?section=workshop
 */
export function parseRouteTarget(locationLike = {}) {
  const pathname = typeof locationLike.pathname === 'string' ? locationLike.pathname : '/';
  const hash = typeof locationLike.hash === 'string' ? locationLike.hash : '';
  const search = typeof locationLike.search === 'string' ? locationLike.search : '';

  let candidate = '';
  if (hash && hash !== '#') {
    const hashBody = hash.replace(/^#\/?/, '');
    const pathOnly = hashBody.split('?')[0].replace(/\/+$/, '');
    candidate = pathOnly.split('/')[0] || '';
  }
  if (!candidate) {
    const trimmedPath = pathname.replace(/^\/+|\/+$/g, '');
    if (trimmedPath && trimmedPath.toLowerCase() !== 'index.html') {
      const firstSegment = trimmedPath.split('/')[0];
      if (firstSegment.toLowerCase() !== 'assets' && firstSegment.toLowerCase() !== 'api') {
        candidate = firstSegment;
      }
    }
  }
  if (!candidate && search) {
    try {
      candidate = new URLSearchParams(search).get('section') || '';
    } catch {
      candidate = '';
    }
  }
  if (!candidate) return null;
  let decoded = candidate;
  try {
    decoded = decodeURIComponent(candidate);
  } catch {
    return null;
  }
  return canonicalSectionTarget(decoded);
}

export function parseRouteOrderId(locationLike = {}) {
  const search = typeof locationLike.search === 'string' ? locationLike.search : '';
  const hash = typeof locationLike.hash === 'string' ? locationLike.hash : '';
  try {
    const fromSearch = search ? new URLSearchParams(search).get('orderId') : null;
    if (fromSearch) return fromSearch;
    const queryIndex = hash.indexOf('?');
    if (queryIndex >= 0) return new URLSearchParams(hash.slice(queryIndex + 1)).get('orderId') || null;
  } catch {
    return null;
  }
  return null;
}

/**
 * Build the shareable path for a state section. Directory tabs use their
 * entity id (clients/areas/sites/machines) so old `/clients` links keep
 * resolving to a directory tab instead of the hub shell.
 */
export function buildRoutePath(section, { entity = 'clients', orderId = null } = {}) {
  const raw = String(section || '').trim().toLowerCase();
  if (!raw) return '/';
  if (raw === 'directory') {
    const safeEntity = ['clients', 'areas', 'sites', 'machines'].includes(entity) ? entity : 'clients';
    return `/${safeEntity}`;
  }
  const mapped = ROUTE_SECTION_ALIASES[raw] || raw;
  if (mapped === 'maintenance-detail' && orderId) {
    return `/maintenance-detail?orderId=${encodeURIComponent(orderId)}`;
  }
  return `/${encodeURIComponent(mapped)}`;
}
