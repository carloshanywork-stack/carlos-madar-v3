import { accountMappingRequired } from '../finance/account-mapping-policy.mjs';
import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { reviseAdvanceSchedule } from './advance-revision-service.mjs';
import { ensureOpenAccountingPeriod } from '../finance/open-period.mjs';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function admin(actor) {
  if (actor?.role!=='admin' || actor.requiredPermission!=='payroll.manage' || !uuid.test(actor.userId??''))
    throw new DomainError('PAYROLL_FORBIDDEN',403,'تسوية نهاية الخدمة للأدمن فقط.');
}
async function balances(tx,employeeId) {
  return (await tx.query(`SELECT a.id,a.issued_piasters-COALESCE((SELECT SUM(e.amount_piasters) FROM advance_events e
    WHERE e.advance_id=a.id AND e.event_type IN ('repaid','payroll_applied')),0) AS balance,
    EXISTS(SELECT 1 FROM advance_events e WHERE e.advance_id=a.id AND e.event_type IN ('adjusted','reversed')) AS review
    FROM advances a WHERE a.employee_id=$1 ORDER BY a.id FOR UPDATE`,[employeeId])).rows;
}
export async function requestEmployeeExit(tx,actor,input) {
  admin(actor); const {employeeId,exitDate}=input??{},reason=String(input?.reason??'').trim();
  if (!uuid.test(employeeId??'') || !/^\d{4}-\d{2}-\d{2}$/.test(exitDate??'') || !Number.isFinite(Date.parse(exitDate)) ||
      new Date(exitDate).toISOString().slice(0,10)!==exitDate || reason.length<3 || reason.length>500)
    throw new DomainError('EMPLOYEE_EXIT_INVALID',400,'راجع تاريخ نهاية الخدمة والسبب.');
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',['madar_v3_payroll_month:'+exitDate.slice(0,7)]);
  const emp=(await tx.query("SELECT id,start_date::text AS start_date FROM employees WHERE id=$1 AND status='active' FOR UPDATE",[employeeId])).rows[0];
  if (!emp || !emp.start_date || exitDate<emp.start_date) throw new DomainError('EMPLOYEE_EXIT_INVALID',409,'تاريخ أو حالة الموظف غير صالح.');
  const prior=(await tx.query('SELECT * FROM employee_exit_settlements WHERE employee_id=$1',[employeeId])).rows[0];
  if (prior) {
    if (prior.id===actor.entityId && prior.operation_id===actor.operationId) return {status:'applied',entityVersion:1,duplicate:true};
    throw new DomainError('EMPLOYEE_EXIT_EXISTS',409,'فيه طلب نهاية خدمة مسجل بالفعل.');
  }
  if ((await tx.query('SELECT id FROM payroll_runs WHERE month >= $1 LIMIT 1',[exitDate.slice(0,7)])).rows[0])
    throw new DomainError('PAYROLL_MONTH_ALREADY_PREPARED',409,'راجع المسيرات المجهزة قبل تسجيل نهاية الخدمة.');
  await tx.query(`INSERT INTO employee_exit_settlements (id,employee_id,exit_date,status,reason,requested_by,operation_id)
    VALUES ($1,$2,$3,'pending',$4,$5,$6)`,[actor.entityId,employeeId,exitDate,reason,actor.userId,actor.operationId]);
  await tx.query(`INSERT INTO audit_log (id,actor_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES ($1,$2,$3,'employee.exit.requested','employee_exit',$4,NOW(),$5::jsonb)`,
  [randomUUID(),actor.userId,actor.operationId,actor.entityId,JSON.stringify({employeeId,exitDate,reason})]);
  return {status:'applied',entityVersion:1};
}
export async function decideEmployeeExit(tx,actor,input) {
  admin(actor); const {exitId,method}=input??{};
  if (!uuid.test(exitId??'') || !['no_outstanding','cash_return','final_salary_deduction'].includes(method))
    throw new DomainError('EMPLOYEE_EXIT_INVALID',400,'اختار طريقة تسوية السلف.');
  const row=(await tx.query('SELECT *,exit_date::text AS date FROM employee_exit_settlements WHERE id=$1 FOR UPDATE',[exitId])).rows[0];
  if (!row) throw new DomainError('EMPLOYEE_EXIT_NOT_FOUND',404,'طلب نهاية الخدمة غير موجود.');
  if (row.status!=='pending') {
    if (row.decision_operation_id===actor.operationId && row.method===method) return {status:'applied',entityVersion:1,duplicate:true};
    if (!(row.status==='approved' && row.method==='final_salary_deduction' && method==='cash_return'))
      throw new DomainError('EMPLOYEE_EXIT_ALREADY_DECIDED',409,'طلب نهاية الخدمة اتحسم بالفعل.');
  }
  const month=row.date.slice(0,7);
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',['madar_v3_payroll_month:'+month]);
  await tx.query('SELECT id FROM employees WHERE id=$1 FOR UPDATE',[row.employee_id]);
  if ((await tx.query('SELECT id FROM payroll_runs WHERE month >= $1 LIMIT 1',[month])).rows[0])
    throw new DomainError('PAYROLL_MONTH_ALREADY_PREPARED',409,'راجع المسيرات المجهزة قبل التسوية.');
  const advances=await balances(tx,row.employee_id);
  if (advances.some(a=>a.review || BigInt(a.balance)<0n)) throw new DomainError('ADVANCE_HISTORY_REVIEW_REQUIRED',409,'راجع تاريخ السلف أولًا.');
  const due=advances.reduce((s,a)=>s+BigInt(a.balance),0n);
  if (method==='no_outstanding' && due!==0n) throw new DomainError('ADVANCE_BALANCE_OUTSTANDING',409,'حدد طريقة استرداد السلف القائمة.');
  if (method==='final_salary_deduction') for (const a of advances) if (BigInt(a.balance)>0n) {
    await reviseAdvanceSchedule(tx,{...actor,entityId:randomUUID(),operationId:randomUUID()},
      {advanceId:a.id,firstDueMonth:month,installmentCount:1,reason:'Final employment settlement '+exitId});
  }
  if (method==='cash_return' && due>0n) {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext('madar_v3_operating_treasury'))");
    const accounts=(await tx.query(`SELECT m.mapping_key,a.id FROM account_mappings m JOIN accounts a ON a.id=m.account_id
      WHERE m.mapping_key IN ('treasury_cash','employee_advances') AND m.approved AND a.active AND a.account_type='asset'
      FOR SHARE OF m,a`)).rows;
    const cash=accounts.find(a=>a.mapping_key==='treasury_cash')?.id, advance=accounts.find(a=>a.mapping_key==='employee_advances')?.id;
    if (!cash || !advance) throw accountMappingRequired(!cash?'treasury_cash':'employee_advances');
    const receiptDate=(await tx.query("SELECT to_char(NOW() AT TIME ZONE 'Africa/Cairo','YYYY-MM-DD') AS date")).rows[0].date;
    const period=await ensureOpenAccountingPeriod(tx,receiptDate,actor.userId), journal=randomUUID();
    await tx.query(`INSERT INTO journal_entries (id,period_id,source_type,source_id,event_id,status,occurred_at,posted_at,posted_by,description)
      VALUES ($1,$2,'employee_exit_return',$3,$4,'posted',$5::date::timestamp AT TIME ZONE 'Africa/Cairo',NOW(),$6,'Employee advance return')`,
    [journal,period,exitId,actor.operationId,receiptDate,actor.userId]);
    for (const [account,d,c] of [[cash,due.toString(),'0'],[advance,'0',due.toString()]])
      await tx.query(`INSERT INTO journal_lines (id,journal_entry_id,account_id,debit_piasters,credit_piasters,description)
        VALUES ($1,$2,$3,$4,$5,'Employee advance return')`,[randomUUID(),journal,account,d,c]);
    await tx.query(`INSERT INTO treasury_entries (id,direction,kind,amount_piasters,source_type,source_id,operation_id,occurred_at,posted_by,status)
      VALUES ($1,'in','employee_advance_return',$2,'employee_exit',$3,$4,NOW(),$5,'posted')`,[randomUUID(),due.toString(),exitId,actor.operationId,actor.userId]);
    for (const a of advances) if (BigInt(a.balance)>0n) await tx.query(`INSERT INTO advance_events
      (id,advance_id,event_type,amount_piasters,occurred_at,operation_id,created_by,notes) VALUES ($1,$2,'repaid',$3,NOW(),$4,$5,$6)`,
    [randomUUID(),a.id,a.balance.toString(),randomUUID(),actor.userId,'Employee exit '+exitId]);
  }
  await tx.query("UPDATE employee_exit_settlements SET status='approved',method=$2,approved_by=$3,approved_at=NOW(),decision_operation_id=$4 WHERE id=$1",
  [exitId,method,actor.userId,actor.operationId]);
  await tx.query(`INSERT INTO audit_log (id,actor_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES ($1,$2,$3,'employee.exit.approved','employee_exit',$4,NOW(),$5::jsonb)`,[randomUUID(),actor.userId,actor.operationId,exitId,JSON.stringify({method,amountPiasters:due.toString()})]);
  return {status:'applied',entityVersion:1};
}

export async function closeEmployeeExit(tx,actor,input) {
  admin(actor); const {exitId}=input??{};
  if (!uuid.test(exitId??'')) throw new DomainError('EMPLOYEE_EXIT_INVALID',400,'طلب نهاية الخدمة غير صالح.');
  const row=(await tx.query('SELECT *,exit_date::text AS date FROM employee_exit_settlements WHERE id=$1 FOR UPDATE',[exitId])).rows[0];
  if (!row || !['approved','closed'].includes(row.status)) throw new DomainError('EMPLOYEE_EXIT_NOT_APPROVED',409,'اعتمد طريقة تسوية نهاية الخدمة أولًا.');
  if (row.status==='closed') return {status:'applied',entityVersion:1,duplicate:true};
  if (!(await tx.query("SELECT $1::date <= (NOW() AT TIME ZONE 'Africa/Cairo')::date AS reached",[row.date])).rows[0].reached)
    throw new DomainError('EMPLOYEE_EXIT_DATE_PENDING',409,'تاريخ نهاية الخدمة لسه مجاش.');
  const run=(await tx.query(`SELECT r.id FROM payroll_runs r JOIN payroll_lines l ON l.payroll_run_id=r.id
    WHERE r.month=$1 AND l.employee_id=$2 AND r.status IN ('approved','partially_paid','paid') AND l.net_piasters <=
      COALESCE((SELECT SUM(p.paid_piasters) FROM payroll_payments p WHERE p.payroll_line_id=l.id),0)+
      COALESCE((SELECT SUM(s.settled_piasters) FROM payroll_settlements s WHERE s.payroll_line_id=l.id),0)`,[row.date.slice(0,7),row.employee_id])).rows[0];
  if (!run) throw new DomainError('EMPLOYEE_EXIT_PAYROLL_PENDING',409,'أكمل مسير نهاية الخدمة قبل إغلاق الموظف.');
  if ((await balances(tx,row.employee_id)).some(a=>BigInt(a.balance)!==0n || a.review))
    throw new DomainError('ADVANCE_BALANCE_OUTSTANDING',409,'لسه فيه رصيد سلفة يحتاج تسوية.');
  await tx.query("UPDATE employees SET status='inactive',updated_at=NOW(),version=version+1 WHERE id=$1",[row.employee_id]);
  await tx.query("UPDATE employee_exit_settlements SET status='closed',closed_at=NOW() WHERE id=$1",[exitId]);
  await tx.query(`INSERT INTO audit_log (id,actor_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES ($1,$2,$3,'employee.exit.closed','employee_exit',$4,NOW(),$5::jsonb)`,
  [randomUUID(),actor.userId,actor.operationId,exitId,JSON.stringify({employeeId:row.employee_id,runId:run.id})]);
  return {status:'applied',entityVersion:1};
}
