import { DomainError } from '../core/api-errors.mjs';
import { evaluateDeliveryDeadlineAlert } from '../core/v54-policy-enforcement.mjs';

function cairoDateString() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}

async function readDeliveryAlertLeadDays(db, override) {
  if (Number.isSafeInteger(override) && override > 0) return override;
  try {
    const res = await db.query(`
      SELECT threshold_value FROM decision_rules
      WHERE rule_key='delivery_alert_lead_days' AND active=TRUE
      ORDER BY specificity DESC, priority DESC, updated_at DESC
      LIMIT 1
    `);
    const raw = res.rows[0]?.threshold_value;
    const candidate = Array.isArray(raw) ? raw[0] : (raw && typeof raw === 'object' ? (raw.days ?? raw.leadDays) : raw);
    const days = Number(candidate);
    if (Number.isSafeInteger(days) && days > 0) return days;
  } catch {
    // decision_rules table may not exist in partial schemas; default lead time applies.
  }
  return 1;
}

function assertAuthenticated(principal) {
  if (!principal?.userId) throw new DomainError('UNAUTHENTICATED', 401, 'سجّل الدخول الأول.');
}

function assertFinanceOrAdmin(principal) {
  assertAuthenticated(principal);
  const perms = new Set(principal.permissionCodes ?? principal.permissions ?? []);
  if (!perms.has('finance.manage') && !perms.has('users.manage')) {
    throw new DomainError('FORBIDDEN', 403, 'البيانات المالية متاحة للإدارة المالية فقط.');
  }
}

export async function getDashboardOverview(db, principal) {
  assertAuthenticated(principal);
  const perms = new Set(principal.permissionCodes ?? principal.permissions ?? []);
  const isAdmin = principal.role === 'admin' || perms.has('users.manage') || perms.has('finance.manage');
  const canSeeFinance = perms.has('finance.manage') || perms.has('users.manage');
  const canSeeApprovals = perms.has('approvals.manage');
  const canSeeConflicts = perms.has('conflicts.manage');

  let operations;
  if (!isAdmin) {
    // Non-admin roles (e.g. workshop supervisor) only receive workshop order status counters.
    const wkOnly = await db.query(`
      SELECT
        (SELECT COUNT(*)::int FROM workshop_orders WHERE status = 'queued') AS wk_queued,
        (SELECT COUNT(*)::int FROM workshop_orders WHERE status = 'in_progress') AS wk_in_progress,
        (SELECT COUNT(*)::int FROM workshop_orders WHERE status = 'ready') AS wk_ready,
        (SELECT COUNT(*)::int FROM workshop_orders WHERE status = 'delivered') AS wk_delivered
    `);
    operations = wkOnly.rows[0] ?? {};
  } else {
    const ops = await db.query(`
      SELECT
        (SELECT COUNT(*)::int FROM clients WHERE deleted_at IS NULL) AS clients,
        (SELECT COUNT(*)::int FROM areas WHERE deleted_at IS NULL) AS areas,
        (SELECT COUNT(*)::int FROM sites) AS sites,
        (SELECT COUNT(*)::int FROM machines WHERE deleted_at IS NULL) AS machines,
        (SELECT COUNT(*)::int FROM maintenance_cycles WHERE status IN ('open', 'in_progress')) AS active_cycles,
        (SELECT COUNT(*)::int FROM maintenance_cards WHERE deleted_at IS NULL AND status IN ('pending', 'assigned', 'in_progress')) AS open_cards,
        (SELECT COUNT(*)::int FROM visits WHERE outcome = 'completed') AS completed_visits,
        (SELECT COUNT(*)::int FROM workshop_orders WHERE status = 'queued') AS wk_queued,
        (SELECT COUNT(*)::int FROM workshop_orders WHERE status = 'in_progress') AS wk_in_progress,
        (SELECT COUNT(*)::int FROM workshop_orders WHERE status = 'ready') AS wk_ready,
        (SELECT COUNT(*)::int FROM workshop_orders WHERE status = 'delivered') AS wk_delivered,
        ${canSeeConflicts ? "(SELECT COUNT(*)::int FROM conflicts WHERE state = 'pending')" : '0'} AS pending_conflicts,
        ${canSeeApprovals ? "(SELECT COUNT(*)::int FROM approval_requests WHERE state = 'pending')" : '0'} AS pending_approvals
    `);
    operations = ops.rows[0] ?? {};
  }

  let finance = null;
  if (canSeeFinance) {
    const fin = await db.query(`
      WITH active_inv AS (
        SELECT i.id, i.total_piasters, i.status,
               COALESCE((
                 SELECT SUM(pa.amount_piasters)::bigint
                 FROM effective_payment_allocations pa
                 JOIN payments p ON p.id = pa.payment_id AND p.status = 'posted'
                 WHERE pa.invoice_id = i.id
               ), 0)::bigint AS paid_piasters
        FROM invoices i
        WHERE i.deleted_at IS NULL AND i.status NOT IN ('cancelled', 'reversed')
      )
      SELECT
        (SELECT COUNT(*)::int FROM active_inv) AS invoice_count,
        (SELECT COALESCE(SUM(total_piasters), 0)::bigint FROM active_inv) AS invoice_total_piasters,
        (SELECT COALESCE(SUM(paid_piasters), 0)::bigint FROM active_inv) AS invoice_paid_piasters,
        (SELECT COALESCE(SUM(GREATEST(0, total_piasters - paid_piasters)), 0)::bigint FROM active_inv) AS receivables_piasters,
        (SELECT COUNT(*)::int FROM invoices WHERE deleted_at IS NULL AND status IN ('cancelled', 'reversed')) AS cancelled_count,
        (SELECT COALESCE(SUM(amount_piasters), 0)::bigint FROM treasury_entries WHERE status = 'posted' AND direction = 'in') AS treasury_in_piasters,
        (SELECT COALESCE(SUM(amount_piasters), 0)::bigint FROM treasury_entries WHERE status = 'posted' AND direction = 'out') AS treasury_out_piasters
    `);
    const row = fin.rows[0] ?? {};
    finance = {
      invoiceCount: row.invoice_count ?? 0,
      invoiceTotalPiasters: Number(row.invoice_total_piasters ?? 0),
      invoicePaidPiasters: Number(row.invoice_paid_piasters ?? 0),
      receivablesPiasters: Number(row.receivables_piasters ?? 0),
      cancelledCount: row.cancelled_count ?? 0,
      treasuryInPiasters: Number(row.treasury_in_piasters ?? 0),
      treasuryOutPiasters: Number(row.treasury_out_piasters ?? 0),
      treasuryNetPiasters: Number(row.treasury_in_piasters ?? 0) - Number(row.treasury_out_piasters ?? 0)
    };
  }

  return Object.freeze({
    operations,
    finance,
    generatedAt: new Date().toISOString()
  });
}

export async function listSalesInvoicesOverview(db, principal, { status = '', limit = 50 } = {}) {
  assertFinanceOrAdmin(principal);
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 50));
  const allowed = new Set(['draft', 'pending_approval', 'issued', 'partially_paid', 'paid', 'overpaid', 'cancelled', 'reversed']);
  const params = [];
  let where = 'i.deleted_at IS NULL';
  if (status === 'overpaid') {
    where += ` AND i.status='paid' AND COALESCE(paid.amount_piasters,0)>i.total_piasters`;
  } else if (status && allowed.has(status)) {
    params.push(status);
    where += ` AND i.status = $${params.length}`;
  }
  params.push(safeLimit);
  const res = await db.query(`
     SELECT i.id, i.document_number, i.kind,
            CASE WHEN i.status='paid' AND COALESCE(paid.amount_piasters,0)>i.total_piasters THEN 'overpaid' ELSE i.status END AS status,
            i.currency,
           i.subtotal_piasters, i.discount_piasters, i.tax_piasters, i.total_piasters,
           i.due_date, i.issued_at, i.created_at,
           c.id AS client_id, c.name AS client_name, c.client_code,
            q.id AS quotation_id, q.display_number AS quotation_number,
            wo.id AS work_order_id, wo.display_number AS work_order_number,
            COALESCE(paid.amount_piasters,0)::text AS paid_piasters,
             (i.total_piasters-COALESCE(paid.amount_piasters,0))::text AS remaining_piasters,
            (COALESCE(v.snapshot->'linkage'->>'extraCostId', v.snapshot->>'extraCostId')) AS extra_cost_id
    FROM invoices i
    LEFT JOIN clients c ON c.id = i.client_id
    LEFT JOIN LATERAL (
      SELECT snapshot FROM invoice_versions WHERE invoice_id=i.id ORDER BY version DESC LIMIT 1
    ) v ON TRUE
    LEFT JOIN quotations q ON q.id = NULLIF(COALESCE(v.snapshot->'linkage'->>'quotationId', v.snapshot->>'quotationId'),'')::uuid
    LEFT JOIN workshop_orders wo ON wo.id = NULLIF(COALESCE(v.snapshot->'linkage'->>'workOrderId', v.snapshot->>'workOrderId'),'')::uuid
    LEFT JOIN LATERAL (
      SELECT SUM(pa.amount_piasters)::bigint AS amount_piasters
      FROM effective_payment_allocations pa JOIN payments p ON p.id=pa.payment_id AND p.status='posted'
      WHERE pa.invoice_id=i.id
    ) paid ON TRUE
    WHERE ${where}
    ORDER BY i.created_at DESC, i.document_number DESC
    LIMIT $${params.length}
  `, params);
  return Object.freeze({ invoices: res.rows.map((row) => Object.freeze({
    ...row,
    invoice_pdf_path: `/api/v3/sales/invoices/${row.id}/pdf`
  })) });
}

export async function listWorkshopExtraCosts(db, principal, { limit = 100 } = {}) {
  assertAuthenticated(principal);
  const perms = new Set(principal.permissionCodes ?? principal.permissions ?? []);
  if (principal.role !== 'admin' || (!perms.has('finance.manage') && !perms.has('users.manage'))) {
    throw new DomainError('FORBIDDEN', 403, 'مصروفات الورشة الإضافية متاحة للمالك والإدارة المالية فقط.');
  }
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 100));
  const res = await db.query(`
    SELECT oec.id, oec.workshop_order_id, wo.display_number AS work_order_number,
      wo.status AS work_order_status, q.id AS quotation_id, q.display_number AS quotation_number,
      q.client_id, c.name AS client_name, oec.category,
      oec.amount_piasters::text AS amount_piasters, oec.entered_by, e.full_name AS entered_by_name,
       oec.approved_by, oec.rejected_by, oec.rejected_at, oec.rejection_reason, oec.occurred_at,
      al.after_data AS distribution, inv.id AS additional_invoice_id, inv.document_number AS additional_invoice_number
    FROM order_extra_costs oec
    JOIN workshop_orders wo ON wo.id=oec.workshop_order_id
    JOIN quote_versions qv ON qv.id=wo.approved_quote_version_id
    JOIN quotations q ON q.id=qv.quotation_id
    LEFT JOIN clients c ON c.id=q.client_id
    LEFT JOIN employees e ON e.id=(SELECT employee_id FROM users WHERE id=oec.entered_by)
    LEFT JOIN LATERAL (
      SELECT after_data FROM audit_log
      WHERE entity_type='order_extra_cost' AND entity_id=oec.id AND action='workshop.extra-cost.approved'
      ORDER BY occurred_at DESC LIMIT 1
    ) al ON TRUE
    LEFT JOIN invoices inv ON inv.id = NULLIF(al.after_data->>'additionalInvoiceId','')::uuid
    ORDER BY (oec.approved_by IS NULL) DESC, oec.occurred_at DESC
    LIMIT $1
  `, [safeLimit]);
  const items = res.rows.map((row) => {
    const dist = row.distribution && typeof row.distribution === 'object' ? row.distribution : null;
    const amount = Number(row.amount_piasters);
    const customerShare = dist ? Number(dist.customerSharePiasters ?? 0) : null;
    const companyShare = dist ? Number(dist.companySharePiasters ?? amount - customerShare) : null;
    return Object.freeze({
      id: row.id, workshopOrderId: row.workshop_order_id, workOrderNumber: row.work_order_number,
      workOrderStatus: row.work_order_status, quotationId: row.quotation_id,
      quotationNumber: row.quotation_number, clientId: row.client_id, clientName: row.client_name,
      category: row.category, amountPiasters: amount, enteredBy: row.entered_by,
       enteredByName: row.entered_by_name, approved: Boolean(row.approved_by),
       rejected: Boolean(row.rejected_by), rejectedBy: row.rejected_by,
       rejectedAt: row.rejected_at, rejectionReason: row.rejection_reason,
      approvedBy: row.approved_by, occurredAt: row.occurred_at,
      customerSharePiasters: customerShare, companySharePiasters: companyShare,
      profitImpactPiasters: dist ? Number(dist.profitImpactPiasters ?? -(companyShare ?? amount)) : null,
      chargeMode: dist?.chargeMode ?? null,
      additionalInvoiceId: row.additional_invoice_id,
      additionalInvoiceNumber: row.additional_invoice_number,
      additionalInvoicePdfPath: row.additional_invoice_id ? `/api/v3/sales/invoices/${row.additional_invoice_id}/pdf` : null
    });
  });
  return Object.freeze({ extraCosts: Object.freeze(items) });
}

export async function getTreasuryOverview(db, principal, { limit = 50 } = {}) {
  assertFinanceOrAdmin(principal);
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 50));
  const totals = await db.query(`
    SELECT
      COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_piasters ELSE 0 END), 0)::bigint AS total_in_piasters,
      COALESCE(SUM(CASE WHEN direction = 'out' THEN amount_piasters ELSE 0 END), 0)::bigint AS total_out_piasters,
      COUNT(*)::int AS total_entries
    FROM treasury_entries
    WHERE status = 'posted'
  `);
  const recent = await db.query(`
    SELECT id, direction, kind, amount_piasters, source_type, occurred_at, status
    FROM treasury_entries
    ORDER BY occurred_at DESC
    LIMIT $1
  `, [safeLimit]);
  const t = totals.rows[0] ?? {};
  return Object.freeze({
    totals: {
      totalInPiasters: Number(t.total_in_piasters ?? 0),
      totalOutPiasters: Number(t.total_out_piasters ?? 0),
      netPiasters: Number(t.total_in_piasters ?? 0) - Number(t.total_out_piasters ?? 0),
      totalEntries: t.total_entries ?? 0
    },
    entries: recent.rows
  });
}

export async function listWorkshopOrdersAdmin(db, principal, { status = '', limit = 50, deliveryAlertLeadDays = undefined } = {}) {
  assertAuthenticated(principal);
  const perms = new Set(principal.permissionCodes ?? principal.permissions ?? []);
  if (!perms.has('workshop.production') && !perms.has('users.manage') && !perms.has('finance.manage')) {
    throw new DomainError('FORBIDDEN', 403, 'قائمة أوامر الورشة مش متاحة لحسابك.');
  }
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 50));
  const allowed = new Set(['approved', 'queued', 'in_progress', 'quality_review', 'ready', 'delivered', 'cancelled']);
  const params = [];
  let where = '1=1';
  if (status && allowed.has(status)) {
    params.push(status);
    where += ` AND w.status = $${params.length}`;
  }
  params.push(safeLimit);
  const leadDays = await readDeliveryAlertLeadDays(db, deliveryAlertLeadDays);
  const todayDate = cairoDateString();
  const res = await db.query(`
      SELECT w.id, w.display_number, w.status, w.accepted_scope, w.approved_at, w.version, w.received_at, w.responsible_employee_id,
           COALESCE((SELECT jsonb_agg(jsonb_build_object('id',q.id,'description',q.description,'quantity',q.quantity::text,
             'required',(q.quantity+COALESCE((SELECT SUM(c.quantity_delta) FROM workshop_change_orders c
               LEFT JOIN workshop_production_scope s ON s.change_order_id=c.id
               WHERE c.workshop_order_id=w.id AND c.status='approved' AND (s.quote_item_id=q.id OR
                 (s.quote_item_id IS NULL AND (SELECT COUNT(*) FROM quote_items z WHERE z.quote_version_id=w.approved_quote_version_id)=1))),0))::text,
             'good',COALESCE((SELECT SUM(CASE WHEN e.kind='rework_open' THEN -e.quantity ELSE e.quantity END)
               FROM workshop_production_events e WHERE e.quote_item_id=q.id AND e.workshop_order_id=w.id),0)::text,
               'components',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'materialId',c.material_id,'dimensions',
                 jsonb_strip_nulls(jsonb_build_object('sheetWidthMm',c.dimensions->'sheetWidthMm','sheetLengthMm',c.dimensions->'sheetLengthMm',
                   'partWidthMm',c.dimensions->'partWidthMm','partLengthMm',c.dimensions->'partLengthMm')),
               'customerOwned',COALESCE(c.dimensions->>'customerOwned','false')='true')) FROM item_components c WHERE c.quote_item_id=q.id),'[]'::jsonb))
             ORDER BY q.display_position) FROM quote_items q WHERE q.quote_version_id=w.approved_quote_version_id),'[]'::jsonb) AS production_items,
           COALESCE((SELECT jsonb_agg(jsonb_build_object('cycleId',e.cycle_id,'itemId',e.quote_item_id,'quantity',e.quantity::text,
             'closed',EXISTS(SELECT 1 FROM workshop_production_events z WHERE z.cycle_id=e.cycle_id AND z.kind='rework_close'),
             'reviewed',EXISTS(SELECT 1 FROM workshop_rework_cost_reviews r WHERE r.cycle_id=e.cycle_id)))
             FROM workshop_production_events e WHERE e.workshop_order_id=w.id AND e.kind='rework_open'),'[]'::jsonb) AS production_cycles,
           COALESCE((SELECT jsonb_agg(jsonb_build_object('eventId',r.production_event_id,'quantity',r.quantity::text))
             FROM workshop_excess_reviews r JOIN workshop_production_events e ON e.id=r.production_event_id
             WHERE e.workshop_order_id=w.id AND r.reviewed_by IS NULL),'[]'::jsonb) AS production_excess,
           COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'delta',c.quantity_delta::text,'itemId',s.quote_item_id)) FROM workshop_change_orders c
             LEFT JOIN workshop_production_scope s ON s.change_order_id=c.id
             WHERE c.workshop_order_id=w.id AND c.status='approved' AND c.quantity_delta<>0),'[]'::jsonb) AS production_changes,
             (SELECT jsonb_build_object('id',p.id,'revision',p.revision,'status',p.status,'plan',p.plan,
               'confirmed',COALESCE((SELECT jsonb_agg(c.sheet_index) FROM workshop_cut_plan_confirmations c WHERE c.plan_id=p.id),'[]'::jsonb),
               'settled',COALESCE((SELECT jsonb_agg(s.sheet_index) FROM workshop_cut_plan_sources s WHERE s.plan_id=p.id AND s.status='settled'),
                 (SELECT jsonb_agg(s.cut_plan_sheet_index) FROM workshop_sheet_settlements s WHERE s.cut_plan_revision_id=p.id),'[]'::jsonb))
               FROM workshop_cut_plan_revisions p WHERE p.workshop_order_id=w.id ORDER BY p.revision DESC LIMIT 1) AS saved_cut_plan,
             COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'materialId',p.material_id,'materialName',m.name,'quantity',p.quantity::text))
               FROM workshop_material_purchases p JOIN materials m ON m.id=p.material_id WHERE p.status='posted' AND p.unit='sheet' AND EXISTS(
                 SELECT 1 FROM item_components c JOIN quote_items q ON q.id=c.quote_item_id WHERE q.quote_version_id=w.approved_quote_version_id
                 AND c.material_id=p.material_id AND COALESCE(c.dimensions->>'customerOwned','false')<>'true')),'[]'::jsonb) AS sheet_sources,
             COALESCE((SELECT jsonb_agg(jsonb_build_object('id',o.id,'materialId',o.material_id,'materialName',m.name,
               'widthMm',o.width::text,'lengthMm',o.length::text,'shape',o.shape,'version',o.version)) FROM offcuts o JOIN materials m ON m.id=o.material_id
               WHERE EXISTS(SELECT 1 FROM item_components c JOIN quote_items q ON q.id=c.quote_item_id WHERE q.quote_version_id=w.approved_quote_version_id
                 AND c.material_id=o.material_id AND COALESCE(c.dimensions->>'customerOwned','false')<>'true')
               AND EXISTS(SELECT 1 FROM workshop_material_cost_allocations a WHERE a.offcut_id=o.id AND a.allocation_kind='offcut'
                 AND a.status='posted' AND a.amount_piasters=o.book_value_piasters AND a.purchase_id=o.source_purchase_id)
               AND (o.status='available' OR EXISTS(SELECT 1 FROM workshop_cut_plan_sources s JOIN workshop_cut_plan_revisions p ON p.id=s.plan_id
                 WHERE s.offcut_id=o.id AND s.status='reserved' AND p.workshop_order_id=w.id))
               AND ((o.shape->>'geometry'='rectangle' AND o.quality='usable') OR
                 (o.shape->>'geometry'='irregular' AND o.quality='limited' AND o.shape->>'reviewRequired'='false'))), '[]'::jsonb) AS plan_offcut_sources,
           COALESCE((SELECT jsonb_agg(jsonb_build_object('id',i.id,'materialName',m.name,'planned',i.planned_quantity::text,
             'issued',i.issued_quantity::text,'status',i.status,'shortageId',i.shortage_id) ORDER BY m.name)
             FROM workshop_material_issues i JOIN materials m ON m.id=i.material_id WHERE i.workshop_order_id=w.id),'[]'::jsonb) AS material_issues,
           (SELECT jsonb_build_object('carrierName',s.carrier_name,'costPiasters',s.cost_piasters::text,
             'collectedPiasters',s.collected_piasters::text,'trackingNumber',s.tracking_number)
             FROM workshop_shipment_details s JOIN deliveries d ON d.id=s.delivery_id
             WHERE d.workshop_order_id=w.id ORDER BY d.delivered_at DESC LIMIT 1) AS shipment,
           w.delivery_deadline::text AS delivery_deadline, w.is_urgent, w.on_hold,
           w.urgent_changed_by, w.urgent_changed_at,
           e.full_name AS employee_name,
           ph.id AS pending_hold_id, ph.reason AS pending_hold_reason,
           ph.hold_days AS pending_hold_days,
           ph.proposed_deadline::text AS pending_hold_proposed_deadline
    FROM workshop_orders w
    LEFT JOIN employees e ON e.id = w.responsible_employee_id
    LEFT JOIN LATERAL (
      SELECT h.id, h.reason, h.hold_days, h.proposed_deadline
      FROM workshop_order_holds h
      WHERE h.workshop_order_id = w.id AND h.status = 'pending_admin_approval'
      ORDER BY h.requested_at DESC
      LIMIT 1
    ) ph ON TRUE
    WHERE ${where}
    ORDER BY w.is_urgent DESC, w.delivery_deadline ASC NULLS LAST, w.approved_at DESC, w.display_number DESC
    LIMIT $${params.length}
  `, params);
  const canSeeFinance = principal.role === 'admin' && (perms.has('finance.manage') || perms.has('users.manage'));
  const offcutWarehouses=canSeeFinance?(await db.query("SELECT id,name FROM warehouses WHERE kind='offcuts' AND active=TRUE ORDER BY name")).rows:[];
  const FORBIDDEN_SCOPE_KEY_RE = /(price|cost|profit|margin|piaster|invoice|payment|discount|tax|total|amount|currency)/i;
  const sanitizeScope = (scope) => {
    if (!scope || typeof scope !== 'object' || Array.isArray(scope) || canSeeFinance) return scope;
    const clean = {};
    for (const [key, value] of Object.entries(scope)) {
      if (FORBIDDEN_SCOPE_KEY_RE.test(key)) continue;
      clean[key] = value && typeof value === 'object' && !Array.isArray(value) ? sanitizeScope(value) : value;
    }
    return clean;
  };
  return Object.freeze({
    offcutWarehouses,
    deliveryAlertLeadDays: leadDays,
    deliveryToday: todayDate,
    orders: res.rows.map((row) => {
      const deadlineAlert = evaluateDeliveryDeadlineAlert({
        deliveryDeadline: row.delivery_deadline,
        todayDate,
        status: row.status,
        leadDays
      });
      return {
        ...row,
        shipment: canSeeFinance ? row.shipment : null,
        saved_cut_plan: principal.role==='admin' || (principal.role==='operations' && principal.employeeId && principal.employeeId===row.responsible_employee_id)
          ? row.saved_cut_plan : null,
        sheet_sources: canSeeFinance ? row.sheet_sources : [],
        plan_offcut_sources: canSeeFinance && row.status==='queued' ? row.plan_offcut_sources : [],
        deliveryDeadline: row.delivery_deadline ?? null,
        isUrgent: row.is_urgent === true,
        onHold: row.on_hold === true,
        deliveryAlert: deadlineAlert.alert,
        daysRemaining: deadlineAlert.daysRemaining,
        pendingHold: row.pending_hold_id ? {
          id: row.pending_hold_id,
          reason: row.pending_hold_reason,
          holdDays: Number(row.pending_hold_days),
          proposedDeadline: row.pending_hold_proposed_deadline
        } : null,
        accepted_scope: sanitizeScope(row.accepted_scope)
      };
    })
  });
}
