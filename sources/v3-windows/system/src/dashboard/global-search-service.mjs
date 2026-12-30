import { DomainError } from '../core/api-errors.mjs';

/**
 * D123 / SCENARIO G: Permission-aware global search.
 * Strictly hides financial, pricing, invoice, treasury, and payroll entities from non-admin roles.
 */
export async function executeGlobalSearch(db, principal, rawQuery, { limit = 15 } = {}) {
  if (!principal?.userId || !principal?.role) {
    throw new DomainError('UNAUTHENTICATED', 401, 'سجّل الدخول الأول.');
  }
  const q = String(rawQuery ?? '').trim();
  if (q.length < 1) return Object.freeze({ query: '', results: Object.freeze([]) });
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 15));
  const pattern = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
  const results = [];

  if (principal.role === 'admin' || principal.role === 'operations') {
    const orders = await db.query(
      `SELECT id, display_number, status FROM workshop_orders WHERE display_number ILIKE $1 ESCAPE '\\' ORDER BY approved_at DESC LIMIT $2`,
      [pattern, safeLimit]
    );
    for (const r of orders.rows) {
      results.push(Object.freeze({ entityType: 'workshop_order', id: r.id, label: r.display_number, status: r.status }));
    }
  }

  if (principal.role === 'admin') {
    const clients = await db.query(
      `SELECT id, client_code, name FROM clients WHERE deleted_at IS NULL AND (name ILIKE $1 ESCAPE '\\' OR client_code ILIKE $1 ESCAPE '\\' OR COALESCE(phone,'') ILIKE $1 ESCAPE '\\') LIMIT $2`,
      [pattern, safeLimit]
    );
    for (const r of clients.rows) {
      results.push(Object.freeze({ entityType: 'client', id: r.id, label: `${r.client_code} — ${r.name}` }));
    }
    const invoices = await db.query(
      `SELECT id, document_number, status, total_piasters::text AS total_piasters FROM invoices WHERE deleted_at IS NULL AND document_number ILIKE $1 ESCAPE '\\' LIMIT $2`,
      [pattern, safeLimit]
    );
    for (const r of invoices.rows) {
      results.push(Object.freeze({ entityType: 'invoice', id: r.id, label: r.document_number, status: r.status, totalPiasters: r.total_piasters }));
    }
    const quotes = await db.query(
      `SELECT id, display_number, status FROM quotations WHERE display_number ILIKE $1 ESCAPE '\\' LIMIT $2`,
      [pattern, safeLimit]
    );
    for (const r of quotes.rows) {
      results.push(Object.freeze({ entityType: 'quotation', id: r.id, label: r.display_number, status: r.status }));
    }
  }

  if (principal.role === 'admin') {
    const machines = await db.query(
      `SELECT id, code, name_ar FROM machines WHERE deleted_at IS NULL AND (code ILIKE $1 ESCAPE '\\' OR COALESCE(name_ar,'') ILIKE $1 ESCAPE '\\') LIMIT $2`,
      [pattern, safeLimit]
    );
    for (const r of machines.rows) {
      results.push(Object.freeze({ entityType: 'machine', id: r.id, label: `${r.code} ${r.name_ar ?? ''}`.trim() }));
    }
  } else if (principal.role === 'rep' && principal.employeeId) {
    // D123 / SCENARIO G: Representatives ONLY see machines actively assigned to them.
    const machines = await db.query(
      `SELECT DISTINCT m.id, m.code, m.name_ar
       FROM machines m
       JOIN maintenance_cards mc ON mc.machine_id = m.id AND mc.deleted_at IS NULL
       JOIN order_assignments oa ON oa.order_id = mc.order_id
         AND oa.employee_id = $1
         AND oa.unassigned_at IS NULL
         AND oa.status IN ('assigned', 'accepted')
       WHERE m.deleted_at IS NULL
         AND (m.code ILIKE $2 ESCAPE '\\' OR COALESCE(m.name_ar,'') ILIKE $2 ESCAPE '\\')
       LIMIT $3`,
      [principal.employeeId, pattern, safeLimit]
    );
    for (const r of machines.rows) {
      results.push(Object.freeze({ entityType: 'machine', id: r.id, label: `${r.code} ${r.name_ar ?? ''}`.trim() }));
    }
  }

  return Object.freeze({ query: q, results: Object.freeze(results.slice(0, safeLimit)) });
}
