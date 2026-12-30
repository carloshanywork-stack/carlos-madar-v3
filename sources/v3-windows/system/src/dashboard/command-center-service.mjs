import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DomainError } from '../core/api-errors.mjs';
import { cairoBusinessMonth, computeWorkshopTargetKpi } from './workshop-target-kpi.mjs';
import { computeDeliveryDebtAging } from '../finance/sales-invoice-service.mjs';
import { evaluateDeliveryDeadlineAlert } from '../core/v54-policy-enforcement.mjs';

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
    return { status: 'unavailable', data: null, checkedAt, error: `تعذر قراءة ${label}` };
  }
}

export async function getCommandCenterSummary(db, principal, { deviceScope, month = null, debtAlertThresholds = null } = {}) {
  assertAdmin(principal);
  await ensureCommandCenterSchema(db);
  const canFinance = hasPerm(principal, 'finance.manage') || hasPerm(principal, 'users.manage');
  const canApprovals = hasPerm(principal, 'approvals.manage');
  const canConflicts = hasPerm(principal, 'conflicts.manage');
  const canMaintenance = hasPerm(principal, 'maintenance.manage') || hasPerm(principal, 'directory.manage');
  const scope = normalizeDeviceScope(deviceScope, principal);

  const [financeSrc, workshopSrc, maintenanceSrc, decisionsSrc, layoutsSrc] = await Promise.all([
    canFinance ? readSafeSource('المالية', async () => {
      const todayRes = await db.query("SELECT (NOW() AT TIME ZONE 'Africa/Cairo')::date::text AS today");
      const todayDate = todayRes.rows[0]?.today || new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
      }).format(new Date());
      const selectedMonth = month && /^\d{4}-(0[1-9]|1[0-2])$/.test(String(month))
        ? String(month)
        : cairoBusinessMonth(todayDate);

      // D018: Read configurable debt aging thresholds from decision_rules if present, else explicit param, else [7,14,30]
      let thresholds = Array.isArray(debtAlertThresholds) && debtAlertThresholds.length > 0
        ? debtAlertThresholds.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0).sort((a, b) => a - b)
        : null;
      if (!thresholds || thresholds.length === 0) {
        const ruleRes = await db.query(
          `SELECT threshold_value
           FROM decision_rules
           WHERE rule_key = 'debt_aging_days' AND active = TRUE
           ORDER BY specificity DESC, priority DESC, updated_at DESC
           LIMIT 1`
        );
        const rawVal = ruleRes.rows[0]?.threshold_value;
        const rawDays = Array.isArray(rawVal) ? rawVal : rawVal?.days;
        thresholds = Array.isArray(rawDays) && rawDays.length > 0
          ? rawDays.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0).sort((a, b) => a - b)
          : [7, 14, 30];
      }

      const invRowsRes = await db.query(`
        WITH latest_snap AS (
          SELECT DISTINCT ON (iv.invoice_id) iv.invoice_id, iv.snapshot
          FROM invoice_versions iv
          ORDER BY iv.invoice_id, iv.version DESC
        )
        SELECT i.id, i.status, i.total_piasters::text AS total_piasters,
               i.subtotal_piasters::text AS subtotal_piasters,
               i.discount_piasters::text AS discount_piasters,
               i.tax_piasters::text AS tax_piasters,
               i.due_date::text AS due_date,
               COALESCE(i.issued_at, i.created_at)::text AS issued_at,
               ls.snapshot,
               NULLIF(COALESCE(ls.snapshot->'linkage'->>'workOrderId', ls.snapshot->>'workOrderId'), '') AS work_order_id,
               (SELECT MAX(d.delivered_at) FROM deliveries d
                WHERE d.workshop_order_id = CASE
                  WHEN NULLIF(COALESCE(ls.snapshot->'linkage'->>'workOrderId', ls.snapshot->>'workOrderId'), '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  THEN NULLIF(COALESCE(ls.snapshot->'linkage'->>'workOrderId', ls.snapshot->>'workOrderId'), '')::uuid
                  ELSE NULL
                END) AS delivered_at,
               COALESCE((
                 SELECT SUM(pa.amount_piasters)::bigint
                 FROM effective_payment_allocations pa
                 JOIN payments p ON p.id = pa.payment_id AND p.status = 'posted'
                 WHERE pa.invoice_id = i.id
               ), 0)::text AS paid_piasters
        FROM invoices i
        LEFT JOIN latest_snap ls ON ls.invoice_id = i.id
        WHERE i.deleted_at IS NULL
      `);

      let invoiceCount = 0;
      let invoiceTotal = 0n;
      let invoicePaid = 0n;
      let receivables = 0n;
      let cancelledCount = 0;
      let overdueCount = 0;
      let overduePiasters = 0n;
      const kpiDocuments = [];
      const deliveredWorkshopForAging = [];

      for (const row of invRowsRes.rows) {
        const total = BigInt(row.total_piasters ?? '0');
        const paid = BigInt(row.paid_piasters ?? '0');
        const subtotal = BigInt(row.subtotal_piasters ?? '0');
        const discount = BigInt(row.discount_piasters ?? '0');
        const tax = BigInt(row.tax_piasters ?? '0');
        const shipping = BigInt(row.snapshot?.shippingCollectedPiasters ?? row.snapshot?.shippingPiasters ?? '0');
        const netProducts = subtotal - discount - shipping > 0n ? subtotal - discount - shipping : 0n;
        const isWorkshop = Boolean(row.work_order_id);

        if (row.status === 'cancelled' || row.status === 'reversed') {
          cancelledCount += 1;
          if (isWorkshop) {
            // Keep the original issue and its reversal in their respective business months.
            const original = {
              activity: 'workshop', kind: 'invoice', issuedAt: row.issued_at,
              netProductsPiasters: netProducts.toString(), shippingPiasters: shipping.toString(), taxPiasters: tax.toString()
            };
            kpiDocuments.push(original);
            kpiDocuments.push({
              activity: 'workshop',
              kind: 'cancellation_adjustment',
              issuedAt: row.snapshot?.cancellation?.cancellationDate ?? row.issued_at,
              netProductsPiasters: netProducts.toString(),
              shippingPiasters: shipping.toString(),
              taxPiasters: tax.toString()
            });
          }
          continue;
        }

        invoiceCount += 1;
        invoiceTotal += total;
        invoicePaid += paid;
        const remaining = total > paid ? total - paid : 0n;
        receivables += remaining;

        kpiDocuments.push({
          activity: isWorkshop ? 'workshop' : 'direct',
          kind: 'invoice',
          issuedAt: row.issued_at,
          netProductsPiasters: netProducts.toString(),
          shippingPiasters: shipping.toString(),
          taxPiasters: tax.toString()
        });

        if (remaining > 0n) {
          if (row.delivered_at) {
            deliveredWorkshopForAging.push({
              id: row.id,
              remainingPiasters: remaining.toString(),
              deliveredDate: new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
              }).format(new Date(row.delivered_at))
            });
          } else if (!isWorkshop && row.due_date && row.due_date < todayDate) {
            overdueCount += 1;
            overduePiasters += remaining;
          }
        }
      }

      // D018: Use shared computeDeliveryDebtAging with configurable thresholds (NO hardcoded 7 days!)
      const agingResults = computeDeliveryDebtAging(deliveredWorkshopForAging, { todayDate, thresholds });
      for (const a of agingResults) {
        if (a.overdue) {
          overdueCount += 1;
          overduePiasters += BigInt(a.remainingPiasters);
        }
      }

      // D052: Consume shared computeWorkshopTargetKpi with selected Cairo business month!
      const workshopTargetKpi = computeWorkshopTargetKpi({
        documents: kpiDocuments,
        collectionsPiasters: invoicePaid.toString(),
        month: selectedMonth
      });

      const treasuryRes = await db.query(`
        SELECT
          COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_piasters ELSE 0 END), 0)::text AS t_in,
          COALESCE(SUM(CASE WHEN direction = 'out' THEN amount_piasters ELSE 0 END), 0)::text AS t_out
        FROM treasury_entries WHERE status = 'posted'
      `);
      const tIn = Number(treasuryRes.rows[0]?.t_in ?? 0);
      const tOut = Number(treasuryRes.rows[0]?.t_out ?? 0);

      return {
        selectedMonth,
        debtAlertThresholds: thresholds,
        invoiceCount,
        invoiceTotalPiasters: Number(invoiceTotal),
        invoicePaidPiasters: Number(invoicePaid),
        workshopNetBilledSalesPiasters: Number(workshopTargetKpi.netWorkshopSalesPiasters),
        taxExcludedPiasters: Number(workshopTargetKpi.taxExcludedPiasters),
        collectionsPiasters: Number(invoicePaid),
        workshopTargetKpi,
        receivablesPiasters: Number(receivables),
        overdueCount,
        overduePiasters: Number(overduePiasters),
        cancelledCount,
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
      const todayRes = await db.query("SELECT (NOW() AT TIME ZONE 'Africa/Cairo')::date::text AS today");
      const todayDate = todayRes.rows[0]?.today || new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
      }).format(new Date());
      // D016: pre-delivery reminder lead time is configurable through decision_rules (default 1 day).
      let leadDays = 1;
      try {
        const leadRes = await db.query(`
          SELECT threshold_value FROM decision_rules
          WHERE rule_key = 'delivery_alert_lead_days' AND active = TRUE
          ORDER BY specificity DESC, priority DESC, updated_at DESC
          LIMIT 1
        `);
        const raw = leadRes.rows[0]?.threshold_value;
        const candidate = Array.isArray(raw) ? raw[0] : (raw && typeof raw === 'object' ? (raw.days ?? raw.leadDays) : raw);
        const parsedDays = Number(candidate);
        if (Number.isSafeInteger(parsedDays) && parsedDays > 0) leadDays = parsedDays;
      } catch {
        leadDays = 1;
      }
      const activeRes = await db.query(`
        SELECT id, display_number, status, delivery_deadline::text AS delivery_deadline, is_urgent, on_hold
        FROM workshop_orders
        WHERE status IN ('approved', 'queued', 'in_progress', 'quality_review', 'ready')
      `);
      const lateOrders = [];
      const dueSoonOrders = [];
      let urgentOrders = 0;
      let onHoldOrders = 0;
      for (const row of activeRes.rows) {
        if (row.is_urgent === true) urgentOrders += 1;
        if (row.on_hold === true) onHoldOrders += 1;
        const evaluation = evaluateDeliveryDeadlineAlert({
          deliveryDeadline: row.delivery_deadline,
          todayDate,
          status: row.status,
          leadDays
        });
        const summary = {
          id: row.id,
          displayNumber: row.display_number,
          status: row.status,
          deliveryDeadline: row.delivery_deadline ?? null,
          isUrgent: row.is_urgent === true,
          onHold: row.on_hold === true,
          daysRemaining: evaluation.daysRemaining
        };
        if (evaluation.alert === 'overdue') {
          lateOrders.push({ ...summary, daysOverdue: Math.abs(evaluation.daysRemaining) });
        } else if (evaluation.alert === 'due_soon') {
          dueSoonOrders.push(summary);
        }
      }
      return {
        queued: Number(r.queued ?? 0),
        inProgress: Number(r.in_progress ?? 0),
        ready: Number(r.ready ?? 0),
        delivered: Number(r.delivered ?? 0),
        qualityReview: Number(r.quality_review ?? 0),
        deliveryToday: todayDate,
        deliveryAlertLeadDays: leadDays,
        lateOrders,
        dueSoonOrders,
        urgentOrders,
        onHoldOrders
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
          (SELECT COUNT(*)::int FROM maintenance_cards mc
            JOIN maintenance_orders mo ON mo.id=mc.order_id AND mo.deleted_at IS NULL
            JOIN maintenance_cycles cy ON cy.id=mo.cycle_id AND cy.status IN ('open','in_progress')
            WHERE mc.deleted_at IS NULL AND mc.status<>'cancelled') AS execution_total,
          (SELECT COUNT(*)::int FROM maintenance_cards mc
            JOIN maintenance_orders mo ON mo.id=mc.order_id AND mo.deleted_at IS NULL
            JOIN maintenance_cycles cy ON cy.id=mo.cycle_id AND cy.status IN ('open','in_progress')
            WHERE mc.deleted_at IS NULL AND mc.status='completed') AS execution_completed,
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
        executionTotal: Number(r.execution_total ?? 0),
        executionCompleted: Number(r.execution_completed ?? 0),
        executionPercent: r.execution_total ? Math.round(1000 * Number(r.execution_completed) / Number(r.execution_total)) / 10 : 0,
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
    const thresholdText = Array.isArray(financeSrc.data.debtAlertThresholds) && financeSrc.data.debtAlertThresholds.length
      ? `${financeSrc.data.debtAlertThresholds.join(' / ')} يوم من التسليم المؤكد`
      : 'عتبات أعمار الديون المفعّلة';
    attention.push({
      id: 'overdue-invoices',
      kind: 'metric_alert',
      severity: 'warning',
      source: 'المبيعات والفواتير',
      title: `${financeSrc.data.overdueCount} فاتورة متأخرة السداد`,
      reason: 'تجاوزت عتبة التحصيل المعتمدة بعد تأكيد التسليم',
      limit: thresholdText,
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
  if (workshopSrc.status === 'ok' && (workshopSrc.data.lateOrders?.length ?? 0) > 0) {
    const late = workshopSrc.data.lateOrders;
    const mostOverdue = late.reduce((max, order) => Math.max(max, Number(order.daysOverdue ?? 0)), 0);
    attention.push({
      id: 'late-workshop-orders',
      kind: 'metric_alert',
      severity: 'critical',
      source: 'الورشة',
      title: `${late.length} أمر ورشة متأخر عن موعد التسليم`,
      reason: 'أوامر تجاوزت موعد التسليم المعتمد ولم تُسلّم بعد',
      limit: `أقصى تأخير ${mostOverdue} يوم`,
      value: late.length,
      valueType: 'count',
      impact: 'تظهر متأخرة حتى التسليم أو اعتماد موعد جديد من المالك',
      occurredAt: workshopSrc.checkedAt,
      targetSection: 'workshop',
      targetFilter: 'late'
    });
  }
  if (workshopSrc.status === 'ok' && (workshopSrc.data.dueSoonOrders?.length ?? 0) > 0) {
    const dueSoon = workshopSrc.data.dueSoonOrders;
    attention.push({
      id: 'due-soon-workshop-orders',
      kind: 'metric_alert',
      severity: 'warning',
      source: 'الورشة',
      title: `${dueSoon.length} أمر ورشة موعده قريب`,
      reason: `تذكير قبل التسليم بـ ${workshopSrc.data.deliveryAlertLeadDays} يوم`,
      limit: `تنبيه قابل للتعديل عبر قاعدة delivery_alert_lead_days`,
      value: dueSoon.length,
      valueType: 'count',
      impact: 'أوامر تحتاج جدولة تسليم قريبة',
      occurredAt: workshopSrc.checkedAt,
      targetSection: 'workshop',
      targetFilter: 'due_soon'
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
    decisionBadgeCount: decisionsSrc.status === 'ok' ? decisionsSrc.data?.totalPending ?? null : null,
    layouts: layoutsSrc.layouts,
    defaultLayout: layoutsSrc.defaults
  });
}
