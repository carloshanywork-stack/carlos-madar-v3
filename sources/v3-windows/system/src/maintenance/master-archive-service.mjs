import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const kinds = Object.freeze({ client: ['clients', 'directory.manage'], material: ['materials', 'finance.manage'], employee: ['employees', 'payroll.manage'] });

// Called inside the sync operation transaction. History and foreign keys remain intact.
export async function archiveMasterRecord(tx, actor, input) {
  const config = Object.hasOwn(kinds, input?.kind) ? kinds[input.kind] : null;
  if (!config || actor?.role !== 'admin' || actor.requiredPermission !== config[1] || !UUID.test(actor.userId ?? '') || !UUID.test(actor.entityId ?? '') || !UUID.test(actor.operationId ?? ''))
    throw new DomainError('ARCHIVE_FORBIDDEN', 403, 'الأرشفة متاحة للأدمن المخوّل فقط.');
  const reason = String(input.reason ?? '').trim();
  if (reason.length < 3 || reason.length > 500 || !Number.isSafeInteger(actor.baseVersion) || actor.baseVersion < 1)
    throw new DomainError('ARCHIVE_INVALID', 400, 'حدد سبب الأرشفة وإصدار السجل.');
  const [table] = config;
  const row = (await tx.query(`SELECT id,status,version FROM ${table} WHERE id=$1 FOR UPDATE`, [actor.entityId])).rows[0];
  if (!row) throw new DomainError('ARCHIVE_NOT_FOUND', 404, 'السجل غير موجود.');
  if (row.version !== actor.baseVersion) throw new DomainError('ARCHIVE_VERSION_CONFLICT', 409, 'السجل اتغير. حدّث البيانات أولًا.');
  if (row.status === 'archived') return { status: 'applied', entityVersion: row.version, duplicate: true };
  if (input.kind === 'employee') {
    // Employee exit settles wages and advances before archival.
    if (row.status !== 'inactive') throw new DomainError('EMPLOYEE_EXIT_REQUIRED', 409, 'أكمل تسوية نهاية الخدمة قبل أرشفة الموظف.');
    if (!(await tx.query("SELECT 1 FROM employee_exit_settlements WHERE employee_id=$1 AND status='closed'", [actor.entityId])).rows.length)
      throw new DomainError('EMPLOYEE_EXIT_REQUIRED', 409, 'أكمل تسوية نهاية الخدمة قبل أرشفة الموظف.');
    const open = await tx.query("SELECT 1 FROM custody_accounts WHERE employee_id=$1 AND status='active' LIMIT 1", [actor.entityId]);
    if (open.rows.length) throw new DomainError('ARCHIVE_OPEN_CUSTODY', 409, 'سوّي العهد المفتوحة أولًا.');
  }
  if (input.kind === 'material') {
    const open = await tx.query(`SELECT 1 FROM stock_movements WHERE material_id=$1 GROUP BY warehouse_id HAVING SUM(quantity_delta)<>0
      UNION ALL SELECT 1 FROM offcuts WHERE material_id=$1 AND status IN ('available','reserved','review') AND remaining_area>0
      UNION ALL SELECT 1 FROM workshop_material_issues WHERE material_id=$1 AND status='open' LIMIT 1`, [actor.entityId]);
    if (open.rows.length) throw new DomainError('ARCHIVE_STOCK_REMAINS', 409, 'سوّي الرصيد والبواقي والصرف المفتوح قبل أرشفة الخامة.');
  }
  const updated = (await tx.query(`UPDATE ${table} SET status='archived',version=version+1,updated_at=NOW() WHERE id=$1 RETURNING version`, [actor.entityId])).rows[0];
  await tx.query(`INSERT INTO audit_log (id,actor_id,operation_id,action,entity_type,entity_id,occurred_at,before_data,after_data)
    VALUES ($1,$2,$3,'master.archived',$4,$5,NOW(),$6::jsonb,$7::jsonb)`,
    [randomUUID(),actor.userId,actor.operationId,input.kind,actor.entityId,JSON.stringify({status:row.status,version:row.version}),JSON.stringify({status:'archived',version:updated.version,reason})]);
  return { status: 'applied', entityVersion: updated.version };
}
