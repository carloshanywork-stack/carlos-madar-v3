import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';

export async function approveAttendancePayroll(tx,actor,input) {
  if (actor?.role!=='admin' || actor.requiredPermission!=='payroll.manage' || !actor.userId || !actor.operationId || !actor.entityId)
    throw new DomainError('PAYROLL_FORBIDDEN',403,'اعتماد الحضور للأدمن فقط.');
  const { attendanceId,decision,absencePiasters,latePiasters,overtimePiasters }=input??{};
  const reason=String(input?.reason??'').trim();
  if (!/^[0-9a-f-]{36}$/i.test(attendanceId??'') || !['present','unpaid_leave','paid_leave','rest_or_holiday','review_resolved'].includes(decision)
    || ![absencePiasters,latePiasters,overtimePiasters].every(n=>Number.isSafeInteger(n)&&n>=0)
    || !Number.isSafeInteger(absencePiasters+latePiasters) || reason.length<3 || reason.length>500
    || (['paid_leave','rest_or_holiday'].includes(decision) && (absencePiasters || latePiasters || overtimePiasters)))
    throw new DomainError('ATTENDANCE_APPROVAL_INVALID',400,'راجع قرار الحضور والمبالغ.');
  const prior=(await tx.query('SELECT * FROM attendance_payroll_approvals WHERE operation_id=$1',[actor.operationId])).rows[0];
  if (prior) {
    if (prior.id!==actor.entityId || prior.attendance_id!==attendanceId || prior.decision!==decision || prior.reason!==reason
      || BigInt(prior.absence_piasters)!==BigInt(absencePiasters) || BigInt(prior.late_piasters)!==BigInt(latePiasters)
      || BigInt(prior.overtime_piasters)!==BigInt(overtimePiasters)) throw new DomainError('ATTENDANCE_APPROVAL_REUSED',409,'معرّف الاعتماد مستخدم بتفاصيل مختلفة.');
    return {status:'applied',entityVersion:1,duplicate:true};
  }
  const dateRow=(await tx.query('SELECT work_date::text AS date FROM attendance_records WHERE id=$1',[attendanceId])).rows[0];
  if (dateRow) await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',['madar_v3_payroll_month:'+dateRow.date.slice(0,7)]);
  const day=(await tx.query('SELECT id,employee_id,work_date::text AS date,day_status FROM attendance_records WHERE id=$1 FOR UPDATE',[attendanceId])).rows[0];
  if (!day) throw new DomainError('ATTENDANCE_NOT_FOUND',404,'سجل الحضور غير موجود.');
  await tx.query('SELECT id FROM employees WHERE id=$1 FOR UPDATE',[day.employee_id]);
  if ((await tx.query("SELECT id FROM attendance_import_conflicts WHERE employee_id=$1 AND work_date=$2 AND status='pending_review' LIMIT 1",[day.employee_id,day.date])).rows[0])
    throw new DomainError('ATTENDANCE_CONFLICT_PENDING',409,'احسم تعارض الاستيراد قبل اعتماد اليوم.');
  if ((await tx.query('SELECT id FROM attendance_payroll_approvals WHERE attendance_id=$1',[attendanceId])).rows[0])
    throw new DomainError('ATTENDANCE_ALREADY_APPROVED',409,'السجل اتعمد بالفعل.');
  if ((await tx.query('SELECT id FROM payroll_runs WHERE month=$1 LIMIT 1',[day.date.slice(0,7)])).rows[0])
    throw new DomainError('PAYROLL_MONTH_ALREADY_PREPARED',409,'الشهر له مسير بالفعل؛ راجع التصحيح المالي منفصلًا.');
  await tx.query(`INSERT INTO attendance_payroll_approvals
    (id,attendance_id,decision,absence_piasters,late_piasters,overtime_piasters,reason,operation_id,approved_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[actor.entityId,attendanceId,decision,absencePiasters,latePiasters,overtimePiasters,reason,actor.operationId,actor.userId]);
  for (const [kind,amount] of [['deduction',absencePiasters+latePiasters],['bonus',overtimePiasters]]) if (amount>0) {
    await tx.query(`INSERT INTO payroll_adjustments (id,employee_id,adjustment_date,kind,amount_piasters,reason,operation_id,created_by,created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())`,[randomUUID(),day.employee_id,day.date,kind,amount,`Attendance ${attendanceId}: ${reason}`,randomUUID(),actor.userId]);
  }
  await tx.query(`INSERT INTO audit_log (id,actor_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES ($1,$2,$3,'attendance.payroll.approved','attendance',$4,NOW(),$5::jsonb)`,[randomUUID(),actor.userId,actor.operationId,attendanceId,JSON.stringify(input)]);
  return {status:'applied',entityVersion:1,duplicate:false};
}

export async function saveAttendancePolicy(tx,actor,input) {
  if (actor?.role!=='admin' || actor.requiredPermission!=='payroll.manage') throw new DomainError('PAYROLL_FORBIDDEN',403,'إعداد الحضور للأدمن فقط.');
  const {employeeId=null,workDate=null,shiftStart,shiftEnd,graceMinutes,restDay=false}=input??{};
  const time=/^([01]\d|2[0-3]):[0-5]\d$/;
  if ((employeeId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(employeeId))
    || (workDate && (!/^\d{4}-\d{2}-\d{2}$/.test(workDate) || !Number.isFinite(Date.parse(workDate)) || new Date(workDate).toISOString().slice(0,10)!==workDate))
    || !time.test(shiftStart??'') || !time.test(shiftEnd??'') || shiftEnd<=shiftStart
    || !Number.isSafeInteger(graceMinutes) || graceMinutes<0 || graceMinutes>480 || typeof restDay!=='boolean')
    throw new DomainError('ATTENDANCE_POLICY_INVALID',400,'راجع مواعيد العمل وفترة السماح.');
  const scope=employeeId||workDate ? `${employeeId??'all'}:${workDate??'all'}` : 'company';
  await tx.query(`INSERT INTO attendance_policies (scope_key,employee_id,work_date,shift_start,shift_end,grace_minutes,rest_day,updated_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (scope_key) DO UPDATE SET shift_start=EXCLUDED.shift_start,
    shift_end=EXCLUDED.shift_end,grace_minutes=EXCLUDED.grace_minutes,rest_day=EXCLUDED.rest_day,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,
  [scope,employeeId,workDate,shiftStart,shiftEnd,graceMinutes,restDay,actor.userId]);
  await tx.query(`INSERT INTO audit_log (id,actor_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES ($1,$2,$3,'attendance.policy.saved','attendance_policy',$4,NOW(),$5::jsonb)`,[randomUUID(),actor.userId,actor.operationId,actor.entityId,JSON.stringify(input)]);
  return {status:'applied',entityVersion:1};
}

export async function getAttendancePolicy(tx,employeeId,date) {
  const row=(await tx.query(`SELECT shift_start,shift_end,grace_minutes,rest_day FROM attendance_policies
    WHERE (employee_id IS NULL OR employee_id=$1) AND (work_date IS NULL OR work_date=$2::date)
    ORDER BY ((employee_id IS NOT NULL)::int+(work_date IS NOT NULL)::int) DESC, (work_date IS NOT NULL) DESC LIMIT 1`,[employeeId,date])).rows[0];
  return {shiftStart:row?.shift_start??'09:00',shiftEnd:row?.shift_end??'17:00',graceMinutes:row?.grace_minutes??10,isWeeklyRest:row?.rest_day??false};
}
