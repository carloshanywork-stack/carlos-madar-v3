import { DomainError } from '../core/api-errors.mjs';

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
           cs.total_cost_piasters::bigint AS expected_cost_piasters,
           COALESCE((
             SELECT SUM(qi.quantity * qi.selling_price_piasters)::bigint
             FROM quote_items qi
             WHERE qi.quote_version_id = wo.approved_quote_version_id
           ), 0)::bigint AS quoted_revenue_piasters,
           COALESCE((
             SELECT SUM(wma.amount_piasters)::bigint
             FROM workshop_material_cost_allocations wma
             WHERE wma.workshop_order_id = wo.id AND wma.status = 'posted'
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

  const rows = ordersRes.rows.map((r) => {
    const expected = BigInt(r.expected_cost_piasters ?? 0);
    const material = BigInt(r.actual_material_piasters ?? 0);
    const extra = BigInt(r.approved_extra_piasters ?? 0);
    const service = BigInt(r.service_expense_piasters ?? 0);
    const actual = material + extra + service;
    const revenue = BigInt(r.quoted_revenue_piasters ?? 0);
    const variance = actual - expected;
    const variancePercent = expected > 0n ? Number(((Number(variance) / Number(expected)) * 100).toFixed(1)) : 0;
    const actualProfit = revenue - actual;

    return {
      workshopOrderId: r.id,
      displayNumber: r.display_number,
      status: r.status,
      expectedCostPiasters: expected.toString(),
      actualMaterialPiasters: material.toString(),
      approvedExtraPiasters: extra.toString(),
      serviceExpensePiasters: service.toString(),
      actualTotalCostPiasters: actual.toString(),
      variancePiasters: variance.toString(),
      variancePercent,
      quotedRevenuePiasters: revenue.toString(),
      actualProfitPiasters: actualProfit.toString(),
      overBudget: variance > 0n
    };
  });

  const totals = rows.reduce((acc, row) => ({
    expected: acc.expected + BigInt(row.expectedCostPiasters),
    actual: acc.actual + BigInt(row.actualTotalCostPiasters),
    revenue: acc.revenue + BigInt(row.quotedRevenuePiasters)
  }), { expected: 0n, actual: 0n, revenue: 0n });

  return Object.freeze({
    orders: rows,
    totals: {
      expectedCostPiasters: totals.expected.toString(),
      actualTotalCostPiasters: totals.actual.toString(),
      variancePiasters: (totals.actual - totals.expected).toString(),
      quotedRevenuePiasters: totals.revenue.toString(),
      actualProfitPiasters: (totals.revenue - totals.actual).toString()
    }
  });
}
