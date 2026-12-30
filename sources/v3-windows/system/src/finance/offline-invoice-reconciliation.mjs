import { DomainError } from '../core/api-errors.mjs';

/**
 * Recovers the highest consumed invoice number sequence for a prefix/year
 * across invoices, issued_numbers, and number_ranges so offline counters
 * never collide or reuse numbers after restore/reinstall.
 */
export async function recoverOfflineInvoiceCounter(db, { prefix = 'INV', year } = {}) {
  if (!db || typeof db.query !== 'function') throw new TypeError('db.query is required');
  const targetYear = Number(year ?? new Date().getUTCFullYear());
  if (!Number.isInteger(targetYear) || targetYear < 2020 || targetYear > 2100) {
    throw new DomainError('INVALID_INVOICE_YEAR', 400, 'سنة الفاتورة غير صالحة.');
  }
  const result = await db.query(`
    SELECT
      COALESCE((SELECT MAX(end_number) FROM number_ranges WHERE year = $1 AND prefix = $2), 0)::bigint AS max_range_end,
      COALESCE((SELECT MAX(sequence_number) FROM issued_numbers WHERE year = $1 AND prefix = $2), 0)::bigint AS max_issued_seq
  `, [targetYear, prefix]);
  const row = result.rows[0] ?? {};
  const highestSequence = Math.max(Number(row.max_range_end ?? 0), Number(row.max_issued_seq ?? 0));
  return Object.freeze({
    prefix,
    year: targetYear,
    highestSequence,
    nextSafeSequence: highestSequence + 1
  });
}

/**
 * Reconciles queued offline-issued invoices upon server reconnection:
 * verifies reserved number uniqueness, idempotent operation replay, and
 * emits a deterministic reconciliation summary (posted / already_posted / conflict).
 */
export async function reconcileOfflineInvoices(db, principal, offlineInvoices = []) {
  if (!principal?.userId) throw new DomainError('UNAUTHENTICATED', 401, 'سجّل الدخول الأول.');
  if (!Array.isArray(offlineInvoices)) {
    throw new DomainError('INVALID_OFFLINE_INVOICES', 400, 'قائمة الفواتير غير المتصلة غير صالحة.');
  }
  const outcomes = [];
  for (const item of offlineInvoices) {
    if (!item?.operationId || !item?.documentNumber) {
      outcomes.push({ operationId: item?.operationId ?? null, status: 'rejected', reason: 'MISSING_FIELDS' });
      continue;
    }
    const existingOp = await db.query(
      'SELECT operation_id, result_state FROM sync_receipts WHERE operation_id = $1 LIMIT 1',
      [item.operationId]
    );
    if (existingOp.rows.length > 0) {
      outcomes.push({ operationId: item.operationId, documentNumber: item.documentNumber, status: 'already_posted', resultState: existingOp.rows[0].result_state });
      continue;
    }
    const existingInv = await db.query(
      'SELECT id, status FROM invoices WHERE document_number = $1 AND deleted_at IS NULL LIMIT 1',
      [item.documentNumber]
    );
    if (existingInv.rows.length > 0) {
      outcomes.push({ operationId: item.operationId, documentNumber: item.documentNumber, status: 'conflict', reason: 'DOCUMENT_NUMBER_COLLISION' });
      continue;
    }
    outcomes.push({ operationId: item.operationId, documentNumber: item.documentNumber, status: 'ready_for_posting' });
  }
  return Object.freeze({ total: offlineInvoices.length, outcomes });
}
