import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { evaluateAttendanceDay } from './attendance-service.mjs';
import { getAttendancePolicy } from './attendance-approval-service.mjs';

export async function saveAttendanceCalendarRule(tx,actor,input) {
  if (actor?.role!=='admin' || actor.requiredPermission!=='payroll.manage') throw new DomainError('PAYROLL_FORBIDDEN',403,'تقويم الحضور للأدمن فقط.');
  const {employeeId=null,kind,workDate=null,weekday=null,active=true}=input??{}, reason=String(input?.reason??'').trim();
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if ((employeeId && !uuid.test(employeeId)) || typeof active!=='boolean' || reason.length<3 || reason.length>500 ||
    !(kind==='weekly_rest' && !workDate && Number.isInteger(weekday) && weekday>=1 && weekday<=7 ||
      kind==='official_holiday' && !employeeId && weekday===null && /^\d{4}-\d{2}-\d{2}$/.test(workDate??'') &&
      Number.isFinite(Date.parse(workDate)) && new Date(workDate).toISOString().slice(0,10)===workDate))
    throw new DomainError('ATTENDANCE_CALENDAR_INVALID',400,'راجع نوع العطلة أو يوم الراحة والتاريخ.');
  const scope=`${kind}:${employeeId??'all'}:${workDate??weekday}`;
  await tx.query(`INSERT INTO attendance_calendar_rules (scope_key,employee_id,rule_kind,work_date,weekday,active,reason,updated_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (scope_key) DO UPDATE SET active=EXCLUDED.active,
    reason=EXCLUDED.reason,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,[scope,employeeId,kind,workDate,weekday,active,reason,actor.userId]);
  // Re-evaluate only unapproved days without a prepared payroll snapshot.
  const days=(await tx.query(`SELECT a.id,a.employee_id,a.work_date::text AS date,a.check_in,a.check_out FROM attendance_records a
    WHERE ($1::uuid IS NULL OR a.employee_id=$1) AND ($2::date IS NULL OR a.work_date=$2)
      AND NOT EXISTS (SELECT 1 FROM attendance_payroll_approvals p WHERE p.attendance_id=a.id)
      AND NOT EXISTS (SELECT 1 FROM payroll_runs r WHERE r.month=to_char(a.work_date,'YYYY-MM')) FOR UPDATE OF a`,[employeeId,workDate])).rows;
  for (const day of days) {
    const salary=(await tx.query(`SELECT basic_piasters FROM salary_history WHERE employee_id=$1
      AND COALESCE(effective_date,(effective_month||'-01')::date)<=$2::date AND approved_by IS NOT NULL
      ORDER BY COALESCE(effective_date,(effective_month||'-01')::date) DESC LIMIT 1`,[day.employee_id,day.date])).rows[0];
    if (!salary) continue;
    const policy=await getAttendancePolicy(tx,day.employee_id,day.date);
    const e=evaluateAttendanceDay({monthlySalaryPiasters:Number(salary.basic_piasters),...policy,checkIn:day.check_in,checkOut:day.check_out});
    await tx.query(`UPDATE attendance_records SET day_status=$2,proposed_absence_piasters=$3,proposed_late_piasters=$4,
      proposed_overtime_minutes=$5 WHERE id=$1`,[day.id,e.status,e.proposedAbsenceDeductionPiasters,e.proposedLateDeductionPiasters,e.proposedOvertimeMinutes]);
  }
  await tx.query(`INSERT INTO audit_log (id,actor_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES ($1,$2,$3,'attendance.calendar.saved','attendance_calendar',$4,NOW(),$5::jsonb)`,
  [randomUUID(),actor.userId,actor.operationId,actor.entityId,JSON.stringify({...input,reevaluated:days.length})]);
  return {status:'applied',entityVersion:1};
}
