import { DomainError } from '../core/api-errors.mjs';

function toBigIntNonNeg(value, field) {
  if (typeof value === 'bigint') {
    if (value < 0n) throw new DomainError('INVENTORY_VALUE_INVALID', 400, `قيمة غير صالحة للحقل ${field}.`);
    return value;
  }
  if (Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  if (typeof value === 'string' && /^(0|[1-9]\d{0,18})$/.test(value.trim())) return BigInt(value.trim());
  throw new DomainError('INVENTORY_VALUE_INVALID', 400, `قيمة غير صالحة للحقل ${field}.`);
}

function divRoundHalfUp(num, den) {
  if (den <= 0n) throw new Error('Division by zero in inventory valuation');
  return (num + den / 2n) / den;
}

/**
 * D004, D005, D021 — Last Purchase Price Valuation & Offcut Revaluation.
 * - Already issued order consumption stays frozen at its original withdrawal cost.
 * - Remaining stock and eligible reusable offcuts revalue proportionally to the new last purchase price.
 * - Original cost and signed revaluation delta are preserved explicitly.
 */
export function revalueRemainingAndOffcuts({
  materialId,
  newLastPurchasePricePiasters,
  issuedAllocations = [],
  remainingOffcuts = [],
  revaluedAt = new Date().toISOString()
} = {}) {
  if (typeof materialId !== 'string' || !materialId.trim()) {
    throw new DomainError('INVENTORY_MATERIAL_REQUIRED', 400, 'معرّف الخامة مطلوب لإعادة التقييم.');
  }
  const newPrice = toBigIntNonNeg(newLastPurchasePricePiasters, 'newLastPurchasePricePiasters');
  if (newPrice <= 0n) {
    throw new DomainError('INVENTORY_PRICE_REQUIRED', 400, 'آخر سعر شراء لازم يكون موجبًا.');
  }

  // Frozen historical issues MUST remain untouched!
  const preservedIssues = issuedAllocations.map((issue) => Object.freeze({
    ...issue,
    frozenCostPiasters: toBigIntNonNeg(issue.costPiasters, 'issue.costPiasters').toString(),
    revalued: false
  }));

  let totalRevaluationDelta = 0n;
  const revaluedOffcuts = remainingOffcuts.map((offcut) => {
    const original = toBigIntNonNeg(offcut.originalCostPiasters ?? offcut.currentValuePiasters, 'offcut.originalCostPiasters');
    const current = toBigIntNonNeg(offcut.currentValuePiasters ?? original, 'offcut.currentValuePiasters');
    const areaNum = toBigIntNonNeg(offcut.fractionNumerator ?? 1, 'offcut.fractionNumerator');
    const areaDen = toBigIntNonNeg(offcut.fractionDenominator ?? 1, 'offcut.fractionDenominator');
    if (areaDen <= 0n || areaNum > areaDen) {
      throw new DomainError('OFFCUT_FRACTION_INVALID', 400, 'نسبة مساحة الباقي غير صالحة.');
    }
    const nextValue = divRoundHalfUp(newPrice * areaNum, areaDen);
    const delta = nextValue - current;
    totalRevaluationDelta += delta;
    return Object.freeze({
      offcutId: offcut.offcutId,
      originalCostPiasters: original.toString(),
      previousValuePiasters: current.toString(),
      revaluedValuePiasters: nextValue.toString(),
      deltaPiasters: delta.toString(),
      lastPurchasePricePiasters: newPrice.toString(),
      revaluedAt
    });
  });

  return Object.freeze({
    materialId,
    valuationBasis: 'last_purchase_price',
    newLastPurchasePricePiasters: newPrice.toString(),
    revaluedAt,
    preservedIssues: Object.freeze(preservedIssues),
    revaluedOffcuts: Object.freeze(revaluedOffcuts),
    totalRevaluationDeltaPiasters: totalRevaluationDelta.toString()
  });
}

/**
 * D046, D073 — Shortage valuation:
 * Never silently coerce an unknown cost to zero.
 */
export function resolveShortageCost({ latestKnownUnitCostPiasters = null, quantityScaled = 1 } = {}) {
  const qty = toBigIntNonNeg(quantityScaled, 'quantityScaled');
  if (latestKnownUnitCostPiasters === null || latestKnownUnitCostPiasters === undefined) {
    return Object.freeze({
      costStatus: 'unknown',
      estimatedCostPiasters: null,
      unitCostBasisPiasters: null
    });
  }
  const unit = toBigIntNonNeg(latestKnownUnitCostPiasters, 'latestKnownUnitCostPiasters');
  if (unit === 0n) {
    return Object.freeze({
      costStatus: 'unknown',
      estimatedCostPiasters: null,
      unitCostBasisPiasters: null
    });
  }
  return Object.freeze({
    costStatus: 'estimated_last_known',
    estimatedCostPiasters: (unit * qty).toString(),
    unitCostBasisPiasters: unit.toString()
  });
}
