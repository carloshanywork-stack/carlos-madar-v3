// Use only the latest approved allocation for each order. Reopened orders and
// legacy approvals without component values do not enter the sample.
export async function resolveWorkshopOverheadBasis(db,pricing) {
  if (pricing?.overheadBasis?.method!=='historical-or-monthly') return pricing;
  const row=(await db.query(`WITH latest AS (
    SELECT DISTINCT ON (workshop_order_id) action,cost_piasters,allocated_overhead_piasters,shipping_cost_piasters
    FROM workshop_cost_approvals ORDER BY workshop_order_id,sequence_number DESC
  ) SELECT COUNT(*)::int AS samples,COALESCE(SUM(allocated_overhead_piasters),0)::text AS overhead,
    COALESCE(SUM(cost_piasters-allocated_overhead_piasters-shipping_cost_piasters),0)::text AS direct
    FROM latest WHERE action='finalized' AND allocated_overhead_piasters IS NOT NULL
      AND shipping_cost_piasters IS NOT NULL AND cost_piasters>allocated_overhead_piasters+shipping_cost_piasters`)).rows[0];
  return {...pricing,overheadBasis:{...pricing.overheadBasis,
    historicalOverheadPiasters:row.overhead,historicalDirectPiasters:row.direct,historicalOrderCount:Number(row.samples)}};
}
