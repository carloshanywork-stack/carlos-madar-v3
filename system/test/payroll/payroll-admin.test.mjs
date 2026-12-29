import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { applyPendingSqlMigrations } from '../../src/db/sql-migrations.mjs';
import { exercisePayrollRecoveryUi } from '../helpers/exercise-payroll-recovery-ui.mjs';
import { exerciseAccountMappingUi } from '../helpers/exercise-account-mapping-ui.mjs';
import { getV5WorkflowsOverview } from '../../src/finance/v5-persistence-service.mjs';
import { exerciseAttendanceApprovalUi } from '../helpers/exercise-attendance-approval-ui.mjs';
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

async function withSyntheticPayroll(callback) {
  const pg=new PGlite();
  try {
    for (const file of schemaFiles) await pg.exec(await readFile(resolve('db/design',file),'utf8'));
    await applyPendingSqlMigrations(pg);
    await seedSystemAuthorization(pg);
    const target=await setupPayroll(pg);
    const send=async(command,type,id,payload,operationId=randomUUID(),principal=target.principal)=>{
      const operation=JSON.parse(JSON.stringify(op(command,type,id,payload,operationId)));
      const result=(await target.dispatch(principal,[operation])).results[0];
      return result.response??result;
    };
    for (const [employeeId,basicPiasters] of [[ids.adminEmp,600000],[ids.workerEmp,500000]]) {
      const result=await send('payroll.salary.approve','salary_history',randomUUID(),{employeeId,effectiveMonth:'2026-12',basicPiasters});
      assert.equal(result.status,'applied',JSON.stringify(result));
    }
    await callback({pg,target,send});
  } finally { await pg.close(); }
}

test('R14 payroll mapping review blocks posting then allows one new approval',async()=>{
  await withSyntheticPayroll(async({pg,target,send})=>{
    const run=randomUUID();
    assert.equal((await send('payroll.run.prepare','payroll_run',run,{month:'2026-12'})).status,'applied');
    const acct=(await pg.query("SELECT account_id FROM account_mappings WHERE mapping_key='payroll_expense'")).rows[0].account_id;
    await pg.query("UPDATE account_mappings SET approved=FALSE WHERE mapping_key='payroll_expense'");
    const snapshot=async()=>({
      journals:(await pg.query('SELECT COUNT(*)::int AS n FROM journal_entries')).rows[0].n,
      cash:(await pg.query("SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS n FROM treasury_entries WHERE status='posted'")).rows[0].n,
      run:(await pg.query('SELECT status FROM payroll_runs WHERE id=$1',[run])).rows[0].status
    });
    const before=await snapshot(), failedId=randomUUID();
    const failed=await send('payroll.run.approve','payroll_run',run,{payrollRunId:run},failedId);
    assert.equal(failed.errorCode,'FINANCE_ACCOUNT_MAPPING_REQUIRED');
    assert.equal(failed.mappingKey,'payroll_expense');assert.equal(failed.mappingLabel,'مصروف الرواتب');
    assert.deepEqual(await snapshot(),before);
    const overview=await getV5WorkflowsOverview(pg,target.principal);
    const submit=async(command,type,id,payload)=>{
      const r=await send(command,type,id,payload);
      if(r.status!=='applied') throw new Error(r.errorCode);return r;
    };
    const noReview=await exerciseAccountMappingUi(overview,submit,{key:'payroll_expense',accountId:acct,reviewed:false});
    assert.equal(noReview,'ACCOUNT_MAPPING_REVIEW_REQUIRED');
    assert.deepEqual(await snapshot(),before);
    assert.equal(await exerciseAccountMappingUi(overview,submit,{key:'payroll_expense',accountId:acct}),'تم حفظ دليل الحسابات.');
    assert.equal((await send('payroll.run.approve','payroll_run',run,{payrollRunId:run},failedId)).errorCode,'FINANCE_ACCOUNT_MAPPING_REQUIRED');
    const retryId=randomUUID();
    for(let i=0;i<2;i++) assert.equal((await send('payroll.run.approve','payroll_run',run,{payrollRunId:run},retryId)).status,'applied');
    assert.equal((await pg.query("SELECT COUNT(*)::int AS n FROM journal_entries WHERE source_type='payroll_run' AND source_id=$1",[run])).rows[0].n,1);
    const audit=(await pg.query("SELECT after_data FROM audit_log WHERE action='finance.catalog.update' AND after_data->>'mappingKey'='payroll_expense'")).rows;
    assert.equal(audit.length,1);assert.equal(audit[0].after_data.reviewed,true);
    const restricted=await getV5WorkflowsOverview(pg,{...target.principal,role:'operations'});
    assert.deepEqual(restricted.accountMappings,[]);assert.deepEqual(restricted.accountCatalog,[]);
    console.log('R14_PAYROLL_EFFECTS missing mapping rejected; reviewed UI approval and new retry posted once');
  });
});

test('zero net is approved once without a cash voucher, including concurrent attempts',async()=>{
  await withSyntheticPayroll(async({pg,target,send})=>{
    for (const [employeeId,amountPiasters] of [[ids.adminEmp,600000],[ids.workerEmp,500000]]) {
      const r=await send('payroll.adjustment.record','payroll_adjustment',randomUUID(),{
        employeeId,adjustmentDate:'2026-12-10',kind:'deduction',amountPiasters,reason:'Synthetic approved deduction'});
      assert.equal(r.status,'applied',JSON.stringify(r));
    }
    const runId=randomUUID();
    assert.equal((await send('payroll.run.prepare','payroll_run',runId,{month:'2026-12'})).status,'applied');
    await pg.query("UPDATE account_mappings SET approved=FALSE WHERE mapping_key IN ('payroll_expense','payroll_payable','employee_advances')");
    const before=(await pg.query('SELECT COUNT(*)::int AS n FROM treasury_entries')).rows[0].n;
    const denied=await send('payroll.run.approve','payroll_run',runId,{payrollRunId:runId},randomUUID(),{...target.principal,role:'operations'});
    assert.equal(denied.status,403);
    const operation=randomUUID();
    const attempts=await Promise.all([1,2].map(()=>send('payroll.run.approve','payroll_run',runId,{payrollRunId:runId},operation)));
    assert.ok(attempts.every(r=>r.status==='applied'),JSON.stringify(attempts));
    assert.equal((await send('payroll.run.approve','payroll_run',runId,{payrollRunId:runId})).status,'rejected');
    const report=await getPayrollRunReport(pg,target.principal,runId);
    assert.equal(report.run.settledWithoutCash,true);
    assert.equal(report.run.statusLabel,'تمت التسوية بدون صرف');
    assert.equal(report.run.totalNetPiasters,0);
    assert.equal((await pg.query('SELECT COUNT(*)::int AS n FROM payroll_payments')).rows[0].n,0);
    assert.equal((await pg.query('SELECT COUNT(*)::int AS n FROM treasury_entries')).rows[0].n,before);
    assert.equal((await pg.query("SELECT COUNT(*)::int AS n FROM journal_entries WHERE source_type='payroll_run'")).rows[0].n,0);
    assert.equal((await pg.query("SELECT COUNT(*)::int AS n FROM audit_log WHERE action='payroll.run.approved' AND entity_id=$1",[runId])).rows[0].n,1);
    const line=report.lines[0];
    assert.equal((await send('payroll.payment.create','payroll_payment',randomUUID(),{payrollLineId:line.id,amountPiasters:1})).status,'rejected');
  });
});

test('attendance calendar, leave, permission, missing records and approved overtime affect payroll',async()=>{
  await withSyntheticPayroll(async({pg,target,send})=>{
    const applied=async(...args)=>{const r=await send(...args);assert.equal(r.status,'applied',JSON.stringify(r));return r;};
    await applied('payroll.attendance.calendar.save','attendance_calendar',randomUUID(),{
      kind:'weekly_rest',employeeId:ids.workerEmp,weekday:7,workDate:null,active:true,reason:'Synthetic weekly rest'});
    await applied('payroll.attendance.calendar.save','attendance_calendar',randomUUID(),{
      kind:'official_holiday',employeeId:null,weekday:null,workDate:'2027-01-11',active:true,reason:'Synthetic public holiday'});
    const rows=[
      ['2027-01-10',null,null],['2027-01-11','09:00','18:00'],['2027-01-12','09:00',null],
      ['2027-01-13','09:00','17:00'],['2027-01-14',null,null],['2027-01-15',null,null]
    ].map(([workDate,checkIn,checkOut])=>({employeeId:ids.workerEmp,workDate,checkIn,checkOut}));
    await applied('payroll.attendance.import','attendance',randomUUID(),{employeeId:ids.workerEmp,monthlySalaryPiasters:500000,rows});
    const records=(await pg.query('SELECT id,work_date::text AS date,day_status,proposed_absence_piasters::text AS absence FROM attendance_records WHERE employee_id=$1 ORDER BY work_date',[ids.workerEmp])).rows;
    assert.deepEqual(records.map(r=>r.day_status),['rest_or_holiday','holiday_work_needs_review','needs_review','present','absent_proposed','absent_proposed']);
    assert.equal(records[2].absence,'0');
    const submitOp=async(command,type,id,payload)=>{
      const r=await send(command,type,id,payload);
      assert.equal(r.status,'applied',JSON.stringify({r,command,type,id,payload})); return r;
    };
    const decisions=[
      [1,'holiday_work',0,0,2500],[2,'review_resolved',0,0,0],[3,'unpaid_permission',60,0,0],
      [4,'paid_leave',0,0,0],[5,'unpaid_leave',0,0,0]
    ];
    for (const [index,decision,permissionMinutes,absence,overtime] of decisions) {
      await exerciseAttendanceApprovalUi(submitOp,records[index],{decision,permissionMinutes,absence,late:0,overtime:overtime/100,reason:'Synthetic approved decision'});
    }
    const approvals=(await pg.query('SELECT decision,absence_piasters::text AS amount,permission_minutes FROM attendance_payroll_approvals ORDER BY decision')).rows;
    assert.equal(approvals.find(r=>r.decision==='unpaid_permission').amount,'2083');
    assert.equal(approvals.find(r=>r.decision==='unpaid_leave').amount,'16667');
    assert.equal(approvals.find(r=>r.decision==='paid_leave').amount,'0');
    const runId=randomUUID();
    await applied('payroll.run.prepare','payroll_run',runId,{month:'2027-01'});
    const line=(await pg.query('SELECT net_piasters::text AS net FROM payroll_lines WHERE payroll_run_id=$1 AND employee_id=$2',[runId,ids.workerEmp])).rows[0];
    assert.equal(line.net,'483750');
    await applied('payroll.run.approve','payroll_run',runId,{payrollRunId:runId});
  });
});

test('excess advance blocks preparation until reviewed rescheduling, and concurrent payout cannot duplicate cash',async()=>{
  await withSyntheticPayroll(async({pg,send})=>{
    const applied=async(...args)=>{const r=await send(...args);assert.equal(r.status,'applied',JSON.stringify(r));return r;};
    const advanceId=randomUUID();
    await applied('employee.advance.issue','advance',advanceId,{employeeId:ids.workerEmp,amountPiasters:700000,
      firstDueMonth:'2027-01',mode:'first_available_salary',reason:'Synthetic advance'});
    const extra={employeeId:ids.workerEmp,amountPiasters:10000,firstDueMonth:'2027-02',mode:'first_available_salary'};
    assert.equal((await send('employee.advance.issue','advance',randomUUID(),extra)).errorCode,'ADVANCE_ACKNOWLEDGEMENT_REQUIRED');
    await applied('employee.advance.issue','advance',randomUUID(),{...extra,acknowledgeExisting:true});
    const blocked=await send('payroll.run.prepare','payroll_run',randomUUID(),{month:'2027-01'});
    assert.equal(blocked.errorCode,'PAYROLL_DEDUCTIONS_EXCEED_EARNED');
    const revisionId=randomUUID(), revisionOp=randomUUID(), revision={advanceId,firstDueMonth:'2027-02',installmentCount:2,reason:'Synthetic rescheduling'};
    await applied('payroll.advance.schedule.revise','advance_revision',revisionId,revision,revisionOp);
    await applied('payroll.advance.schedule.revise','advance_revision',revisionId,revision,revisionOp);
    assert.equal((await pg.query('SELECT COUNT(*)::int AS n FROM advance_schedule_revisions')).rows[0].n,1);
    const runId=randomUUID();
    await applied('payroll.run.prepare','payroll_run',runId,{month:'2027-02'});
    await applied('payroll.run.approve','payroll_run',runId,{payrollRunId:runId});
    const line=(await pg.query('SELECT id,net_piasters::text AS net FROM payroll_lines WHERE payroll_run_id=$1 AND employee_id=$2',[runId,ids.workerEmp])).rows[0];
    assert.equal(line.net,'140000');
    const before=(await pg.query("SELECT SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END)::text AS n FROM treasury_entries WHERE status='posted'")).rows[0].n;
    const payments=await Promise.all([1,2].map(()=>send('payroll.payment.create','payroll_payment',randomUUID(),{payrollLineId:line.id,amountPiasters:140000})));
    assert.equal(payments.filter(r=>r.status==='applied').length,1,JSON.stringify(payments));
    assert.equal((await pg.query('SELECT COUNT(*)::int AS n FROM payroll_payments WHERE payroll_line_id=$1',[line.id])).rows[0].n,1);
    const after=(await pg.query("SELECT SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END)::text AS n FROM treasury_entries WHERE status='posted'")).rows[0].n;
    assert.equal(BigInt(before)-BigInt(after),140000n);
  });
});

test('employee exit holds final payroll until recovery is chosen and closes after settlement',async()=>{
  await withSyntheticPayroll(async({pg,send})=>{
    const applied=async(...args)=>{const r=await send(...args);assert.equal(r.status,'applied',JSON.stringify(r));return r;};
    for (const employeeId of [ids.adminEmp,ids.workerEmp]) await applied('employee.advance.issue','advance',randomUUID(),{
      employeeId,amountPiasters:100000,firstDueMonth:'2027-01',mode:'first_available_salary'});
    const exits=[randomUUID(),randomUUID()];
    for (const [i,employeeId] of [ids.adminEmp,ids.workerEmp].entries())
      await applied('payroll.employee-exit.request','employee_exit',exits[i],{employeeId,exitDate:'2026-12-20',reason:'Synthetic exit'});
    const held=await send('payroll.run.prepare','payroll_run',randomUUID(),{month:'2026-12'});
    assert.equal(held.errorCode,'EMPLOYEE_EXIT_SETTLEMENT_REQUIRED');
    assert.equal((await send('employee.advance.issue','advance',randomUUID(),{employeeId:ids.workerEmp,amountPiasters:100,
      firstDueMonth:'2027-01',mode:'first_available_salary',acknowledgeExisting:true})).errorCode,'EMPLOYEE_EXIT_SETTLEMENT_REQUIRED');
    assert.equal((await send('payroll.employee-exit.decide','employee_exit',exits[0],{exitId:exits[0],method:'no_outstanding'})).errorCode,'ADVANCE_BALANCE_OUTSTANDING');
    await pg.query("UPDATE account_mappings SET approved=FALSE WHERE mapping_key='treasury_cash'");
    assert.equal((await send('payroll.employee-exit.decide','employee_exit',exits[0],{exitId:exits[0],method:'cash_return'})).errorCode,'FINANCE_ACCOUNT_MAPPING_REQUIRED');
    await pg.query("UPDATE account_mappings SET approved=TRUE WHERE mapping_key='treasury_cash'");
    await applied('payroll.employee-exit.decide','employee_exit',exits[0],{exitId:exits[0],method:'cash_return'});
    await applied('payroll.employee-exit.decide','employee_exit',exits[1],{exitId:exits[1],method:'final_salary_deduction'});
    const runId=randomUUID();
    await applied('payroll.run.prepare','payroll_run',runId,{month:'2026-12'});
    await applied('payroll.run.approve','payroll_run',runId,{payrollRunId:runId});
    const lines=(await pg.query('SELECT id,employee_id,net_piasters::text AS net FROM payroll_lines WHERE payroll_run_id=$1',[runId])).rows;
    assert.equal(lines.find(l=>l.employee_id===ids.adminEmp).net,'400000');
    assert.equal(lines.find(l=>l.employee_id===ids.workerEmp).net,'233333');
    assert.equal((await send('payroll.employee-exit.close','employee_exit',exits[0],{exitId:exits[0]})).errorCode,'EMPLOYEE_EXIT_PAYROLL_PENDING');
    for (const l of lines) await applied('payroll.payment.create','payroll_payment',randomUUID(),{payrollLineId:l.id,amountPiasters:Number(l.net)});
    for (const id of [...exits].reverse()) await applied('payroll.employee-exit.close','employee_exit',id,{exitId:id});
    assert.equal((await pg.query("SELECT COUNT(*)::int AS n FROM employees WHERE status='inactive'")).rows[0].n,2);
    assert.equal((await pg.query("SELECT COUNT(*)::int AS n FROM treasury_entries WHERE kind='employee_advance_return'")).rows[0].n,1);
  });
});

test('dated salary changes, mid-month hires and reviewed day 31 amounts retain separate snapshots',async()=>{
  await withSyntheticPayroll(async({pg,send})=>{
    const applied=async(...args)=>{const r=await send(...args);assert.equal(r.status,'applied',JSON.stringify(r));return r;};
    await applied('payroll.salary.approve','salary_history',randomUUID(),{
      employeeId:ids.workerEmp,effectiveDate:'2026-12-16',basicPiasters:800000,reason:'Synthetic dated increase'});
    await applied('payroll.salary.approve','salary_history',randomUUID(),{
      employeeId:ids.adminEmp,effectiveDate:'2026-12-31',basicPiasters:610000,reason:'Synthetic day 31 increase'});
    const hire=randomUUID(),future=randomUUID();
    await pg.query(`INSERT INTO employees (id,employee_code,full_name,start_date,status,created_at,updated_at)
      VALUES ($1,'NEW-1','Synthetic hire','2026-12-15','active',NOW(),NOW()),
      ($2,'NEW-2','Synthetic future hire','2027-01-01','active',NOW(),NOW())`,[hire,future]);
    await applied('payroll.salary.approve','salary_history',randomUUID(),{employeeId:hire,effectiveMonth:'2026-12',basicPiasters:600000});
    const blocked=await send('payroll.run.prepare','payroll_run',randomUUID(),{month:'2026-12'});
    assert.equal(blocked.errorCode,'SALARY_ENTITLEMENT_REVIEW_REQUIRED');
    const runId=randomUUID();
    const noReason=await send('payroll.run.prepare','payroll_run',randomUUID(),{month:'2026-12',manualSalaryEntitlementsByEmployee:{[ids.adminEmp]:600000}});
    assert.equal(noReason.errorCode,'SALARY_ENTITLEMENT_REASON_REQUIRED');
    await applied('payroll.run.prepare','payroll_run',runId,{month:'2026-12',manualSalaryEntitlementsByEmployee:{[ids.adminEmp]:600000},manualSalaryReviewReason:'Reviewed day 31 entitlement'});
    const rows=(await pg.query('SELECT employee_id,net_piasters::text AS net,snapshot FROM payroll_lines WHERE payroll_run_id=$1',[runId])).rows;
    assert.equal(rows.length,3);
    assert.equal(rows.find(r=>r.employee_id===ids.workerEmp).net,'650000');
    assert.equal(rows.find(r=>r.employee_id===hire).net,'320000');
    assert.equal(rows.find(r=>r.employee_id===ids.adminEmp).snapshot.salaryEntitlement.source,'manual_review');
    assert.equal(rows.find(r=>r.employee_id===ids.adminEmp).snapshot.salaryEntitlement.reason,'Reviewed day 31 entitlement');
    await applied('payroll.run.approve','payroll_run',runId,{payrollRunId:runId});
    const late=await send('payroll.salary.approve','salary_history',randomUUID(),{
      employeeId:ids.workerEmp,effectiveDate:'2026-12-20',basicPiasters:900000});
    assert.equal(late.errorCode,'PAYROLL_HISTORY_REQUIRES_CORRECTION');
  });
});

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

test('payroll salary history, adjustments, run lifecycle, partial payments, final settlement, and reports',
  { skip: process.env.MADAR_R21_OFFLINE === '1' && process.env.MADAR_R22_OFFLINE !== '1' && 'Native PDF rendering is outside the offline guard' }, async () => {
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
      employeeId: ids.workerEmp, adjustmentDate: '2026-12-11', kind: 'overtime', hours: 9, amountPiasters:16667, reason: 'ساعات إضافية معتمدة'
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
    if (process.env.MADAR_R22_OFFLINE !== '1') {
      const reportPdf = await renderPayrollRunPdf(pg, target.principal, runId);
      assert.equal(reportPdf.bytes.subarray(0, 5).toString('ascii'), '%PDF-');
    }
    const reportXlsx = await exportPayrollRunExcel(pg, target.principal, runId);
    assert.equal(reportXlsx.bytes[0], 0x50);
    assert.equal(reportXlsx.bytes[1], 0x4b);

    // 5. Approve run
    const approve = await target.dispatch(target.principal, [op('payroll.run.approve', 'payroll_run', runId, { payrollRunId: runId }, '22000000-0000-4000-8000-000000000161')]);
    assert.equal(approve.results[0].response?.status, 'applied', JSON.stringify(approve.results[0]));

    // 6. Use the shipped payment dialog for rejected and successful payouts.
    let lastPaymentOperation,lastPaymentResponse;
    const paymentUiRequest=async(path,options)=>{
      assert.equal(path,'/api/v3/sync/push');
      const operations=JSON.parse(options.body).operations;lastPaymentOperation=operations[0];
      const response=await target.dispatch(target.principal,operations);
      lastPaymentResponse=response.results[0].response;return response;
    };
    const paymentUi=(amount,expectFailure=false)=>exercisePayrollRecoveryUi(paymentUiRequest,workerLine.id,{amountEgp:String(amount/100)},
      {kind:'pay',expectFailure,remaining:521667});
    await paymentUi(200000,true);
    assert.equal(lastPaymentResponse?.errorCode,'PAYROLL_PARTIAL_PAYMENT_FORBIDDEN');
    async function treasuryBalance() {
      return (await pg.query("SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS balance FROM treasury_entries WHERE status='posted'")).rows[0].balance;
    }
    async function syntheticTreasury(direction, amount) {
      await pg.query(`INSERT INTO treasury_entries (id,direction,kind,amount_piasters,source_type,source_id,operation_id,occurred_at,posted_by,status)
        VALUES ($1,$2,'synthetic_test',$3,'test',$4,$5,NOW(),$6,'posted')`, [randomUUID(), direction, amount, randomUUID(), randomUUID(), ids.adminUser]);
    }
    await syntheticTreasury('out', 5000000);
    await paymentUi(521667,true);
    assert.equal(lastPaymentResponse?.errorCode,'TREASURY_INSUFFICIENT');
    assert.equal(await treasuryBalance(), '0');
    assert.equal((await pg.query('SELECT COUNT(*)::int AS n FROM payroll_payments')).rows[0].n, 0);
    await syntheticTreasury('in', 5000000);
    await paymentUi(521667);
    const workerPayment=lastPaymentOperation;
    assert.equal(lastPaymentResponse?.status,'applied');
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
    if (process.env.MADAR_R22_OFFLINE !== '1') {
      const payslipPdf = await renderPayrollPayslipPdf(pg, target.principal, ids.workerEmp, '2026-12');
      assert.equal(payslipPdf.bytes.subarray(0, 5).toString('ascii'), '%PDF-');
    }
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
    if (process.env.MADAR_R22_OFFLINE !== '1') {
      const ccPdf = await renderPayrollCostCenterPdf(pg, target.principal, { month: '2026-12' });
      assert.equal(ccPdf.bytes.subarray(0, 5).toString('ascii'), '%PDF-');
    }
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
