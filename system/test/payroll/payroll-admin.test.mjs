import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { applyPendingSqlMigrations } from '../../src/db/sql-migrations.mjs';
import { exercisePayrollRecoveryUi } from '../helpers/exercise-payroll-recovery-ui.mjs';
import { seedSystemAuthorization } from '../../src/auth/authorization-seed.mjs';
import { createSession, hashPassword, resolveBearerPrincipal } from '../../src/auth/sessions.mjs';
import { createV3OperationDispatcher } from '../../src/sync/v3-operation-dispatcher.mjs';
import {
  exportPayrollCostCenterExcel,
  exportPayrollPayslipExcel,
  exportPayrollRunExcel,
  getPayrollCostCenterReport,
  getPayrollEmployeeFile,
  getPayrollPayslip,
  getPayrollRunReport,
  renderPayrollCostCenterPdf,
  renderPayrollPayslipPdf,
  renderPayrollRunPdf
} from '../../src/payroll/payroll-admin-service.mjs';

const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql',
  'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql',
  'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];

const ids = {
  deptAdm: '22000000-0000-4000-8000-000000000001',
  deptOps: '22000000-0000-4000-8000-000000000002',
  ccAdm: '22000000-0000-4000-8000-000000000011',
  ccOps: '22000000-0000-4000-8000-000000000012',
  adminEmp: '22000000-0000-4000-8000-000000000021',
  workerEmp: '22000000-0000-4000-8000-000000000022',
  adminUser: '22000000-0000-4000-8000-000000000031',
  adminDevice: '22000000-0000-4000-8000-000000000032',
  period: '22000000-0000-4000-8000-000000000041',
  acctExpense: '22000000-0000-4000-8000-000000000051',
  acctPayable: '22000000-0000-4000-8000-000000000052',
  acctCash: '22000000-0000-4000-8000-000000000053',
  acctAdvances: '22000000-0000-4000-8000-000000000054'
};

function op(command, entityType, entityId, payload, operationId) {
  return {
    command,
    envelope: {
      operationId, entityType, entityId, schemaVersion: 1, baseVersion: null,
      occurredAt: '2026-12-15T10:00:00.000Z'
    },
    payload
  };
}

async function setupPayroll(pg) {
  const pwHash = await hashPassword('PayrollAdmin!12345');
  await pg.query("INSERT INTO departments (id, code, name, created_at, updated_at) VALUES ($1,'ADM','الإدارة',NOW(),NOW()),($2,'OPS','الورشة',NOW(),NOW())", [ids.deptAdm, ids.deptOps]);
  await pg.query("INSERT INTO cost_centers (id, code, name, department_id, active) VALUES ($1,'CC-ADM','الإدارة',$3,TRUE),($2,'CC-OPS','الورشة',$4,TRUE)", [ids.ccAdm, ids.ccOps, ids.deptAdm, ids.deptOps]);
  await pg.query("INSERT INTO employees (id, department_id, employee_code, full_name, start_date, status, created_at, updated_at) VALUES ($1,$2,'ADM-1','مدير الرواتب','2025-01-01','active',NOW(),NOW()),($3,$4,'OPS-1','فني ورشة','2025-01-01','active',NOW(),NOW())", [ids.adminEmp, ids.deptAdm, ids.workerEmp, ids.deptOps]);
  await pg.query("INSERT INTO users (id, employee_id, login, login_key, password_hash, status, created_at, updated_at) VALUES ($1,$2,'payadmin','payadmin',$3,'active',NOW(),NOW())", [ids.adminUser, ids.adminEmp, pwHash]);
  await pg.query("INSERT INTO app_access (user_id, app_code, enabled, changed_at) VALUES ($1,'web',TRUE,NOW())", [ids.adminUser]);
  await pg.query("INSERT INTO user_roles (user_id, role_id, app_code, valid_from) SELECT $1, id, 'web', NOW() - INTERVAL '1 minute' FROM roles WHERE code='admin'", [ids.adminUser]);
  await pg.query("INSERT INTO devices (id, owner_user_id, app_code, platform, installation_id, status, approved_at, created_at) VALUES ($1,$2,'web','web','web-payroll-admin-1','approved',NOW(),NOW())", [ids.adminDevice, ids.adminUser]);
  await pg.query("INSERT INTO accounting_periods (id, month, status, created_at) VALUES ($1,'2026-12','open',NOW())", [ids.period]);
  await pg.query("INSERT INTO accounts (id, code, name, account_type, active, created_at) VALUES ($1,'5100','مصروف الرواتب','expense',TRUE,NOW()),($2,'2300','رواتب مستحقة','liability',TRUE,NOW()),($3,'1000','خزنة التشغيل','asset',TRUE,NOW()),($4,'1200','سلف الموظفين','asset',TRUE,NOW())", [ids.acctExpense, ids.acctPayable, ids.acctCash, ids.acctAdvances]);
  await pg.query("INSERT INTO account_mappings (id, mapping_key, account_id, approved, updated_at) VALUES ($1,'payroll_expense',$5,TRUE,NOW()),($2,'payroll_payable',$6,TRUE,NOW()),($3,'treasury_cash',$7,TRUE,NOW()),($4,'employee_advances',$8,TRUE,NOW())", [
    '22000000-0000-4000-8000-000000000061', '22000000-0000-4000-8000-000000000062',
    '22000000-0000-4000-8000-000000000063', '22000000-0000-4000-8000-000000000064',
    ids.acctExpense, ids.acctPayable, ids.acctCash, ids.acctAdvances
  ]);
  await pg.query(`INSERT INTO treasury_entries (id, direction, kind, amount_piasters, source_type, source_id, operation_id, occurred_at, posted_by, status)
    VALUES ('22000000-0000-4000-8000-000000000071','in','test_opening',5000000,'test','22000000-0000-4000-8000-000000000072','22000000-0000-4000-8000-000000000073',NOW(),$1,'posted')`, [ids.adminUser]);
  const login = await createSession(pg, {
    login: 'payadmin', password: 'PayrollAdmin!12345', appCode: 'web',
    installationId: 'web-payroll-admin-1', platform: 'web'
  });
  const principal = await resolveBearerPrincipal(pg, { headers: { authorization: 'Bearer ' + login.accessToken } });
  return { principal, dispatch: createV3OperationDispatcher(pg) };
}

test('payroll salary history, adjustments, run lifecycle, partial payments, final settlement, and reports', async () => {
  const pg = new PGlite();
  try {
    for (const file of schemaFiles) await pg.exec(await readFile(resolve('db/design', file), 'utf8'));
    await applyPendingSqlMigrations(pg);
    await seedSystemAuthorization(pg);
    const target = await setupPayroll(pg);

    // 1. Salary history approval (idempotent)
    const salary1 = await target.dispatch(target.principal, [op('payroll.salary.approve', 'salary_history', '22000000-0000-4000-8000-000000000101', {
      employeeId: ids.adminEmp, effectiveMonth: '2026-12', basicPiasters: 600000, reason: 'عقد سنوي'
    }, '22000000-0000-4000-8000-000000000111')]);
    assert.equal(salary1.results[0].response?.status, 'applied', JSON.stringify(salary1.results[0]));
    assert.equal(salary1.results[0].response.details.duplicate, false);
    const salary1dup = await target.dispatch(target.principal, [op('payroll.salary.approve', 'salary_history', '22000000-0000-4000-8000-000000000102', {
      employeeId: ids.adminEmp, effectiveMonth: '2026-12', basicPiasters: 600000
    }, '22000000-0000-4000-8000-000000000112')]);
    assert.equal(salary1dup.results[0].response.details.duplicate, true);
    assert.equal(salary1dup.results[0].response.details.salaryHistoryId, '22000000-0000-4000-8000-000000000101');
    const salaryConflict = await target.dispatch(target.principal, [op('payroll.salary.approve', 'salary_history', '22000000-0000-4000-8000-000000000103', {
      employeeId: ids.adminEmp, effectiveMonth: '2026-12', basicPiasters: 700000
    }, '22000000-0000-4000-8000-000000000113')]);
    assert.equal(salaryConflict.results[0].response?.status, 'rejected');
    assert.equal(salaryConflict.results[0].response?.errorCode, 'SALARY_HISTORY_EXISTS');

    const salary2 = await target.dispatch(target.principal, [op('payroll.salary.approve', 'salary_history', '22000000-0000-4000-8000-000000000104', {
      employeeId: ids.workerEmp, effectiveMonth: '2026-12', basicPiasters: 500000
    }, '22000000-0000-4000-8000-000000000114')]);
    assert.equal(salary2.results[0].response?.status, 'applied');

    // 2. Adjustments: bonus, overtime, absence; correction rejected for manual review
    const bonus = await target.dispatch(target.principal, [op('payroll.adjustment.record', 'payroll_adjustment', '22000000-0000-4000-8000-000000000121', {
      employeeId: ids.workerEmp, adjustmentDate: '2026-12-10', kind: 'bonus', amountPiasters: 30000, reason: 'مكافأة أداء'
    }, '22000000-0000-4000-8000-000000000131')]);
    assert.equal(bonus.results[0].response?.status, 'applied', JSON.stringify(bonus.results[0]));
    const overtime = await target.dispatch(target.principal, [op('payroll.adjustment.record', 'payroll_adjustment', '22000000-0000-4000-8000-000000000122', {
      employeeId: ids.workerEmp, adjustmentDate: '2026-12-11', kind: 'overtime', hours: 9, reason: 'ساعات إضافية معتمدة'
    }, '22000000-0000-4000-8000-000000000132')]);
    assert.equal(overtime.results[0].response?.status, 'applied', JSON.stringify(overtime.results[0]));
    const absence = await target.dispatch(target.principal, [op('payroll.adjustment.record', 'payroll_adjustment', '22000000-0000-4000-8000-000000000123', {
      employeeId: ids.workerEmp, adjustmentDate: '2026-12-12', kind: 'absence', days: 1.5, reason: 'غياب بإذن'
    }, '22000000-0000-4000-8000-000000000133')]);
    assert.equal(absence.results[0].response?.status, 'applied', JSON.stringify(absence.results[0]));
    const correction = await target.dispatch(target.principal, [op('payroll.adjustment.record', 'payroll_adjustment', '22000000-0000-4000-8000-000000000124', {
      employeeId: ids.workerEmp, adjustmentDate: '2026-12-13', kind: 'correction', amountPiasters: 1000, reason: 'تصحيح'
    }, '22000000-0000-4000-8000-000000000134')]);
    assert.equal(correction.results[0].response?.status, 'rejected');
    assert.equal(correction.results[0].response?.errorCode, 'PAYROLL_CORRECTION_MANUAL_REVIEW');

    // 3. Prepare run
    const runId = '22000000-0000-4000-8000-000000000141';
    const prepare = await target.dispatch(target.principal, [op('payroll.run.prepare', 'payroll_run', runId, { month: '2026-12' }, '22000000-0000-4000-8000-000000000151')]);
    assert.equal(prepare.results[0].response?.status, 'applied', JSON.stringify(prepare.results[0]));
    const linesRes = await pg.query("SELECT l.id, l.employee_id, l.basic_piasters, l.additions_piasters, l.deductions_piasters, l.net_piasters FROM payroll_lines l JOIN payroll_runs r ON r.id=l.payroll_run_id WHERE r.month='2026-12' ORDER BY l.basic_piasters DESC");
    assert.equal(linesRes.rows.length, 2);
    const adminLine = linesRes.rows.find((row) => row.employee_id === ids.adminEmp);
    const workerLine = linesRes.rows.find((row) => row.employee_id === ids.workerEmp);
    assert.equal(Number(adminLine.net_piasters), 600000);
    assert.equal(Number(workerLine.basic_piasters), 500000);
    // 500000 base - 25000 absence (3 half-days) + 16667 overtime (9h) + 30000 bonus = 521667
    assert.equal(Number(workerLine.additions_piasters), 46667);
    assert.equal(Number(workerLine.deductions_piasters), 25000);
    assert.equal(Number(workerLine.net_piasters), 521667);

    // 4. Run report before approval
    const preparedReport = await getPayrollRunReport(pg, target.principal, runId);
    assert.equal(preparedReport.run.status, 'prepared');
    assert.equal(preparedReport.run.totalNetPiasters, 1121667);
    assert.equal(preparedReport.lines.length, 2);
    const reportPdf = await renderPayrollRunPdf(pg, target.principal, runId);
    assert.equal(reportPdf.bytes.subarray(0, 5).toString('ascii'), '%PDF-');
    const reportXlsx = await exportPayrollRunExcel(pg, target.principal, runId);
    assert.equal(reportXlsx.bytes[0], 0x50);
    assert.equal(reportXlsx.bytes[1], 0x4b);

    // 5. Approve run
    const approve = await target.dispatch(target.principal, [op('payroll.run.approve', 'payroll_run', runId, { payrollRunId: runId }, '22000000-0000-4000-8000-000000000161')]);
    assert.equal(approve.results[0].response?.status, 'applied', JSON.stringify(approve.results[0]));

    // 6. Partial payments are rejected, then the full worker salary is paid.
    const partial = await target.dispatch(target.principal, [op('payroll.payment.create', 'payroll_payment', '22000000-0000-4000-8000-000000000171', {
      payrollLineId: workerLine.id, amountPiasters: 200000
    }, '22000000-0000-4000-8000-000000000181')]);
    assert.equal(partial.results[0].response?.status, 'rejected');
    assert.equal(partial.results[0].response?.errorCode, 'PAYROLL_PARTIAL_PAYMENT_FORBIDDEN');
    async function treasuryBalance() {
      return (await pg.query("SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS balance FROM treasury_entries WHERE status='posted'")).rows[0].balance;
    }
    async function syntheticTreasury(direction, amount) {
      await pg.query(`INSERT INTO treasury_entries (id,direction,kind,amount_piasters,source_type,source_id,operation_id,occurred_at,posted_by,status)
        VALUES ($1,$2,'synthetic_test',$3,'test',$4,$5,NOW(),$6,'posted')`, [randomUUID(), direction, amount, randomUUID(), randomUUID(), ids.adminUser]);
    }
    await syntheticTreasury('out', 5000000);
    const blocked = await target.dispatch(target.principal, [op('payroll.payment.create', 'payroll_payment', randomUUID(), {
      payrollLineId: workerLine.id, amountPiasters: 521667
    }, randomUUID())]);
    assert.equal(blocked.results[0].response?.errorCode, 'TREASURY_INSUFFICIENT');
    assert.equal(await treasuryBalance(), '0');
    assert.equal((await pg.query('SELECT COUNT(*)::int AS n FROM payroll_payments')).rows[0].n, 0);
    await syntheticTreasury('in', 5000000);
    const workerPayment = op('payroll.payment.create', 'payroll_payment', '22000000-0000-4000-8000-000000000175', {
      payrollLineId: workerLine.id, amountPiasters: 521667
    }, '22000000-0000-4000-8000-000000000176');
    const fullWorker = await target.dispatch(target.principal, [workerPayment]);
    assert.equal(fullWorker.results[0].response?.status, 'applied', JSON.stringify(fullWorker.results[0]));
    assert.equal(await treasuryBalance(), '4478333');
    const replay = await target.dispatch(target.principal, [workerPayment]);
    assert.equal(replay.results[0].response?.status, 'applied');
    assert.equal(await treasuryBalance(), '4478333');
    assert.equal((await pg.query('SELECT COUNT(*)::int AS n FROM payroll_payments')).rows[0].n, 1);
    const secondPayment = await target.dispatch(target.principal, [op('payroll.payment.create', 'payroll_payment', randomUUID(), {
      payrollLineId: workerLine.id, amountPiasters: 521667
    }, randomUUID())]);
    assert.equal(secondPayment.results[0].response?.status, 'rejected');
    assert.equal(await treasuryBalance(), '4478333');
    assert.equal((await pg.query('SELECT COUNT(*)::int AS n FROM payroll_payments')).rows[0].n, 1);

    const settlementId = '22000000-0000-4000-8000-000000000191';
    const settle = await target.dispatch(target.principal, [op('payroll.line.settle', 'payroll_settlement', settlementId, {
      payrollLineId: workerLine.id, amountPiasters: 321667, notes: 'تسوية نهائية بعد تصفية السلف'
    }, '22000000-0000-4000-8000-000000000192')]);
    assert.equal(settle.results[0].response?.status, 'rejected');
    assert.equal(settle.results[0].response?.errorCode, 'PAYROLL_LINE_ALREADY_PAID');

    const settleAgain = await target.dispatch(target.principal, [op('payroll.line.settle', 'payroll_settlement', '22000000-0000-4000-8000-000000000193', {
      payrollLineId: workerLine.id, amountPiasters: 1
    }, '22000000-0000-4000-8000-000000000194')]);
    assert.equal(settleAgain.results[0].response?.status, 'rejected');
    assert.equal(settleAgain.results[0].response?.errorCode, 'PAYROLL_LINE_ALREADY_PAID');

    const payAdmin = await target.dispatch(target.principal, [op('payroll.payment.create', 'payroll_payment', '22000000-0000-4000-8000-000000000172', {
      payrollLineId: adminLine.id, amountPiasters: 600000
    }, '22000000-0000-4000-8000-000000000182')]);
    assert.equal(payAdmin.results[0].response?.status, 'applied', JSON.stringify(payAdmin.results[0]));
    const paidReport = await getPayrollRunReport(pg, target.principal, runId);
    assert.equal(paidReport.run.status, 'paid');
    assert.ok(paidReport.lines.every((line) => line.remainingPiasters === 0));

    // 7. Payslip + employee file + cost center report + exports
    const payslip = await getPayrollPayslip(pg, target.principal, ids.workerEmp, '2026-12');
    assert.equal(payslip.netPiasters, 521667);
    assert.equal(payslip.paidPiasters, 521667);
    assert.equal(payslip.settledPiasters, 0);
    assert.equal(payslip.remainingPiasters, 0);
    assert.equal(payslip.breakdown.bonusPiasters, 30000);
    assert.equal(payslip.breakdown.overtimePiasters, 16667);
    assert.equal(payslip.breakdown.absenceDeductionPiasters, 25000);
    const payslipPdf = await renderPayrollPayslipPdf(pg, target.principal, ids.workerEmp, '2026-12');
    assert.equal(payslipPdf.bytes.subarray(0, 5).toString('ascii'), '%PDF-');
    const payslipXlsx = await exportPayrollPayslipExcel(pg, target.principal, ids.workerEmp, '2026-12');
    assert.equal(payslipXlsx.bytes[0], 0x50);

    const employeeFile = await getPayrollEmployeeFile(pg, target.principal, ids.workerEmp);
    assert.equal(employeeFile.employee.fullName, 'فني ورشة');
    assert.equal(employeeFile.salaryHistory.length, 1);
    assert.equal(employeeFile.salaryHistory[0].basicPiasters, 500000);
    assert.equal(employeeFile.adjustments.length, 3);
    assert.equal(employeeFile.payrollLines.length, 1);
    assert.equal(employeeFile.settlements.length, 0);

    const costCenters = await getPayrollCostCenterReport(pg, target.principal, { month: '2026-12' });
    assert.equal(costCenters.costCenters.length, 2);
    assert.equal(costCenters.totals.netPiasters, 1121667);
    assert.equal(costCenters.totals.employeeCount, 2);
    const ccPdf = await renderPayrollCostCenterPdf(pg, target.principal, { month: '2026-12' });
    assert.equal(ccPdf.bytes.subarray(0, 5).toString('ascii'), '%PDF-');
    const ccXlsx = await exportPayrollCostCenterExcel(pg, target.principal, { month: '2026-12' });
    assert.equal(ccXlsx.bytes[1], 0x4b);

    // 8. Balanced journals + audit trail
    const journal = await pg.query('SELECT SUM(debit_piasters)::bigint AS d, SUM(credit_piasters)::bigint AS c FROM journal_lines');
    assert.equal(journal.rows[0].d, journal.rows[0].c);
    const audit = await pg.query("SELECT action, COUNT(*)::int AS c FROM audit_log GROUP BY action ORDER BY action");
    const actions = Object.fromEntries(audit.rows.map((row) => [row.action, row.c]));
    assert.equal(actions['payroll.salary.approved'], 2);
    assert.equal(actions['payroll.adjustment.recorded'], 3);
    assert.equal(actions['payroll.run.prepared'], 1);
    assert.equal(actions['payroll.run.approved'], 1);
    assert.equal(actions['payroll.line.settled'] ?? 0, 0);
    assert.equal(actions['payroll.payment'], 2);

    const receivable=randomUUID(), offset=randomUUID();
    await pg.query(`INSERT INTO accounts (id,code,name,account_type,active,created_at) VALUES
      ($1,'TEST-REC','Synthetic recovery','asset',TRUE,NOW()),($2,'TEST-OFF','Synthetic correction','expense',TRUE,NOW())`,[receivable,offset]);
    await pg.query(`INSERT INTO account_mappings (id,mapping_key,account_id,approved,updated_at) VALUES
      ($1,'payroll_overpayment_receivable',$2,TRUE,NOW()),($3,'payroll_correction_offset',$4,TRUE,NOW())`,[randomUUID(),receivable,randomUUID(),offset]);
    const original=async ()=>(await pg.query('SELECT id,net_piasters::text AS net,snapshot FROM payroll_lines WHERE payroll_run_id=$1 ORDER BY id',[runId])).rows;
    const frozen=await original(), before=BigInt(await treasuryBalance());
    const recovery=(line,amount,method)=>op('payroll.overpayment.create','payroll_overpayment',randomUUID(),{
      payrollLineId:line,amountPiasters:amount,method,effectiveMonth:'2027-01',correctionDate:'2027-01-15',reason:'Synthetic confirmed overpayment'
    },randomUUID());
    const captured=[];
    const uiRequest=async (path,options)=>{
      assert.equal(path,'/api/v3/sync/push');
      const operations=JSON.parse(options.body).operations; captured.push(operations[0]);
      return target.dispatch(target.principal,operations);
    };
    const formValues={amount:'100',method:'future_salary_deduction',month:'2027-01',date:'2027-01-15',reason:'Synthetic confirmed overpayment'};
    await exercisePayrollRecoveryUi(uiRequest,workerLine.id,formValues);
    await exercisePayrollRecoveryUi(uiRequest,adminLine.id,{...formValues,amount:'200',method:'cash_return_to_treasury'});
    const [future,cash]=captured;
    for (const operation of [future,cash,future,cash]) {
      const result=(await target.dispatch(target.principal,[operation])).results[0].response;
      assert.equal(result?.status,'applied',JSON.stringify(result));
    }
    assert.equal(BigInt(await treasuryBalance()),before+20000n);
    const excessive=(await target.dispatch(target.principal,[recovery(workerLine.id,600000,'future_salary_deduction')])).results[0].response;
    assert.equal(excessive?.errorCode,'PAYROLL_RECOVERY_EXCEEDS_PAID');
    const legacy=op('payroll.salary-correction.record','payroll_adjustment',randomUUID(),{
      employeeId:ids.workerEmp,amountPiasters:100,reason:'Synthetic legacy correction'
    },randomUUID());
    assert.equal((await target.dispatch(target.principal,[legacy])).results[0].response?.errorCode,'PAYROLL_CORRECTION_REQUIRES_ORIGIN');
    const policy=op('payroll.attendance.policy.save','attendance_policy',randomUUID(),{
      employeeId:ids.adminEmp,workDate:'2027-01-10',shiftStart:'09:00',shiftEnd:'17:00',graceMinutes:20,restDay:false
    },randomUUID());
    assert.equal((await target.dispatch(target.principal,[policy])).results[0].response?.status,'applied');
    const attendanceRow={employeeId:ids.adminEmp,workDate:'2027-01-10',checkIn:'09:30',checkOut:'18:00'};
    const imported=op('payroll.attendance.import','attendance_import',randomUUID(),{
      employeeId:ids.adminEmp,monthlySalaryPiasters:600000,rows:[attendanceRow,attendanceRow]
    },randomUUID());
    assert.equal((await target.dispatch(target.principal,[imported])).results[0].response?.status,'applied');
    const attendanceId=(await pg.query("SELECT id FROM attendance_records WHERE employee_id=$1 AND work_date='2027-01-10'",[ids.adminEmp])).rows[0].id;
    assert.equal((await pg.query('SELECT proposed_late_piasters::text AS amount FROM attendance_records WHERE id=$1',[attendanceId])).rows[0].amount,'417');
    const conflict=op('payroll.attendance.import','attendance_import',randomUUID(),{
      employeeId:ids.adminEmp,monthlySalaryPiasters:600000,rows:[{...attendanceRow,checkIn:'09:40'}]
    },randomUUID());
    assert.equal((await target.dispatch(target.principal,[conflict])).results[0].response?.status,'applied');
    const conflictId=(await pg.query('SELECT id FROM attendance_import_conflicts WHERE employee_id=$1',[ids.adminEmp])).rows[0].id;
    const attendanceApproval=op('payroll.attendance.approve','attendance_approval',randomUUID(),{
      attendanceId,decision:'present',absencePiasters:0,latePiasters:1000,overtimePiasters:2000,reason:'Synthetic reviewed attendance'
    },randomUUID());
    assert.equal((await target.dispatch(target.principal,[attendanceApproval])).results[0].response?.errorCode,'ATTENDANCE_CONFLICT_PENDING');
    const resolveConflict=op('payroll.attendance.conflict.resolve','attendance_conflict',conflictId,{conflictId,resolution:'accepted_imported'},randomUUID());
    assert.equal((await target.dispatch(target.principal,[resolveConflict])).results[0].response?.status,'applied');
    // A rejected operation is immutable, so submit the reviewed decision under a new ID.
    attendanceApproval.envelope.operationId=randomUUID();
    for (let i=0;i<2;i++) assert.equal((await target.dispatch(target.principal,[attendanceApproval])).results[0].response?.status,'applied');
    assert.equal((await pg.query('SELECT COUNT(*)::int AS n FROM attendance_payroll_approvals')).rows[0].n,1);
    const nextRun=randomUUID();
    assert.equal((await target.dispatch(target.principal,[op('payroll.run.prepare','payroll_run',nextRun,{month:'2027-01'},randomUUID())])).results[0].response?.status,'applied');
    const alreadyPrepared=(await target.dispatch(target.principal,[recovery(workerLine.id,100,'future_salary_deduction')])).results[0].response;
    assert.equal(alreadyPrepared?.errorCode,'PAYROLL_MONTH_ALREADY_PREPARED');
    const nextLine=(await pg.query('SELECT id,net_piasters::text AS net FROM payroll_lines WHERE payroll_run_id=$1 AND employee_id=$2',[nextRun,ids.workerEmp])).rows[0];
    assert.equal(nextLine.net,'490000');
    assert.equal((await pg.query('SELECT net_piasters::text AS net FROM payroll_lines WHERE payroll_run_id=$1 AND employee_id=$2',[nextRun,ids.adminEmp])).rows[0].net,'601000');
    const approveNext=op('payroll.run.approve','payroll_run',nextRun,{payrollRunId:nextRun},randomUUID());
    for (let i=0;i<2;i++) assert.equal((await target.dispatch(target.principal,[approveNext])).results[0].response?.status,'applied');
    assert.equal((await pg.query('SELECT COUNT(*)::int AS n FROM payroll_overpayment_applications')).rows[0].n,2);
    assert.equal(BigInt(await treasuryBalance()),before+20000n);
    assert.deepEqual(await original(),frozen);
    const balanced=(await pg.query(`SELECT SUM(debit_piasters)::text AS d,SUM(credit_piasters)::text AS c FROM journal_lines`)).rows[0];
    assert.equal(balanced.d,balanced.c);
  } finally {
    await pg.close();
  }
});
