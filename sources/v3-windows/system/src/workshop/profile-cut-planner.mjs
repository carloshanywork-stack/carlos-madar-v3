import { DomainError } from '../core/api-errors.mjs';

const MAX_BARS = 200;
const MAX_PARTS = 2000;

function invalid(message, field) {
  throw new DomainError('PROFILE_CUT_INVALID', 400, message, field ? { fieldNames: [field] } : undefined);
}

function positiveInt(value, field) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) invalid(`القيمة ${field} لازم تكون عددًا صحيحًا موجبًا (مم).`, field);
  return n;
}

/**
 * 1D linear bar/profile cutting planner (aluminum, steel frames, extrusions).
 * Complementary to 2D rectangular-cut-planner.mjs; reuses remnants/offcuts first
 * using Best-Fit Decreasing with explicit kerf loss per cut.
 */
export function calculateProfileCutPlan({
  barLengthMm = 6000,
  kerfMm = 3,
  remnants = [],
  parts = [],
  allowNewBars = true
} = {}) {
  const standardLength = positiveInt(barLengthMm, 'barLengthMm');
  const kerf = Number(kerfMm);
  if (!Number.isSafeInteger(kerf) || kerf < 0 || kerf > 50) invalid('قيمة فاقد القص (kerfMm) لازم تكون بين 0 و50 مم.', 'kerfMm');
  if (!Array.isArray(parts) || parts.length === 0) invalid('أضف قطعة طولية واحدة على الأقل.', 'parts');
  if (!Array.isArray(remnants)) invalid('قائمة الفضلات الطولية غير صالحة.', 'remnants');

  const expanded = [];
  for (const [idx, item] of parts.entries()) {
    const lengthMm = positiveInt(item?.lengthMm, `parts.${idx}.lengthMm`);
    const quantity = positiveInt(item?.quantity ?? 1, `parts.${idx}.quantity`);
    const label = typeof item?.label === 'string' && item.label.trim() ? item.label.trim().slice(0, 80) : `P${idx + 1}`;
    if (lengthMm > standardLength) invalid(`طول القطعة ${label} (${lengthMm} مم) أكبر من طول السيخ/العود (${standardLength} مم).`, `parts.${idx}.lengthMm`);
    for (let q = 0; q < quantity; q += 1) {
      if (expanded.length >= MAX_PARTS) invalid(`الحد الأقصى للقطع الطولية هو ${MAX_PARTS}.`, 'parts');
      expanded.push({ label, lengthMm });
    }
  }
  expanded.sort((a, b) => b.lengthMm - a.lengthMm || a.label.localeCompare(b.label));

  const bars = remnants.slice(0, MAX_BARS).map((rem, idx) => {
    const len = positiveInt(rem?.lengthMm, `remnants.${idx}.lengthMm`);
    return {
      barId: rem?.id || `REM-${idx + 1}`,
      sourceType: 'remnant',
      totalLengthMm: len,
      remainingMm: len,
      kerfUsedMm: 0,
      cuts: []
    };
  });

  const unplaced = [];
  for (const part of expanded) {
    const fits = (bar) => bar.remainingMm >= part.lengthMm + (bar.cuts.length > 0 ? kerf : 0);
    // Prefer remnants first, then best-fit (smallest remaining after cut)
    const candidates = bars.filter(fits).sort((a, b) => {
      if (a.sourceType !== b.sourceType) return a.sourceType === 'remnant' ? -1 : 1;
      return a.remainingMm - b.remainingMm;
    });
    let target = candidates[0];
    if (!target) {
      if (!allowNewBars || bars.length >= MAX_BARS) {
        unplaced.push(part);
        continue;
      }
      const newCount = bars.filter((b) => b.sourceType === 'new_bar').length + 1;
      target = {
        barId: `BAR-${newCount}`,
        sourceType: 'new_bar',
        totalLengthMm: standardLength,
        remainingMm: standardLength,
        kerfUsedMm: 0,
        cuts: []
      };
      bars.push(target);
    }
    const kerfCost = target.cuts.length > 0 ? kerf : 0;
    const startMm = target.totalLengthMm - target.remainingMm + kerfCost;
    target.remainingMm -= part.lengthMm + kerfCost;
    target.kerfUsedMm += kerfCost;
    target.cuts.push({ label: part.label, lengthMm: part.lengthMm, startMm, endMm: startMm + part.lengthMm });
  }

  const usedBars = bars.filter((b) => b.cuts.length > 0).map((b) => ({
    ...b,
    usedLengthMm: b.cuts.reduce((sum, c) => sum + c.lengthMm, 0),
    utilizationPercent: Number((((b.totalLengthMm - b.remainingMm - b.kerfUsedMm) / b.totalLengthMm) * 100).toFixed(1))
  }));

  const totalStockMm = usedBars.reduce((sum, b) => sum + b.totalLengthMm, 0);
  const totalPartsMm = usedBars.reduce((sum, b) => sum + b.usedLengthMm, 0);
  const totalKerfMm = usedBars.reduce((sum, b) => sum + b.kerfUsedMm, 0);
  const totalRemainingMm = usedBars.reduce((sum, b) => sum + b.remainingMm, 0);

  return Object.freeze({
    algorithm: 'madar-1d-bfd-v1',
    barLengthMm: standardLength,
    kerfMm: kerf,
    summary: {
      barsUsed: usedBars.length,
      remnantsUsed: usedBars.filter((b) => b.sourceType === 'remnant').length,
      newBarsUsed: usedBars.filter((b) => b.sourceType === 'new_bar').length,
      totalPartsPlaced: expanded.length - unplaced.length,
      unplacedCount: unplaced.length,
      totalStockMm,
      totalPartsMm,
      totalKerfMm,
      totalRemainingMm,
      wastePercent: totalStockMm > 0 ? Number((((totalStockMm - totalPartsMm) / totalStockMm) * 100).toFixed(1)) : 0
    },
    bars: usedBars,
    unplaced
  });
}
