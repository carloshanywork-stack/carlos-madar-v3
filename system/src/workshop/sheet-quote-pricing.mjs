import { calculateExactSheetGrid, calculateWorkshopPriceV2 } from './owner-policy-v2.mjs';
import { DomainError } from '../core/api-errors.mjs';

// Shared by the isolated preview and the quote command. All amounts are in piasters.
export function calculateSheetQuote(input) {
  const invalid = () => new DomainError('SHEET_QUOTE_INVALID', 400, 'راجع خامات ومقاسات عرض السعر.');
  if (!input || !Number.isSafeInteger(input.quantity) || input.quantity < 1
      || !Array.isArray(input.materials) || !input.materials.length || input.materials.length > 100) throw invalid();
  const grids = input.materials.map((m) => {
    if (!m || typeof m.materialId !== 'string' || !m.materialId
        || !Number.isSafeInteger(m.partsPerProduct ?? 1) || (m.partsPerProduct ?? 1) < 1) throw invalid();
    return calculateExactSheetGrid({
      sheetWidthMm: m.sheetWidthMm, sheetLengthMm: m.sheetLengthMm,
      partWidthMm: m.partWidthMm, partLengthMm: m.partLengthMm,
      quantity: input.quantity * (m.partsPerProduct ?? 1),
      sheetUnitCostPiasters: m.referenceUnitPricePiasters,
      marginMm: m.marginMm ?? 0, kerfMm: m.kerfMm ?? 0
    });
  });
  const materialRefPiasters = grids.reduce((sum, g) => sum + BigInt(g.materialChargePiasters), 0n).toString();
  const materialActualPiasters = input.materials.reduce((sum, m, index) => {
    const actual = m.actualUnitCostPiasters ?? m.referenceUnitPricePiasters;
    return sum + BigInt(calculateExactSheetGrid({
      sheetWidthMm: m.sheetWidthMm, sheetLengthMm: m.sheetLengthMm,
      partWidthMm: m.partWidthMm, partLengthMm: m.partLengthMm,
      quantity: input.quantity * (m.partsPerProduct ?? 1), sheetUnitCostPiasters: actual,
      marginMm: m.marginMm ?? 0, kerfMm: m.kerfMm ?? 0
    }).materialChargePiasters);
  }, 0n).toString();
  let overheadPiasters = input.overheadPiasters ?? 0;
  if (input.overheadBasis !== undefined) {
    const basis = input.overheadBasis;
    if (basis?.method !== 'monthly-budget-estimate' || !Number.isFinite(basis.monthlyCost) || basis.monthlyCost < 0
        || !Number.isFinite(basis.monthlyTarget) || !Number.isFinite(basis.monthlyProfit) || basis.monthlyProfit < 0
        || basis.monthlyTarget - basis.monthlyCost - basis.monthlyProfit <= 0) throw invalid();
    const direct = Number(materialRefPiasters) * 1.05 + Number(input.packagingPiasters ?? 0) + Number(input.shippingActualCostPiasters ?? 0);
    const estimate = Math.round(direct * basis.monthlyCost / (basis.monthlyTarget - basis.monthlyCost - basis.monthlyProfit));
    if (!Number.isSafeInteger(estimate) || estimate !== Number(overheadPiasters)) throw invalid();
    overheadPiasters = estimate;
  }
  const price = calculateWorkshopPriceV2({
    materialRefPiasters, materialActualPiasters,
    packagingPiasters: input.packagingPiasters ?? 0,
    overheadPiasters,
    discountPiasters: input.discountPiasters ?? 0,
    shippingCollectedPiasters: input.shippingCollectedPiasters ?? 0,
    shippingActualCostPiasters: input.shippingActualCostPiasters ?? 0,
    taxRatePercent: input.taxRatePercent ?? '0',
    defaultMultiplier: input.defaultMultiplier ?? '3',
    lineExceptions: input.lineExceptions ?? {}
  });
  const taxRate = String(input.taxRatePercent ?? '0');
  if (!/^[0-9]{1,3}(\.[0-9]{1,2})?$/.test(taxRate)) throw invalid();
  const taxRateBps = Math.round(Number(taxRate) * 100);
  // Quote items are pre-tax. The invoice applies the stored tax rate on approval.
  const total = BigInt(price.netSaleBeforeTaxPiasters);
  const qty = BigInt(input.quantity);
  const unitPricePiasters = (total + qty - 1n) / qty;
  if (unitPricePiasters > BigInt(Number.MAX_SAFE_INTEGER)) throw invalid();
  const net = unitPricePiasters * qty;
  const tax = (net * BigInt(taxRateBps) + 5000n) / 10000n;
  return { grids, price, taxRateBps, unitPricePiasters: Number(unitPricePiasters),
    netPiasters: net.toString(), totalPiasters: (net + tax).toString() };
}
