import { DomainError } from '../core/api-errors.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BIGINT = 9223372036854775807n;
const MAX_PAGE_SIZE = 100;
const RESULT_STATES = new Set(['applied', 'pending_admin', 'conflict', 'rejected']);

function invalidFilter() {
  return new DomainError('INVALID_SYNC_PULL_FILTER', 400, 'مؤشر أو حد صفحة المزامنة غير صالح.');
}

function parseCursor(value) {
  if (value === undefined || value === null) return '0';
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,18})$/.test(value)) throw invalidFilter();
  if (BigInt(value) > MAX_BIGINT) throw invalidFilter();
  return value;
}

function parseRecordedAt(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new DomainError('SYNC_PULL_RECORD_INVALID', 503, 'فيه سجل مزامنة غير مكتمل.');
  }
  return date.toISOString();
}

function projectChange(row) {
  if (typeof row.cursor !== 'string' || !/^[1-9]\d{0,18}$/.test(row.cursor)
      || BigInt(row.cursor) > MAX_BIGINT
      || !UUID_RE.test(row.operation_id ?? '') || !UUID_RE.test(row.entity_id ?? '')
      || !UUID_RE.test(row.device_id ?? '') || !UUID_RE.test(row.actor_id ?? '')
      || typeof row.entity_type !== 'string' || !/^[a-z][a-z0-9_]{1,63}$/.test(row.entity_type)
      || !RESULT_STATES.has(row.result_state)
      || (row.entity_version !== null && (!Number.isSafeInteger(row.entity_version) || row.entity_version < 1))) {
    throw new DomainError('SYNC_PULL_RECORD_INVALID', 503, 'فيه سجل مزامنة غير مكتمل.');
  }
  return Object.freeze({
    cursor: row.cursor,
    operationId: row.operation_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    resultState: row.result_state,
    entityVersion: row.entity_version,
    occurredAt: parseRecordedAt(row.occurred_at),
    recordedAt: parseRecordedAt(row.recorded_at)
  });
}

export async function pullOperationOutcomes(db, principal, filters = {}) {
  if (!db || typeof db.query !== 'function') throw new TypeError('database adapter must provide query(sql, params)');
  if (!principal || !Array.isArray(principal.permissionCodes) || !principal.permissionCodes.includes('sync.pull')) {
    throw new DomainError('FORBIDDEN', 403, 'مش مسموح للحساب بسحب نتيجة المزامنة.');
  }
  if (!UUID_RE.test(principal.userId ?? '') || !UUID_RE.test(principal.deviceId ?? '')) {
    throw new DomainError('UNAUTHENTICATED', 401, 'سجّل الدخول من جهاز معتمد.');
  }
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)
      || Object.keys(filters).some((key) => !['cursor', 'limit'].includes(key))) throw invalidFilter();

  const cursor = parseCursor(filters.cursor);
  const limit = filters.limit === undefined ? 25 : filters.limit;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) throw invalidFilter();

  const result = await db.query(`
    SELECT cursor::text AS cursor, operation_id, actor_id, device_id, entity_type,
           entity_id, result_state, entity_version, occurred_at, recorded_at
    FROM sync_pull_events
    WHERE actor_id=$1 AND cursor>$2::bigint
    ORDER BY cursor ASC
    LIMIT $3
  `, [principal.userId, cursor, limit + 1]);
  const hasMore = result.rows.length > limit;
  const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
  const changes = rows.map((row) => {
    if (row.actor_id !== principal.userId) {
      throw new DomainError('SYNC_PULL_RECORD_INVALID', 503, 'فيه سجل مزامنة خارج نطاق الحساب.');
    }
    return projectChange(row);
  });
  return Object.freeze({
    changes: Object.freeze(changes),
    nextCursor: changes.at(-1)?.cursor ?? cursor,
    hasMore
  });
}

const SNAPSHOT_PROJECTIONS = Object.freeze({
  material: Object.freeze([
    'id', 'code', 'name', 'unit', 'width', 'length', 'thickness', 'orientation',
    'status', 'version', 'updated_at'
  ])
});

function parseSnapshotCursor(value) {
  if (value === undefined || value === null || value === '') return { updatedAt: '1970-01-01T00:00:00.000Z', id: '00000000-0000-4000-8000-000000000000' };
  if (typeof value !== 'string' || value.length > 100) throw invalidFilter();
  const split = value.lastIndexOf('|');
  if (split < 1 || !UUID_RE.test(value.slice(split + 1))) throw invalidFilter();
  const updatedAt = new Date(value.slice(0, split));
  if (!Number.isFinite(updatedAt.getTime())) throw invalidFilter();
  return { updatedAt: updatedAt.toISOString(), id: value.slice(split + 1) };
}

/**
 * Shared catalog feed. It intentionally exposes only a fixed material projection;
 * reference/actual prices, purchases, warehouse balances and customer entities
 * are never selected. Inactive/archived records are emitted as tombstones.
 */
export async function pullSharedEntitySnapshots(db, principal, filters = {}) {
  if (!db || typeof db.query !== 'function') throw new TypeError('database adapter must provide query(sql, params)');
  const perms = new Set(principal?.permissionCodes ?? []);
  if (!principal || !UUID_RE.test(principal.userId ?? '') || !UUID_RE.test(principal.deviceId ?? '')
      || !perms.has('sync.pull') || !['admin', 'operations'].includes(principal.role)
      || !['web', 'windows', 'admin-android'].includes(principal.appCode)
      || (principal.appCode === 'admin-android' && principal.online !== true)) {
    throw new DomainError('FORBIDDEN', 403, 'سحب مرجع الكتالوج المشترك متاح لأدمن أو تشغيل معتمد Online فقط.');
  }
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)
      || Object.keys(filters).some((key) => !['entityType', 'cursor', 'limit'].includes(key))
      || (filters.entityType !== undefined && filters.entityType !== 'material')) throw invalidFilter();
  const cursor = parseSnapshotCursor(filters.cursor);
  const limit = filters.limit === undefined ? 50 : filters.limit;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) throw invalidFilter();
  const columns = SNAPSHOT_PROJECTIONS.material;
  const result = await db.query(`
    SELECT ${columns.join(', ')}
    FROM materials
    WHERE (updated_at,id) > ($1::timestamptz,$2::uuid)
    ORDER BY updated_at ASC,id ASC LIMIT $3
  `, [cursor.updatedAt, cursor.id, limit + 1]);
  const hasMore = result.rows.length > limit;
  const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
  const snapshots = rows.map((row) => {
    if (!UUID_RE.test(row.id ?? '') || !Number.isSafeInteger(row.version) || row.version < 1
        || typeof row.code !== 'string' || typeof row.name !== 'string' || typeof row.unit !== 'string'
        || !['active', 'inactive', 'archived'].includes(row.status)) {
      throw new DomainError('SYNC_SNAPSHOT_RECORD_INVALID', 503, 'سجل مرجع مشترك غير مكتمل.');
    }
    return Object.freeze({
      entityType: 'material', entityId: row.id, version: row.version,
      tombstone: row.status !== 'active',
      projection: Object.freeze({
        code: row.code, name: row.name, unit: row.unit,
        widthMm: row.width === null ? null : String(row.width),
        lengthMm: row.length === null ? null : String(row.length),
        thicknessMm: row.thickness === null ? null : String(row.thickness),
        orientation: row.orientation, status: row.status
      }),
      updatedAt: parseRecordedAt(row.updated_at)
    });
  });
  const last = rows.at(-1);
  return Object.freeze({
    snapshots: Object.freeze(snapshots),
    nextCursor: last ? `${parseRecordedAt(last.updated_at)}|${last.id}` : `${cursor.updatedAt}|${cursor.id}`,
    hasMore
  });
}
