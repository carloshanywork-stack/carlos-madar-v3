import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { revalueRemainingAndOffcuts } from './inventory-valuation.mjs';
import { postOffcutValuation } from './stock-valuation-service.mjs';

// Dimensions and remaining_area are stored in square millimetres for offcuts.
// Read and lock the actual rows; caller-supplied costs and fractions are never authoritative.
export async function revalueStoredOffcuts(tx, actor, { materialId, newLastPurchasePricePiasters }, valuationDate = null) {
  if (actor?.role !== 'admin' || !actor.userId || !actor.operationId) {
    throw new DomainError('FORBIDDEN', 403, 'إعادة تقييم البواقي متاحة للأدمن فقط.');
  }
  const material = (await tx.query(`SELECT width::text AS width, length::text AS length,
    round(width*length*100000000)::text AS area_scaled FROM materials WHERE id=$1 FOR SHARE`, [materialId])).rows[0];
  if (!material) throw new DomainError('INVENTORY_MATERIAL_REQUIRED', 404, 'الخامة مش موجودة.');
  const price = (await tx.query(`SELECT price_piasters::text AS value, unit FROM material_prices
    WHERE material_id=$1 AND price_kind='actual' AND effective_to IS NULL
    ORDER BY effective_from DESC LIMIT 1 FOR SHARE`, [materialId])).rows[0];
  if (!price || !['sheet','piece'].includes(price.unit) || String(newLastPurchasePricePiasters) !== price.value) {
    throw new DomainError('INVENTORY_LAST_PURCHASE_PRICE_REQUIRED', 409, 'إعادة التقييم لازم تستخدم آخر سعر شراء مسجل للوح.');
  }
  const rows = (await tx.query(`SELECT id, book_value_piasters::text AS value,
    round(remaining_area*100000000)::text AS area_scaled FROM offcuts
    WHERE material_id=$1 AND status IN ('available','reserved') AND quality IN ('usable','limited')
      AND NOT EXISTS (SELECT 1 FROM offcut_allocations a JOIN workshop_issued_offcut_sources s ON s.allocation_id=a.id
        JOIN workshop_material_issues i ON i.id=s.issue_id WHERE a.offcut_id=offcuts.id AND i.status='open')
    ORDER BY id FOR UPDATE`, [materialId])).rows;
  if (rows.length && (!material.area_scaled || BigInt(material.area_scaled) <= 0n)) {
    throw new DomainError('INVENTORY_SHEET_DIMENSIONS_REQUIRED', 409, 'حدد أبعاد اللوح قبل إعادة تقييم البواقي.');
  }
  const offcuts = [];
  for (const row of rows) {
    const original = (await tx.query(`SELECT original_cost_piasters::text AS value FROM inventory_revaluation_history
      WHERE material_id=$1 AND offcut_id=$2 ORDER BY revalued_at, id LIMIT 1`, [materialId, row.id])).rows[0];
    const area = BigInt(row.area_scaled), sheetArea = BigInt(material.area_scaled);
    if (area > sheetArea || area <= 0n) throw new DomainError('OFFCUT_FRACTION_INVALID', 409, 'مساحة الباقي غير متوافقة مع اللوح.');
    offcuts.push({ offcutId: row.id, originalCostPiasters: original?.value ?? row.value,
      currentValuePiasters: row.value, fractionNumerator: area, fractionDenominator: sheetArea });
  }
  const revaluedAt = valuationDate
    ? (await tx.query("SELECT (($1::date::timestamp + time '12:00') AT TIME ZONE 'Africa/Cairo') AS at",[valuationDate])).rows[0].at
    : new Date().toISOString();
  const result = revalueRemainingAndOffcuts({ materialId, newLastPurchasePricePiasters, remainingOffcuts: offcuts, revaluedAt });
  for (const off of result.revaluedOffcuts) {
    if (off.deltaPiasters === '0') continue;
    await tx.query('UPDATE offcuts SET book_value_piasters=$2, version=version+1 WHERE id=$1', [off.offcutId, off.revaluedValuePiasters]);
    const historyId=randomUUID();
    await tx.query(`INSERT INTO inventory_revaluation_history
      (id, material_id, offcut_id, valuation_basis, original_cost_piasters, previous_value_piasters, revalued_value_piasters, delta_piasters, last_purchase_price_piasters, revalued_at, actor_id, operation_id)
      VALUES ($1,$2,$3,'last_purchase_price',$4,$5,$6,$7,$8,$9,$10,$11)`,
    [historyId, materialId, off.offcutId, off.originalCostPiasters, off.previousValuePiasters,
      off.revaluedValuePiasters, off.deltaPiasters, result.newLastPurchasePricePiasters, result.revaluedAt, actor.userId, actor.operationId]);
    await postOffcutValuation(tx,actor,historyId);
  }
  await tx.query(`INSERT INTO audit_log (id,actor_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES ($1,$2,$3,'inventory.revalued_last_purchase','material',$4,NOW(),$5::jsonb)`,
  [randomUUID(), actor.userId, actor.operationId, materialId, JSON.stringify({
    newLastPurchasePricePiasters: result.newLastPurchasePricePiasters, offcutsCount: result.revaluedOffcuts.length,
    totalRevaluationDeltaPiasters: result.totalRevaluationDeltaPiasters
  })]);
  return result;
}

// A purchase must still be recorded when a legacy material has no sheet dimensions.
// Surface that case for review instead of inventing a valuation.
export async function revalueOffcutsAfterPurchase(tx, actor, materialId, unitCostPiasters, unit, valuationDate) {
  const row = (await tx.query(`SELECT m.width, m.length, EXISTS (
    SELECT 1 FROM offcuts o WHERE o.material_id=m.id AND o.status IN ('available','reserved')
      AND o.quality IN ('usable','limited')) AS has_offcuts
    FROM materials m WHERE m.id=$1`, [materialId])).rows[0];
  if (!row?.has_offcuts) return { status: 'not_needed' };
  if (!row.width || !row.length || BigInt(unitCostPiasters) <= 0n || !['sheet', 'piece'].includes(unit)) {
    await tx.query(`INSERT INTO audit_log (id,actor_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
      VALUES ($1,$2,$3,'inventory.revaluation_needs_review','material',$4,NOW(),$5::jsonb)`,
    [randomUUID(), actor.userId, actor.operationId, materialId, JSON.stringify({ reason: 'sheet_dimensions_or_price_missing' })]);
    return { status: 'needs_review' };
  }
  const result = await revalueStoredOffcuts(tx, actor, { materialId, newLastPurchasePricePiasters: unitCostPiasters }, valuationDate);
  return { status: 'applied', deltaPiasters: result.totalRevaluationDeltaPiasters };
}
