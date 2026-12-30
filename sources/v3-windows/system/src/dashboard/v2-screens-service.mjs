import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';

function assertAuth(principal) {
  if (!principal?.userId) throw new DomainError('UNAUTHENTICATED', 401, 'سجّل الدخول الأول.');
}

function hasPerm(principal, ...codes) {
  const perms = principal?.permissionCodes ?? [];
  return principal?.roleCode === 'admin' || perms.includes('users.manage') || codes.some((c) => perms.includes(c));
}

function assertPerm(principal, ...codes) {
  assertAuth(principal);
  if (!hasPerm(principal, ...codes)) {
    throw new DomainError('FORBIDDEN', 403, 'صلاحيتك لا تسمح بالوصول إلى هذه الشاشة.');
  }
}

export async function getSupervisorRadar(db, principal) {
  assertPerm(principal, 'maintenance.manage');
  const [sessions, pendingVisits, alerts, activeOrders] = await Promise.all([
    db.query(`
      SELECT ds.id, ds.employee_id AS rep_employee_id, e.full_name AS rep_name, ds.status, ds.started_at, ds.ended_at
      FROM duty_sessions ds
      JOIN employees e ON e.id = ds.employee_id
      ORDER BY ds.started_at DESC
      LIMIT 40
    `),
    db.query(`
      SELECT v.id, v.card_id, v.rep_employee_id, e.full_name AS rep_name, v.outcome, v.started_at, v.ended_at,
             v.public_reason, m.code AS machine_code, m.name_ar AS machine_name,
             vr.decision AS review_decision, vr.reviewed_at
      FROM visits v
      JOIN employees e ON e.id = v.rep_employee_id
      JOIN maintenance_cards mc ON mc.id = v.card_id
      JOIN machines m ON m.id = mc.machine_id
      LEFT JOIN LATERAL (
        SELECT decision, reviewed_at FROM visit_reviews WHERE visit_id = v.id ORDER BY reviewed_at DESC LIMIT 1
      ) vr ON TRUE
      ORDER BY v.started_at DESC
      LIMIT 50
    `),
    db.query(`
      SELECT id, duty_session_id, alert_kind AS alert_type, severity, state AS details, detected_at AS created_at, review_reason AS acknowledged_at
      FROM tracking_alerts
      ORDER BY detected_at DESC
      LIMIT 40
    `),
    db.query(`
      SELECT mo.id, ('MO-' || left(mo.id::text, 8)) AS order_code, mo.status, mc.month, c.name_ar AS client_name,
             (SELECT COUNT(*)::int FROM maintenance_cards k WHERE k.order_id = mo.id) AS card_count
      FROM maintenance_orders mo
      JOIN maintenance_cycles mc ON mc.id = mo.cycle_id
      JOIN clients c ON c.id = mc.client_id
      WHERE mo.deleted_at IS NULL
      ORDER BY mo.created_at DESC
      LIMIT 30
    `)
  ]);
  return {
    dutySessions: sessions.rows,
    visits: pendingVisits.rows,
    alerts: alerts.rows,
    activeOrders: activeOrders.rows
  };
}

export async function getGeneralLedgerOverview(db, principal, { month } = {}) {
  assertPerm(principal, 'finance.manage');
  const [accounts, periods, entries, trialBalance] = await Promise.all([
    db.query(`SELECT id, code, name, account_type, parent_id, active, system_key FROM accounts ORDER BY code ASC LIMIT 200`),
    db.query(`SELECT id, month, status, closed_at, notes FROM accounting_periods ORDER BY month DESC LIMIT 24`),
    db.query(`
      SELECT je.id, je.source_type, je.status, je.occurred_at, je.posted_at, je.description, ap.month AS period_month,
             COALESCE(SUM(jl.debit_piasters), 0)::bigint AS total_debit_piasters,
             COALESCE(SUM(jl.credit_piasters), 0)::bigint AS total_credit_piasters
      FROM journal_entries je
      JOIN accounting_periods ap ON ap.id = je.period_id
      LEFT JOIN journal_lines jl ON jl.journal_entry_id = je.id
      WHERE ($1::text IS NULL OR ap.month = $1)
      GROUP BY je.id, ap.month
      ORDER BY je.occurred_at DESC
      LIMIT 80
    `, [month || null]),
    db.query(`
      SELECT a.id, a.code, a.name, a.account_type,
             COALESCE(SUM(jl.debit_piasters), 0)::bigint AS debit_piasters,
             COALESCE(SUM(jl.credit_piasters), 0)::bigint AS credit_piasters
      FROM accounts a
      LEFT JOIN journal_lines jl ON jl.account_id = a.id
      LEFT JOIN journal_entries je ON je.id = jl.journal_entry_id AND je.status = 'posted'
      GROUP BY a.id
      ORDER BY a.code ASC
      LIMIT 200
    `)
  ]);
  return {
    accounts: accounts.rows,
    periods: periods.rows,
    journalEntries: entries.rows,
    trialBalance: trialBalance.rows
  };
}

export async function getPurchasesOverview(db, principal) {
  assertPerm(principal, 'finance.manage', 'inventory.manage');
  const [purchases, receipts, workshopPurchases] = await Promise.all([
    db.query(`
      SELECT p.id, p.supplier_name, p.purchased_at, p.total_piasters, p.payment_method, p.paid_from, p.status,
             w.name AS warehouse_name,
             (SELECT COUNT(*)::int FROM purchase_lines pl WHERE pl.purchase_id = p.id) AS line_count
      FROM purchases p
      JOIN warehouses w ON w.id = p.warehouse_id
      ORDER BY p.purchased_at DESC
      LIMIT 60
    `),
    db.query(`
      SELECT gr.id, gr.purchase_id, gr.received_at, gr.status, w.name AS warehouse_name
      FROM goods_receipts gr
      JOIN warehouses w ON w.id = gr.warehouse_id
      ORDER BY gr.received_at DESC
      LIMIT 60
    `),
    db.query(`
      SELECT wmp.id, wmp.paid_from AS supplier_name, m.name AS material_name, wmp.total_piasters, wmp.purchased_at, wmp.status, wmp.unit AS notes
      FROM workshop_material_purchases wmp
      JOIN materials m ON m.id = wmp.material_id
      ORDER BY wmp.purchased_at DESC
      LIMIT 60
    `)
  ]);
  return {
    purchases: purchases.rows,
    goodsReceipts: receipts.rows,
    workshopPurchases: workshopPurchases.rows
  };
}

export async function getAttendanceOverview(db, principal, { month } = {}) {
  assertPerm(principal, 'payroll.manage');
  const targetMonth = month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : null;
  const [employees, adjustments, workSessions, dutySessions] = await Promise.all([
    db.query(`
      SELECT e.id, e.employee_code, e.full_name, e.status, e.start_date, d.name AS department_name
      FROM employees e
      LEFT JOIN departments d ON d.id = e.department_id
      WHERE e.deleted_at IS NULL
      ORDER BY e.full_name ASC
      LIMIT 120
    `),
    db.query(`
      SELECT pa.id, pa.employee_id, e.full_name AS employee_name, pa.adjustment_date, pa.kind,
             pa.amount_piasters, pa.days, pa.hours, pa.reason, pa.created_at
      FROM payroll_adjustments pa
      JOIN employees e ON e.id = pa.employee_id
      WHERE ($1::text IS NULL OR to_char(pa.adjustment_date, 'YYYY-MM') = $1)
      ORDER BY pa.adjustment_date DESC, pa.created_at DESC
      LIMIT 100
    `, [targetMonth]),
    db.query(`
      SELECT ws.id, ws.workshop_order_id, ws.employee_id, e.full_name AS employee_name,
             ws.started_at, ws.ended_at, COALESCE(EXTRACT(EPOCH FROM (COALESCE(ws.ended_at, NOW()) - ws.started_at))::int, 0) AS duration_seconds, ws.status
      FROM work_sessions ws
      JOIN employees e ON e.id = ws.employee_id
      ORDER BY ws.started_at DESC
      LIMIT 60
    `),
    db.query(`
      SELECT ds.id, ds.employee_id AS rep_employee_id, e.full_name AS employee_name, ds.started_at, ds.ended_at, ds.status
      FROM duty_sessions ds
      JOIN employees e ON e.id = ds.employee_id
      ORDER BY ds.started_at DESC
      LIMIT 60
    `)
  ]);
  return {
    employees: employees.rows,
    adjustments: adjustments.rows,
    workSessions: workSessions.rows,
    dutySessions: dutySessions.rows
  };
}

export async function getTechnicianWorkspace(db, principal) {
  assertPerm(principal, 'workshop.production', 'finance.manage');
  // Intentionally excludes all pricing, selling prices, and financial amounts.
  const [orders, stages, sessions] = await Promise.all([
    db.query(`
      SELECT wo.id, wo.display_number AS order_code, wo.status, wo.responsible_employee_id, e.full_name AS responsible_name,
             wo.approved_at AS created_at, wo.approved_at AS due_at, COALESCE(wo.accepted_scope->>'notes', '') AS notes
      FROM workshop_orders wo
      LEFT JOIN employees e ON e.id = wo.responsible_employee_id
      ORDER BY wo.approved_at DESC
      LIMIT 60
    `),
    db.query(`
      SELECT sl.id, sl.workshop_order_id, sl.stage_name, sl.action AS status, sl.occurred_at AS started_at, sl.occurred_at AS completed_at, sl.notes
      FROM stage_logs sl
      ORDER BY sl.occurred_at DESC
      LIMIT 80
    `),
    db.query(`
      SELECT ws.id, ws.workshop_order_id, ws.employee_id, e.full_name AS employee_name,
             ws.started_at, ws.ended_at, COALESCE(EXTRACT(EPOCH FROM (COALESCE(ws.ended_at, NOW()) - ws.started_at))::int, 0) AS duration_seconds, ws.status
      FROM work_sessions ws
      JOIN employees e ON e.id = ws.employee_id
      ORDER BY ws.started_at DESC
      LIMIT 60
    `)
  ]);
  return { orders: orders.rows, stageLogs: stages.rows, workSessions: sessions.rows };
}

export async function getPhotoReviewOverview(db, principal) {
  assertPerm(principal, 'maintenance.manage', 'directory.manage');
  const [visits, machineRequests] = await Promise.all([
    db.query(`
      SELECT v.id, v.card_id, v.outcome, v.started_at, v.ended_at, v.public_reason,
             e.full_name AS rep_name, m.code AS machine_code, m.name_ar AS machine_name,
             (SELECT decision FROM visit_reviews vr WHERE vr.visit_id = v.id ORDER BY vr.reviewed_at DESC LIMIT 1) AS review_decision,
             (SELECT COUNT(*)::int FROM file_links fl WHERE fl.entity_type = 'visit' AND fl.entity_id = v.id AND fl.deleted_at IS NULL) AS photo_count
      FROM visits v
      JOIN employees e ON e.id = v.rep_employee_id
      JOIN maintenance_cards mc ON mc.id = v.card_id
      JOIN machines m ON m.id = mc.machine_id
      ORDER BY v.started_at DESC
      LIMIT 50
    `),
    db.query(`
      SELECT mcr.id, mcr.machine_id, m.code AS machine_code, m.name_ar AS machine_name,
             mcr.requested_fields, mcr.status, mcr.decision_reason, mcr.created_at, mcr.reviewed_at
      FROM machine_change_requests mcr
      JOIN machines m ON m.id = mcr.machine_id
      ORDER BY mcr.created_at DESC
      LIMIT 50
    `)
  ]);
  return { visits: visits.rows, machineChangeRequests: machineRequests.rows };
}

export async function reviewVisitDecision(db, principal, visitId, { decision, reason } = {}) {
  assertPerm(principal, 'maintenance.manage');
  if (!['approved', 'rejected', 'needs_changes'].includes(decision)) {
    throw new DomainError('INVALID_REVIEW_DECISION', 400, 'قرار مراجعة الزيارة غير صالح.');
  }
  return db.transaction(async (tx) => {
    const visit = await tx.query('SELECT id FROM visits WHERE id = $1', [visitId]);
    if (visit.rows.length === 0) throw new DomainError('VISIT_NOT_FOUND', 404, 'الزيارة غير موجودة.');
    const reviewId = randomUUID();
    const opId = randomUUID();
    await tx.query(`
      INSERT INTO visit_reviews (id, visit_id, reviewer_id, decision, reason, reviewed_at, operation_id)
      VALUES ($1, $2, $3, $4, $5, NOW(), $6)
    `, [reviewId, visitId, principal.userId, decision, reason ? String(reason).trim() : null, opId]);
    return { id: reviewId, visitId, decision };
  });
}

export async function decideMachineChangeRequest(db, principal, requestId, { decision, reason } = {}) {
  assertPerm(principal, 'directory.manage', 'maintenance.manage');
  if (!['approved', 'rejected'].includes(decision)) {
    throw new DomainError('INVALID_MACHINE_REQUEST_DECISION', 400, 'قرار طلب التصحيح لازم يكون approved أو rejected.');
  }
  return db.transaction(async (tx) => {
    const reqRow = await tx.query('SELECT id, machine_id, status FROM machine_change_requests WHERE id = $1 FOR UPDATE', [requestId]);
    if (reqRow.rows.length === 0) throw new DomainError('MACHINE_REQUEST_NOT_FOUND', 404, 'طلب التصحيح غير موجود.');
    if (reqRow.rows[0].status !== 'pending') throw new DomainError('MACHINE_REQUEST_ALREADY_DECIDED', 409, 'الطلب تم البت فيه مسبقًا.');
    await tx.query(`
      UPDATE machine_change_requests
      SET status = $2, reviewer_id = $3, reviewed_at = NOW(), decision_reason = $4
      WHERE id = $1
    `, [requestId, decision, principal.userId, reason ? String(reason).trim() : null]);
    return { id: requestId, status: decision };
  });
}

export async function getArchiveAndEmployeesOverview(db, principal) {
  assertPerm(principal, 'maintenance.manage', 'payroll.manage');
  const [cycles, orders, reports, employees, incidents] = await Promise.all([
    db.query(`
      SELECT mc.id, mc.month, mc.status, c.name_ar AS client_name, mc.created_at
      FROM maintenance_cycles mc
      JOIN clients c ON c.id = mc.client_id
      ORDER BY mc.month DESC, mc.created_at DESC
      LIMIT 40
    `),
    db.query(`
      SELECT mo.id, ('MO-' || left(mo.id::text, 8)) AS order_code, mo.status, mc.month, c.name_ar AS client_name, mo.created_at
      FROM maintenance_orders mo
      JOIN maintenance_cycles mc ON mc.id = mo.cycle_id
      JOIN clients c ON c.id = mc.client_id
      WHERE mo.deleted_at IS NULL
      ORDER BY mo.created_at DESC
      LIMIT 60
    `),
    db.query(`
      SELECT rv.id, rv.month, rv.report_kind, rv.version, rv.status, c.name_ar AS client_name, rv.created_at
      FROM report_versions rv
      JOIN clients c ON c.id = rv.client_id
      ORDER BY rv.created_at DESC
      LIMIT 40
    `),
    db.query(`
      SELECT e.id, e.employee_code, e.full_name, e.status, e.start_date, d.name AS department_name
      FROM employees e
      LEFT JOIN departments d ON d.id = e.department_id
      WHERE e.deleted_at IS NULL
      ORDER BY e.full_name ASC
      LIMIT 100
    `),
    db.query(`
      SELECT id, report_uuid, category, severity, description, screen_name, app_version, status, created_at
      FROM incident_reports
      ORDER BY created_at DESC
      LIMIT 40
    `)
  ]);
  return {
    cycles: cycles.rows,
    orders: orders.rows,
    reports: reports.rows,
    employees: employees.rows,
    incidents: incidents.rows
  };
}

export async function getNotificationsOverview(db, principal) {
  assertAuth(principal);
  const isAdmin = hasPerm(principal, 'users.manage') || hasPerm(principal, 'finance.manage');
  const [notifications, events] = await Promise.all([
    isAdmin
      ? db.query(`
          SELECT id, recipient_user_id, app_code, event_type, payload, created_at, read_at
          FROM notifications
          WHERE recipient_user_id IS NULL OR recipient_user_id = $1
          ORDER BY created_at DESC
          LIMIT 60
        `, [principal.userId])
      : db.query(`
          SELECT id, recipient_user_id, app_code, event_type, payload, created_at, read_at
          FROM notifications
          WHERE recipient_user_id = $1
          ORDER BY created_at DESC
          LIMIT 60
        `, [principal.userId]),
    hasPerm(principal, 'diagnostics.read')
      ? db.query(`SELECT event_id, event_type, payload, occurred_at FROM operations_events ORDER BY occurred_at DESC LIMIT 60`)
      : Promise.resolve({ rows: [] })
  ]);
  return { notifications: notifications.rows, operationsEvents: events.rows };
}

export async function markNotificationRead(db, principal, notificationId) {
  assertAuth(principal);
  const res = await db.query(`
    UPDATE notifications SET read_at = COALESCE(read_at, NOW())
    WHERE id = $1 AND (recipient_user_id IS NULL OR recipient_user_id = $2)
    RETURNING id, read_at
  `, [notificationId, principal.userId]);
  if (res.rows.length === 0) throw new DomainError('NOTIFICATION_NOT_FOUND', 404, 'الإشعار غير موجود.');
  return res.rows[0];
}

export async function getSystemSettingsOverview(db, principal) {
  assertPerm(principal, 'users.manage');
  const rows = await db.query(`
    SELECT id, scope, setting_key, value, updated_at, version
    FROM settings
    ORDER BY scope ASC, setting_key ASC
    LIMIT 100
  `);
  return { settings: rows.rows };
}

export async function upsertSystemSetting(db, principal, { scope, settingKey, value } = {}) {
  assertPerm(principal, 'users.manage');
  const cleanScope = String(scope || '').trim();
  const cleanKey = String(settingKey || '').trim();
  if (!cleanScope || !cleanKey) throw new DomainError('INVALID_SETTING', 400, 'نطاق ومفتاح الإعداد مطلوبان.');
  return db.transaction(async (tx) => {
    const res = await tx.query(`
      INSERT INTO settings (id, scope, setting_key, value, updated_by, updated_at, version)
      VALUES ($1, $2, $3, $4::jsonb, $5, NOW(), 1)
      ON CONFLICT (scope, setting_key)
      DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW(), version = settings.version + 1
      RETURNING id, scope, setting_key, value, updated_at, version
    `, [randomUUID(), cleanScope, cleanKey, JSON.stringify(value ?? {}), principal.userId]);
    await tx.query(`
      INSERT INTO audit_log (id, actor_id, action, entity_type, entity_id, occurred_at, after_data)
      VALUES ($1, $2, 'setting.upserted', 'setting', $3, NOW(), $4::jsonb)
    `, [randomUUID(), principal.userId, res.rows[0].id, JSON.stringify({ scope: cleanScope, settingKey: cleanKey })]);
    return res.rows[0];
  });
}

export async function getCutPlanTemplatesOverview(db, principal) {
  assertPerm(principal, 'workshop.production', 'finance.manage');
  const canSeeFinance = hasPerm(principal, 'finance.manage');
  const [plans, purchases] = await Promise.all([
    db.query(`
      SELECT cp.id, cp.algorithm_version, cp.status, cp.created_at, cp.selected_at,
             (SELECT COUNT(*)::int FROM cut_sheets cs WHERE cs.cut_plan_id = cp.id) AS sheet_count,
             (SELECT COUNT(*)::int FROM cut_parts pt JOIN cut_sheets cs ON cs.id = pt.cut_sheet_id WHERE cs.cut_plan_id = cp.id) AS part_count
      FROM cut_plans cp
      ORDER BY cp.created_at DESC
      LIMIT 50
    `),
    canSeeFinance
      ? db.query(`
          SELECT wmp.id, wmp.paid_from AS supplier_name, m.name AS material_name, wmp.total_piasters, wmp.purchased_at, wmp.status, wmp.unit AS notes
          FROM workshop_material_purchases wmp
          JOIN materials m ON m.id = wmp.material_id
          ORDER BY wmp.purchased_at DESC
          LIMIT 50
        `)
      : Promise.resolve({ rows: [] })
  ]);
  return { cutPlans: plans.rows, workshopPurchases: purchases.rows };
}

export async function getMaintenanceOrderDetail(db, principal, orderId) {
  assertPerm(principal, 'maintenance.manage');
  const orderRes = await db.query(`
    SELECT mo.id, mo.order_code, mo.status, mo.created_at, mc.month, c.name_ar AS client_name
    FROM maintenance_orders mo
    JOIN maintenance_cycles mc ON mc.id = mo.cycle_id
    JOIN clients c ON c.id = mc.client_id
    WHERE mo.id = $1 AND mo.deleted_at IS NULL
  `, [orderId]);
  if (orderRes.rows.length === 0) throw new DomainError('ORDER_NOT_FOUND', 404, 'أمر الصيانة غير موجود.');

  const [cards, photos, cardReasons] = await Promise.all([
    db.query(`
      SELECT k.id, k.status, k.permit_required, m.code AS machine_code, m.name_ar AS machine_name, a.name AS area_name
      FROM maintenance_cards k
      JOIN machines m ON m.id = k.machine_id
      LEFT JOIN sites s ON s.id = m.site_id
      LEFT JOIN areas a ON a.id = s.area_id
      WHERE k.order_id = $1
      ORDER BY m.code ASC
    `, [orderId]),
    db.query(`
      SELECT fl.id AS link_id, fl.file_id, fl.entity_type, fl.entity_id, fl.role, fl.display_position AS position,
             COALESCE(fl.rotation_angle, 0) AS rotation_angle,
             f.display_name, f.mime_type, f.byte_size AS size_bytes, m.code AS machine_code
      FROM file_links fl
      JOIN files f ON f.id = fl.file_id
      JOIN visits v ON fl.entity_type = 'visit' AND fl.entity_id = v.id
      JOIN maintenance_cards k ON k.id = v.card_id
      JOIN machines m ON m.id = k.machine_id
      WHERE k.order_id = $1 AND fl.deleted_at IS NULL
      ORDER BY fl.role ASC, fl.display_position ASC, fl.created_at ASC
    `, [orderId]),
    db.query(`
      SELECT cr.card_id, cr.reason_version_id, cr.action_type_id, cr.display_position,
             cr.part_label, cr.detail_note, cr.quantity, cr.unit_snapshot, cr.quantity_justification,
             rv.label AS reason_label, r.is_countable, r.default_unit, at.label AS action_type_label
      FROM card_reasons cr
      JOIN maintenance_cards k ON k.id = cr.card_id
      JOIN reason_versions rv ON rv.id = cr.reason_version_id
      JOIN reasons r ON r.id = rv.reason_id
      LEFT JOIN action_types at ON at.id = cr.action_type_id
      WHERE k.order_id = $1
      ORDER BY cr.card_id ASC, cr.display_position ASC
    `, [orderId])
  ]);
  return { order: orderRes.rows[0], cards: cards.rows, photos: photos.rows, cardReasons: cardReasons.rows };
}

export async function reorderOrderPhotos(db, principal, orderId, items) {
  assertPerm(principal, 'maintenance.manage');
  if (!Array.isArray(items) || items.length === 0) {
    throw new DomainError('INVALID_PHOTO_ORDER', 400, 'قائمة ترتيب الصور مطلوبة.');
  }
  return db.transaction(async (tx) => {
    for (const item of items) {
      if (!item?.linkId || !['before', 'after', 'attachment'].includes(item.role) || !Number.isInteger(item.position) || item.position < 0) {
        throw new DomainError('INVALID_PHOTO_ORDER', 400, 'عنصر ترتيب الصورة غير صالح.');
      }
      const angle = item.rotationAngle === undefined ? null : Number(item.rotationAngle);
      if (angle !== null && ![0, 90, 180, 270].includes(angle)) {
        throw new DomainError('INVALID_PHOTO_ORDER', 400, 'زاوية التدوير يجب أن تكون 0 أو 90 أو 180 أو 270.');
      }
      await tx.query(`
        UPDATE file_links fl
        SET role = $2, display_position = $3, rotation_angle = COALESCE($5, fl.rotation_angle)
        FROM visits v, maintenance_cards k
        WHERE fl.id = $1 AND fl.entity_type = 'visit' AND fl.entity_id = v.id AND v.card_id = k.id AND k.order_id = $4
      `, [item.linkId, item.role, item.position, orderId, angle]);
    }
    return { updated: items.length };
  });
}
