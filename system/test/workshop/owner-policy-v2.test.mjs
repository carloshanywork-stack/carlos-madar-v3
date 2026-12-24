import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateExactSheetGrid,
  calculateExactSheetUsageV2,
  calculateWorkshopPriceV2,
  compareCuttingPlansV2
} from '../../src/workshop/owner-policy-v2.mjs';
import { calculateBillableSheetUsage } from '../../src/workshop/pricing-calculator.mjs';

test('85% threshold policy comparison: old sheet-5-percent vs new exact-85-inclusive', () => {
  // 81% -> old rounds up to 85% (usable); new exact 81% (usable)
  assert.equal(calculateBillableSheetUsage('81', { reusableRemainder: true }).billedPercent, '85');
  assert.equal(calculateExactSheetUsageV2('81', { reusableRemainder: true }).billedPercent, '81');
  assert.equal(calculateExactSheetUsageV2('81', { reusableRemainder: true }).remainderDisposition, 'usable_offcut');

  // 84.99% -> both usable (< 85%), new bills exact 84.99%
  assert.equal(calculateExactSheetUsageV2('84.99', { reusableRemainder: true }).billedPercent, '84.99');
  assert.equal(calculateExactSheetUsageV2('84.99', { reusableRemainder: true }).chargedFullSheet, false);
  assert.equal(calculateExactSheetUsageV2('84.99', { reusableRemainder: true }).usableRemainderPercent, '15.01');

  // 85.00% -> OLD keeps 85% usable; NEW charges FULL 100% (inclusive!) and remainder is waste
  assert.equal(calculateBillableSheetUsage('85', { reusableRemainder: true }).billedPercent, '85');
  assert.equal(calculateExactSheetUsageV2('85', { reusableRemainder: true }).billedPercent, '100');
  assert.equal(calculateExactSheetUsageV2('85', { reusableRemainder: true }).chargedFullSheet, true);
  assert.equal(calculateExactSheetUsageV2('85', { reusableRemainder: true }).remainderDisposition, 'waste_scrap');

  // 85.01% -> both charge 100%
  assert.equal(calculateBillableSheetUsage('85.01', { reusableRemainder: true }).billedPercent, '100');
  assert.equal(calculateExactSheetUsageV2('85.01', { reusableRemainder: true }).billedPercent, '100');
});

test('Stage 06 exact rectangular grid acceptance examples (no rotation, 2000x800 sheet / 400x400 piece)', () => {
  const base = { sheetWidthMm: 2000, sheetLengthMm: 800, partWidthMm: 400, partLengthMm: 400, sheetUnitCostPiasters: 100_000 };

  // 5 pieces -> 500 EGP, 50% usable remainder
  const g5 = calculateExactSheetGrid({ ...base, quantity: 5 });
  assert.equal(g5.piecesPerSheet, 10);
  assert.equal(g5.pulledSheets, 1);
  assert.equal(g5.materialChargePiasters, '50000');
  assert.equal(g5.lastSheetPolicy.usableRemainderPercent, '50');

  // 9 pieces -> 90% >= 85% -> 1,000 EGP, 10% waste
  const g9 = calculateExactSheetGrid({ ...base, quantity: 9 });
  assert.equal(g9.materialChargePiasters, '100000');
  assert.equal(g9.lastSheetPolicy.wastePercent, '10');
  assert.equal(g9.lastSheetPolicy.remainderDisposition, 'waste_scrap');

  // 25 pieces -> pulls 3 sheets, charges 2.5 (2,500 EGP)
  const g25 = calculateExactSheetGrid({ ...base, quantity: 25 });
  assert.equal(g25.pulledSheets, 3);
  assert.equal(g25.billedSheetsEquivalent, '2.5');
  assert.equal(g25.materialChargePiasters, '250000');

  // 30 pieces -> pulls 3 sheets, charges 3 exact (3,000 EGP)
  const g30 = calculateExactSheetGrid({ ...base, quantity: 30 });
  assert.equal(g30.pulledSheets, 3);
  assert.equal(g30.billedSheetsEquivalent, '3');
  assert.equal(g30.materialChargePiasters, '300000');

  // 20-piece sheet requesting 17 pieces -> 85% inclusive -> full sheet charged
  const g17 = calculateExactSheetGrid({ sheetWidthMm: 2000, sheetLengthMm: 1600, partWidthMm: 400, partLengthMm: 400, quantity: 17, sheetUnitCostPiasters: 100_000 });
  assert.equal(g17.piecesPerSheet, 20);
  assert.equal(g17.lastSheetPolicy.physicalPercent, '85');
  assert.equal(g17.lastSheetPolicy.billedPercent, '100');
  assert.equal(g17.materialChargePiasters, '100000');

  // Reject impossible part (no rotation!)
  assert.throws(
    () => calculateExactSheetGrid({ sheetWidthMm: 400, sheetLengthMm: 2000, partWidthMm: 800, partLengthMm: 300, quantity: 1 }),
    (err) => err.code === 'POLICY_INPUT_INVALID'
  );
});

test('Stage 07 pricing engine V2 synthetic example (x3 default, overhead exception x1, 25% margin guard)', () => {
  // Plan synthetic example: material 500 + supplies 25 (5%) + packaging 25 + overhead 200 = 750 EGP
  // At x3 without discount/tax/shipping => sale 2250, profit 1500, margin 66.67%
  const base = calculateWorkshopPriceV2({
    materialRefPiasters: 50_000,
    packagingPiasters: 2_500,
    overheadPiasters: 20_000
  });
  assert.equal(base.suppliesPiasters, '2500');
  assert.equal(base.estimatedCostPiasters, '75000');
  assert.equal(base.netSaleBeforeTaxPiasters, '225000');
  assert.equal(base.estimatedProfitPiasters, '150000');
  assert.equal(base.marginPercent, '66.6667');
  assert.equal(base.ownerApprovalRequired, false);

  // Exception on overhead (x1 instead of x3) drops sale by 400 -> 1850 EGP
  const exc = calculateWorkshopPriceV2({
    materialRefPiasters: 50_000,
    packagingPiasters: 2_500,
    overheadPiasters: 20_000,
    lineExceptions: { overhead: 'passthrough' }
  });
  assert.equal(exc.netSaleBeforeTaxPiasters, '185000');
  assert.equal(exc.estimatedCostPiasters, '75000');

  // Heavy discount pushes margin below 25% -> requires owner approval
  const lowMargin = calculateWorkshopPriceV2({
    materialRefPiasters: 50_000,
    packagingPiasters: 2_500,
    overheadPiasters: 20_000,
    discountPiasters: 130_000 // net = 950, cost = 750, profit = 200, margin = 21.05%
  });
  assert.equal(lowMargin.belowMarginThreshold, true);
  assert.equal(lowMargin.ownerApprovalRequired, true);

  // Zero net sale handled explicitly without NaN/division by zero
  const zeroSale = calculateWorkshopPriceV2({
    materialRefPiasters: 10_000,
    discountPiasters: 31_500
  });
  assert.equal(zeroSale.netSaleBeforeTaxPiasters, '0');
  assert.equal(zeroSale.marginPercent, '0');
  assert.equal(zeroSale.ownerApprovalRequired, true);

  // Shipping tracked separately (revenue vs actual cost, never multiplied by x3!)
  const withShipping = calculateWorkshopPriceV2({
    materialRefPiasters: 50_000,
    packagingPiasters: 2_500,
    overheadPiasters: 20_000,
    shippingCollectedPiasters: 10_000,
    shippingActualCostPiasters: 8_000,
    taxRatePercent: '14'
  });
  assert.equal(withShipping.netSaleBeforeTaxPiasters, '235000');
  assert.equal(withShipping.estimatedCostPiasters, '83000');
  assert.equal(withShipping.taxPiasters, '32900');
  assert.equal(withShipping.grandTotalWithTaxPiasters, '267900');
});

test('Stage 05 cutting plan comparator ranks by total cost ASC then waste percent ASC', () => {
  const res = compareCuttingPlansV2([
    { id: 'full-sheet', label: 'لوح كامل', sourceKind: 'full_sheet', totalCostPiasters: 100_000, wastePercent: '5' },
    { id: 'offcut-high-waste', label: 'بواقي بهالك أعلى', sourceKind: 'offcut', totalCostPiasters: 62_000, wastePercent: '12' },
    { id: 'offcut-low-waste', label: 'بواقي بهالك أقل', sourceKind: 'offcut', totalCostPiasters: 62_000, wastePercent: '7.5' }
  ]);
  assert.equal(res.comparisonRule, 'cost_then_waste_v2');
  assert.equal(res.planCount, 3);
  assert.equal(res.recommendedPlan.id, 'offcut-low-waste');
  assert.deepEqual(res.rankedPlans.map((p) => p.id), ['offcut-low-waste', 'offcut-high-waste', 'full-sheet']);
  assert.equal(res.rankedPlans[0].costDeltaFromBestPiasters, '0');
  assert.equal(res.rankedPlans[2].costDeltaFromBestPiasters, '38000');

  assert.throws(() => compareCuttingPlansV2([]), (err) => err.code === 'POLICY_INPUT_INVALID');
  assert.throws(
    () => compareCuttingPlansV2([
      { id: 'dup', totalCostPiasters: 100, wastePercent: '1' },
      { id: 'dup', totalCostPiasters: 200, wastePercent: '2' }
    ]),
    (err) => err.code === 'POLICY_INPUT_INVALID'
  );
});
