import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MONTH_RE = /^[0-9]{4}-(0[1-9]|1[0-2])$/;

function cairoMonthNow() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  return `${y}-${m}`;
}

function requireFinanceAdmin(principal) {
  if (!principal || principal.role !== 'admin' || !UUID_RE.test(principal.userId ?? '')
      || !Array.isArray(principal.permissionCodes) || !(principal.permissionCodes.includes('finance.manage') || principal.permissionCodes.includes('users.manage'))) {
    throw new DomainError('BUSINESS_TARGET_FORBIDDEN', 403, 'إدارة الأهداف الشهرية متاحة للإدارة المالية فقط.');
  }
}

function invalid(message, field) {
  throw new DomainError('BUSINESS_TARGET_INVALID', 400, message, field ? { fieldNames: [field] } : undefined);
}

function parseNonNegativeBigInt(value, field) {
  let n;
  try {
    n = BigInt(value ?? 0);
  } catch {
    invalid('القيمة يجب أن تكون عدداً صحيحاً غير سالب (بالقرش).', field);
  }
  if (n < 0n) invalid('القيمة يجب أن تكون غير سالبة.', field);
  return n;
}

export async function listBusinessTargets(db, principal, { limit = 24 } = {}) {
  requireFinanceAdmin(principal);
  const bounded = Math.max(1, Math.min(60, Number(limit) || 24));
  const res = await db.query(`
    SELECT id, effective_month, sales_target_piasters::text AS sales_target_piasters,
           fixed_expense_budget_piasters::text AS fixed_expense_budget_piasters,
           notes, created_at, version
    FROM business_targets
    ORDER BY effective_month DESC
    LIMIT $1
  `, [bounded]);

  return Object.freeze({
    targets: res.rows.map((r) => ({
      id: r.id,
      effectiveMonth: r.effective_month,
      salesTargetPiasters: r.sales_target_piasters,
      fixedExpenseBudgetPiasters: r.fixed_expense_budget_piasters,
      notes: r.notes,
      version: Number(r.version),
      createdAt: new Date(r.created_at).toISOString()
    }))
  });
}

export async function upsertBusinessTarget(db, principal, input) {
  requireFinanceAdmin(principal);
  const effectiveMonth = typeof input?.effectiveMonth === 'string' ? input.effectiveMonth.trim() : '';
  if (!MONTH_RE.test(effectiveMonth)) invalid('صيغة الشهر يجب أن تكون YYYY-MM.', 'effectiveMonth');
  const salesTarget = parseNonNegativeBigInt(input?.salesTargetPiasters, 'salesTargetPiasters');
  const fixedBudget = parseNonNegativeBigInt(input?.fixedExpenseBudgetPiasters, 'fixedExpenseBudgetPiasters');
  const notes = typeof input?.notes === 'string' ? input.notes.trim().slice(0, 400) : null;

  const res = await db.query(`
    INSERT INTO business_targets (id, effective_month, sales_target_piasters, fixed_expense_budget_piasters, notes, created_by, created_at, version)
    VALUES ($1, $2, $3, $4, $5, $6, NOW(), 1)
    ON CONFLICT (effective_month) DO UPDATE SET
      sales_target_piasters = EXCLUDED.sales_target_piasters,
      fixed_expense_budget_piasters = EXCLUDED.fixed_expense_budget_piasters,
      notes = EXCLUDED.notes,
      version = business_targets.version + 1
    RETURNING id, effective_month, sales_target_piasters::text AS sales_target_piasters,
              fixed_expense_budget_piasters::text AS fixed_expense_budget_piasters, notes, version, created_at
  `, [randomUUID(), effectiveMonth, salesTarget.toString(), fixedBudget.toString(), notes, principal.userId]);
  const r = res.rows[0];

  await db.query(`
    INSERT INTO audit_log (id, actor_id, device_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
    VALUES ($1, $2, $3, $4, 'finance.business_target.upserted', 'business_target', $5, NOW(), $6::jsonb)
  `, [
    randomUUID(), principal.userId, principal.deviceId ?? null, randomUUID(), r.id,
    JSON.stringify({ effectiveMonth, salesTargetPiasters: salesTarget.toString(), fixedExpenseBudgetPiasters: fixedBudget.toString(), version: Number(r.version) })
  ]);

  return Object.freeze({
    id: r.id,
    effectiveMonth: r.effective_month,
    salesTargetPiasters: r.sales_target_piasters,
    fixedExpenseBudgetPiasters: r.fixed_expense_budget_piasters,
    notes: r.notes,
    version: Number(r.version),
    createdAt: new Date(r.created_at).toISOString()
  });
}

export async function getMonthlyTargetAchievement(db, principal, { month } = {}) {
  requireFinanceAdmin(principal);
  const targetMonth = MONTH_RE.test(month ?? '') ? month : cairoMonthNow();
  const [yearStr, monStr] = targetMonth.split('-');
  const nextYear = Number(monStr) === 12 ? Number(yearStr) + 1 : Number(yearStr);
  const nextMon = Number(monStr) === 12 ? '01' : String(Number(monStr) + 1).padStart(2, '0');
  const startIso = `${targetMonth}-01`;
  const endIso = `${nextYear}-${nextMon}-01`;

  const targetRes = await db.query(`
    SELECT id, effective_month, sales_target_piasters::text AS sales_target_piasters,
           fixed_expense_budget_piasters::text AS fixed_expense_budget_piasters, notes, version
    FROM business_targets
    WHERE effective_month = $1
  `, [targetMonth]);
  const target = targetRes.rows[0] ?? null;

  const salesRes = await db.query(`
    SELECT COALESCE(SUM(total_piasters), 0)::bigint::text AS billed_piasters
    FROM invoices
    WHERE kind = 'sales'
      AND status IN ('issued', 'partially_paid', 'paid')
      AND COALESCE(issued_at, created_at) >= ($1::date::timestamp AT TIME ZONE 'Africa/Cairo')
      AND COALESCE(issued_at, created_at) < ($2::date::timestamp AT TIME ZONE 'Africa/Cairo')
  `, [startIso, endIso]);

  const cashRes = await db.query(`
    SELECT COALESCE(SUM(amount_piasters), 0)::bigint::text AS collected_piasters
    FROM payments
    WHERE status = 'posted'
      AND received_at >= ($1::date::timestamp AT TIME ZONE 'Africa/Cairo')
      AND received_at < ($2::date::timestamp AT TIME ZONE 'Africa/Cairo')
  `, [startIso, endIso]);

  const expRes = await db.query(`
    SELECT COALESCE(SUM(amount_piasters), 0)::bigint::text AS spent_piasters
    FROM expenses
    WHERE spent_at >= ($1::date::timestamp AT TIME ZONE 'Africa/Cairo')
      AND spent_at < ($2::date::timestamp AT TIME ZONE 'Africa/Cairo')
  `, [startIso, endIso]);

  const salesTarget = BigInt(target?.sales_target_piasters ?? 0);
  const fixedBudget = BigInt(target?.fixed_expense_budget_piasters ?? 0);
  const billed = BigInt(salesRes.rows[0]?.billed_piasters ?? 0);
  const collected = BigInt(cashRes.rows[0]?.collected_piasters ?? 0);
  const expenses = BigInt(expRes.rows[0]?.spent_piasters ?? 0);

  const pct = (actual, goal) => (goal > 0n ? Number(((Number(actual) / Number(goal)) * 100).toFixed(1)) : 0);

  return Object.freeze({
    month: targetMonth,
    configured: Boolean(target),
    salesTargetPiasters: salesTarget.toString(),
    billedSalesPiasters: billed.toString(),
    collectedCashPiasters: collected.toString(),
    salesAchievementPercent: pct(billed, salesTarget),
    collectionAchievementPercent: pct(collected, salesTarget),
    fixedExpenseBudgetPiasters: fixedBudget.toString(),
    actualExpensesPiasters: expenses.toString(),
    expenseUsagePercent: pct(expenses, fixedBudget),
    notes: target?.notes ?? null
  });
}
