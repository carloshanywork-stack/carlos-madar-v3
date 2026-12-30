import { DomainError } from '../core/api-errors.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requireAdmin(principal, message = 'هذه البيانات متاحة للإدارة فقط.') {
  if (!principal || principal.role !== 'admin' || !UUID_RE.test(principal.userId ?? '')) {
    throw new DomainError('FORBIDDEN', 403, message);
  }
}

export async function listRepCustodyBalances(db, principal) {
  requireAdmin(principal, 'عرض أرصدة عهد المندوبين متاح للإدارة فقط.');
  const res = await db.query(`
    SELECT ca.id, ca.employee_id, e.employee_code, e.full_name AS employee_name,
           ca.kind, ca.status, ca.opened_at,
           COALESCE(SUM(CASE WHEN cm.direction = 'in' THEN COALESCE(cm.amount_piasters, 0) ELSE -COALESCE(cm.amount_piasters, 0) END), 0)::bigint::text AS cash_balance_piasters,
           COALESCE(SUM(CASE WHEN cm.direction = 'in' THEN COALESCE(cm.quantity, 0) ELSE -COALESCE(cm.quantity, 0) END), 0)::float AS material_balance_qty,
           COUNT(cm.id)::int AS movement_count
    FROM custody_accounts ca
    JOIN employees e ON e.id = ca.employee_id
    LEFT JOIN custody_movements cm ON cm.custody_account_id = ca.id
    GROUP BY ca.id, ca.employee_id, e.employee_code, e.full_name, ca.kind, ca.status, ca.opened_at
    ORDER BY ca.status ASC, e.full_name ASC
    LIMIT 120
  `);
  return Object.freeze({
    accounts: res.rows.map((r) => ({
      id: r.id,
      employeeId: r.employee_id,
      employeeCode: r.employee_code,
      employeeName: r.employee_name,
      kind: r.kind,
      status: r.status,
      openedAt: new Date(r.opened_at).toISOString(),
      cashBalancePiasters: r.cash_balance_piasters,
      materialBalanceQty: Number(r.material_balance_qty ?? 0),
      movementCount: Number(r.movement_count ?? 0)
    }))
  });
}

export async function listSupportIncidentReports(db, principal, { status = 'all', severity = 'all', limit = 60 } = {}) {
  requireAdmin(principal, 'بلاغات الدعم متاحة للإدارة فقط.');
  const safeStatus = ['new', 'reviewing', 'resolved', 'archived', 'all'].includes(status) ? status : 'all';
  const safeSeverity = ['low', 'medium', 'high', 'critical', 'all'].includes(severity) ? severity : 'all';
  const bounded = Math.max(1, Math.min(200, Number(limit) || 60));

  const res = await db.query(`
    SELECT ir.id, ir.report_uuid, ir.category, ir.severity, ir.description,
           ir.screen_name, ir.app_version, ir.status, ir.created_at, ir.updated_at,
           u.login AS reporter_login
    FROM incident_reports ir
    LEFT JOIN users u ON u.id = ir.reporter_user_id
    WHERE ($1 = 'all' OR ir.status = $1)
      AND ($2 = 'all' OR ir.severity = $2)
    ORDER BY ir.created_at DESC
    LIMIT $3
  `, [safeStatus, safeSeverity, bounded]);

  return Object.freeze({
    reports: res.rows.map((r) => ({
      id: r.id,
      reportUuid: r.report_uuid,
      reporterLogin: r.reporter_login,
      category: r.category,
      severity: r.severity,
      description: r.description,
      screenName: r.screen_name,
      appVersion: r.app_version,
      status: r.status,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString()
    }))
  });
}
