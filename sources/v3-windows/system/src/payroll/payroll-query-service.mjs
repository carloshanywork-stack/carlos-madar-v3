import { DomainError } from '../core/api-errors.mjs';

export async function listPayrollOverview(db, principal) {
  if (!principal?.userId) throw new DomainError('UNAUTHENTICATED', 401, 'سجّل الدخول الأول.');
  const perms = new Set(principal.permissionCodes ?? principal.permissions ?? []);
  if (!perms.has('payroll.manage') && !perms.has('users.manage')) {
    throw new DomainError('FORBIDDEN', 403, 'الرواتب والسُلف متاحة للإدارة فقط.');
  }

  const runs = await db.query(`
    SELECT r.id, r.month, r.status, r.prepared_at, r.approved_at, r.settled_without_cash,
           COUNT(l.id)::int AS line_count,
           COALESCE(SUM(l.net_piasters), 0)::bigint AS total_net_piasters,
           COALESCE((SELECT SUM(p.paid_piasters) FROM payroll_payments p JOIN payroll_lines pl ON pl.id = p.payroll_line_id WHERE pl.payroll_run_id = r.id), 0)::bigint AS total_paid_piasters
    FROM payroll_runs r
    LEFT JOIN payroll_lines l ON l.payroll_run_id = r.id
    GROUP BY r.id
    ORDER BY r.month DESC
    LIMIT 24
  `);

  const advances = await db.query(`
    SELECT a.id, a.employee_id, e.full_name AS employee_name, a.issued_piasters AS principal_piasters, COALESCE(a.reason, 'active') AS status, a.issued_at
    FROM advances a
    LEFT JOIN employees e ON e.id = a.employee_id
    ORDER BY a.issued_at DESC
    LIMIT 30
  `);

  const employees = await db.query(`
    SELECT e.id, e.employee_code, e.full_name, e.status, e.start_date::text AS start_date, COALESCE((SELECT SUM(a.issued_piasters-COALESCE((SELECT SUM(v.amount_piasters)
      FROM advance_events v WHERE v.advance_id=a.id AND v.event_type IN ('repaid','payroll_applied')),0))
      FROM advances a WHERE a.employee_id=e.id),0)::text AS advance_balance_piasters
    FROM employees e
    WHERE e.deleted_at IS NULL AND e.status = 'active'
    ORDER BY e.full_name ASC
    LIMIT 100
  `);
  const exits=await db.query(`SELECT x.id,x.employee_id,e.full_name,x.exit_date::text AS exit_date,x.status,x.method,x.reason,
    COALESCE((SELECT SUM(a.issued_piasters-COALESCE((SELECT SUM(v.amount_piasters) FROM advance_events v
      WHERE v.advance_id=a.id AND v.event_type IN ('repaid','payroll_applied')),0)) FROM advances a WHERE a.employee_id=x.employee_id),0)::text AS balance
    FROM employee_exit_settlements x JOIN employees e ON e.id=x.employee_id ORDER BY x.exit_date DESC`);

  return Object.freeze({
    runs: runs.rows.map((r) => ({
      ...r,
      total_net_piasters: Number(r.total_net_piasters ?? 0),
      total_paid_piasters: Number(r.total_paid_piasters ?? 0)
    })),
    advances: advances.rows,
    employees: employees.rows, exits:exits.rows
  });
}
