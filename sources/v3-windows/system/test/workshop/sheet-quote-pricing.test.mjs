import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateSheetQuote } from '../../src/workshop/sheet-quote-pricing.mjs';

const sheet = {
  materialId: 'acrylic', sheetWidthMm: 1000, sheetLengthMm: 1000,
  partWidthMm: 500, partLengthMm: 200, partsPerProduct: 1,
  referenceUnitPricePiasters: 100000, actualUnitCostPiasters: 90000
};

test('five of ten pieces charge half a sheet, with separate actual cost', () => {
  const result = calculateSheetQuote({ quantity: 5, materials: [sheet] });
  assert.equal(result.grids[0].piecesPerSheet, 10);
  assert.equal(result.price.materialRefPiasters, '50000');
  assert.equal(result.price.materialActualPiasters, '45000');
  assert.equal(result.price.suppliesPiasters, '2500');
  // Pre-round 157,500 (1,575 EGP) rounds UP once to 158,000 (1,580 EGP per D011/D012)
  assert.equal(result.netPiasters, '158000');
  assert.equal(result.roundingAdjustmentPiasters, '500');
  assert.equal(result.unitPricePiasters, 31600);
});

test('multiple materials and inclusive 85 percent threshold', () => {
  const result = calculateSheetQuote({ quantity: 17, materials: [
    { ...sheet, sheetWidthMm: 1000, sheetLengthMm: 2000, partWidthMm: 1000, partLengthMm: 100 },
    { ...sheet, materialId: 'wood', partsPerProduct: 2 }
  ], overheadPiasters: 10000, lineExceptions: { overhead: 'passthrough' } });
  assert.equal(result.grids[0].lastSheetPolicy.chargedFullSheet, true);
  assert.equal(result.grids[0].materialChargePiasters, '100000');
  assert.equal(result.grids[1].pulledSheets, 4);
  assert.equal(result.price.lines.find((line) => line.key === 'overhead').billedPiasters, '10000');
  // D011/D012: exact quote-level net preserved (no unit-ceiling +1 piaster drift / FIX-008)
  assert.equal(result.netPiasters, result.totalPiasters);
  assert.equal(result.totalPiasters, '1400000');
});

test('invalid dimensions and fractional part counts are rejected', () => {
  assert.throws(() => calculateSheetQuote({ quantity: 1, materials: [{ ...sheet, partWidthMm: 2000 }] }));
  assert.throws(() => calculateSheetQuote({ quantity: 5, materials: [{ ...sheet, partsPerProduct: 0.2 }] }));
  assert.throws(() => calculateSheetQuote({ quantity: 1, materials: [] }));
});

test('monthly overhead estimate is reproducible and tax is separate from net', () => {
  const input = { quantity: 5, materials: [sheet], overheadPiasters: 52500,
    overheadBasis: { method: 'monthly-budget-estimate', monthlyCost: 500000, monthlyTarget: 1500000, monthlyProfit: 500000 },
    taxRatePercent: '14' };
  const result = calculateSheetQuote(input);
  assert.equal(result.price.overheadPiasters, '52500');
  assert.equal(result.taxRateBps, 1400);
  assert.equal(BigInt(result.totalPiasters), BigInt(result.netPiasters) + (BigInt(result.netPiasters) * 1400n + 5000n) / 10000n);
  assert.throws(() => calculateSheetQuote({ ...input, overheadPiasters: 1 }));
});
