import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * D007: Financial months remain continuously open for auditable edits/postings.
 * - If the month row exists and is open, returns its id.
 * - If the month row was previously closed, reopens it under D007 and logs an audit entry.
 * - If the month row does not exist yet, creates it in 'open' status with D007 policy note.
 */
export async function ensureOpenAccountingPeriod(tx, monthOrDate, actorId = null) {
  const month = String(monthOrDate ?? '').slice(0, 7);
  if (!MONTH_RE.test(month)) {
    throw new DomainError('ACCOUNTING_PERIOD_INVALID', 400, 'تنسيق الشهر المحاسبي غير صالح (YYYY-MM).');
  }
  const existing = await tx.query('SELECT id, status FROM accounting_periods WHERE month=$1 FOR UPDATE', [month]);
  if (existing.rows[0]) {
    if (existing.rows[0].status === 'open') return existing.rows[0].id;
    await tx.query(
      "UPDATE accounting_periods SET status='open', closed_at=NULL, closed_by=NULL, notes=COALESCE(notes,'') || ' [reopened under D007]' WHERE id=$1",
      [existing.rows[0].id]
    );
    if (actorId) {
      await tx.query(
        `INSERT INTO audit_log (id, actor_id, action, entity_type, entity_id, occurred_at, before_data, after_data)
         VALUES ($1, $2, 'accounting_period.auto_reopened_d007', 'accounting_period', $3, NOW(), $4::jsonb, $5::jsonb)`,
        [randomUUID(), actorId, existing.rows[0].id, JSON.stringify({ month, status: 'closed' }), JSON.stringify({ month, status: 'open', policy: 'D007' })]
      );
    }
    return existing.rows[0].id;
  }
  const id = randomUUID();
  await tx.query(
    `INSERT INTO accounting_periods (id, month, status, closed_at, closed_by, notes, created_at)
     VALUES ($1, $2, 'open', NULL, NULL, 'Auto-opened under D007', NOW())`,
    [id, month]
  );
  return id;
}
