import { DomainError } from '../core/api-errors.mjs';
import { evaluateOrderProfitLifecycle } from '../core/v54-policy-enforcement.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requireAdmin(principal) {
  if (!principal || principal.role !== 'admin' || !UUID_RE.test(principal.userId ?? '')
      || !Array.isArray(principal.permissionCodes) || !(principal.permissionCodes.includes('finance.manage') || principal.permissionCodes.includes('users.manage'))) {
    throw new DomainError('COST_COMPARISON_FORBIDDEN', 403, 'مقارنة التكلفة متاحة للإدارة المالية فقط.');
  }
}

/**
 * Expected vs Actual cost comparison per workshop order.
 * Strictly read-only — never modifies pricing-calculator.mjs formulas.
 */
export async function getWorkshopCostComparison(db, principal, { workshopOrderId } = {}) {
  requireAdmin(principal);
  if (workshopOrderId && !UUID_RE.test(workshopOrderId)) {
    throw new DomainError('INVALID_WORK_ORDER_ID', 400, 'معرّف أمر الشغل غير صالح.');
  }

  const ordersRes = await db.query(`
    SELECT wo.id, wo.display_number, wo.status, wo.approved_at,
           cs.total_cost_piasters::bigint AS expected_cost_piasters, cs.input_snapshot,
           COALESCE((
             -- quote_items stores the exact extended line total in this column.
             SELECT SUM(qi.selling_price_piasters)::bigint
             FROM quote_items qi
             WHERE qi.quote_version_id = wo.approved_quote_version_id
           ), 0)::bigint AS quoted_revenue_piasters,
           COALESCE((SELECT SUM(c.price_delta_piasters) FROM workshop_change_orders c
             WHERE c.workshop_order_id=wo.id AND c.status='approved'),0)::bigint AS approved_price_delta,
           COALESCE((SELECT SUM(c.cost_delta_piasters) FROM workshop_change_orders c
             WHERE c.workshop_order_id=wo.id AND c.status='approved'),0)::bigint AS approved_cost_delta,
           COALESCE((SELECT SUM(c.refund_net_piasters) FROM workshop_defect_cases c
             WHERE c.workshop_order_id=wo.id AND c.status IN ('decided','closed')),0)::bigint AS defect_refund_net,
           (SELECT s.cost_piasters FROM workshop_shipment_details s JOIN deliveries d ON d.id=s.delivery_id
             WHERE d.workshop_order_id=wo.id ORDER BY d.delivered_at DESC LIMIT 1) AS actual_shipping_piasters,
           (SELECT s.collected_piasters FROM workshop_shipment_details s JOIN deliveries d ON d.id=s.delivery_id
             WHERE d.workshop_order_id=wo.id ORDER BY d.delivered_at DESC LIMIT 1) AS declared_shipping_collected,
           COALESCE((SELECT SUM(e.amount_piasters) FROM active_workshop_shipment_events e JOIN deliveries d ON d.id=e.delivery_id
             WHERE d.workshop_order_id=wo.id AND e.kind='compensation_approve'),0) AS compensation_approved,
           COALESCE((SELECT SUM(e.amount_piasters) FROM active_workshop_shipment_events e JOIN deliveries d ON d.id=e.delivery_id
             WHERE d.workshop_order_id=wo.id AND e.kind='compensation_receive'),0) AS compensation_received,
           COALESCE((SELECT SUM(e.amount_piasters) FROM active_workshop_shipment_events e JOIN deliveries d ON d.id=e.delivery_id
             WHERE d.workshop_order_id=wo.id AND e.kind='carrier_payment'),0) AS carrier_paid,
           COALESCE((
             SELECT SUM(wma.amount_piasters)::bigint
             FROM workshop_material_cost_allocations wma
             WHERE wma.workshop_order_id = wo.id AND wma.status = 'posted' AND wma.allocation_kind='consumption'
           ), 0)::bigint AS actual_material_piasters,
           COALESCE((
             SELECT SUM(oec.amount_piasters)::bigint
             FROM order_extra_costs oec
             WHERE oec.workshop_order_id = wo.id AND oec.approved_by IS NOT NULL
           ), 0)::bigint AS approved_extra_piasters,
           COALESCE((
             SELECT SUM(wse.amount_piasters)::bigint
             FROM workshop_service_expenses wse
             WHERE wse.workshop_order_id = wo.id AND wse.status = 'posted'
           ), 0)::bigint AS service_expense_piasters
    FROM workshop_orders wo
    JOIN quote_versions qv ON qv.id = wo.approved_quote_version_id
    LEFT JOIN cost_snapshots cs ON cs.id = qv.selected_cost_snapshot_id
    WHERE ($1::uuid IS NULL OR wo.id = $1::uuid)
    ORDER BY wo.approved_at DESC
    LIMIT 60
  `, [workshopOrderId || null]);

  const tables = (await db.query("SELECT to_regclass('workshop_cost_approvals') AS approvals, to_regclass('workshop_defect_cases') AS defects, to_regclass('workshop_production_variances') AS variances")).rows[0];
  const ids = ordersRes.rows.map((r) => r.id);
  const approvals = tables.approvals && ids.length ? (await db.query(`
    SELECT DISTINCT ON (workshop_order_id) workshop_order_id, action,
      revenue_piasters::text AS revenue, cost_piasters::text AS cost,
      allocated_overhead_piasters::text AS overhead, shipping_cost_piasters::text AS shipping, other_income_piasters::text AS other_income
    FROM workshop_cost_approvals WHERE workshop_order_id=ANY($1::uuid[])
    ORDER BY workshop_order_id, sequence_number DESC
  `, [ids])).rows : [];
  const latestApproval = new Map(approvals.map((a) => [a.workshop_order_id, a]));
  const recordedCosts = new Map();
  if (ids.length && tables.defects) {
    const rows = (await db.query(`SELECT workshop_order_id, SUM(company_cost_piasters)::text AS cost
      FROM workshop_defect_cases WHERE workshop_order_id=ANY($1::uuid[]) AND status IN ('decided','closed')
      GROUP BY workshop_order_id`, [ids])).rows;
    for (const r of rows) recordedCosts.set(r.workshop_order_id, BigInt(r.cost ?? 0));
  }
  if (ids.length && tables.variances) {
    const rows = (await db.query(`SELECT workshop_order_id, SUM(company_cost_piasters)::text AS cost
      FROM workshop_production_variances WHERE workshop_order_id=ANY($1::uuid[])
      GROUP BY workshop_order_id`, [ids])).rows;
    for (const r of rows) recordedCosts.set(r.workshop_order_id, (recordedCosts.get(r.workshop_order_id) ?? 0n) + BigInt(r.cost ?? 0));
  }

  const rows = ordersRes.rows.map((r) => {
    const expected = BigInt(r.expected_cost_piasters ?? 0) + BigInt(r.approved_cost_delta ?? 0);
    const material = BigInt(r.actual_material_piasters ?? 0);
    const extra = BigInt(r.approved_extra_piasters ?? 0);
    const service = BigInt(r.service_expense_piasters ?? 0);
    const recorded = recordedCosts.get(r.id) ?? 0n;
    const calculation=r.input_snapshot?.calculation;
    const estimatedOverhead=(calculation?.products ?? []).reduce((sum,p)=>sum+BigInt(p.overheadPiasters ?? 0),0n);
    const estimatedShipping=BigInt(r.actual_shipping_piasters ?? calculation?.shippingActualCostPiasters ?? 0);
    const shippingRevenue=BigInt(calculation?.shippingCollectedPiasters ?? 0);
    const approval = latestApproval.get(r.id);
    // Until reviewed, these are estimates. Keep the approved components in the
    // immutable approval so subsequent cost changes invalidate finalization.
    const approved=approval?.action==='finalized';
    const overhead=approved && approval.overhead!=null ? BigInt(approval.overhead) : estimatedOverhead;
    const shipping=approved && approval.shipping!=null ? BigInt(approval.shipping) : estimatedShipping;
    const direct=material + extra + service + recorded;
    const actual = direct + overhead + shipping;
    const revenue = BigInt(r.quoted_revenue_piasters ?? 0) + shippingRevenue + BigInt(r.approved_price_delta ?? 0) - BigInt(r.defect_refund_net ?? 0);
    const variance = actual - expected;
    const variancePercent = expected > 0n ? Number(((Number(variance) / Number(expected)) * 100).toFixed(1)) : 0;
    const compensation=BigInt(r.compensation_approved??0);
    const actualProfit = revenue + compensation - actual;
    const finalized = approval?.action === 'finalized'
      && (approval.overhead!=null || estimatedOverhead===0n) && (approval.shipping!=null || estimatedShipping===0n)
      && BigInt(approval.revenue) === revenue && BigInt(approval.cost) === actual && BigInt(approval.other_income??0)===compensation;
    const profitLifecycle = evaluateOrderProfitLifecycle({
      estimatedProfitPiasters: (revenue - expected).toString(),
      actualRevenuePiasters: (revenue+compensation).toString(),
      actualCostPiasters: actual.toString(),
      costFinalized: finalized
    });

    return {
      workshopOrderId: r.id,
      displayNumber: r.display_number,
      status: r.status,
      expectedCostPiasters: expected.toString(),
      actualMaterialPiasters: material.toString(),
      approvedExtraPiasters: extra.toString(),
      serviceExpensePiasters: service.toString(),
      recordedLossAndDefectPiasters: recorded.toString(),
      postedDirectCostPiasters:direct.toString(), estimatedOverheadPiasters:estimatedOverhead.toString(),
      estimatedShippingCostPiasters:estimatedShipping.toString(), shippingRevenuePiasters:shippingRevenue.toString(),
      approvedPriceDeltaPiasters:String(r.approved_price_delta ?? 0),
      declaredShippingCollectedPiasters:r.declared_shipping_collected == null ? null : String(r.declared_shipping_collected),
      allocatedOverheadPiasters:overhead.toString(), shippingCostPiasters:shipping.toString(),
      costComponentsApproved:finalized,
      actualTotalCostPiasters: actual.toString(),
      variancePiasters: variance.toString(),
      variancePercent,
      quotedRevenuePiasters: revenue.toString(),
      approvedCompensationPiasters:compensation.toString(), receivedCompensationPiasters:String(r.compensation_received??0),
      carrierPaidPiasters:String(r.carrier_paid??0),
      actualProfitPiasters: actualProfit.toString(),
      estimatedProfitPiasters: profitLifecycle.estimatedProfitPiasters,
      profitVariancePiasters: profitLifecycle.variancePiasters,
      profitState: profitLifecycle.profitState,
      overBudget: variance > 0n
    };
  });

  const totals = rows.reduce((acc, row) => ({
    expected: acc.expected + BigInt(row.expectedCostPiasters),
    actual: acc.actual + BigInt(row.actualTotalCostPiasters),
    revenue: acc.revenue + BigInt(row.quotedRevenuePiasters), income:acc.income+BigInt(row.approvedCompensationPiasters)
  }), { expected: 0n, actual: 0n, revenue: 0n, income:0n });

  return Object.freeze({
    orders: rows,
    totals: {
      expectedCostPiasters: totals.expected.toString(),
      actualTotalCostPiasters: totals.actual.toString(),
      variancePiasters: (totals.actual - totals.expected).toString(),
      quotedRevenuePiasters: totals.revenue.toString(),
      approvedCompensationPiasters:totals.income.toString(), actualProfitPiasters: (totals.revenue + totals.income - totals.actual).toString()
    }
  });
}
