import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCommercialRoundingUp,
  allocateProportionally,
  assertLowMarginApproval,
  calculateUnifiedQuote
} from '../../src/workshop/unified-pricing-engine.mjs';
import { calculateExactSheetGrid } from '../../src/workshop/owner-policy-v2.mjs';
import { revalueRemainingAndOffcuts, resolveShortageCost } from '../../src/finance/inventory-valuation.mjs';
import {
  applyPayrollPayment,
  calculateLateDeductionPiasters,
  calculatePayroll,
  evaluatePayrollApprovalGate
} from '../../src/payroll/calculator.mjs';
import { computeDeliveryDebtAging } from '../../src/finance/sales-invoice-service.mjs';
import { resolveRefundSettlement } from '../../src/finance/refund-obligation.mjs';
import { computeWorkshopTargetKpi } from '../../src/dashboard/workshop-target-kpi.mjs';

test('D075 compatible fixed-orientation products share a sheet without double charging',()=>{
  const material={materialId:'material-1',sheetWidthMm:100,sheetLengthMm:100,partWidthMm:20,partLengthMm:50,
    referenceUnitPricePiasters:'100000',actualUnitCostPiasters:'80000'};
  const products=[{description:'A',quantity:9,materials:[material]},{description:'B',quantity:1,materials:[material]}];
  const independent=calculateUnifiedQuote({products});
  const shared=calculateUnifiedQuote({products,shareCompatibleSheets:true});
  assert.equal(independent.products.reduce((n,p)=>n+BigInt(p.materialRefPiasters),0n),110000n);
  assert.equal(shared.products.reduce((n,p)=>n+BigInt(p.materialRefPiasters),0n),100000n);
  assert.equal(shared.products.reduce((n,p)=>n+BigInt(p.materialActualPiasters),0n),80000n);
  assert.deepEqual(shared.products.map(p=>p.grids[0].grid.sharedSheetEquivalent),['0.9000','0.1000']);
});

test('V5 D011/D019/D027/D051/D052 exact multi-product discount, rounding, allocation and tax fixture', () => {
  const quote = calculateUnifiedQuote({
    products: [
      {
        id: 'p1',
        description: 'منتج 1',
        quantity: 1,
        serviceCostPiasters: 20_000, // ×3 = 60,000 (600 EGP)
        discount: { ratePercent: '10' } // -6,000 -> 54,000 (540 EGP)
      },
      {
        id: 'p2',
        description: 'منتج 2',
        quantity: 1,
        serviceCostPiasters: 0,
        manualSaleOverridePiasters: 40_000, // 400 EGP
        manualOverrideReason: 'سعر متفق عليه في عيّنة V5'
      }
    ],
    defaultMultiplier: '3',
    quoteDiscount: { fixedPiasters: 9_400 }, // 94 EGP across 540 + 400 = 940 -> 486 + 360 = 846
    shippingCollectedPiasters: 1_700, // 17 EGP kept separate!
    shippingActualCostPiasters: 1_700,
    shippingTaxable: false,
    taxRatePercent: '10'
  });

  // Pre-round = 846 + 17 = 863 EGP -> rounds UP to 865 EGP (+2 EGP = 200 piasters)
  assert.equal(quote.productSubtotalAfterLineDiscountsPiasters, '94000');
  assert.equal(quote.quoteDiscountPiasters, '9400');
  assert.equal(quote.preRoundTotalPiasters, '86300');
  assert.equal(quote.roundingAdjustmentPiasters, '200');
  assert.equal(quote.netSaleBeforeTaxPiasters, '86500');
  assert.equal(quote.workshopSalesKpiPiasters, '84800'); // 848 EGP
  assert.equal(quote.shippingCollectedPiasters, '1700'); // 17 EGP
  assert.equal(quote.taxableBasePiasters, '84800');
  assert.equal(quote.taxPiasters, '8480'); // 84.80 EGP
  assert.equal(quote.grandTotalWithTaxPiasters, '94980'); // 949.80 EGP

  // Proportional allocation of 200 piasters to 48600 and 36000 -> 115 and 85
  assert.equal(quote.products[0].allocatedRoundingPiasters, '115');
  assert.equal(quote.products[1].allocatedRoundingPiasters, '85');
  assert.equal(
    BigInt(quote.products[0].finalNetSalePiasters) + BigInt(quote.products[1].finalNetSalePiasters),
    BigInt(quote.workshopSalesKpiPiasters)
  );
});

test('V5 D012 commercial rounding boundaries & D050 low-margin approval guard', () => {
  assert.equal(applyCommercialRoundingUp(99_500).roundedPiasters, 99_500n);
  assert.equal(applyCommercialRoundingUp(99_501).roundedPiasters, 100_000n);
  assert.equal(applyCommercialRoundingUp(100_000).roundedPiasters, 100_000n);
  assert.equal(applyCommercialRoundingUp(100_100).roundedPiasters, 101_000n);
  assert.equal(applyCommercialRoundingUp(1_000_000).roundedPiasters, 1_000_000n);
  assert.equal(applyCommercialRoundingUp(1_000_100).roundedPiasters, 1_005_000n);
  assert.equal(applyCommercialRoundingUp(5_000_000).roundedPiasters, 5_000_000n);
  assert.equal(applyCommercialRoundingUp(5_000_100).roundedPiasters, 5_010_000n);

  // Zero-base allocation never divides by zero
  const zeroAlloc = allocateProportionally(200n, [0n, 0n]);
  assert.equal(zeroAlloc.unallocatablePiasters, 200n);

  // Discount exceeding eligible value rejected
  assert.throws(() => calculateUnifiedQuote({
    products: [{ description: 'x', quantity: 1, serviceCostPiasters: 1_000 }],
    quoteDiscount: { fixedPiasters: 5_000 }
  }), (err) => err.code === 'DISCOUNT_EXCEEDS_ELIGIBLE');

  // Margin < 25% enforced
  const lowMarginQuote = calculateUnifiedQuote({
    products: [{
      description: 'low', quantity: 1, serviceCostPiasters: 10_000,
      manualSaleOverridePiasters: 12_000, manualOverrideReason: 'عرض منافسة'
    }],
    disableRounding: true
  });
  assert.equal(lowMarginQuote.belowMarginThreshold, true);
  assert.throws(
    () => assertLowMarginApproval(lowMarginQuote, { role: 'admin' }, { approved: false }),
    (err) => err.code === 'MARGIN_APPROVAL_REQUIRED'
  );
  assert.throws(
    () => assertLowMarginApproval(lowMarginQuote, { role: 'operations' }, { approved: true, reason: 'ok!' }),
    (err) => err.code === 'MARGIN_APPROVAL_FORBIDDEN'
  );
  assert.doesNotThrow(
    () => assertLowMarginApproval(lowMarginQuote, { role: 'admin' }, { approved: true, reason: 'عميل استراتيجي معتمد' })
  );
});

test('V5 Phase 05 cutting examples (1/5/8/9/10/15/25/30) and exact 85% boundary (17/20)', () => {
  const cases = [
    [1, 10_000], [5, 50_000], [8, 80_000], [9, 100_000],
    [10, 100_000], [15, 150_000], [25, 250_000], [30, 300_000]
  ];
  for (const [qty, expected] of cases) {
    const res = calculateExactSheetGrid({
      sheetWidthMm: 2000, sheetLengthMm: 800,
      partWidthMm: 400, partLengthMm: 400,
      quantity: qty, sheetUnitCostPiasters: 100_000
    });
    assert.equal(res.materialChargePiasters, String(expected), `qty=${qty}`);
    assert.equal(res.rotationAllowed, false);
  }
  const at85 = calculateExactSheetGrid({
    sheetWidthMm: 2000, sheetLengthMm: 1600,
    partWidthMm: 400, partLengthMm: 400,
    quantity: 17, sheetUnitCostPiasters: 100_000
  });
  assert.equal(at85.piecesPerSheet, 20);
  assert.equal(at85.lastSheetPolicy.chargedFullSheet, true);
  assert.equal(at85.materialChargePiasters, '100000');

  // Example pricing: 5 of 10 pieces, 1,000 sheet -> 500 mat, 25 supplies, 525 overhead = 1,050 cost -> ×3 = 3,150
  const priced = calculateUnifiedQuote({
    products: [{
      description: 'لافتة أكريليك',
      quantity: 5,
      materials: [{
        materialId: 'm-1',
        sheetWidthMm: 2000, sheetLengthMm: 800,
        partWidthMm: 400, partLengthMm: 400,
        partsPerProduct: 1,
        referenceUnitPricePiasters: 100_000
      }]
    }],
    overheadBasis: {
      method: 'monthly-budget-estimate',
      monthlyFixedExpensePiasters: 50_000_000,
      monthlySalesTargetPiasters: 150_000_000,
      monthlyProfitTargetPiasters: 50_000_000
    },
    disableRounding: true
  });
  assert.equal(priced.estimatedCostPiasters, '105000');
  assert.equal(priced.netSaleBeforeTaxPiasters, '315000');
  assert.equal(priced.estimatedProfitPiasters, '210000');
});

test('V5 SCENARIO D inventory revaluation and D046 unknown shortage', () => {
  const reval = revalueRemainingAndOffcuts({
    materialId: 'mat-acrylic',
    newLastPurchasePricePiasters: 140_000,
    issuedAllocations: [{ orderId: 'wo-1', costPiasters: 50_000 }],
    remainingOffcuts: [{
      offcutId: 'off-1',
      originalCostPiasters: 50_000,
      currentValuePiasters: 50_000,
      fractionNumerator: 1,
      fractionDenominator: 2
    }]
  });
  assert.equal(reval.preservedIssues[0].frozenCostPiasters, '50000');
  assert.equal(reval.preservedIssues[0].revalued, false);
  assert.equal(reval.revaluedOffcuts[0].revaluedValuePiasters, '70000');
  assert.equal(reval.totalRevaluationDeltaPiasters, '20000');

  assert.equal(resolveShortageCost({ latestKnownUnitCostPiasters: null }).costStatus, 'unknown');
  assert.equal(resolveShortageCost({ latestKnownUnitCostPiasters: null }).estimatedCostPiasters, null);
  assert.equal(resolveShortageCost({ latestKnownUnitCostPiasters: 140_000, quantityScaled: 2 }).estimatedCostPiasters, '280000');
});

test('V5 SCENARIO E payroll rules (D033/D034/D037/D039/D040/D043) and D018 delivery debt aging', () => {
  const late = calculateLateDeductionPiasters({
    monthlySalaryPiasters: 900_000, // 9,000 EGP
    dailyWorkingHours: 8,
    lateMinutes: 26,
    graceMinutes: 10
  });
  assert.equal(late.chargeableMinutes, 16);
  assert.equal(late.deductionPiasters, 1_000); // 10.00 EGP

  assert.equal(evaluatePayrollApprovalGate({ earnedPiasters: 900_000, totalDeductionsPiasters: 500_000, scheduledAdvanceInstallmentsPiasters: 500_000 }).status, 'blocked_excess_deductions');
  assert.equal(evaluatePayrollApprovalGate({ earnedPiasters: 900_000, totalDeductionsPiasters: 900_000 }).status, 'settled_no_cash');
  assert.equal(evaluatePayrollApprovalGate({ earnedPiasters: 900_000, totalDeductionsPiasters: 900_000 }).cashVoucherRequired, false);

  const payroll = calculatePayroll({
    monthlySalaryPiasters: 900_000, salaryVersion: 1, startDay: 1,
    entitlementHalfDays: 60, absenceHalfDays: 2, overtimeHours: 0,
    bonusPiasters: 0, cashDeductionsPiasters: 0, advanceBalancePiasters: 0
  });
  assert.equal(payroll.absenceDeductionPiasters, 30_000); // 300 EGP
  assert.equal(payroll.cashDuePiasters, 870_000);
  // D037 rejects partial salary payment by default
  assert.throws(() => applyPayrollPayment(payroll, [], {
    operationId: '50000000-0000-4000-8000-000000000099',
    amountPiasters: 400_000, treasuryAvailablePiasters: 1_000_000
  }), (err) => err.code === 'PAYROLL_PARTIAL_PAYMENT_FORBIDDEN');
  // Full salary payment succeeds
  const full = applyPayrollPayment(payroll, [], {
    operationId: '50000000-0000-4000-8000-000000000098',
    amountPiasters: 870_000, treasuryAvailablePiasters: 1_000_000
  });
  assert.equal(full.status, 'paid');

  // D018 delivery-based aging (7/14/30)
  const aged = computeDeliveryDebtAging([
    { id: 'i1', remainingPiasters: 1000, deliveredDate: '2026-12-26' },
    { id: 'i2', remainingPiasters: 1000, deliveredDate: '2026-12-20' },
    { id: 'i3', remainingPiasters: 1000, deliveredDate: '2026-12-12' },
    { id: 'i4', remainingPiasters: 1000, deliveredDate: '2026-11-20' },
    { id: 'i5', remainingPiasters: 1000, deliveredDate: null }
  ], { todayDate: '2026-12-27' });
  assert.deepEqual(aged.map((x) => x.alertBucket), [null, 7, 14, 30, null]);
});

test('V5 D102 refund obligation and D052 workshop KPI target separation', () => {
  // Insufficient treasury -> unpaid refund liability (never counted as cash paid!)
  const pendingRefund = resolveRefundSettlement({
    refundApprovedPiasters: 700_000,
    treasuryAvailablePiasters: 300_000
  });
  assert.equal(pendingRefund.status, 'refund_liability_pending');
  assert.equal(pendingRefund.cashPaidPiasters, '0');
  assert.equal(pendingRefund.pendingLiabilityPiasters, '700000');
  assert.equal(pendingRefund.treasuryAfterPiasters, '300000');

  const paidRefund = resolveRefundSettlement({
    refundApprovedPiasters: 700_000,
    treasuryAvailablePiasters: 1_000_000
  });
  assert.equal(paidRefund.status, 'paid_from_treasury');
  assert.equal(paidRefund.cashPaidPiasters, '700000');
  assert.equal(paidRefund.treasuryAfterPiasters, '300000');

  // D052: Workshop target excludes tax, shipping, and maintenance revenue; tracks collections separately
  const kpi = computeWorkshopTargetKpi({
    documents: [
      { activity: 'workshop', kind: 'invoice', netProductsPiasters: 84_800, shippingPiasters: 1_700, taxPiasters: 8_480 },
      { activity: 'workshop', kind: 'cancellation_adjustment', netProductsPiasters: 4_800, shippingPiasters: 0, taxPiasters: 480 },
      { activity: 'maintenance', kind: 'invoice', netProductsPiasters: 500_000, shippingPiasters: 0, taxPiasters: 0 }
    ],
    collectionsPiasters: 40_000
  });
  assert.equal(kpi.netWorkshopSalesPiasters, '80000');
  assert.equal(kpi.shippingRevenueExcludedPiasters, '1700');
  assert.equal(kpi.taxExcludedPiasters, '8000');
  assert.equal(kpi.maintenanceRevenueExcludedPiasters, '500000');
  assert.equal(kpi.collectionsPiasters, '40000');
});
