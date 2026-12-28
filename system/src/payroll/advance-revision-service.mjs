import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { buildAdvanceInstallmentPlan } from './advance-plan.mjs';

export async function reviseAdvanceSchedule(tx,actor,input) {
  if (actor?.role!=='admin' || actor.requiredPermission!=='payroll.manage') throw new DomainError('PAYROLL_FORBIDDEN',403,'تعديل جدول السلفة للأدمن فقط.');
  const {advanceId,firstDueMonth,installmentCount}=input??{}, reason=String(input?.reason??'').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(advanceId??'') ||
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(firstDueMonth??'') || reason.length<3 || reason.length>500)
    throw new DomainError('ADVANCE_REVISION_INVALID',400,'راجع بيانات إعادة جدولة السلفة.');
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',['madar_v3_payroll_month:'+firstDueMonth]);
  const advance=(await tx.query('SELECT id,issued_piasters FROM advances WHERE id=$1 FOR UPDATE',[advanceId])).rows[0];
  if (!advance) throw new DomainError('ADVANCE_NOT_FOUND',404,'السلفة غير موجودة.');
  const prior=(await tx.query('SELECT * FROM advance_schedule_revisions WHERE operation_id=$1',[actor.operationId])).rows[0];
  if (prior) {
    if (prior.id!==actor.entityId || prior.advance_id!==advanceId || prior.reason!==reason ||
      prior.new_schedule.firstDueMonth!==firstDueMonth || prior.new_schedule.installmentCount!==installmentCount)
      throw new DomainError('ADVANCE_REVISION_REUSED',409,'معرّف تعديل الجدول مستخدم ببيانات مختلفة.');
    return {status:'applied',entityVersion:1,duplicate:true};
  }
  if ((await tx.query('SELECT id FROM payroll_runs WHERE month >= $1 LIMIT 1',[firstDueMonth])).rows[0])
    throw new DomainError('PAYROLL_MONTH_ALREADY_PREPARED',409,'فيه مسير للشهر المختار أو بعده؛ راجعه قبل تعديل الجدول.');
  if ((await tx.query(`SELECT l.id FROM payroll_lines l JOIN payroll_runs r ON r.id=l.payroll_run_id
    WHERE r.status='prepared' AND l.snapshot->'advanceApplications' @> $1::jsonb LIMIT 1`,
  [JSON.stringify([{advanceId}])])).rows[0]) throw new DomainError('PAYROLL_MONTH_ALREADY_PREPARED',409,'فيه مسير مجهز مرتبط بالسلفة.');
  const events=(await tx.query(`SELECT event_type,amount_piasters FROM advance_events WHERE advance_id=$1`,[advanceId])).rows;
  if (events.some(e=>['adjusted','reversed'].includes(e.event_type))) throw new DomainError('ADVANCE_HISTORY_REVIEW_REQUIRED',409,'راجع تسويات السلفة أولًا.');
  const paid=events.filter(e=>['repaid','payroll_applied'].includes(e.event_type)).reduce((n,e)=>n+BigInt(e.amount_piasters),0n);
  const remaining=BigInt(advance.issued_piasters)-paid;
  if (remaining<=0n || remaining>BigInt(Number.MAX_SAFE_INTEGER)) throw new DomainError('ADVANCE_BALANCE_INVALID',409,'رصيد السلفة غير صالح لإعادة الجدولة.');
  const plan=buildAdvanceInstallmentPlan({amountPiasters:Number(remaining),firstDueMonth,mode:'fixed_installment_count',installmentCount});
  const old=(await tx.query("SELECT id,due_month,amount_piasters::text,status FROM advance_installments WHERE advance_id=$1 AND status<>'cancelled' ORDER BY due_month,id FOR UPDATE",[advanceId])).rows;
  await tx.query("UPDATE advance_installments SET status='cancelled',version=version+1 WHERE advance_id=$1 AND status<>'cancelled'",[advanceId]);
  // Retain the paid portion in the schedule ledger so cumulative applications remain balanced.
  if (paid>0n) await tx.query(`INSERT INTO advance_installments (id,advance_id,due_month,amount_piasters,status,created_at)
    VALUES ($1,$2,$3,$4,'paid',NOW())`,[randomUUID(),advanceId,old[0]?.due_month??firstDueMonth,paid.toString()]);
  for (const item of plan.installments) await tx.query(`INSERT INTO advance_installments
    (id,advance_id,due_month,amount_piasters,status,created_at) VALUES ($1,$2,$3,$4,'planned',NOW())`,
  [randomUUID(),advanceId,item.dueMonth,item.amountPiasters]);
  await tx.query(`INSERT INTO advance_schedule_revisions (id,advance_id,operation_id,reason,previous_schedule,new_schedule,approved_by)
    VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)`,[actor.entityId,advanceId,actor.operationId,reason,JSON.stringify(old),
    JSON.stringify({firstDueMonth,installmentCount,installments:plan.installments}),actor.userId]);
  await tx.query(`INSERT INTO audit_log (id,actor_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES ($1,$2,$3,'advance.schedule.revised','advance',$4,NOW(),$5::jsonb)`,[randomUUID(),actor.userId,actor.operationId,advanceId,JSON.stringify({reason,firstDueMonth,installmentCount})]);
  return {status:'applied',entityVersion:1,duplicate:false};
}
