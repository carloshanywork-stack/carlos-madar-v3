import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertNoDuplicatePayrollPayout,
  assertQuotationClientBeforePresent,
  buildAdvanceRecoverySchedule,
  convertCompatibleUnits,
  evaluateOrderProfitLifecycle,
  quarantineDefectiveMaterial,
  reassignExpenseBetweenOrders,
  recordHourlyPermission,
  rejectQuotationKeepingHistory,
  updateRecurringExpenseFutureOnly
} from '../../src/core/v54-policy-enforcement.mjs';

const systemRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

test('V5.4 D010/D026/D054 profit lifecycle, D038/D111 advance schedule, D112/D115/D116 payroll controls', () => {
  const prov = evaluateOrderProfitLifecycle({ estimatedProfitPiasters: 300000, actualRevenuePiasters: 1000000, actualCostPiasters: 750000, costFinalized: false });
  assert.equal(prov.profitState, 'provisional');
  assert.equal(prov.variancePiasters, '-50000');

  assert.throws(() => evaluateOrderProfitLifecycle({ estimatedProfitPiasters: 300000, actualRevenuePiasters: 1000000, actualCostPiasters: 750000, costFinalized: true, reopenReason: '' }), (e) => e.code === 'COST_REOPEN_REASON_REQUIRED');
  const reopened = evaluateOrderProfitLifecycle({ estimatedProfitPiasters: 300000, actualRevenuePiasters: 1000000, actualCostPiasters: 750000, costFinalized: true, reopenReason: 'فاتورة نقل متأخرة' });
  assert.equal(reopened.reopened, true);
  assert.equal(reopened.profitState, 'provisional');

  const sched = buildAdvanceRecoverySchedule({ amountPiasters: 100000, months: 3, existingUnpaidPiasters: 50000 });
  assert.deepEqual(sched.installments, ['33334', '33333', '33333']); // exact sum = 100,000!
  assert.equal(sched.hasOverlappingAdvance, true);
  assert.equal(sched.totalObligationsPiasters, '150000');

  assert.equal(recordHourlyPermission({ minutes: 60, paid: false, approvedBy: 'adm' }).deductsPay, true);
  assert.equal(recordHourlyPermission({ minutes: 60, paid: true, approvedBy: 'adm' }).deductsPay, false);
  assert.throws(() => assertNoDuplicatePayrollPayout(new Set(['r1:e1']), { payrollRunId: 'r1', employeeId: 'e1' }), (e) => e.code === 'PAYROLL_DUPLICATE_PAYMENT');
});

test('V5.4 D047/D078/D083 material quarantine & unit conversion, D068/D069 quote lifecycle, D103/D104 expense rules, D060 no auto-messaging', async () => {
  const q = quarantineDefectiveMaterial({ materialId: 'm1', quantity: 2, reason: 'خدش سطحي قبل القص', actor: { role: 'operations' } });
  assert.equal(q.autoChargedToCustomer, false);
  assert.equal(q.state, 'quarantined_pending_review');

  assert.equal(convertCompatibleUnits({ quantity: 2500, fromUnit: 'mm', toUnit: 'm' }).quantity, 2.5);
  assert.throws(() => convertCompatibleUnits({ quantity: 10, fromUnit: 'sheet', toUnit: 'kg' }), (e) => e.code === 'UNIT_CONVERSION_UNDEFINED');

  const rej = rejectQuotationKeepingHistory({ id: 'q1', status: 'presented' }, 'السعر أعلى من الميزانية');
  assert.equal(rej.deleted, false);
  assert.equal(rej.status, 'rejected');
  assert.throws(() => assertQuotationClientBeforePresent({ clientId: null }), (e) => e.code === 'QUOTE_CLIENT_REQUIRED');

  const move = reassignExpenseBetweenOrders({ fromOrderId: 'w1', toOrderId: 'w2', amountPiasters: 5000, reason: 'إدخال خاطئ' });
  assert.equal(move.fromOrderProfitDeltaPiasters, '5000');
  assert.equal(move.toOrderProfitDeltaPiasters, '-5000');

  const rec = updateRecurringExpenseFutureOnly({ amountPiasters: 10000 }, { newAmountPiasters: 12000, effectiveDate: '2027-01-01' });
  assert.equal(rec.historicalInvoicesModified, false);

  // D060: verify NO automatic customer WhatsApp/SMS/email sender exists in server.mjs
  const srv = await readFile(resolve(systemRoot, 'apps/api/server.mjs'), 'utf8');
  assert.equal(/nodemailer|twilio|whatsapp\.send|autoSendCustomer/i.test(srv), false, 'D060 prohibits automatic customer messaging');
});
