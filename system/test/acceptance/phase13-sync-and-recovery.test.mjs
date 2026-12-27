import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import { ensureOpenAccountingPeriod } from '../../src/finance/open-period.mjs';
import {
  buildPaidSalaryAdjustment,
  evaluateAttendanceDay,
  reconcileAttendanceImport
} from '../../src/payroll/attendance-service.mjs';

test('D007 continuous open accounting periods auto-open missing and reopen closed months with audit', async () => {
  const { pg, adapter, meta } = await createSyntheticDemoDatabase();
  try {
    // 1. Missing future/past month opens cleanly
    const openId = await adapter.transaction((tx) => ensureOpenAccountingPeriod(tx, '2025-03-15', meta.adminUserId));
    assert.ok(openId);
    const created = await pg.query("SELECT month, status FROM accounting_periods WHERE id=$1", [openId]);
    assert.deepEqual(created.rows[0], { month: '2025-03', status: 'open' });

    // 2. Closed month auto-reopens with explicit audit trail under D007
    await pg.query("UPDATE accounting_periods SET status='closed', closed_at=NOW(), closed_by=$2 WHERE id=$1", [openId, meta.adminUserId]);
    const reopenedId = await adapter.transaction((tx) => ensureOpenAccountingPeriod(tx, '2025-03-20', meta.adminUserId));
    assert.equal(reopenedId, openId);
    const statusAfter = await pg.query("SELECT status FROM accounting_periods WHERE id=$1", [openId]);
    assert.equal(statusAfter.rows[0].status, 'open');
    const audit = await pg.query("SELECT action FROM audit_log WHERE entity_id=$1 AND action='accounting_period.auto_reopened_d007'", [openId]);
    assert.equal(audit.rows.length, 1);
  } finally {
    await adapter.end();
  }
});

test('V5 attendance import deduplication, conflict preservation, day evaluation & D006 salary adjustment', () => {
  const reconciled = reconcileAttendanceImport(
    [{ employeeId: 'e1', workDate: '2026-12-01', checkIn: '09:05', checkOut: '17:00' }],
    [
      { employeeId: 'e1', workDate: '2026-12-01', checkIn: '09:05', checkOut: '17:00' }, // exact dup
      { employeeId: 'e1', workDate: '2026-12-01', checkIn: '09:30', checkOut: '17:00' }, // dup in file
      { employeeId: 'e1', workDate: '2026-12-02', checkIn: '09:26', checkOut: '17:30' }  // new
    ]
  );
  assert.equal(reconciled.duplicatesSkipped.length, 2);
  assert.equal(reconciled.toInsert.length, 1);

  const conflicted = reconcileAttendanceImport(
    [{ employeeId: 'e1', workDate: '2026-12-01', checkIn: '09:05', checkOut: '17:00' }],
    [{ employeeId: 'e1', workDate: '2026-12-01', checkIn: '09:40', checkOut: '17:00' }]
  );
  assert.equal(conflicted.conflicts.length, 1);
  assert.equal(conflicted.conflicts[0].existing.checkIn, '09:05');
  assert.equal(conflicted.conflicts[0].status, 'pending_review_keep_existing');

  // Missing checkout -> needs_review with ZERO auto deduction (D036)
  const incomplete = evaluateAttendanceDay({ monthlySalaryPiasters: 900_000, checkIn: '09:00', checkOut: null });
  assert.equal(incomplete.status, 'needs_review');
  assert.equal(incomplete.proposedAbsenceDeductionPiasters, 0);
  assert.equal(incomplete.proposedLateDeductionPiasters, 0);

  // Late 26 min, grace 10 min, 8h shift -> 16 min = 10.00 EGP + 30 min overtime review
  const late = evaluateAttendanceDay({ monthlySalaryPiasters: 900_000, graceMinutes: 10, checkIn: '09:26', checkOut: '17:30' });
  assert.equal(late.chargeableLateMinutes, 16);
  assert.equal(late.proposedLateDeductionPiasters, 1_000);
  assert.equal(late.proposedOvertimeMinutes, 30);

  // Official holiday & paid leave -> 0 absence
  assert.equal(evaluateAttendanceDay({ monthlySalaryPiasters: 900_000, isOfficialHoliday: true }).proposedAbsenceDeductionPiasters, 0);
  assert.equal(evaluateAttendanceDay({ monthlySalaryPiasters: 900_000, approvedLeaveType: 'paid' }).proposedAbsenceDeductionPiasters, 0);

  // D006 paid salary adjustment
  const adj = buildPaidSalaryAdjustment({
    originalPayrollRunId: 'run-1', employeeId: 'e1', overpaidPiasters: 30_000,
    settlementMethod: 'cash_return_to_treasury', reason: 'صرف يوم غياب بالخطأ'
  });
  assert.equal(adj.preservesOriginalPayroll, true);
  assert.equal(adj.treasuryDirection, 'in');
  assert.throws(() => buildPaidSalaryAdjustment({
    originalPayrollRunId: 'run-1', employeeId: 'e1', overpaidPiasters: 30_000,
    settlementMethod: 'future_salary_deduction', reason: ''
  }), (e) => e.code === 'PAYROLL_ADJUSTMENT_REASON_REQUIRED');
});

test('Phase 13 isolated snapshot export/restore parity across two disposable PGlite stores', async () => {
  const src = await createSyntheticDemoDatabase();
  let dst;
  try {
    const opId = randomUUID();
    const replayInsert = `INSERT INTO treasury_entries (id, direction, kind, amount_piasters, source_type, source_id, operation_id, occurred_at, posted_by, status)
       VALUES ($1,'in','receipt',5000,'synthetic_replay',$2,$3,NOW(),$4,'posted')`;
    await src.pg.query(replayInsert, [randomUUID(), randomUUID(), opId, src.meta.adminUserId]);
    const snapshot = await src.pg.dumpDataDir('none');
    assert.ok(snapshot.size > 0);
    dst = new PGlite({ loadDataDir: snapshot });
    const tables = ['clients', 'machines', 'invoices', 'invoice_versions', 'payments', 'payment_allocations',
      'treasury_entries', 'workshop_orders', 'journal_entries', 'journal_lines', 'materials'];
    const srcDigest = createHash('sha256');
    const dstDigest = createHash('sha256');
    for (const table of tables) {
      const rowsSql = `SELECT to_jsonb(t)::text AS row FROM ${table} t ORDER BY to_jsonb(t)::text`;
      const a = (await src.pg.query(rowsSql)).rows;
      const b = (await dst.query(rowsSql)).rows;
      assert.deepEqual(b, a, `Restored rows differ for ${table}`);
      srcDigest.update(`${table}:${JSON.stringify(a)};`);
      dstDigest.update(`${table}:${JSON.stringify(b)};`);
    }
    const sumTreasury = async (db) => (await db.query(
      "SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS bal FROM treasury_entries WHERE status='posted'"
    )).rows[0].bal;
    assert.equal(await sumTreasury(src.pg), await sumTreasury(dst));
    assert.equal(srcDigest.digest('hex'), dstDigest.digest('hex'));

    // Idempotent replay & optimistic concurrency guard check (D119/D120)
    await assert.rejects(dst.query(replayInsert, [randomUUID(), randomUUID(), opId, src.meta.adminUserId]),
      (err) => err.code === '23505'); // UNIQUE operation_id survives restoration
    await dst.query(replayInsert, [randomUUID(), randomUUID(), randomUUID(), src.meta.adminUserId]);
    assert.notEqual(await sumTreasury(src.pg), await sumTreasury(dst), 'Restored store is independent');
  } finally {
    await src.adapter.end();
    if (dst) await dst.close();
  }
});
