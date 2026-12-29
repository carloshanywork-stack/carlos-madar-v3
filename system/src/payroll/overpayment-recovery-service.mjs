import { accountMappingRequired } from '../finance/account-mapping-policy.mjs';
import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { ensureOpenAccountingPeriod } from '../finance/open-period.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
function fail(code, message) { throw new DomainError(code,409,message); }
async function account(tx,key,type) {
  const row=(await tx.query(`SELECT a.id FROM account_mappings m JOIN accounts a ON a.id=m.account_id
    WHERE m.mapping_key=$1 AND m.approved AND a.active AND a.account_type=$2 FOR SHARE OF m,a`,[key,type])).rows[0];
  if (!row) throw accountMappingRequired(key);
  return row.id;
}
async function journal(tx,actor,period,source,id,debit,credit,amount,date) {
  const entry=randomUUID();
  await tx.query(`INSERT INTO journal_entries (id,period_id,source_type,source_id,event_id,status,occurred_at,posted_at,posted_by,description)
    VALUES ($1,$2,$3,$4,$5,'posted',($7::date::timestamp + time '12:00') AT TIME ZONE 'Africa/Cairo',NOW(),$6,'Payroll overpayment recovery')`,[entry,period,source,id,randomUUID(),actor.userId,date]);
  for (const [acct,d,c] of [[debit,amount,'0'],[credit,'0',amount]]) await tx.query(`INSERT INTO journal_lines
    (id,journal_entry_id,account_id,debit_piasters,credit_piasters,description) VALUES ($1,$2,$3,$4,$5,'Payroll overpayment recovery')`,
  [randomUUID(),entry,acct,d,c]);
  return entry;
}

export async function createPayrollRecovery(tx,actor,input) {
  if (actor?.role!=='admin' || actor.requiredPermission!=='payroll.manage' || !UUID.test(actor.userId??'')
    || !UUID.test(actor.entityId??'') || !UUID.test(actor.operationId??'')) throw new DomainError('PAYROLL_FORBIDDEN',403,'التسوية للأدمن فقط.');
  const { payrollLineId, amountPiasters, method, effectiveMonth, correctionDate }=input??{};
  const reason=String(input?.reason??'').trim();
  if (!UUID.test(payrollLineId??'') || !Number.isSafeInteger(amountPiasters) || amountPiasters<=0
    || !['future_salary_deduction','cash_return_to_treasury'].includes(method) || !MONTH.test(effectiveMonth??'')
    || !/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(correctionDate??'') || !Number.isFinite(Date.parse(correctionDate))
    || new Date(correctionDate).toISOString().slice(0,10)!==correctionDate
    || (method==='future_salary_deduction' && effectiveMonth<correctionDate.slice(0,7))
    || reason.length<3 || reason.length>500) throw new DomainError('PAYROLL_RECOVERY_INVALID',400,'راجع بيانات تسوية الراتب.');
  const prior=(await tx.query('SELECT *, correction_date::text AS correction_date_text FROM payroll_overpayment_recoveries WHERE operation_id=$1',[actor.operationId])).rows[0];
  if (prior) {
    if (prior.id!==actor.entityId || prior.original_line_id!==payrollLineId || BigInt(prior.amount_piasters)!==BigInt(amountPiasters)
      || prior.method!==method || prior.effective_month!==effectiveMonth || prior.correction_date_text!==correctionDate || prior.reason!==reason) fail('PAYROLL_RECOVERY_ID_REUSED','معرّف التسوية مستخدم بتفاصيل مختلفة.');
    return {status:'applied',entityVersion:1,duplicate:true};
  }
  if (method==='future_salary_deduction')
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',['madar_v3_payroll_month:'+effectiveMonth]);
  const line=(await tx.query(`SELECT l.employee_id,r.month,r.status FROM payroll_lines l JOIN payroll_runs r ON r.id=l.payroll_run_id
    WHERE l.id=$1 FOR UPDATE OF l,r`,[payrollLineId])).rows[0];
  if (!line || !['paid','partially_paid'].includes(line.status) || (method==='future_salary_deduction' && effectiveMonth<=line.month))
    fail('PAYROLL_RECOVERY_ORIGIN_INVALID','اختار راتبًا مصروفًا وشهرًا لاحقًا للخصم.');
  if (method==='future_salary_deduction' && (await tx.query('SELECT id FROM payroll_runs WHERE month=$1 LIMIT 1',[effectiveMonth])).rows[0])
    fail('PAYROLL_MONTH_ALREADY_PREPARED','الشهر المختار له مسير بالفعل. اختار شهرًا لاحقًا لتطبيق التسوية.');
  const sums=(await tx.query(`SELECT COALESCE((SELECT SUM(paid_piasters) FROM payroll_payments WHERE payroll_line_id=$1),0)
    + COALESCE((SELECT SUM(settled_piasters) FROM payroll_settlements WHERE payroll_line_id=$1),0) AS paid,
    COALESCE((SELECT SUM(amount_piasters) FROM payroll_overpayment_recoveries WHERE original_line_id=$1),0) AS recovered`,[payrollLineId])).rows[0];
  if (BigInt(amountPiasters)>BigInt(sums.paid)-BigInt(sums.recovered)) fail('PAYROLL_RECOVERY_EXCEEDS_PAID','التسوية أكبر من المدفوع المتاح للتصحيح.');
  const receivable=await account(tx,'payroll_overpayment_receivable','asset');
  const offset=await account(tx,'payroll_correction_offset','expense');
  const period=await ensureOpenAccountingPeriod(tx,correctionDate,actor.userId);
  const recognition=await journal(tx,actor,period,'payroll_overpayment',actor.entityId,receivable,offset,String(amountPiasters),correctionDate);
  await tx.query(`INSERT INTO payroll_overpayment_recoveries
    (id,original_line_id,employee_id,amount_piasters,method,effective_month,correction_date,reason,operation_id,created_by,recognition_journal_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,[actor.entityId,payrollLineId,line.employee_id,amountPiasters,method,effectiveMonth,correctionDate,reason,actor.operationId,actor.userId,recognition]);
  if (method==='cash_return_to_treasury') {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext('madar_v3_operating_treasury'))");
    const cash=await account(tx,'treasury_cash','asset');
    await tx.query(`INSERT INTO treasury_entries (id,direction,kind,amount_piasters,source_type,source_id,operation_id,occurred_at,posted_by,status)
      VALUES ($1,'in','payroll_overpayment_return',$2,'payroll_overpayment',$3,$4,($6::date::timestamp + time '12:00') AT TIME ZONE 'Africa/Cairo',$5,'posted')`,[randomUUID(),amountPiasters,actor.entityId,actor.operationId,actor.userId,correctionDate]);
    await journal(tx,actor,period,'payroll_overpayment_return',actor.entityId,cash,receivable,String(amountPiasters),correctionDate);
    await tx.query(`INSERT INTO payroll_overpayment_applications (id,recovery_id,amount_piasters,kind,operation_id)
      VALUES ($1,$2,$3,'cash_return',$4)`,[randomUUID(),actor.entityId,amountPiasters,actor.operationId]);
  }
  await tx.query(`INSERT INTO audit_log (id,actor_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES ($1,$2,$3,'payroll.overpayment.created','payroll_overpayment',$4,NOW(),$5::jsonb)`,
  [randomUUID(),actor.userId,actor.operationId,actor.entityId,JSON.stringify({payrollLineId,amountPiasters,method,effectiveMonth,reason})]);
  return {status:'applied',entityVersion:1,duplicate:false};
}

export async function previewPayrollRecoveries(tx,employeeId,month,limit) {
  const rows=(await tx.query(`SELECT r.id, r.amount_piasters-COALESCE(SUM(a.amount_piasters),0) AS remaining
    FROM payroll_overpayment_recoveries r LEFT JOIN payroll_overpayment_applications a ON a.recovery_id=r.id
    WHERE r.employee_id=$1 AND r.method='future_salary_deduction' AND r.effective_month<=$2
    GROUP BY r.id ORDER BY r.created_at,r.id`,[employeeId,month])).rows;
  const applications=[]; let left=BigInt(limit);
  for (const row of rows) { const available=BigInt(row.remaining); const amount=available<left?available:left;
    if (amount>0n) { applications.push({recoveryId:row.id,amountPiasters:Number(amount)}); left-=amount; } }
  return applications;
}

export async function confirmPayrollRecoveries(tx,lines,operationId) {
  let total=0;
  for (const line of lines) for (const item of line.snapshot?.recoveryApplications??[]) {
    if (!UUID.test(item.recoveryId??'') || !Number.isSafeInteger(item.amountPiasters) || item.amountPiasters<=0) fail('PAYROLL_RECOVERY_INVALID','لقطة التسوية غير صالحة.');
    const row=(await tx.query(`SELECT r.employee_id,r.method,r.amount_piasters,COALESCE((SELECT SUM(amount_piasters)
      FROM payroll_overpayment_applications WHERE recovery_id=r.id),0) AS applied FROM payroll_overpayment_recoveries r WHERE r.id=$1 FOR UPDATE`,[item.recoveryId])).rows[0];
    if (!row || row.employee_id!==line.employee_id || row.method!=='future_salary_deduction'
      || BigInt(row.amount_piasters)-BigInt(row.applied)<BigInt(item.amountPiasters)) fail('PAYROLL_RECOVERY_CHANGED','رصيد التسوية اتغير. راجع كشف الأجر قبل الاعتماد.');
    await tx.query(`INSERT INTO payroll_overpayment_applications (id,recovery_id,payroll_line_id,amount_piasters,kind,operation_id)
      VALUES ($1,$2,$3,$4,'salary_deduction',$5)`,[randomUUID(),item.recoveryId,line.id,item.amountPiasters,operationId]);
    total+=item.amountPiasters;
  }
  return total;
}
