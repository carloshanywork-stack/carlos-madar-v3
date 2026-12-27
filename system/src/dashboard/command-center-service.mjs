import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DomainError } from '../core/api-errors.mjs';

const moduleDir = dirname(fileURLToPath(import.meta.url));
const migrationPath = resolve(moduleDir, '../../db/migrations/001-command-center.sql');
const MIGRATION_VERSION = '001-command-center';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RULE_KEY_RE = /^[a-z][a-z0-9_.-]{1,63}$/;

export const SCOPE_SPECIFICITY = Object.freeze({
  global: 0,
  category: 1,
  material: 2,
  client: 3,
  order: 4
});

export const DEFAULT_WIDGETS = Object.freeze([
  Object.freeze({ id: 'summary', label: 'ملخص الشركة', order: 0, size: 'lg', hidden: false }),
  Object.freeze({ id: 'attention', label: 'يحتاج تدخلي', order: 1, size: 'lg', hidden: false }),
  Object.freeze({ id: 'normal', label: 'ماشي طبيعي', order: 2, size: 'lg', hidden: false }),
  Object.freeze({ id: 'workshop', label: 'داشبورد الورشة', order: 3, size: 'lg', hidden: false }),
  Object.freeze({ id: 'maintenance', label: 'ملخص الصيانة والمندوبين', order: 4, size: 'lg', hidden: false }),
  Object.freeze({ id: 'targets', label: 'الأهداف الشهرية', order: 5, size: 'lg', hidden: false })
]);

const VALID_WIDGET_IDS = new Set(DEFAULT_WIDGETS.map((w) => w.id));
const VALID_SIZES = new Set(['sm', 'md', 'lg']);

function assertAuthenticated(principal) {
  if (!principal?.userId) throw new DomainError('UNAUTHENTICATED', 401, 'سجّل الدخول الأول.');
}

function assertAdmin(principal) {
  assertAuthenticated(principal);
  if (principal.role !== 'admin') {
    throw new DomainError('FORBIDDEN', 403, 'مركز القيادة والقرارات متاح للمالك فقط.');
  }
}

function hasPerm(principal, code) {
  const perms = new Set(principal?.permissionCodes ?? principal?.permissions ?? []);
  return perms.has(code);
}

function normalizeDeviceScope(rawScope, principal) {
  if (typeof rawScope === 'string' && rawScope.trim()) {
    const trimmed = rawScope.trim();
    if (trimmed === 'default' || /^[a-zA-Z0-9._:-]{1,96}$/.test(trimmed)) return trimmed;
  }
  if (typeof principal?.deviceId === 'string' && principal.deviceId.trim()) return principal.deviceId.trim();
  return 'default';
}

function sanitizeLayoutJson(raw) {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const rawWidgets = Array.isArray(input.widgets) ? input.widgets : DEFAULT_WIDGETS;
  const byId = new Map();
  for (let i = 0; i < rawWidgets.length; i += 1) {
    const w = rawWidgets[i];
    if (!w || typeof w !== 'object' || !VALID_WIDGET_IDS.has(w.id) || byId.has(w.id)) continue;
    const def = DEFAULT_WIDGETS.find((d) => d.id === w.id);
    byId.set(w.id, {
      id: w.id,
      label: def.label,
      order: Number.isFinite(Number(w.order)) ? Math.max(0, Math.min(99, Math.trunc(Number(w.order)))) : i,
      size: VALID_SIZES.has(w.size) ? w.size : def.size,
      hidden: Boolean(w.hidden)
    });
  }
  for (const def of DEFAULT_WIDGETS) {
    if (!byId.has(def.id)) byId.set(def.id, { ...def });
  }
  const widgets = [...byId.values()]
    .sort((a, b) => a.order - b.order)
    .map((w, idx) => ({ ...w, order: idx }));

  const rawFilters = input.filters && typeof input.filters === 'object' && !Array.isArray(input.filters) ? input.filters : {};
  const period = ['today', 'week', 'month', 'all'].includes(rawFilters.period) ? rawFilters.period : 'month';
  const workshopExpanded = Boolean(rawFilters.workshopExpanded);

  return { widgets, filters: { period, workshopExpanded } };
}

async function execSql(client, sql) {
  if (typeof client.exec === 'function') return client.exec(sql);
  return client.query(sql);
}

const ensuredPools = new WeakSet();
const ensurePromises = new WeakMap();

export async function ensureCommandCenterSchema(db) {
  if (ensuredPools.has(db)) return;
  if (ensurePromises.has(db)) return ensurePromises.get(db);
  const promise = (async () => {
    const sql = await readFile(migrationPath, 'utf8');
    const run = async (client) => {
      const exists = await client.query(`SELECT to_regclass('public.dashboard_layouts') AS t1, to_regclass('public.decision_rules') AS t2, to_regclass('public.schema_migrations') AS t3`);
      const row = exists.rows[0] ?? {};
      if (!row.t1 || !row.t2 || !row.t3) {
        await execSql(client, sql);
      }
      await client.query(
        `INSERT INTO schema_migrations (version, description) VALUES ($1, $2) ON CONFLICT (version) DO NOTHING`,
        [MIGRATION_VERSION, 'Stage 03 dashboard layouts and decision rules']
      );
    };
    if (typeof db.transaction === 'function') {
      await db.transaction(run);
    } else {
      await run(db);
    }
    ensuredPools.add(db);
  })();
  ensurePromises.set(db, promise);
  try {
    await promise;
  } finally {
    ensurePromises.delete(db);
  }
}

function projectLayout(row) {
  return Object.freeze({
    id: row.id,
    name: row.name,
    deviceScope: row.device_scope,
    isActive: Boolean(row.is_active),
    layout: sanitizeLayoutJson(row.layout_json),
    version: Number(row.version ?? 1),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  });
}

export async function listDashboardLayouts(db, principal, { deviceScope } = {}) {
  assertAuthenticated(principal);
  await ensureCommandCenterSchema(db);
  const scope = normalizeDeviceScope(deviceScope, principal);
  const res = await db.query(`
    SELECT id, name, device_scope, is_active, layout_json, version, created_at, updated_at
    FROM dashboard_layouts
    WHERE user_id = $1 AND device_scope = $2 AND deleted_at IS NULL
    ORDER BY is_active DESC, updated_at DESC, name ASC
  `, [principal.userId, scope]);
  return Object.freeze({
    deviceScope: scope,
    defaults: sanitizeLayoutJson({}),
    layouts: res.rows.map(projectLayout)
  });
}

export async function saveDashboardLayout(db, principal, input = {}) {
  assertAuthenticated(principal);
  await ensureCommandCenterSchema(db);
  const scope = normalizeDeviceScope(input.deviceScope, principal);
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 80) {
    throw new DomainError('INVALID_LAYOUT_NAME', 400, 'اسم الواجهة مطلوب (1 إلى 80 حرفًا).');
  }
  const layout = sanitizeLayoutJson(input.layout);
  const activate = input.isActive !== false;

  return db.transaction(async (tx) => {
    if (input.id) {
      if (!UUID_RE.test(input.id)) throw new DomainError('INVALID_LAYOUT_ID', 400, 'معرّف الواجهة غير صالح.');
      const existing = await tx.query(
        `SELECT id, user_id, device_scope, version FROM dashboard_layouts WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [input.id]
      );
      const row = existing.rows[0];
      if (!row || row.user_id !== principal.userId || row.device_scope !== scope) {
        throw new DomainError('LAYOUT_NOT_FOUND', 404, 'الواجهة غير موجودة أو غير تابعة لحسابك.');
      }
      if (input.expectedVersion !== undefined && Number(input.expectedVersion) !== Number(row.version)) {
        throw new DomainError('LAYOUT_VERSION_CONFLICT', 409, 'الواجهة اتعدلت من نافذة تانية؛ حدّث وحاول تاني.');
      }
      if (activate) {
        await tx.query(
          `UPDATE dashboard_layouts SET is_active = FALSE WHERE user_id = $1 AND device_scope = $2 AND is_active = TRUE AND id <> $3 AND deleted_at IS NULL`,
          [principal.userId, scope, input.id]
        );
      }
      const updated = await tx.query(`
        UPDATE dashboard_layouts
        SET name = $2, layout_json = $3::jsonb, is_active = $4, version = version + 1, updated_at = NOW()
        WHERE id = $1
        RETURNING id, name, device_scope, is_active, layout_json, version, created_at, updated_at
      `, [input.id, name, JSON.stringify(layout), activate]);
      return projectLayout(updated.rows[0]);
    }

    if (activate) {
      await tx.query(
        `UPDATE dashboard_layouts SET is_active = FALSE WHERE user_id = $1 AND device_scope = $2 AND is_active = TRUE AND deleted_at IS NULL`,
        [principal.userId, scope]
      );
    }
    const id = randomUUID();
    const inserted = await tx.query(`
      INSERT INTO dashboard_layouts (id, user_id, device_scope, name, is_active, layout_json, version, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, 1, NOW(), NOW())
      RETURNING id, name, device_scope, is_active, layout_json, version, created_at, updated_at
    `, [id, principal.userId, scope, name, activate, JSON.stringify(layout)]);
    return projectLayout(inserted.rows[0]);
  });
}

export async function duplicateDashboardLayout(db, principal, layoutId, { name, deviceScope } = {}) {
  assertAuthenticated(principal);
  await ensureCommandCenterSchema(db);
  if (!UUID_RE.test(layoutId ?? '')) throw new DomainError('INVALID_LAYOUT_ID', 400, 'معرّف الواجهة غير صالح.');
  const scope = normalizeDeviceScope(deviceScope, principal);
  const src = await db.query(
    `SELECT name, layout_json FROM dashboard_layouts WHERE id = $1 AND user_id = $2 AND device_scope = $3 AND deleted_at IS NULL`,
    [layoutId, principal.userId, scope]
  );
  if (!src.rows[0]) throw new DomainError('LAYOUT_NOT_FOUND', 404, 'الواجهة غير موجودة.');
  const newName = (typeof name === 'string' && name.trim() ? name.trim() : `نسخة - ${src.rows[0].name}`).slice(0, 80);
  return saveDashboardLayout(db, principal, {
    deviceScope: scope,
    name: newName,
    layout: src.rows[0].layout_json,
    isActive: true
  });
}

export async function activateDashboardLayout(db, principal, layoutId, { deviceScope } = {}) {
  assertAuthenticated(principal);
  await ensureCommandCenterSchema(db);
  if (!UUID_RE.test(layoutId ?? '')) throw new DomainError('INVALID_LAYOUT_ID', 400, 'معرّف الواجهة غير صالح.');
  const scope = normalizeDeviceScope(deviceScope, principal);
  return db.transaction(async (tx) => {
    const target = await tx.query(
      `SELECT id FROM dashboard_layouts WHERE id = $1 AND user_id = $2 AND device_scope = $3 AND deleted_at IS NULL FOR UPDATE`,
      [layoutId, principal.userId, scope]
    );
    if (!target.rows[0]) throw new DomainError('LAYOUT_NOT_FOUND', 404, 'الواجهة غير موجودة.');
    await tx.query(
      `UPDATE dashboard_layouts SET is_active = FALSE WHERE user_id = $1 AND device_scope = $2 AND is_active = TRUE AND deleted_at IS NULL`,
      [principal.userId, scope]
    );
    const updated = await tx.query(
      `UPDATE dashboard_layouts SET is_active = TRUE, updated_at = NOW() WHERE id = $1 RETURNING id, name, device_scope, is_active, layout_json, version, created_at, updated_at`,
      [layoutId]
    );
    return projectLayout(updated.rows[0]);
  });
}

export async function deleteDashboardLayout(db, principal, layoutId, { deviceScope } = {}) {
  assertAuthenticated(principal);
  await ensureCommandCenterSchema(db);
  if (!UUID_RE.test(layoutId ?? '')) throw new DomainError('INVALID_LAYOUT_ID', 400, 'معرّف الواجهة غير صالح.');
  const scope = normalizeDeviceScope(deviceScope, principal);
  return db.transaction(async (tx) => {
    const res = await tx.query(
      `UPDATE dashboard_layouts SET deleted_at = NOW(), is_active = FALSE WHERE id = $1 AND user_id = $2 AND device_scope = $3 AND deleted_at IS NULL RETURNING id`,
      [layoutId, principal.userId, scope]
    );
    if (!res.rows[0]) throw new DomainError('LAYOUT_NOT_FOUND', 404, 'الواجهة غير موجودة.');
    return Object.freeze({ deleted: true, id: layoutId });
  });
}

export async function resetDashboardLayouts(db, principal, { deviceScope } = {}) {
  assertAuthenticated(principal);
  await ensureCommandCenterSchema(db);
  const scope = normalizeDeviceScope(deviceScope, principal);
  await db.query(
    `UPDATE dashboard_layouts SET is_active = FALSE WHERE user_id = $1 AND device_scope = $2 AND is_active = TRUE AND deleted_at IS NULL`,
    [principal.userId, scope]
  );
  return Object.freeze({ reset: true, deviceScope: scope, defaults: sanitizeLayoutJson({}) });
}

/**
 * Pure rule precedence resolver:
 *  - Highest specificity wins (order > client > material > category > global).
 *  - Within the same specificity, highest priority wins.
 *  - Two active matching rules with equal specificity AND equal priority throw RULE_PRIORITY_CONFLICT.
 */
export function resolveEffectiveRule(rules, context = {}) {
  const candidates = (Array.isArray(rules) ? rules : []).filter((r) => {
    if (!r || !r.active) return false;
    if (r.scopeLevel === 'global') return true;
    const expectedRef = context[r.scopeLevel];
    return expectedRef !== undefined && expectedRef !== null && String(expectedRef) === String(r.scopeRef);
  });
  if (!candidates.length) return null;
  candidates.sort((a, b) => {
    const specDiff = (b.specificity ?? SCOPE_SPECIFICITY[b.scopeLevel] ?? 0) - (a.specificity ?? SCOPE_SPECIFICITY[a.scopeLevel] ?? 0);
    if (specDiff !== 0) return specDiff;
    return Number(b.priority ?? 0) - Number(a.priority ?? 0);
  });
  const top = candidates[0];
  const topSpec = top.specificity ?? SCOPE_SPECIFICITY[top.scopeLevel] ?? 0;
  const topPrio = Number(top.priority ?? 0);
  const tied = candidates.filter((r) => (r.specificity ?? SCOPE_SPECIFICITY[r.scopeLevel] ?? 0) === topSpec && Number(r.priority ?? 0) === topPrio);
  if (tied.length > 1) {
    throw new DomainError('RULE_PRIORITY_CONFLICT', 409, 'تعارض بين قاعدتين متساويتين في التخصيص والأولوية؛ حدّد الأولوية أولًا.');
  }
  return top;
}

function projectRule(row) {
  return Object.freeze({
    id: row.id,
    ruleKey: row.rule_key,
    scopeLevel: row.scope_level,
    scopeRef: row.scope_ref,
    specificity: Number(row.specificity),
    priority: Number(row.priority),
    label: row.label,
    thresholdValue: row.threshold_value,
    active: Boolean(row.active),
    version: Number(row.version ?? 1),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  });
}

export async function listDecisionRules(db, principal, { ruleKey } = {}) {
  assertAdmin(principal);
  await ensureCommandCenterSchema(db);
  const params = [];
  let where = '1=1';
  if (ruleKey && RULE_KEY_RE.test(ruleKey)) {
    params.push(ruleKey);
    where = 'rule_key = $1';
  }
  const res = await db.query(`
    SELECT id, rule_key, scope_level, scope_ref, specificity, priority, label, threshold_value, active, version, created_at, updated_at
    FROM decision_rules
    WHERE ${where}
    ORDER BY rule_key ASC, specificity DESC, priority DESC, updated_at DESC
  `, params);
  return Object.freeze({ rules: res.rows.map(projectRule) });
}

export async function saveDecisionRule(db, principal, input = {}) {
  assertAdmin(principal);
  await ensureCommandCenterSchema(db);
  const ruleKey = typeof input.ruleKey === 'string' ? input.ruleKey.trim() : '';
  const scopeLevel = String(input.scopeLevel ?? 'global').trim();
  const label = typeof input.label === 'string' ? input.label.trim() : '';
  if (!RULE_KEY_RE.test(ruleKey)) throw new DomainError('INVALID_RULE', 400, 'مفتاح القاعدة غير صالح.');
  if (!(scopeLevel in SCOPE_SPECIFICITY)) throw new DomainError('INVALID_RULE', 400, 'نطاق القاعدة غير صالح.');
  if (!label || label.length > 120) throw new DomainError('INVALID_RULE', 400, 'وصف القاعدة مطلوب.');
  const scopeRef = scopeLevel === 'global' ? null : (typeof input.scopeRef === 'string' && input.scopeRef.trim() ? input.scopeRef.trim() : null);
  if (scopeLevel !== 'global' && !scopeRef) throw new DomainError('INVALID_RULE', 400, 'الاستثناء محتاج تحديد المرجع (scopeRef).');
  const priority = Number.isInteger(Number(input.priority ?? 0)) ? Math.max(0, Math.min(1000, Number(input.priority ?? 0))) : 0;
  const active = input.active !== false;
  const specificity = SCOPE_SPECIFICITY[scopeLevel];
  const thresholdValue = input.thresholdValue ?? {};

  return db.transaction(async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`rule:${ruleKey}`]);
    if (active) {
      const clash = await tx.query(`
        SELECT id, label FROM decision_rules
        WHERE rule_key = $1
          AND scope_level = $2
          AND COALESCE(scope_ref, '') = COALESCE($3, '')
          AND priority = $4
          AND active = TRUE
          AND ($5::uuid IS NULL OR id <> $5)
        LIMIT 1
      `, [ruleKey, scopeLevel, scopeRef, priority, input.id && UUID_RE.test(input.id) ? input.id : null]);
      if (clash.rows[0]) {
        throw new DomainError(
          'RULE_PRIORITY_CONFLICT',
          409,
          `فيه قاعدة نشطة بنفس التخصيص والأولوية (${clash.rows[0].label})؛ غيّر الأولوية لحسم التعارض.`
        );
      }
    }
    if (input.id && UUID_RE.test(input.id)) {
      const updated = await tx.query(`
        UPDATE decision_rules
        SET rule_key=$2, scope_level=$3, scope_ref=$4, specificity=$5, priority=$6, label=$7,
            threshold_value=$8::jsonb, active=$9, updated_by=$10, version=version+1, updated_at=NOW()
        WHERE id=$1
        RETURNING id, rule_key, scope_level, scope_ref, specificity, priority, label, threshold_value, active, version, created_at, updated_at
      `, [input.id, ruleKey, scopeLevel, scopeRef, specificity, priority, label, JSON.stringify(thresholdValue), active, principal.userId]);
      if (!updated.rows[0]) throw new DomainError('RULE_NOT_FOUND', 404, 'القاعدة غير موجودة.');
      return projectRule(updated.rows[0]);
    }
    const id = randomUUID();
    const inserted = await tx.query(`
      INSERT INTO decision_rules (id, rule_key, scope_level, scope_ref, specificity, priority, label, threshold_value, active, version, created_by, updated_by, created_at, updated_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,1,$10,$10,NOW(),NOW())
      RETURNING id, rule_key, scope_level, scope_ref, specificity, priority, label, threshold_value, active, version, created_at, updated_at
    `, [id, ruleKey, scopeLevel, scopeRef, specificity, priority, label, JSON.stringify(thresholdValue), active, principal.userId]);
    return projectRule(inserted.rows[0]);
  });
}

async function readSafeSource(label, fn) {
  const checkedAt = new Date().toISOString();
  try {
    const data = await fn();
    return { status: 'ok', data, checkedAt, error: null };
  } catch (error) {
    return { status: 'unavailable', data: null, checkedAt, error: error?.message || `تعذر قراءة ${label}` };
  }
}

export async function getCommandCenterSummary(db, principal, { deviceScope } = {}) {
  assertAdmin(principal);
  await ensureCommandCenterSchema(db);
  const canFinance = hasPerm(principal, 'finance.manage') || hasPerm(principal, 'users.manage');
  const canApprovals = hasPerm(principal, 'approvals.manage');
  const canConflicts = hasPerm(principal, 'conflicts.manage');
  const canMaintenance = hasPerm(principal, 'maintenance.manage') || hasPerm(principal, 'directory.manage');
  const scope = normalizeDeviceScope(deviceScope, principal);

  const [financeSrc, workshopSrc, maintenanceSrc, decisionsSrc, layoutsSrc] = await Promise.all([
    canFinance ? readSafeSource('المالية', async () => {
      const fin = await db.query(`
        WITH latest_snap AS (
          SELECT DISTINCT ON (iv.invoice_id) iv.invoice_id, iv.snapshot
          FROM invoice_versions iv
          ORDER BY iv.invoice_id, iv.version DESC
        ),
        active_inv AS (
          SELECT i.id, i.total_piasters, i.subtotal_piasters, i.discount_piasters, i.tax_piasters, i.status, i.due_date,
                 NULLIF(COALESCE(ls.snapshot->'linkage'->>'workOrderId', ls.snapshot->>'workOrderId'), '') AS work_order_id,
                 (SELECT MAX(d.delivered_at) FROM deliveries d
                  WHERE d.workshop_order_id = NULLIF(COALESCE(ls.snapshot->'linkage'->>'workOrderId', ls.snapshot->>'workOrderId'), '')::uuid) AS delivered_at,
                 COALESCE((
                   SELECT SUM(pa.amount_piasters)::bigint
                   FROM payment_allocations pa
                   JOIN payments p ON p.id = pa.payment_id AND p.status = 'posted'
                   WHERE pa.invoice_id = i.id
                 ), 0)::bigint AS paid_piasters
          FROM invoices i
          LEFT JOIN latest_snap ls ON ls.invoice_id = i.id
          WHERE i.deleted_at IS NULL AND i.status NOT IN ('cancelled', 'reversed')
        )
        SELECT
          (SELECT COUNT(*)::int FROM active_inv) AS invoice_count,
          (SELECT COALESCE(SUM(total_piasters), 0)::bigint FROM active_inv) AS invoice_total_piasters,
          (SELECT COALESCE(SUM(paid_piasters), 0)::bigint FROM active_inv) AS invoice_paid_piasters,
          (SELECT COALESCE(SUM(GREATEST(0, subtotal_piasters - discount_piasters)), 0)::bigint FROM active_inv WHERE work_order_id IS NOT NULL) AS workshop_net_billed_sales_piasters,
          (SELECT COALESCE(SUM(tax_piasters), 0)::bigint FROM active_inv) AS tax_excluded_piasters,
          (SELECT COALESCE(SUM(GREATEST(0, total_piasters - paid_piasters)), 0)::bigint FROM active_inv) AS receivables_piasters,
          (SELECT COUNT(*)::int FROM active_inv WHERE total_piasters > paid_piasters AND (
            (delivered_at IS NOT NULL AND (delivered_at AT TIME ZONE 'Africa/Cairo')::date <= (NOW() AT TIME ZONE 'Africa/Cairo')::date - 7)
            OR (work_order_id IS NULL AND delivered_at IS NULL AND due_date < (NOW() AT TIME ZONE 'Africa/Cairo')::date)
          )) AS overdue_count,
          (SELECT COALESCE(SUM(GREATEST(0, total_piasters - paid_piasters)), 0)::bigint FROM active_inv WHERE total_piasters > paid_piasters AND (
            (delivered_at IS NOT NULL AND (delivered_at AT TIME ZONE 'Africa/Cairo')::date <= (NOW() AT TIME ZONE 'Africa/Cairo')::date - 7)
            OR (work_order_id IS NULL AND delivered_at IS NULL AND due_date < (NOW() AT TIME ZONE 'Africa/Cairo')::date)
          )) AS overdue_piasters,
          (SELECT COUNT(*)::int FROM invoices WHERE deleted_at IS NULL AND status IN ('cancelled', 'reversed')) AS cancelled_count,
          (SELECT COALESCE(SUM(amount_piasters), 0)::bigint FROM treasury_entries WHERE status = 'posted' AND direction = 'in') AS treasury_in_piasters,
          (SELECT COALESCE(SUM(amount_piasters), 0)::bigint FROM treasury_entries WHERE status = 'posted' AND direction = 'out') AS treasury_out_piasters
      `);
      const r = fin.rows[0] ?? {};
      const tIn = Number(r.treasury_in_piasters ?? 0);
      const tOut = Number(r.treasury_out_piasters ?? 0);
      return {
        invoiceCount: Number(r.invoice_count ?? 0),
        invoiceTotalPiasters: Number(r.invoice_total_piasters ?? 0),
        invoicePaidPiasters: Number(r.invoice_paid_piasters ?? 0),
        workshopNetBilledSalesPiasters: Number(r.workshop_net_billed_sales_piasters ?? 0),
        taxExcludedPiasters: Number(r.tax_excluded_piasters ?? 0),
        collectionsPiasters: Number(r.invoice_paid_piasters ?? 0),
        receivablesPiasters: Number(r.receivables_piasters ?? 0),
        overdueCount: Number(r.overdue_count ?? 0),
        overduePiasters: Number(r.overdue_piasters ?? 0),
        cancelledCount: Number(r.cancelled_count ?? 0),
        treasuryInPiasters: tIn,
        treasuryOutPiasters: tOut,
        treasuryNetPiasters: tIn - tOut
      };
    }) : Promise.resolve({ status: 'forbidden', data: null, checkedAt: new Date().toISOString(), error: null }),

    readSafeSource('الورشة', async () => {
      const wk = await db.query(`
        SELECT
          COUNT(*) FILTER (WHERE status = 'queued')::int AS queued,
          COUNT(*) FILTER (WHERE status = 'in_progress')::int AS in_progress,
          COUNT(*) FILTER (WHERE status = 'ready')::int AS ready,
          COUNT(*) FILTER (WHERE status = 'delivered')::int AS delivered,
          COUNT(*) FILTER (WHERE status = 'quality_review')::int AS quality_review
        FROM workshop_orders
      `);
      const r = wk.rows[0] ?? {};
      return {
        queued: Number(r.queued ?? 0),
        inProgress: Number(r.in_progress ?? 0),
        ready: Number(r.ready ?? 0),
        delivered: Number(r.delivered ?? 0),
        qualityReview: Number(r.quality_review ?? 0)
      };
    }),

    canMaintenance ? readSafeSource('الصيانة', async () => {
      const m = await db.query(`
        SELECT
          (SELECT COUNT(*)::int FROM clients WHERE deleted_at IS NULL) AS clients,
          (SELECT COUNT(*)::int FROM areas WHERE deleted_at IS NULL) AS areas,
          (SELECT COUNT(*)::int FROM machines WHERE deleted_at IS NULL) AS machines,
          (SELECT COUNT(*)::int FROM maintenance_cycles WHERE status IN ('open', 'in_progress')) AS active_cycles,
          (SELECT COUNT(*)::int FROM maintenance_cards WHERE deleted_at IS NULL AND status IN ('pending', 'assigned', 'in_progress')) AS open_cards,
          (SELECT COUNT(*)::int FROM visits WHERE outcome = 'completed') AS completed_visits,
          (SELECT COUNT(DISTINCT rep_employee_id)::int FROM visits WHERE started_at >= (NOW() AT TIME ZONE 'Africa/Cairo')::date) AS active_reps_today
      `);
      const r = m.rows[0] ?? {};
      return {
        clients: Number(r.clients ?? 0),
        areas: Number(r.areas ?? 0),
        machines: Number(r.machines ?? 0),
        activeCycles: Number(r.active_cycles ?? 0),
        openCards: Number(r.open_cards ?? 0),
        completedVisits: Number(r.completed_visits ?? 0),
        activeRepsToday: Number(r.active_reps_today ?? 0)
      };
    }) : Promise.resolve({ status: 'forbidden', data: null, checkedAt: new Date().toISOString(), error: null }),

    readSafeSource('القرارات', async () => {
      const items = [];
      let pendingApprovals = 0;
      let pendingConflicts = 0;
      if (canApprovals) {
        const appr = await db.query(`
          SELECT a.id, a.operation_id, a.required_permission, a.expected_version,
                 o.entity_type, o.entity_id, o.payload, o.occurred_at, u.login AS actor_login
          FROM approval_requests a
          JOIN sync_operations o ON o.operation_id = a.operation_id
          JOIN users u ON u.id = o.actor_id
          WHERE a.state = 'pending'
          ORDER BY o.occurred_at ASC
          LIMIT 20
        `);
        const totalAppr = await db.query(`SELECT COUNT(*)::int AS count FROM approval_requests WHERE state = 'pending'`);
        pendingApprovals = Number(totalAppr.rows[0]?.count ?? 0);
        for (const row of appr.rows) {
          const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
          const data = payload.data && typeof payload.data === 'object' ? payload.data : {};
          items.push({
            id: row.id,
            kind: 'approval',
            severity: 'warning',
            source: 'طلبات الاعتماد',
            title: `اعتماد عملية ${payload.command || row.entity_type}`,
            reason: data.reason || 'طلب يحتاج اعتماد المالك',
            limit: row.required_permission,
            value: `الإصدار المتوقع ${row.expected_version ?? '—'}`,
            impact: `بواسطة ${row.actor_login || 'مستخدم'} على ${row.entity_type}`,
            occurredAt: row.occurred_at,
            targetSection: 'admin',
            targetTab: 'approvals'
          });
        }
      }
      if (canConflicts) {
        const conf = await db.query(`
          SELECT c.id, c.current_version, c.current_value, c.proposed_value,
                 o.entity_type, o.entity_id, o.payload, o.occurred_at, u.login AS actor_login
          FROM conflicts c
          JOIN sync_operations o ON o.operation_id = c.operation_id
          JOIN users u ON u.id = o.actor_id
          WHERE c.state = 'pending'
          ORDER BY o.occurred_at ASC
          LIMIT 20
        `);
        const totalConf = await db.query(`SELECT COUNT(*)::int AS count FROM conflicts WHERE state = 'pending'`);
        pendingConflicts = Number(totalConf.rows[0]?.count ?? 0);
        for (const row of conf.rows) {
          const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
          items.push({
            id: row.id,
            kind: 'conflict',
            severity: 'critical',
            source: 'تعارضات المزامنة',
            title: `تعارض إصدار ${payload.command || row.entity_type}`,
            reason: 'تم تعديل السجل من أكثر من مصدر في نفس الوقت',
            limit: `الإصدار الحالي ${row.current_version}`,
            value: row.proposed_value ? JSON.stringify(row.proposed_value).slice(0, 80) : '—',
            impact: `بواسطة ${row.actor_login || 'مستخدم'} · يتطلب حسم يدوي`,
            occurredAt: row.occurred_at,
            targetSection: 'admin',
            targetTab: 'conflicts'
          });
        }
      }
      return {
        pendingApprovals,
        pendingConflicts,
        totalPending: pendingApprovals + pendingConflicts,
        items
      };
    }),

    listDashboardLayouts(db, principal, { deviceScope: scope })
  ]);

  const attention = [...(decisionsSrc.data?.items ?? [])];
  if (financeSrc.status === 'ok' && financeSrc.data.overdueCount > 0) {
    attention.push({
      id: 'overdue-invoices',
      kind: 'metric_alert',
      severity: 'warning',
      source: 'المبيعات والفواتير',
      title: `${financeSrc.data.overdueCount} فاتورة متأخرة السداد`,
      reason: 'تجاوزت تاريخ الاستحقاق مع وجود رصيد متبقٍ',
      limit: 'تاريخ الاستحقاق < اليوم',
      value: financeSrc.data.overduePiasters,
      valueType: 'money',
      impact: 'تؤثر على السيولة والتحصيل',
      occurredAt: financeSrc.checkedAt,
      targetSection: 'invoices',
      targetFilter: 'issued'
    });
  }
  if (workshopSrc.status === 'ok' && workshopSrc.data.qualityReview > 0) {
    attention.push({
      id: 'quality-review-orders',
      kind: 'metric_alert',
      severity: 'info',
      source: 'الورشة',
      title: `${workshopSrc.data.qualityReview} أمر ينتظر مراجعة الجودة`,
      reason: 'أوامر تشغيل جاهزة للفحص واعتماد الجودة قبل التسليم',
      limit: 'أوامر بمراجعة الجودة > 0',
      value: workshopSrc.data.qualityReview,
      valueType: 'count',
      impact: 'تحتاج اعتماد مسؤول الورشة قبل التسليم',
      occurredAt: workshopSrc.checkedAt,
      targetSection: 'workshop',
      targetFilter: 'quality_review'
    });
  }

  return Object.freeze({
    generatedAt: new Date().toISOString(),
    deviceScope: scope,
    sources: {
      finance: financeSrc,
      workshop: workshopSrc,
      maintenance: maintenanceSrc,
      decisions: decisionsSrc
    },
    attention,
    decisionBadgeCount: decisionsSrc.data?.totalPending ?? 0,
    layouts: layoutsSrc.layouts,
    defaultLayout: layoutsSrc.defaults
  });
}
