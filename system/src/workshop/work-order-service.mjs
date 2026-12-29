import { randomUUID } from 'node:crypto';
import { productionProgress, requireCompleteProduction } from './production-tracking-service.mjs';
import { DomainError } from '../core/api-errors.mjs';
import {
  assertFullQuantityDelivery,
  assertUrgentChangeAuthorized,
  proposeCustomerHoldReschedule
} from '../core/v54-policy-enforcement.mjs';
import { cancelSalesInvoice, issueAutoNumberedSalesInvoice, ensureWalkInClient } from '../finance/sales-invoice-service.mjs';
import { issueWorkshopMaterials } from './material-issue-service.mjs';
import { releasePlanSources } from './saved-cut-plan-service.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const WORKER_APPS = new Set(['web', 'windows']);
const STAGES = new Set(['design', 'cut', 'assembly', 'finishing', 'packaging']);
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function cairoToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}

function parseScaledQuantity(value) {
  const raw = typeof value === 'number' ? String(value) : String(value ?? '').trim();
  if (!/^-?\d{1,14}(?:\.\d{1,4})?$/.test(raw)) return null;
  const negative = raw.startsWith('-');
  const unsigned = negative ? raw.slice(1) : raw;
  const [whole, fraction = ''] = unsigned.split('.');
  const scaled = BigInt(whole) * 10000n + BigInt((fraction + '0000').slice(0, 4));
  return negative ? -scaled : scaled;
}

function formatScaledQuantity(scaled) {
  const negative = scaled < 0n;
  const absolute = negative ? -scaled : scaled;
  const whole = absolute / 10000n;
  const fraction = (absolute % 10000n).toString().padStart(4, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

function validApprovalDate(value, field = 'invoiceDate') {
  if (typeof value !== 'string' || !DATE_RE.test(value)) {
    throw new DomainError('WORKSHOP_EXTRA_COST_DATE_INVALID', 400, 'تاريخ اعتماد المصروف الإضافي غير صالح.', { fieldNames: [field] });
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new DomainError('WORKSHOP_EXTRA_COST_DATE_INVALID', 400, 'تاريخ اعتماد المصروف الإضافي غير صالح.', { fieldNames: [field] });
  }
  return value;
}

function requireEntity(actor, entityType = 'workshop_order') {
  if (!actor || actor.entityType !== entityType || !UUID_RE.test(actor.operationId ?? '')
      || !UUID_RE.test(actor.entityId ?? '')) throw new DomainError('WORKSHOP_OPERATION_INVALID', 400, 'بيانات عملية الورشة مش صالحة.');
}

function requireWorker(actor) {
  requireEntity(actor);
  const admin=actor?.role==='admin' && ['web','windows','admin-android'].includes(actor.appCode);
  const supervisor=actor?.role==='operations' && UUID_RE.test(actor.employeeId ?? '') && WORKER_APPS.has(actor.appCode);
  if ((!admin && !supervisor) || actor.requiredPermission !== 'workshop.production' || !UUID_RE.test(actor.userId ?? '')
      || !UUID_RE.test(actor.deviceId ?? '')) {
    throw new DomainError('WORKSHOP_FORBIDDEN', 403, 'إجراءات الإنتاج متاحة لموظف الورشة المعتمد فقط.');
  }
}

function requireAdmin(actor) {
  requireEntity(actor);
  if (!actor || actor.role !== 'admin' || actor.requiredPermission !== 'workshop.production'
      || !UUID_RE.test(actor.userId ?? '') || !UUID_RE.test(actor.deviceId ?? '')
      || !['web', 'windows', 'admin-android'].includes(actor.appCode)) {
    throw new DomainError('WORKSHOP_FORBIDDEN', 403, 'مراجعة وتسليم أوامر الورشة متاح للأدمن المعتمد فقط.');
  }
}

function requirePlanner(actor) {
  requireEntity(actor);
  const allowedApps = actor && actor.role === 'admin' ? ['web', 'windows', 'admin-android'] : ['web', 'windows'];
  if (!actor || !['admin', 'operations'].includes(actor.role) || actor.requiredPermission !== 'workshop.production'
      || !UUID_RE.test(actor.userId ?? '') || !UUID_RE.test(actor.deviceId ?? '')
      || !allowedApps.includes(actor.appCode)) {
    throw new DomainError('WORKSHOP_FORBIDDEN', 403, 'تعديل مواعيد وأولوية الطلب متاح للمالك أو مسؤول الورشة فقط.');
  }
}

function validDeadlineDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) {
    throw new DomainError('WORKSHOP_DEADLINE_INVALID', 400, 'موعد التسليم لازم يكون تاريخًا صحيحًا.');
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new DomainError('WORKSHOP_DEADLINE_INVALID', 400, 'موعد التسليم لازم يكون تاريخًا صحيحًا.');
  }
  return value;
}

async function requireEmployee(tx, employeeId) {
  const result = await tx.query("SELECT id FROM employees WHERE id=$1 AND status='active' AND deleted_at IS NULL FOR SHARE", [employeeId]);
  if (!result.rows[0]) throw new DomainError('WORKER_INACTIVE', 409, 'ملف العامل غير نشط؛ مش ممكن تنفيذ أمر الورشة.');
}

async function audit(tx, actor, action, afterData, entityType = 'workshop_order') {
  await tx.query(`
    INSERT INTO audit_log (id, actor_id, device_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
    VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),$8::jsonb)
  `, [randomUUID(), actor.userId, actor.deviceId, actor.operationId, action, entityType, actor.entityId, JSON.stringify(afterData)]);
}

export async function listWorkerOrders(db, principal) {
  if (!principal || principal.role !== 'operations'
      || !Array.isArray(principal.permissionCodes) || !principal.permissionCodes.includes('workshop.production')
      || !UUID_RE.test(principal.userId ?? '') || !UUID_RE.test(principal.deviceId ?? '')
      || !principal.employeeId || !UUID_RE.test(principal.employeeId)
      || !WORKER_APPS.has(principal.appCode)) {
    throw new DomainError('WORKSHOP_FORBIDDEN', 403, 'قائمة أوامر التنفيذ متاحة لموظف الورشة أو الأدمن المعتمد فقط.');
  }
  if (!db || typeof db.query !== 'function') throw new TypeError('worker order list requires a database query adapter');
  const result = await db.query(`
    SELECT wo.id, wo.display_number, wo.status, wo.version, wo.received_at,
      wo.responsible_employee_id AS employee_id,
      wo.delivery_deadline::text AS delivery_deadline,
      wo.is_urgent,
      wo.on_hold,
      COALESCE(wo.accepted_scope->'stageNames','[]'::jsonb) AS stage_names,
      COALESCE(jsonb_agg(jsonb_build_object('description',qi.description,'quantity',qi.quantity::text,
        'components',COALESCE((SELECT jsonb_agg(jsonb_build_object('materialCode',m.code,'materialName',m.name,'dimensions',ic.dimensions)
          ORDER BY ic.display_position) FROM item_components ic JOIN materials m ON m.id=ic.material_id WHERE ic.quote_item_id=qi.id),'[]'::jsonb))
        ORDER BY qi.display_position) FILTER (WHERE qi.id IS NOT NULL),'[]'::jsonb) AS items,
      COALESCE((SELECT SUM(EXTRACT(EPOCH FROM (COALESCE(ws.ended_at,NOW())-ws.started_at)))
        FROM work_sessions ws WHERE ws.workshop_order_id=wo.id AND ws.status IN ('running','paused','ended')),0)::bigint AS work_seconds,
      EXISTS(SELECT 1 FROM work_sessions ws WHERE ws.workshop_order_id=wo.id AND ws.status='running') AS timer_running
    FROM workshop_orders wo
    JOIN quote_versions qv ON qv.id=wo.approved_quote_version_id AND qv.status='approved'
    LEFT JOIN quote_items qi ON qi.quote_version_id=qv.id
    WHERE wo.status IN ('approved','queued','in_progress','quality_review','ready')
      AND (wo.responsible_employee_id IS NULL OR wo.responsible_employee_id=$1 OR wo.status='queued')
    GROUP BY wo.id
    ORDER BY wo.is_urgent DESC,
      CASE wo.status WHEN 'in_progress' THEN 0 WHEN 'queued' THEN 1 ELSE 2 END,
      wo.delivery_deadline ASC NULLS LAST,
      wo.approved_at,
      wo.display_number
  `, [principal.employeeId]);
  return Object.freeze(result.rows.map((row) => {
    const items = row.items.map((item) => Object.freeze({
      description: item.description,
      quantity: item.quantity,
      components: Object.freeze((item.components ?? []).map((component) => {
        const dimensions = component.dimensions && typeof component.dimensions === 'object' && !Array.isArray(component.dimensions)
          ? Object.fromEntries(['widthMm', 'lengthMm', 'thicknessMm', 'partCount', 'dimensionUnit', 'sheetWidthMm', 'sheetLengthMm', 'partWidthMm', 'partLengthMm', 'partsPerProduct']
            .filter((key) => Object.hasOwn(component.dimensions, key))
            .map((key) => [key, component.dimensions[key]]))
          : {};
        return Object.freeze({ materialCode: component.materialCode, materialName: component.materialName, dimensions: Object.freeze(dimensions) });
      }))
    }));
    const stageNames = Array.isArray(row.stage_names) ? row.stage_names.filter((stage) => STAGES.has(stage)) : [];
    return Object.freeze({
      id: row.id, displayNumber: row.display_number, status: row.status, version: Number(row.version),
      receivedAt:row.received_at ?? null,
      assignedToCurrentWorker: row.employee_id === principal.employeeId,
      deliveryDeadline: row.delivery_deadline ?? null,
      isUrgent: row.is_urgent === true,
      onHold: row.on_hold === true,
      items: Object.freeze(items), stageNames: Object.freeze(stageNames),
      workSeconds: Number(row.work_seconds), timerRunning: row.timer_running
    });
  }));
}

export async function acceptWorkshopOrder(tx, actor) {
  requireWorker(actor);
  const result = await tx.query('SELECT id, status, responsible_employee_id,received_at FROM workshop_orders WHERE id=$1 FOR UPDATE', [actor.entityId]);
  const order = result.rows[0];
  if (!order || !['approved', 'queued'].includes(order.status)) throw new DomainError('WORKSHOP_ORDER_UNAVAILABLE', 409, 'أمر الورشة مش متاح للاستلام.');
  if (order.received_at) throw new DomainError('WORKSHOP_ORDER_ALREADY_RECEIVED',409,'الأمر اتسجل استلامه بالفعل.');
  const employeeId=order.responsible_employee_id ?? actor.employeeId;
  if (!UUID_RE.test(employeeId ?? '')) throw new DomainError('WORKSHOP_WORKER_REQUIRED',409,'عيّن عاملًا للأمر قبل الاستلام.');
  await requireEmployee(tx,employeeId);
  await tx.query(`UPDATE workshop_orders SET responsible_employee_id=$2,status='queued',received_at=NOW(),version=version+1 WHERE id=$1`, [actor.entityId, employeeId]);
  await audit(tx, actor, 'workshop.order.accepted', { employeeId, previousEmployeeId: order.responsible_employee_id });
  return Object.freeze({ status: 'applied', entityVersion: Number((await tx.query('SELECT version FROM workshop_orders WHERE id=$1', [actor.entityId])).rows[0].version) });
}

export async function startWorkshopOrder(tx,actor) {
  requireWorker(actor);
  const order=(await tx.query(`SELECT status,received_at,responsible_employee_id,approved_quote_version_id
    FROM workshop_orders WHERE id=$1 FOR UPDATE`,[actor.entityId])).rows[0];
  if (!order || order.status!=='queued' || !order.received_at || !order.responsible_employee_id) {
    throw new DomainError('WORKSHOP_ORDER_NOT_RECEIVED',409,'سجّل استلام الأمر وتعيين العامل قبل بدء التصنيع.');
  }
  await requireEmployee(tx,order.responsible_employee_id);
  const issues=await issueWorkshopMaterials(tx,actor,order.approved_quote_version_id);
  const updated=(await tx.query(`UPDATE workshop_orders SET status='in_progress',manufacturing_started_at=NOW(),version=version+1
    WHERE id=$1 RETURNING version`,[actor.entityId])).rows[0];
  await audit(tx,actor,'workshop.order.started',{materialIssues:issues});
  return {status:'applied',entityVersion:updated.version,materialIssues:issues};
}

export async function assignWorkshopOrder(tx, actor, request) {
  requireAdmin(actor);
  if (!request || typeof request !== 'object' || Array.isArray(request)
      || Object.keys(request).some((key) => !['workOrderId', 'employeeId'].includes(key))
      || request.workOrderId !== actor.entityId || !UUID_RE.test(request.employeeId ?? '')) {
    throw new DomainError('WORKSHOP_ASSIGNMENT_INVALID', 400, 'بيانات إسناد أمر الورشة غير صالحة.');
  }
  const prior = await tx.query(`SELECT after_data FROM audit_log WHERE operation_id=$1 AND action='workshop.order.assigned' LIMIT 1`, [actor.operationId]);
  if (prior.rows[0]) {
    const after = prior.rows[0].after_data ?? {};
    if (after.employeeId !== request.employeeId || after.workOrderId !== request.workOrderId) {
      throw new DomainError('WORKSHOP_OPERATION_REUSED', 409, 'معرّف الإسناد مستخدم بتفاصيل مختلفة.');
    }
    return Object.freeze({ status: 'applied', duplicate: true, workOrderId: actor.entityId, employeeId: request.employeeId, entityVersion: after.entityVersion });
  }
  await requireEmployee(tx, request.employeeId);
  const order = (await tx.query("SELECT id,status,responsible_employee_id AS employee_id,version FROM workshop_orders WHERE id=$1 FOR UPDATE", [actor.entityId])).rows[0];
  if (!order || !['approved', 'queued'].includes(order.status)) throw new DomainError('WORKSHOP_ORDER_UNAVAILABLE', 409, 'لا يمكن تغيير العامل بعد بدء تنفيذ الأمر.');
  const running = await tx.query("SELECT id FROM work_sessions WHERE workshop_order_id=$1 AND status='running' FOR SHARE", [actor.entityId]);
  if (running.rows.length) throw new DomainError('WORKSHOP_TIMER_ACTIVE', 409, 'أوقف مؤقت الأمر قبل تغيير العامل.');
  const updated = await tx.query(`UPDATE workshop_orders SET responsible_employee_id=$2,status='queued',version=version+1
    WHERE id=$1 AND version=$3 RETURNING version`, [actor.entityId, request.employeeId, order.version]);
  if (!updated.rows[0]) throw new DomainError('WORKSHOP_VERSION_CONFLICT', 409, 'أمر الورشة اتغير؛ حدّث القائمة.');
  await audit(tx, actor, 'workshop.order.assigned', {
    workOrderId: actor.entityId, employeeId: request.employeeId, previousEmployeeId: order.employee_id,
    entityVersion: updated.rows[0].version
  });
  return Object.freeze({ status: 'applied', duplicate: false, workOrderId: actor.entityId,
    employeeId: request.employeeId, entityVersion: updated.rows[0].version });
}

async function assignedOrder(tx, actor, { allowReady = false } = {}) {
  const result = await tx.query('SELECT id, status, responsible_employee_id, accepted_scope FROM workshop_orders WHERE id=$1 FOR UPDATE', [actor.entityId]);
  const order = result.rows[0];
  const allowed = allowReady ? ['in_progress', 'quality_review', 'ready'] : ['in_progress'];
  if (!order || !order.responsible_employee_id || !allowed.includes(order.status)) {
    throw new DomainError('WORKSHOP_ORDER_NOT_ASSIGNED', 409, 'أمر الورشة مش مسند للعامل الحالي أو حالته لا تسمح.');
  }
  return order;
}

export async function startWorkshopSession(tx, actor) {
  requireWorker(actor);
  const order = await assignedOrder(tx, actor);
  const running = await tx.query("SELECT id FROM work_sessions WHERE workshop_order_id=$1 AND status='running' FOR UPDATE", [actor.entityId]);
  if (running.rows.length) throw new DomainError('WORKSHOP_TIMER_ALREADY_RUNNING', 409, 'فيه مؤقت شغال بالفعل للأمر ده.');
  const sessionId = randomUUID();
  await tx.query(`INSERT INTO work_sessions (id, workshop_order_id, employee_id, started_at, status, operation_id)
    VALUES ($1,$2,$3,NOW(),'running',$4)`, [sessionId, actor.entityId, order.responsible_employee_id, actor.operationId]);
  await audit(tx, actor, 'workshop.session.started', { sessionId, status: 'running' }, 'work_session');
  return Object.freeze({ status: 'applied', sessionId, entityVersion: Number(order.version ?? 1) });
}

export async function pauseWorkshopSession(tx, actor) {
  requireWorker(actor);
  const order=await assignedOrder(tx, actor);
  const result = await tx.query("SELECT id FROM work_sessions WHERE workshop_order_id=$1 AND employee_id=$2 AND status='running' FOR UPDATE", [actor.entityId, order.responsible_employee_id]);
  if (!result.rows[0]) throw new DomainError('WORKSHOP_TIMER_NOT_RUNNING', 409, 'مافيش مؤقت شغال للعامل ده على الأمر.');
  await tx.query("UPDATE work_sessions SET status='paused',ended_at=NOW() WHERE id=$1", [result.rows[0].id]);
  await audit(tx, actor, 'workshop.session.paused', { sessionId: result.rows[0].id, status: 'paused' }, 'work_session');
  return Object.freeze({ status: 'applied', sessionId: result.rows[0].id, entityVersion: 1 });
}

export async function resumeWorkshopSession(tx, actor) {
  requireWorker(actor);
  const order=await assignedOrder(tx, actor);
  const running = await tx.query("SELECT id FROM work_sessions WHERE workshop_order_id=$1 AND status='running' FOR UPDATE", [actor.entityId]);
  if (running.rows.length) throw new DomainError('WORKSHOP_TIMER_ALREADY_RUNNING', 409, 'فيه مؤقت شغال بالفعل للأمر ده.');
  const paused = await tx.query("SELECT id FROM work_sessions WHERE workshop_order_id=$1 AND employee_id=$2 AND status='paused' ORDER BY ended_at DESC LIMIT 1 FOR UPDATE", [actor.entityId, order.responsible_employee_id]);
  if (!paused.rows[0]) throw new DomainError('WORKSHOP_TIMER_NOT_PAUSED', 409, 'مافيش جلسة متوقفة للعامل ده عشان يستأنفها.');
  const sessionId = randomUUID();
  await tx.query(`INSERT INTO work_sessions (id, workshop_order_id, employee_id, started_at, status, operation_id)
    VALUES ($1,$2,$3,NOW(),'running',$4)`, [sessionId, actor.entityId, order.responsible_employee_id, actor.operationId]);
  await audit(tx, actor, 'workshop.session.resumed', { previousSessionId: paused.rows[0].id, sessionId }, 'work_session');
  return Object.freeze({ status: 'applied', sessionId, entityVersion: 1 });
}

function validateStageName(value) {
  if (typeof value !== 'string' || !STAGES.has(value)) throw new DomainError('WORKSHOP_STAGE_INVALID', 400, 'مرحلة الإنتاج مش معتمدة.');
  return value;
}

export async function startWorkshopStage(tx, actor, request) {
  requireWorker(actor);
  const stageName = validateStageName(request?.stageName);
  const order = await assignedOrder(tx, actor);
  const allowed = Array.isArray(order.accepted_scope?.stageNames) ? order.accepted_scope.stageNames : [];
  if (!allowed.includes(stageName)) throw new DomainError('WORKSHOP_STAGE_OUT_OF_SCOPE', 409, 'المرحلة دي مش ضمن نطاق التصنيع المعتمد.');
  const latest = await tx.query(`SELECT action FROM stage_logs WHERE workshop_order_id=$1 AND stage_name=$2
    ORDER BY occurred_at DESC, id DESC LIMIT 1 FOR UPDATE`, [actor.entityId, stageName]);
  if (latest.rows[0] && !['completed', 'reopened'].includes(latest.rows[0].action)) {
    throw new DomainError('WORKSHOP_STAGE_ALREADY_ACTIVE', 409, 'المرحلة دي بدأت بالفعل ولسه ما خلصتش.');
  }
  await tx.query(`INSERT INTO stage_logs (id, workshop_order_id, employee_id, stage_name, action, occurred_at, operation_id)
    VALUES ($1,$2,$3,$4,'started',NOW(),$5)`, [randomUUID(), actor.entityId, order.responsible_employee_id, stageName, actor.operationId]);
  await audit(tx, actor, 'workshop.stage.started', { stageName }, 'stage_log');
  return Object.freeze({ status: 'applied', entityVersion: Number(order.version ?? 1) });
}

export async function completeWorkshopStage(tx, actor, request) {
  requireWorker(actor);
  const stageName = validateStageName(request?.stageName);
  const order = await assignedOrder(tx, actor);
  const allowed = Array.isArray(order.accepted_scope?.stageNames) ? order.accepted_scope.stageNames : [];
  if (!allowed.includes(stageName)) throw new DomainError('WORKSHOP_STAGE_OUT_OF_SCOPE', 409, 'المرحلة دي مش ضمن نطاق التصنيع المعتمد.');
  const latest = await tx.query(`SELECT action FROM stage_logs WHERE workshop_order_id=$1 AND stage_name=$2
    ORDER BY occurred_at DESC, id DESC LIMIT 1 FOR UPDATE`, [actor.entityId, stageName]);
  if (!latest.rows[0] || !['started', 'resumed'].includes(latest.rows[0].action)) {
    throw new DomainError('WORKSHOP_STAGE_NOT_ACTIVE', 409, 'ابدأ المرحلة قبل تسجيل انتهائها.');
  }
  await tx.query(`INSERT INTO stage_logs (id, workshop_order_id, employee_id, stage_name, action, occurred_at, operation_id)
    VALUES ($1,$2,$3,$4,'completed',NOW(),$5)`, [randomUUID(), actor.entityId, order.responsible_employee_id, stageName, actor.operationId]);
  await audit(tx, actor, 'workshop.stage.completed', { stageName }, 'stage_log');
  return Object.freeze({ status: 'applied', entityVersion: Number(order.version ?? 1) });
}

export async function completeWorkshopOrder(tx, actor) {
  requireWorker(actor);
  const order = await assignedOrder(tx, actor);
  const running = await tx.query("SELECT id FROM work_sessions WHERE workshop_order_id=$1 AND status='running' FOR UPDATE", [actor.entityId]);
  if (running.rows.length) throw new DomainError('WORKSHOP_TIMER_ACTIVE', 409, 'وقّف المؤقت قبل إنهاء التصنيع.');
  const requiredStages = Array.isArray(order.accepted_scope?.stageNames) ? order.accepted_scope.stageNames : [];
  if (!requiredStages.length || requiredStages.some((stage) => !STAGES.has(stage))) {
    throw new DomainError('WORKSHOP_STAGE_SCOPE_REQUIRED', 409, 'الأدمن لازم يثبت مراحل التصنيع المطلوبة في النطاق المعتمد.');
  }
  for (const stage of requiredStages) {
    const latest = await tx.query(`SELECT action FROM stage_logs WHERE workshop_order_id=$1 AND stage_name=$2
      ORDER BY occurred_at DESC, id DESC LIMIT 1`, [actor.entityId, stage]);
    if (latest.rows[0]?.action !== 'completed') throw new DomainError('WORKSHOP_STAGES_INCOMPLETE', 409, 'فيه مراحل تصنيع لسه ما اتسجلش انتهاؤها.');
  }
  const updated = await tx.query("UPDATE workshop_orders SET status='quality_review',version=version+1 WHERE id=$1 AND status='in_progress' RETURNING version", [actor.entityId]);
  if (!updated.rows[0]) throw new DomainError('WORKSHOP_ORDER_STATE_CHANGED', 409, 'حالة أمر الورشة اتغيرت.');
  await audit(tx, actor, 'workshop.order.quality_requested', { employeeId: order.responsible_employee_id, completedStages: requiredStages });
  return Object.freeze({ status: 'applied', entityVersion: Number(updated.rows[0].version) });
}

async function requireQualityPhoto(tx, orderId, fileId = null) {
  if (fileId !== null && !UUID_RE.test(fileId)) {
    throw new DomainError('WORKSHOP_DELIVERY_INVALID', 400, 'معرّف صورة الجودة غير صالح.');
  }
  const photo = (await tx.query(`
    SELECT f.id FROM file_links l JOIN files f ON f.id=l.file_id
    WHERE l.entity_type='workshop_order' AND l.entity_id=$1 AND l.role='quality_final'
      AND l.deleted_at IS NULL AND f.scan_state='accepted' AND f.byte_size>0
      AND f.mime_type IN ('image/jpeg','image/png','image/webp')
      AND ($2::uuid IS NULL OR f.id=$2)
      AND EXISTS (SELECT 1 FROM file_locations fl WHERE fl.file_id=f.id
        AND fl.status='verified' AND fl.verified_sha256=f.sha256)
    ORDER BY l.created_at DESC,l.id LIMIT 1 FOR SHARE OF f,l
  `, [orderId, fileId])).rows[0];
  if (!photo) throw new DomainError('WORKSHOP_QUALITY_PHOTO_REQUIRED', 409, 'اربط صورة جودة نهائية محفوظة ومراجعة بأمر الورشة أولًا.');
  return photo.id;
}

export async function decideWorkshopQuality(tx, actor, request) {
  requirePlanner(actor);
  if (!request || Object.keys(request).some(k => !['decision','photoFileId','reason'].includes(k))
      || !['approved','rework'].includes(request.decision)
      || typeof request.reason !== 'string' || request.reason.trim().length < 3 || request.reason.length > 500) {
    throw new DomainError('WORKSHOP_QUALITY_INVALID', 400, 'حدد قرار الجودة وسببه.');
  }
  const prior = (await tx.query('SELECT * FROM workshop_quality_decisions WHERE operation_id=$1', [actor.operationId])).rows[0];
  if (prior) {
    if (prior.workshop_order_id !== actor.entityId || prior.decided_by !== actor.userId
        || prior.decision !== request.decision || prior.reason !== request.reason.trim()
        || (request.photoFileId && prior.photo_file_id !== request.photoFileId)) {
      throw new DomainError('WORKSHOP_OPERATION_REUSED', 409, 'معرّف قرار الجودة مستخدم بتفاصيل مختلفة.');
    }
    return Object.freeze({ status:'applied', duplicate:true, decisionId:prior.id });
  }
  const order = (await tx.query('SELECT status,accepted_scope,manufacturing_started_at FROM workshop_orders WHERE id=$1 FOR UPDATE', [actor.entityId])).rows[0];
  if (!order || !['quality_review','ready'].includes(order.status)) {
    throw new DomainError('WORKSHOP_QUALITY_NOT_PENDING', 409, 'الأمر مش في مرحلة مراجعة الجودة.');
  }
  if (request.decision==='approved' && order.manufacturing_started_at) await requireCompleteProduction(tx,actor.entityId);
  if (request.decision==='rework' && order.manufacturing_started_at) {
    const open=(await tx.query(`SELECT 1 FROM workshop_production_events e WHERE e.workshop_order_id=$1 AND e.kind='rework_open'
      AND NOT EXISTS(SELECT 1 FROM workshop_production_events c WHERE c.cycle_id=e.cycle_id AND c.kind='rework_close') LIMIT 1`,[actor.entityId])).rows[0];
    if(!open) throw new DomainError('WORKSHOP_REWORK_CYCLE_REQUIRED',409,'سجل المنتج والكمية المتأثرة وافتح دورة إعادة تصنيع أولًا.');
  }
  const photo = request.decision === 'approved' ? await requireQualityPhoto(tx, actor.entityId, request.photoFileId ?? null) : null;
  const id = randomUUID();
  await tx.query(`INSERT INTO workshop_quality_decisions
    (id,workshop_order_id,decision,photo_file_id,reason,decided_by,operation_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7)`, [id,actor.entityId,request.decision,photo,request.reason.trim(),actor.userId,actor.operationId]);
  const next = request.decision === 'approved' ? 'ready' : 'in_progress';
  if (next === 'in_progress') {
    for (const stage of order.accepted_scope?.stageNames ?? []) {
      if (!STAGES.has(stage)) throw new DomainError('WORKSHOP_STAGE_INVALID', 409, 'مرحلة الإنتاج غير صالحة.');
      await tx.query(`INSERT INTO stage_logs (id,workshop_order_id,employee_id,stage_name,action,occurred_at,operation_id)
        SELECT $1,id,responsible_employee_id,$2,'reopened',NOW(),$3 FROM workshop_orders WHERE id=$4`,
      [randomUUID(),stage,randomUUID(),actor.entityId]);
    }
  }
  const updated = (await tx.query('UPDATE workshop_orders SET status=$2,version=version+1 WHERE id=$1 RETURNING version', [actor.entityId,next])).rows[0];
  await audit(tx, actor, 'workshop.quality.decided', { decision:request.decision, photoFileId:photo, reason:request.reason.trim(), decisionId:id });
  return Object.freeze({ status:'applied', duplicate:false, decisionId:id, entityVersion:updated.version });
}

export async function submitWorkshopExtraCost(tx, actor, request) {
  requireWorker(actor);
  if (!request || typeof request !== 'object' || Array.isArray(request)
      || Object.keys(request).some((key) => !['category', 'amountPiasters'].includes(key))
      || typeof request.category !== 'string' || request.category.trim().length < 2 || request.category.length > 80
      || !Number.isSafeInteger(request.amountPiasters) || request.amountPiasters < 0) {
    throw new DomainError('WORKSHOP_EXTRA_COST_INVALID', 400, 'بيانات المصروف الإضافي مش صالحة.');
  }
  await assignedOrder(tx, actor, { allowReady: true });
  await tx.query(`INSERT INTO order_extra_costs (id, workshop_order_id, category, amount_piasters, entered_by, occurred_at, operation_id)
    VALUES ($1,$2,$3,$4,$5,NOW(),$6)`, [randomUUID(), actor.entityId, request.category.trim(), request.amountPiasters, actor.userId, actor.operationId]);
  await audit(tx, actor, 'workshop.extra-cost.submitted', { category: request.category.trim(), amountPiasters: request.amountPiasters, pendingAdminReview: true }, 'order_extra_cost');
  return Object.freeze({ status: 'applied', entityVersion: 1 });
}

export async function approveWorkshopExtraCost(tx, actor, request) {
  requireEntity(actor, 'order_extra_cost');
  if (!actor || actor.role !== 'admin' || actor.requiredPermission !== 'finance.manage'
      || !UUID_RE.test(actor.userId ?? '') || !UUID_RE.test(actor.deviceId ?? '')
      || !['web', 'windows', 'admin-android'].includes(actor.appCode)) {
    throw new DomainError('WORKSHOP_FORBIDDEN', 403, 'اعتماد المصروفات الإضافية متاح للأدمن المالي المعتمد فقط.');
  }
  if (!request || typeof request !== 'object' || Array.isArray(request)
      || Object.keys(request).some((key) => !['extraCostId', 'customerSharePiasters', 'invoiceDate', 'dueDate'].includes(key))) {
    throw new DomainError('WORKSHOP_EXTRA_COST_INVALID', 400, 'بيانات اعتماد المصروف الإضافي مش صالحة.');
  }
  const extraCostId = request.extraCostId ?? actor.entityId;
  if (!UUID_RE.test(extraCostId ?? '') || extraCostId !== actor.entityId) {
    throw new DomainError('WORKSHOP_EXTRA_COST_INVALID', 400, 'معرّف المصروف الإضافي غير صالح.');
  }
  const customerSharePiasters = request.customerSharePiasters === undefined ? 0 : request.customerSharePiasters;
  if (!Number.isSafeInteger(customerSharePiasters) || customerSharePiasters < 0) {
    throw new DomainError('WORKSHOP_EXTRA_COST_INVALID', 400, 'نصيب العميل لازم يكون مبلغًا صحيحًا غير سالب.');
  }
  const invoiceDate = request.invoiceDate === undefined ? cairoToday() : validApprovalDate(request.invoiceDate, 'invoiceDate');
  const dueDate = request.dueDate === undefined || request.dueDate === null ? null : validApprovalDate(request.dueDate, 'dueDate');
  if (dueDate && dueDate < invoiceDate) {
    throw new DomainError('WORKSHOP_EXTRA_COST_DATE_INVALID', 400, 'تاريخ الاستحقاق ما ينفعش يسبق تاريخ الاعتماد.', { fieldNames: ['dueDate'] });
  }

  const costRes = await tx.query(`
    SELECT oec.id, oec.workshop_order_id, oec.category, oec.amount_piasters::text AS amount_piasters,
       oec.approved_by, oec.rejected_by, oec.occurred_at,
      wo.display_number AS work_order_number, wo.status AS order_status,
      qv.id AS quote_version_id, q.id AS quotation_id, q.display_number AS quotation_number, q.client_id
    FROM order_extra_costs oec
    JOIN workshop_orders wo ON wo.id=oec.workshop_order_id
    JOIN quote_versions qv ON qv.id=wo.approved_quote_version_id
    JOIN quotations q ON q.id=qv.quotation_id
    WHERE oec.id=$1
    FOR UPDATE OF oec, wo
  `, [extraCostId]);
  const cost = costRes.rows[0];
  if (!cost) throw new DomainError('WORKSHOP_EXTRA_COST_NOT_FOUND', 404, 'المصروف الإضافي مش موجود.');
  const amountPiasters = Number(cost.amount_piasters);
  if (customerSharePiasters > amountPiasters) {
    throw new DomainError('WORKSHOP_EXTRA_COST_SPLIT_INVALID', 400, 'نصيب العميل ما ينفعش يزيد على قيمة المصروف الإضافي.');
  }
  if (cost.order_status === 'cancelled') {
    throw new DomainError('WORKSHOP_ORDER_CANCELLED', 409, 'أمر الورشة ملغي؛ مش ممكن اعتماد مصروف إضافي عليه.');
  }
  if (cost.rejected_by) {
    throw new DomainError('WORKSHOP_EXTRA_COST_ALREADY_REJECTED', 409, 'المصروف الإضافي مرفوض؛ لا يمكن اعتماده بعد الرفض.');
  }

  if (cost.approved_by) {
    const auditRes = await tx.query(`
      SELECT after_data FROM audit_log
      WHERE entity_type='order_extra_cost' AND entity_id=$1 AND action='workshop.extra-cost.approved'
      ORDER BY occurred_at DESC LIMIT 1
    `, [extraCostId]);
    const previous = auditRes.rows[0]?.after_data ?? {};
    const invoiceId = previous.additionalInvoiceId ?? null;
    let documentNumber = previous.additionalInvoiceDocumentNumber ?? null;
    if (invoiceId && !documentNumber) {
      const invoiceRes = await tx.query('SELECT document_number FROM invoices WHERE id=$1', [invoiceId]);
      documentNumber = invoiceRes.rows[0]?.document_number ?? null;
    }
    if (Number(previous.customerSharePiasters ?? 0) === customerSharePiasters) {
      const details = {
        status: 'applied', duplicate: true, entityVersion: 1, extraCostId,
        workOrderId: cost.workshop_order_id, workOrderNumber: cost.work_order_number,
        amountPiasters: Number(previous.amountPiasters ?? amountPiasters),
        companySharePiasters: Number(previous.companySharePiasters ?? amountPiasters - customerSharePiasters),
        customerSharePiasters: Number(previous.customerSharePiasters ?? customerSharePiasters),
        costLoadedPiasters: Number(previous.amountPiasters ?? amountPiasters),
        profitImpactPiasters: -(Number(previous.companySharePiasters ?? amountPiasters - customerSharePiasters)),
        additionalInvoiceId: invoiceId, additionalInvoiceDocumentNumber: documentNumber,
        additionalInvoicePdfPath: invoiceId ? `/api/v3/sales/invoices/${invoiceId}/pdf` : null
      };
      return Object.freeze({ ...details, details });
    }
    throw new DomainError('WORKSHOP_EXTRA_COST_ALREADY_APPROVED', 409, 'المصروف الإضافي معتمد بالفعل بتوزيع مختلف؛ اعمل تسوية منفصلة.');
  }

  const companySharePiasters = amountPiasters - customerSharePiasters;
  let additionalInvoiceId = null;
  let additionalInvoiceDocumentNumber = null;
  if (customerSharePiasters > 0) {
    const clientId = cost.client_id ?? await ensureWalkInClient(tx);
    if (!cost.client_id) await tx.query('UPDATE quotations SET client_id=$2 WHERE id=$1', [cost.quotation_id, clientId]);
    const invoice = await issueAutoNumberedSalesInvoice(tx, actor, {
      invoiceDate, dueDate, clientId,
      items: [{ description: `تكلفة إضافية معتمدة — ${cost.category}`, quantity: '1.0000', unitPricePiasters: customerSharePiasters }]
    }, {
      source: 'extra_cost',
      quotationId: cost.quotation_id,
      quoteVersionId: cost.quote_version_id,
      workOrderId: cost.workshop_order_id,
      extraCostId
    });
    additionalInvoiceId = invoice.invoiceId;
    additionalInvoiceDocumentNumber = invoice.documentNumber;
  }

  await tx.query('UPDATE order_extra_costs SET approved_by=$2 WHERE id=$1', [extraCostId, actor.userId]);
  await tx.query(`
    INSERT INTO audit_log (id, actor_id, device_id, operation_id, action, entity_type, entity_id, occurred_at, before_data, after_data)
    VALUES ($1,$2,$3,$4,'workshop.extra-cost.approved','order_extra_cost',$5,NOW(),$6::jsonb,$7::jsonb)
  `, [randomUUID(), actor.userId, actor.deviceId, actor.operationId, extraCostId,
    JSON.stringify({ approvedBy: null }),
    JSON.stringify({
      workOrderId: cost.workshop_order_id, amountPiasters,
      customerSharePiasters, companySharePiasters, costLoadedPiasters: amountPiasters,
      profitImpactPiasters: -companySharePiasters,
      additionalInvoiceId, additionalInvoiceDocumentNumber,
      invoiceIncreasePiasters: customerSharePiasters,
      costRecoveryFromCustomerPiasters: customerSharePiasters,
      chargeMode: customerSharePiasters === 0 ? 'company' : (companySharePiasters === 0 ? 'customer' : 'split')
    })]);
  await tx.query(`
    INSERT INTO audit_log (id, actor_id, device_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
    VALUES ($1,$2,$3,$4,'workshop.order.cost-impact','workshop_order',$5,NOW(),$6::jsonb)
  `, [randomUUID(), actor.userId, actor.deviceId, actor.operationId, cost.workshop_order_id,
    JSON.stringify({
      extraCostId, amountPiasters, customerSharePiasters, companySharePiasters,
      profitImpactPiasters: -companySharePiasters, additionalInvoiceId
    })]);

  const details = {
    status: 'applied', duplicate: false, entityVersion: 1, extraCostId,
    workOrderId: cost.workshop_order_id, workOrderNumber: cost.work_order_number,
    amountPiasters, companySharePiasters, customerSharePiasters,
    costLoadedPiasters: amountPiasters,
    profitImpactPiasters: -companySharePiasters,
    chargeMode: customerSharePiasters === 0 ? 'company' : (companySharePiasters === 0 ? 'customer' : 'split'),
    additionalInvoiceId, additionalInvoiceDocumentNumber,
    additionalInvoicePdfPath: additionalInvoiceId ? `/api/v3/sales/invoices/${additionalInvoiceId}/pdf` : null
  };
  return Object.freeze({ ...details, details });
}

export async function rejectWorkshopExtraCost(tx, actor, request) {
  requireEntity(actor, 'order_extra_cost');
  if (!actor || actor.role !== 'admin' || actor.requiredPermission !== 'finance.manage'
      || !UUID_RE.test(actor.userId ?? '') || !UUID_RE.test(actor.deviceId ?? '')
      || !['web', 'windows', 'admin-android'].includes(actor.appCode)) {
    throw new DomainError('WORKSHOP_FORBIDDEN', 403, 'رفض المصروفات الإضافية متاح للأدمن المالي المعتمد فقط.');
  }
  if (!request || typeof request !== 'object' || Array.isArray(request)
      || Object.keys(request).some((key) => !['extraCostId', 'reason'].includes(key))
      || request.extraCostId !== actor.entityId || typeof request.reason !== 'string'
      || request.reason.trim().length < 2 || request.reason.length > 500) {
    throw new DomainError('WORKSHOP_EXTRA_COST_INVALID', 400, 'سبب رفض المصروف مطلوب.');
  }
  const prior = await tx.query(`SELECT after_data FROM audit_log WHERE operation_id=$1 AND action='workshop.extra-cost.rejected' LIMIT 1`, [actor.operationId]);
  if (prior.rows[0]) {
    const after = prior.rows[0].after_data ?? {};
    if (after.extraCostId !== actor.entityId || after.reason !== request.reason.trim()) {
      throw new DomainError('WORKSHOP_OPERATION_REUSED', 409, 'معرّف الرفض مستخدم بتفاصيل مختلفة.');
    }
    return Object.freeze({ status: 'applied', duplicate: true, extraCostId: actor.entityId, entityVersion: 1 });
  }
  const cost = (await tx.query('SELECT id,approved_by,rejected_by FROM order_extra_costs WHERE id=$1 FOR UPDATE', [actor.entityId])).rows[0];
  if (!cost) throw new DomainError('WORKSHOP_EXTRA_COST_NOT_FOUND', 404, 'المصروف الإضافي مش موجود.');
  if (cost.approved_by) throw new DomainError('WORKSHOP_EXTRA_COST_ALREADY_APPROVED', 409, 'المصروف معتمد ولا يمكن رفضه؛ استخدم تسوية منفصلة.');
  if (cost.rejected_by) throw new DomainError('WORKSHOP_EXTRA_COST_ALREADY_REJECTED', 409, 'المصروف مرفوض بالفعل.');
  await tx.query(`UPDATE order_extra_costs SET rejected_by=$2,rejected_at=NOW(),rejection_reason=$3 WHERE id=$1`,
    [actor.entityId, actor.userId, request.reason.trim()]);
  await audit(tx, actor, 'workshop.extra-cost.rejected', { extraCostId: actor.entityId, reason: request.reason.trim() }, 'order_extra_cost');
  return Object.freeze({ status: 'applied', duplicate: false, extraCostId: actor.entityId, entityVersion: 1 });
}

export async function confirmWorkshopDelivery(tx, actor, request) {
  requireAdmin(actor);
  if (!request || typeof request !== 'object' || Array.isArray(request)
      || Object.keys(request).some((key) => !['deliveredQuantity', 'deliveredItems', 'customerAccepted', 'evidenceFileId', 'requireQualityPhoto', 'shipment'].includes(key))
      || typeof request.customerAccepted !== 'boolean') {
    throw new DomainError('WORKSHOP_DELIVERY_INVALID', 400, 'بيانات تأكيد التسليم مش صالحة.');
  }
  const quantity = typeof request.deliveredQuantity === 'number' ? String(request.deliveredQuantity) : request.deliveredQuantity;
  if (typeof quantity !== 'string' || !/^\d{1,10}(?:\.\d{1,4})?$/.test(quantity) || Number(quantity) < 0) {
    throw new DomainError('WORKSHOP_DELIVERY_INVALID', 400, 'كمية التسليم لازم تكون غير سالبة وبحد أقصى أربع منازل عشرية.');
  }
  let requestedPhotoId = null;
  if (request.evidenceFileId !== undefined && request.evidenceFileId !== null && request.evidenceFileId !== '') {
    if (!UUID_RE.test(request.evidenceFileId)) {
      throw new DomainError('WORKSHOP_DELIVERY_INVALID', 400, 'معرّف صورة الجودة غير صالح.');
    }
    requestedPhotoId = request.evidenceFileId;
  }
  const orderResult = await tx.query(
    "SELECT id,status,responsible_employee_id,approved_quote_version_id,accepted_scope,manufacturing_started_at FROM workshop_orders WHERE id=$1 FOR UPDATE",
    [actor.entityId]
  );
  const order = orderResult.rows[0];
  if (!order || order.status !== 'ready') throw new DomainError('WORKSHOP_ORDER_NOT_READY', 409, 'أمر الورشة لازم يكون جاهز قبل التسليم.');
  if (order.manufacturing_started_at) {
    await requireCompleteProduction(tx,actor.entityId);
    const open=(await tx.query("SELECT 1 FROM workshop_material_issues WHERE workshop_order_id=$1 AND status='open' LIMIT 1",[actor.entityId])).rows[0];
    if(open) throw new DomainError('WORKSHOP_MATERIALS_UNRECONCILED',409,'سوّي صرف الخامات والبواقي قبل التسليم.');
  }
  const quantityInfo = (await tx.query(`
    SELECT COALESCE((SELECT SUM(qi.quantity) FROM quote_items qi WHERE qi.quote_version_id=$1), 0)::text AS ordered,
           COALESCE((SELECT SUM(wco.quantity_delta) FROM workshop_change_orders wco
                     WHERE wco.workshop_order_id=$2 AND wco.status='approved'), 0)::text AS approved_delta
  `, [order.approved_quote_version_id, actor.entityId])).rows[0];
  let orderedScaled = parseScaledQuantity(quantityInfo?.ordered) ?? 0n;
  if (orderedScaled <= 0n) {
    orderedScaled = parseScaledQuantity(order.accepted_scope?.quantity) ?? 0n;
  }
  if (orderedScaled <= 0n) {
    throw new DomainError('WORKSHOP_ORDER_QUANTITY_REQUIRED', 409, 'كمية الطلب غير محددة؛ راجع عرض السعر المعتمد قبل التسليم.');
  }
  const approvedDeltaScaled = parseScaledQuantity(quantityInfo?.approved_delta) ?? 0n;
  const requiredScaled = orderedScaled + approvedDeltaScaled;
  if (requiredScaled <= 0n) {
    throw new DomainError('WORKSHOP_ORDER_QUANTITY_INVALID', 409, 'تعديلات الطلب المعتمدة جعلت الكمية المطلوبة غير موجبة.');
  }
  const requiredQuantity = formatScaledQuantity(requiredScaled);
  const deliveryCheck = assertFullQuantityDelivery({
    orderedQuantity: Number(requiredQuantity),
    deliveredQuantity: Number(quantity),
    approvedAdjustedQuantity: Number(requiredQuantity)
  });
  const progress = await productionProgress(tx, actor.entityId);
  if (progress.unmapped) throw new DomainError('WORKSHOP_DELIVERY_SCOPE', 409, 'اربط تعديلات الكميات بالمنتجات قبل التسليم.');
  let deliveredItems = [];
  if (progress.items.length) {
    const supplied = request.deliveredItems ?? (progress.items.length === 1
      ? [{ quoteItemId: progress.items[0].id, quantity }] : null);
    if (!Array.isArray(supplied) || supplied.length !== progress.items.length)
      throw new DomainError('WORKSHOP_DELIVERY_ITEMS_REQUIRED', 409, 'سجل الكمية المسلّمة لكل منتج على حدة.');
    const seen = new Set(); let total = 0n;
    for (const entry of supplied) {
      const item = progress.items.find(i => i.id === entry?.quoteItemId);
      const actual = parseScaledQuantity(entry?.quantity), required = item && parseScaledQuantity(item.required);
      if (!item || seen.has(item.id) || actual === null || actual < 0n || required === null)
        throw new DomainError('WORKSHOP_DELIVERY_ITEMS_INVALID', 400, 'بيانات تسليم المنتجات غير صالحة أو مكررة.');
      if (actual < required) throw new DomainError('WORKSHOP_DELIVERY_ITEM_INCOMPLETE', 409, 'لا يمكن تسليم الطلب قبل اكتمال كل منتج.');
      seen.add(item.id); total += actual;
      deliveredItems.push({ quoteItemId: item.id, required: item.required, quantity: formatScaledQuantity(actual) });
    }
    if (total !== parseScaledQuantity(quantity)) throw new DomainError('WORKSHOP_DELIVERY_ITEMS_TOTAL', 400, 'إجمالي كميات المنتجات لا يطابق كمية التسليم.');
  } else if (request.deliveredItems !== undefined) {
    throw new DomainError('WORKSHOP_DELIVERY_ITEMS_INVALID', 400, 'لا توجد بنود معتمدة لتفصيل التسليم.');
  }
  const quality = (await tx.query(`SELECT decision,photo_file_id FROM workshop_quality_decisions
    WHERE workshop_order_id=$1 ORDER BY decided_at DESC,id DESC LIMIT 1`, [actor.entityId])).rows[0];
  if (!quality || quality.decision !== 'approved') {
    throw new DomainError('WORKSHOP_QUALITY_APPROVAL_REQUIRED', 409, 'اعتمد مراجعة الجودة قبل التسليم.');
  }
  if (requestedPhotoId && requestedPhotoId !== quality.photo_file_id) {
    throw new DomainError('WORKSHOP_QUALITY_PHOTO_MISMATCH', 409, 'الصورة المحددة مش صورة الجودة المعتمدة.');
  }
  const evidenceFileId = await requireQualityPhoto(tx, actor.entityId, quality.photo_file_id);
  const shipment = request.shipment ?? { method: 'pickup' };
  if (!shipment || !['pickup','carrier'].includes(shipment.method) ||
      (shipment.method === 'carrier' && (
        typeof shipment.carrierName !== 'string' || !shipment.carrierName.trim() || shipment.carrierName.length > 200 ||
        !Number.isSafeInteger(shipment.costPiasters) || shipment.costPiasters < 0 ||
        !Number.isSafeInteger(shipment.collectedPiasters) || shipment.collectedPiasters < 0 ||
        (shipment.trackingNumber != null && (typeof shipment.trackingNumber !== 'string' || shipment.trackingNumber.length > 200))
      ))) throw new DomainError('WORKSHOP_SHIPMENT_INVALID', 400, 'بيانات شركة الشحن والتكلفة والمبلغ المحصل مطلوبة.');
  const deliveryId = randomUUID();
  await tx.query(`INSERT INTO deliveries (id, workshop_order_id, delivered_by, accepted_by, delivered_at, accepted_at, delivered_quantity, evidence_file_id, operation_id)
    VALUES ($1,$2,$3,$4,NOW(),CASE WHEN $5 THEN NOW() ELSE NULL END,$6,$7,$8)`,
  [deliveryId, actor.entityId, actor.userId, request.customerAccepted ? actor.userId : null, request.customerAccepted, quantity, evidenceFileId, actor.operationId]);
  for (const item of deliveredItems) await tx.query(`INSERT INTO delivery_items
    (delivery_id,quote_item_id,required_quantity,delivered_quantity) VALUES ($1,$2,$3,$4)`,
    [deliveryId,item.quoteItemId,item.required,item.quantity]);
  if (shipment.method === 'carrier') await tx.query(`INSERT INTO workshop_shipment_details
    (delivery_id,carrier_name,cost_piasters,collected_piasters,tracking_number,recorded_by)
    VALUES ($1,$2,$3,$4,$5,$6)`, [deliveryId,shipment.carrierName.trim(),shipment.costPiasters,
      shipment.collectedPiasters,shipment.trackingNumber?.trim() || null,actor.userId]);
  const updated = await tx.query("UPDATE workshop_orders SET status='delivered',version=version+1 WHERE id=$1 AND status='ready' RETURNING version", [actor.entityId]);
  if (!updated.rows[0]) throw new DomainError('WORKSHOP_ORDER_STATE_CHANGED', 409, 'حالة أمر الورشة اتغيرت.');
  await audit(tx, actor, 'workshop.order.delivered', {
    deliveryId, deliveredQuantity: quantity, requiredQuantity,
    excessQuantity: deliveryCheck.excessQuantity,
    orderedQuantity: formatScaledQuantity(orderedScaled),
    approvedQuantityAdjustment: formatScaledQuantity(approvedDeltaScaled),
    customerAccepted: request.customerAccepted,
    evidenceFileId, deliveredItems, shipment, paymentRecordedSeparately: true
  }, 'delivery');
  return Object.freeze({
    status: 'applied', deliveryId, evidenceFileId,
    requiredQuantity, excessQuantity: deliveryCheck.excessQuantity,
    entityVersion: Number(updated.rows[0].version)
  });
}

/** D015 / D089: Manually set an order's delivery deadline; changing an overdue deadline requires admin approval. */
export async function setWorkshopOrderDeadline(tx, actor, request) {
  requirePlanner(actor);
  if (!request || typeof request !== 'object' || Array.isArray(request)
      || Object.keys(request).some((key) => !['workOrderId', 'deliveryDeadline'].includes(key))
      || request.workOrderId !== actor.entityId) {
    throw new DomainError('WORKSHOP_DEADLINE_INVALID', 400, 'بيانات موعد التسليم غير صالحة.');
  }
  const deadline = request.deliveryDeadline === null ? null : validDeadlineDate(request.deliveryDeadline);
  const prior = await tx.query(
    "SELECT after_data FROM audit_log WHERE operation_id=$1 AND action='workshop.order.deadline-set' LIMIT 1",
    [actor.operationId]
  );
  if (prior.rows[0]) {
    const after = prior.rows[0].after_data ?? {};
    if (after.workOrderId !== actor.entityId || (after.deliveryDeadline ?? null) !== deadline) {
      throw new DomainError('WORKSHOP_OPERATION_REUSED', 409, 'معرّف العملية مستخدم بتفاصيل مختلفة.');
    }
    return Object.freeze({
      status: 'applied', duplicate: true, workOrderId: actor.entityId,
      deliveryDeadline: deadline, entityVersion: after.entityVersion
    });
  }
  const order = (await tx.query(
    'SELECT id, status, delivery_deadline::text AS delivery_deadline, on_hold, version FROM workshop_orders WHERE id=$1 FOR UPDATE',
    [actor.entityId]
  )).rows[0];
  if (!order) throw new DomainError('WORKSHOP_ORDER_NOT_FOUND', 404, 'أمر الورشة مش موجود.');
  if (['delivered', 'cancelled'].includes(order.status)) {
    throw new DomainError('WORKSHOP_ORDER_CLOSED', 409, 'أمر الورشة مغلق؛ لا يمكن تعديل موعد التسليم.');
  }
  if (order.on_hold) {
    throw new DomainError('WORKSHOP_HOLD_PENDING', 409, 'يوجد طلب توقف/تأجيل معلق على الأمر؛ احسمه أولًا.');
  }
  const today = cairoToday();
  const wasOverdue = Boolean(order.delivery_deadline && order.delivery_deadline < today);
  if (wasOverdue && actor.role !== 'admin' && deadline !== order.delivery_deadline) {
    throw new DomainError('WORKSHOP_OVERDUE_APPROVAL_REQUIRED', 409, 'تعديل موعد طلب متأخر يحتاج اعتماد المالك.');
  }
  const updated = await tx.query(
    'UPDATE workshop_orders SET delivery_deadline=$2, version=version+1 WHERE id=$1 RETURNING version',
    [actor.entityId, deadline]
  );
  const entityVersion = Number(updated.rows[0].version);
  const details = {
    workOrderId: actor.entityId,
    previousDeadline: order.delivery_deadline ?? null,
    deliveryDeadline: deadline,
    overdueApproval: wasOverdue,
    entityVersion
  };
  await tx.query(`
    INSERT INTO audit_log (id, actor_id, device_id, operation_id, action, entity_type, entity_id, occurred_at, before_data, after_data)
    VALUES ($1,$2,$3,$4,'workshop.order.deadline-set','workshop_order',$5,NOW(),$6::jsonb,$7::jsonb)
  `, [randomUUID(), actor.userId, actor.deviceId, actor.operationId, actor.entityId,
    JSON.stringify({ deliveryDeadline: order.delivery_deadline ?? null }),
    JSON.stringify(details)]);
  return Object.freeze({ status: 'applied', duplicate: false, ...details, details });
}

/** D025 / D059: Only admin or workshop supervisor marks an order urgent, with actor and timestamp audit. */
export async function setWorkshopOrderUrgency(tx, actor, request) {
  requirePlanner(actor);
  if (!request || typeof request !== 'object' || Array.isArray(request)
      || Object.keys(request).some((key) => !['workOrderId', 'isUrgent'].includes(key))
      || request.workOrderId !== actor.entityId || typeof request.isUrgent !== 'boolean') {
    throw new DomainError('WORKSHOP_URGENCY_INVALID', 400, 'بيانات أولوية الطلب غير صالحة.');
  }
  assertUrgentChangeAuthorized(actor, request.isUrgent);
  const prior = await tx.query(
    "SELECT after_data FROM audit_log WHERE operation_id=$1 AND action='workshop.order.urgency-changed' LIMIT 1",
    [actor.operationId]
  );
  if (prior.rows[0]) {
    const after = prior.rows[0].after_data ?? {};
    if (after.workOrderId !== actor.entityId || after.isUrgent !== request.isUrgent) {
      throw new DomainError('WORKSHOP_OPERATION_REUSED', 409, 'معرّف العملية مستخدم بتفاصيل مختلفة.');
    }
    return Object.freeze({
      status: 'applied', duplicate: true, workOrderId: actor.entityId,
      isUrgent: request.isUrgent, changedBy: after.changedBy, changedAt: after.changedAt,
      entityVersion: after.entityVersion
    });
  }
  const order = (await tx.query(
    'SELECT id, status, is_urgent, version FROM workshop_orders WHERE id=$1 FOR UPDATE',
    [actor.entityId]
  )).rows[0];
  if (!order) throw new DomainError('WORKSHOP_ORDER_NOT_FOUND', 404, 'أمر الورشة مش موجود.');
  if (['delivered', 'cancelled'].includes(order.status)) {
    throw new DomainError('WORKSHOP_ORDER_CLOSED', 409, 'أمر الورشة مغلق؛ لا يمكن تغيير أولويته.');
  }
  if (order.is_urgent === request.isUrgent) {
    return Object.freeze({
      status: 'applied', duplicate: true, workOrderId: actor.entityId,
      isUrgent: request.isUrgent, changedBy: null, changedAt: null,
      entityVersion: Number(order.version)
    });
  }
  const updated = await tx.query(`
    UPDATE workshop_orders
    SET is_urgent=$2, urgent_changed_by=$3, urgent_changed_at=NOW(), version=version+1
    WHERE id=$1 RETURNING version, urgent_changed_at
  `, [actor.entityId, request.isUrgent, actor.userId]);
  const entityVersion = Number(updated.rows[0].version);
  const changedAt = updated.rows[0].urgent_changed_at instanceof Date
    ? updated.rows[0].urgent_changed_at.toISOString()
    : String(updated.rows[0].urgent_changed_at ?? new Date().toISOString());
  const details = {
    workOrderId: actor.entityId,
    previousIsUrgent: order.is_urgent === true,
    isUrgent: request.isUrgent,
    changedBy: actor.userId,
    changedAt,
    entityVersion
  };
  await tx.query(`
    INSERT INTO audit_log (id, actor_id, device_id, operation_id, action, entity_type, entity_id, occurred_at, before_data, after_data)
    VALUES ($1,$2,$3,$4,'workshop.order.urgency-changed','workshop_order',$5,NOW(),$6::jsonb,$7::jsonb)
  `, [randomUUID(), actor.userId, actor.deviceId, actor.operationId, actor.entityId,
    JSON.stringify({ isUrgent: order.is_urgent === true }),
    JSON.stringify({ ...details, changedBy: actor.userId, changedAt })]);
  return Object.freeze({ status: 'applied', duplicate: false, ...details, details });
}

/** D087 / D088: Record a customer-caused hold and propose a rescheduled deadline for admin approval. */
export async function requestWorkshopOrderHold(tx, actor, request) {
  requirePlanner(actor);
  if (!request || typeof request !== 'object' || Array.isArray(request)
      || Object.keys(request).some((key) => !['workOrderId', 'reason', 'holdDays'].includes(key))
      || request.workOrderId !== actor.entityId) {
    throw new DomainError('WORKSHOP_HOLD_INVALID', 400, 'بيانات توقف الطلب غير صالحة.');
  }
  const reason = typeof request.reason === 'string' ? request.reason.trim() : '';
  if (reason.length < 3 || reason.length > 500) {
    throw new DomainError('HOLD_REASON_REQUIRED', 400, 'سبب توقف الطلب مطلوب (3 أحرف على الأقل).');
  }
  const holdDays = request.holdDays;
  if (!Number.isInteger(holdDays) || holdDays < 1 || holdDays > 365) {
    throw new DomainError('WORKSHOP_HOLD_INVALID', 400, 'مدة التوقف لازم تكون عدد أيام صحيح بين 1 و365.');
  }
  const prior = await tx.query(
    "SELECT after_data FROM audit_log WHERE operation_id=$1 AND action='workshop.order.hold-requested' LIMIT 1",
    [actor.operationId]
  );
  if (prior.rows[0]) {
    const after = prior.rows[0].after_data ?? {};
    if (after.workOrderId !== actor.entityId || after.reason !== reason || Number(after.holdDays) !== holdDays) {
      throw new DomainError('WORKSHOP_OPERATION_REUSED', 409, 'معرّف العملية مستخدم بتفاصيل مختلفة.');
    }
    return Object.freeze({ status: 'applied', duplicate: true, ...after, details: after });
  }
  const order = (await tx.query(
    `SELECT id, status, delivery_deadline::text AS delivery_deadline, on_hold, version
     FROM workshop_orders WHERE id=$1 FOR UPDATE`,
    [actor.entityId]
  )).rows[0];
  if (!order) throw new DomainError('WORKSHOP_ORDER_NOT_FOUND', 404, 'أمر الورشة مش موجود.');
  if (['delivered', 'cancelled'].includes(order.status)) {
    throw new DomainError('WORKSHOP_ORDER_CLOSED', 409, 'أمر الورشة مغلق؛ لا يمكن تسجيل توقف عليه.');
  }
  if (order.on_hold) {
    throw new DomainError('WORKSHOP_HOLD_PENDING', 409, 'يوجد طلب توقف معلق على الأمر بالفعل.');
  }
  if (!order.delivery_deadline) {
    throw new DomainError('WORKSHOP_DEADLINE_REQUIRED', 409, 'حدّد موعد التسليم أولًا قبل تسجيل توقف.');
  }
  const proposal = proposeCustomerHoldReschedule({
    originalDeadline: order.delivery_deadline,
    holdDays,
    reason
  });
  const holdId = randomUUID();
  await tx.query(`
    INSERT INTO workshop_order_holds
      (id, workshop_order_id, reason, hold_days, original_deadline, proposed_deadline, status,
       requested_by, requested_at, operation_id)
    VALUES ($1,$2,$3,$4,$5,$6,'pending_admin_approval',$7,NOW(),$8)
  `, [holdId, actor.entityId, proposal.reason, proposal.holdDays, proposal.originalDeadline,
    proposal.proposedDeadline, actor.userId, actor.operationId]);
  const updated = await tx.query(
    'UPDATE workshop_orders SET on_hold=TRUE, version=version+1 WHERE id=$1 RETURNING version',
    [actor.entityId]
  );
  const entityVersion = Number(updated.rows[0].version);
  const details = {
    holdId,
    workOrderId: actor.entityId,
    reason: proposal.reason,
    holdDays: proposal.holdDays,
    originalDeadline: proposal.originalDeadline,
    proposedDeadline: proposal.proposedDeadline,
    requiresAdminApproval: true,
    autoApplied: false,
    onHold: true,
    entityVersion
  };
  await tx.query(`
    INSERT INTO audit_log (id, actor_id, device_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
    VALUES ($1,$2,$3,$4,'workshop.order.hold-requested','workshop_order',$5,NOW(),$6::jsonb)
  `, [randomUUID(), actor.userId, actor.deviceId, actor.operationId, actor.entityId, JSON.stringify(details)]);
  return Object.freeze({ status: 'applied', duplicate: false, ...details, details });
}

/** D088 / D089: Admin explicitly approves or rejects a customer hold's proposed deadline. */
export async function decideWorkshopOrderHold(tx, actor, request) {
  requireAdmin(actor);
  if (!request || typeof request !== 'object' || Array.isArray(request)
      || Object.keys(request).some((key) => !['holdId', 'decision', 'note'].includes(key))
      || !UUID_RE.test(request.holdId ?? '')
      || !['approve', 'reject'].includes(request.decision)) {
    throw new DomainError('WORKSHOP_HOLD_INVALID', 400, 'بيانات قرار التوقف غير صالحة.');
  }
  const note = request.note === undefined || request.note === null ? null : String(request.note).trim().slice(0, 500);
  const prior = await tx.query(
    "SELECT after_data FROM audit_log WHERE operation_id=$1 AND action='workshop.order.hold-decided' LIMIT 1",
    [actor.operationId]
  );
  if (prior.rows[0]) {
    const after = prior.rows[0].after_data ?? {};
    if (after.workOrderId !== actor.entityId || after.holdId !== request.holdId || after.decision !== request.decision) {
      throw new DomainError('WORKSHOP_OPERATION_REUSED', 409, 'معرّف العملية مستخدم بتفاصيل مختلفة.');
    }
    return Object.freeze({ status: 'applied', duplicate: true, ...after, details: after });
  }
  const hold = (await tx.query(`
    SELECT id, workshop_order_id, reason, hold_days, original_deadline::text AS original_deadline,
           proposed_deadline::text AS proposed_deadline, status, requested_by
    FROM workshop_order_holds
    WHERE id=$1 AND workshop_order_id=$2
    FOR UPDATE
  `, [request.holdId, actor.entityId])).rows[0];
  if (!hold) throw new DomainError('WORKSHOP_HOLD_NOT_FOUND', 404, 'طلب التوقف مش موجود.');
  if (hold.status !== 'pending_admin_approval') {
    throw new DomainError('WORKSHOP_HOLD_ALREADY_DECIDED', 409, 'طلب التوقف محسوم بالفعل.');
  }
  const order = (await tx.query(
    `SELECT id, status, delivery_deadline::text AS delivery_deadline, on_hold, version
     FROM workshop_orders WHERE id=$1 FOR UPDATE`,
    [actor.entityId]
  )).rows[0];
  if (!order) throw new DomainError('WORKSHOP_ORDER_NOT_FOUND', 404, 'أمر الورشة مش موجود.');
  if (['delivered', 'cancelled'].includes(order.status)) {
    throw new DomainError('WORKSHOP_ORDER_CLOSED', 409, 'أمر الورشة مغلق؛ لا يمكن تعديل موعده.');
  }
  const approved = request.decision === 'approve';
  const holdStatus = approved ? 'approved' : 'rejected';
  const appliedDeadline = approved ? hold.proposed_deadline : (order.delivery_deadline ?? hold.original_deadline);
  await tx.query(`
    UPDATE workshop_order_holds
    SET status=$2, decided_by=$3, decided_at=NOW(), decision_note=$4
    WHERE id=$1
  `, [hold.id, holdStatus, actor.userId, note]);
  const updated = await tx.query(
    'UPDATE workshop_orders SET delivery_deadline=$2, on_hold=FALSE, version=version+1 WHERE id=$1 RETURNING version',
    [actor.entityId, appliedDeadline]
  );
  const entityVersion = Number(updated.rows[0].version);
  const details = {
    holdId: hold.id,
    workOrderId: actor.entityId,
    decision: request.decision,
    holdStatus,
    reason: hold.reason,
    holdDays: Number(hold.hold_days),
    originalDeadline: hold.original_deadline,
    proposedDeadline: hold.proposed_deadline,
    deliveryDeadline: appliedDeadline,
    decidedBy: actor.userId,
    note,
    onHold: false,
    entityVersion
  };
  await tx.query(`
    INSERT INTO audit_log (id, actor_id, device_id, operation_id, action, entity_type, entity_id, occurred_at, before_data, after_data)
    VALUES ($1,$2,$3,$4,'workshop.order.hold-decided','workshop_order',$5,NOW(),$6::jsonb,$7::jsonb)
  `, [randomUUID(), actor.userId, actor.deviceId, actor.operationId, actor.entityId,
    JSON.stringify({ holdId: hold.id, status: hold.status, deliveryDeadline: order.delivery_deadline ?? null, onHold: order.on_hold === true }),
    JSON.stringify(details)]);
  return Object.freeze({ status: 'applied', duplicate: false, ...details, details });
}

/**
 * Stage 10 — Owner Cancellation & Settlement Policy:
 *  - Before start (approved / queued, zero work_sessions & zero stage_logs):
 *      Refund 100% of paid receipts, release reserved offcuts, cancel linked invoice & order.
 *  - After start (in_progress / quality_review / ready OR any work_session / stage_log):
 *      Retain 100% of paid receipts (refund = 0), waive/settle remaining debt to 0,
 *      end running timer, cancel linked invoice & order with documented settlement.
 *  - Race-safe via FOR UPDATE on workshop_orders. Admin (finance.manage) only.
 */
export async function cancelWorkshopOrderWithSettlement(tx, actor, request) {
  requireEntity(actor, 'workshop_order');
  if (!actor || actor.role !== 'admin' || actor.requiredPermission !== 'finance.manage'
      || !UUID_RE.test(actor.userId ?? '') || !UUID_RE.test(actor.deviceId ?? '')
      || !['web', 'windows', 'admin-android'].includes(actor.appCode)) {
    throw new DomainError('WORKSHOP_FORBIDDEN', 403, 'إلغاء وتسوية أوامر الورشة متاح للمالك/الأدمن المالي فقط.');
  }
  if (!request || typeof request !== 'object' || Array.isArray(request)
      || Object.keys(request).some((key) => !['cancellationDate', 'reason'].includes(key))) {
    throw new DomainError('WORKSHOP_CANCEL_INVALID', 400, 'بيانات إلغاء أمر الورشة غير صالحة.');
  }
  const cancellationDate = request.cancellationDate === undefined ? cairoToday() : validApprovalDate(request.cancellationDate, 'cancellationDate');
  const reason = typeof request.reason === 'string' ? request.reason.trim() : '';
  if (reason.length < 3 || reason.length > 500 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(reason)) {
    throw new DomainError('WORKSHOP_CANCEL_REASON_INVALID', 400, 'سبب إلغاء الأمر مطلوب (3 أحرف على الأقل).');
  }

  const prior = await tx.query(`SELECT after_data FROM audit_log WHERE operation_id=$1 AND action='workshop.order.cancelled' LIMIT 1`, [actor.operationId]);
  if (prior.rows[0]) {
    const after = prior.rows[0].after_data ?? {};
    if (after.workOrderId !== actor.entityId || after.reason !== reason) {
      throw new DomainError('WORKSHOP_OPERATION_REUSED', 409, 'معرّف عملية الإلغاء مستخدم بتفاصيل مختلفة.');
    }
    return Object.freeze({ status: 'applied', duplicate: true, ...after, details: after });
  }

  const order = (await tx.query(`
    SELECT id, display_number, status, approved_quote_version_id, version, manufacturing_started_at
    FROM workshop_orders WHERE id=$1 FOR UPDATE
  `, [actor.entityId])).rows[0];
  if (!order) throw new DomainError('WORKSHOP_ORDER_NOT_FOUND', 404, 'أمر الورشة مش موجود.');
  if (order.status === 'delivered') {
    throw new DomainError('WORKSHOP_ORDER_ALREADY_DELIVERED', 409, 'الأمر تم تسليمه بالفعل؛ استخدم مسار مراجعة شكوى/مرتجع بعد التسليم.');
  }
  if (order.status === 'cancelled') {
    throw new DomainError('WORKSHOP_ORDER_ALREADY_CANCELLED', 409, 'أمر الورشة ملغي بالفعل.');
  }

  const activity = (await tx.query(`
    SELECT
      EXISTS(SELECT 1 FROM work_sessions WHERE workshop_order_id=$1) AS has_session,
      EXISTS(SELECT 1 FROM stage_logs WHERE workshop_order_id=$1) AS has_stage
  `, [actor.entityId])).rows[0];
  const started = Boolean(order.manufacturing_started_at) || ['in_progress', 'quality_review', 'ready'].includes(order.status)
    || activity.has_session === true || activity.has_stage === true;

  // Release any active reserved offcuts ONLY when cancelling before production starts
  let releasedOffcutsCount = 0;
  let releasedPlansCount = 0;
  if (!started) {
    const plans = (await tx.query(`SELECT id FROM workshop_cut_plan_revisions WHERE workshop_order_id=$1 AND status='selected' FOR UPDATE`, [actor.entityId])).rows;
    for (const plan of plans) {
      if ((await tx.query("SELECT 1 FROM workshop_cut_plan_sources WHERE plan_id=$1 AND status='settled' LIMIT 1", [plan.id])).rows[0])
        throw new DomainError('WORKSHOP_CANCEL_SETTLED_PLAN', 409, 'المخطط اتسوّى بالفعل؛ راجع تسوية الخامات قبل الإلغاء.');
      await releasePlanSources(tx, actor, plan.id, reason);
      await tx.query("UPDATE workshop_cut_plan_revisions SET status='rejected' WHERE id=$1", [plan.id]);
      releasedPlansCount++;
    }
    const allocs = await tx.query(`
      UPDATE offcut_allocations SET status='released'
      WHERE workshop_order_id=$1 AND status='reserved'
      RETURNING offcut_id
    `, [actor.entityId]);
    for (const row of allocs.rows) {
      await tx.query(`UPDATE offcuts SET status='available', version=version+1 WHERE id=$1 AND status='reserved'`, [row.offcut_id]);
    }
    releasedOffcutsCount = allocs.rows.length;
  } else {
    // End any running work session cleanly so timers never hang on cancelled orders
    await tx.query(`UPDATE work_sessions SET status='ended', ended_at=NOW() WHERE workshop_order_id=$1 AND status='running'`, [actor.entityId]);
  }

  // Locate linked primary sales invoice (excluding extra cost invoices)
  const linkedInvoice = (await tx.query(`
    SELECT i.id, i.status, i.total_piasters::text AS total_piasters
    FROM invoices i
    JOIN invoice_versions v ON v.invoice_id=i.id
    WHERE COALESCE(v.snapshot->'linkage'->>'quoteVersionId', v.snapshot->>'quoteVersionId')=$1::text
      AND COALESCE(v.snapshot->'linkage'->>'extraCostId', v.snapshot->>'extraCostId','')=''
      AND i.kind='sales' AND i.deleted_at IS NULL
    ORDER BY v.version DESC LIMIT 1
  `, [order.approved_quote_version_id])).rows[0];

  let settlement = {
    invoiceId: null,
    originalTotalPiasters: 0,
    paidPiasters: 0,
    refundedPiasters: 0,
    retainedPiasters: 0,
    waivedRemainingPiasters: 0
  };

  if (linkedInvoice && ['issued', 'partially_paid', 'paid'].includes(linkedInvoice.status)) {
    const paidRow = (await tx.query(`
      SELECT COALESCE(SUM(a.amount_piasters),0)::text AS paid
      FROM effective_payment_allocations a JOIN payments p ON p.id=a.payment_id AND p.status='posted'
      WHERE a.invoice_id=$1
    `, [linkedInvoice.id])).rows[0];
    const total = Number(linkedInvoice.total_piasters);
    const paid = Number(paidRow?.paid ?? 0);
    let refundedPiasters = started ? 0 : paid;
    let refundLiabilityPendingPiasters = 0;
    // D102: If canceling before manufacturing starts and treasury cash is insufficient,
    // settle invoice with 0 cash out and persist an explicit unpaid refund liability.
    if (!started && paid > 0) {
      const cashRow = (await tx.query(
        "SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::bigint AS bal FROM treasury_entries WHERE status='posted'"
      )).rows[0];
      const available = BigInt(cashRow?.bal ?? '0');
      if (available < BigInt(paid)) {
        refundedPiasters = 0;
        refundLiabilityPendingPiasters = paid;
      }
    }
    const cancelRes = await cancelSalesInvoice(tx, {
      ...actor,
      requiredPermission: 'finance.manage',
      entityType: 'invoice',
      entityId: linkedInvoice.id,
      operationId: randomUUID()
    }, {
      cancellationDate,
      refundedPiasters,
      reason: `${started ? '[إلغاء بعد البدء]' : '[إلغاء قبل البدء]'} ${reason}`
    },{pendingRefundPiasters:refundLiabilityPendingPiasters,workshopOrderId:actor.entityId});
    settlement = {
      invoiceId: linkedInvoice.id,
      originalTotalPiasters: total,
      paidPiasters: paid,
      refundedPiasters: Number(cancelRes.refundedPiasters),
      refundLiabilityPendingPiasters,
      retainedPiasters: Number(cancelRes.retainedPiasters),
      waivedRemainingPiasters: Math.max(0, total - paid)
    };
  }

  const updated = await tx.query(
    `UPDATE workshop_orders SET status='cancelled', version=version+1 WHERE id=$1 AND status=$2 RETURNING version`,
    [actor.entityId, order.status]
  );
  if (!updated.rows[0]) throw new DomainError('WORKSHOP_ORDER_STATE_CHANGED', 409, 'حالة أمر الورشة اتغيرت أثناء الإلغاء.');

  const details = {
    workOrderId: actor.entityId,
    workOrderNumber: order.display_number,
    previousStatus: order.status,
    phase: started ? 'after_start' : 'before_start',
    policyApplied: started ? 'retain_paid_waive_remaining' : 'full_refund_release_reservations',
    releasedOffcutsCount,
    releasedPlansCount,
    purchasedMaterialDisposition: started ? 'requires_production_reconciliation' : 'retained_in_inventory',
    cancellationDate,
    reason,
    ...settlement,
    entityVersion: Number(updated.rows[0].version)
  };
  await audit(tx, actor, 'workshop.order.cancelled', details, 'workshop_order');
  return Object.freeze({ status: 'applied', duplicate: false, ...details, details });
}
