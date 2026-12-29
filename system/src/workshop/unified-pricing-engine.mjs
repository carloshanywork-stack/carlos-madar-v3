import { DomainError } from '../core/api-errors.mjs';
import { calculateExactSheetGrid } from './owner-policy-v2.mjs';
import { planMixedSheets } from './mixed-sheet-allocation.mjs';
import { partitionRectangularRemainders } from './rectangular-remainders.mjs';
import { estimateProductPackaging } from './packaging-calculator.mjs';

const PERCENT_SCALE = 10_000n; // 4 decimals: 100% = 1_000_000n
const MULT_SCALE = 1_000_000n; // 6 decimals: 1.0 = 1_000_000n
const MARGIN_THRESHOLD_SCALED = 25n * PERCENT_SCALE;

export const DEFAULT_ROUNDING_TIERS = Object.freeze([
  Object.freeze({ minPiasters: 0n, maxExclusivePiasters: 100_000n, stepPiasters: 500n }),         // < 1,000 EGP -> 5 EGP
  Object.freeze({ minPiasters: 100_000n, maxExclusivePiasters: 1_000_000n, stepPiasters: 1_000n }), // 1,000..9,999.99 -> 10 EGP
  Object.freeze({ minPiasters: 1_000_000n, maxExclusivePiasters: 5_000_000n, stepPiasters: 5_000n }), // 10,000..49,999.99 -> 50 EGP
  Object.freeze({ minPiasters: 5_000_000n, maxExclusivePiasters: null, stepPiasters: 10_000n })    // >= 50,000 EGP -> 100 EGP
]);

function invalid(code, field, message) {
  return new DomainError(code, 400, message, field ? { fieldNames: [field] } : undefined);
}

function toBigIntNonNeg(value, field) {
  if (typeof value === 'bigint') {
    if (value < 0n) throw invalid('PRICING_INPUT_INVALID', field, 'القيمة المالية لا يمكن أن تكون سالبة.');
    return value;
  }
  if (Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  if (typeof value === 'string' && /^(0|[1-9]\d{0,18})$/.test(value.trim())) return BigInt(value.trim());
  throw invalid('PRICING_INPUT_INVALID', field, 'المبلغ لازم يكون عدد قروش صحيح غير سالب.');
}

function parsePercentScaled(value, field) {
  const s = typeof value === 'number' ? String(value) : String(value ?? '0').trim();
  const m = /^(0|[1-9]\d{0,2})(?:\.(\d{1,4}))?$/.exec(s);
  if (!m) throw invalid('PRICING_INPUT_INVALID', field, 'النسبة المئوية غير صالحة.');
  const scaled = BigInt(m[1]) * PERCENT_SCALE + BigInt((m[2] ?? '').padEnd(4, '0'));
  if (scaled < 0n || scaled > 100n * PERCENT_SCALE) {
    throw invalid('PRICING_INPUT_INVALID', field, 'النسبة يجب أن تكون بين 0 و100.');
  }
  return scaled;
}

function parseMultScaled(value, field) {
  if (value === 'passthrough') return MULT_SCALE;
  const s = typeof value === 'number' ? String(value) : String(value ?? '3').trim();
  const m = /^(0|[1-9]\d{0,5})(?:\.(\d{1,6}))?$/.exec(s);
  if (!m) throw invalid('PRICING_INPUT_INVALID', field, 'معامل البيع غير صالح.');
  const scaled = BigInt(m[1]) * MULT_SCALE + BigInt((m[2] ?? '').padEnd(6, '0'));
  if (scaled <= 0n) throw invalid('PRICING_INPUT_INVALID', field, 'معامل البيع لازم يكون أكبر من صفر.');
  return scaled;
}

function divRoundHalfUp(num, den) {
  if (den <= 0n) throw new Error('Division by zero in pricing engine');
  if (num >= 0n) return (num + den / 2n) / den;
  return -((-num + den / 2n) / den);
}

function formatScaled(value, digits = 4) {
  const neg = value < 0n;
  const abs = neg ? -value : value;
  const scale = 10n ** BigInt(digits);
  const whole = abs / scale;
  const frac = (abs % scale).toString().padStart(digits, '0').replace(/0+$/, '');
  const formatted = frac ? `${whole}.${frac}` : whole.toString();
  return neg ? `-${formatted}` : formatted;
}

/**
 * Commercial rounding ONCE on complete pre-tax total (D003, D011, D012).
 * Exact multiples remain unchanged. Rounds UP deterministically in BigInt piasters.
 */
export function applyCommercialRoundingUp(amountPiasters, tiers = DEFAULT_ROUNDING_TIERS) {
  const amount = toBigIntNonNeg(amountPiasters, 'amountPiasters');
  if (amount === 0n) return Object.freeze({ roundedPiasters: 0n, adjustmentPiasters: 0n, stepPiasters: 0n });
  const tier = tiers.find((t) =>
    amount >= BigInt(t.minPiasters) && (t.maxExclusivePiasters === null || amount < BigInt(t.maxExclusivePiasters))
  );
  if (!tier || BigInt(tier.stepPiasters) <= 0n) {
    return Object.freeze({ roundedPiasters: amount, adjustmentPiasters: 0n, stepPiasters: 0n });
  }
  const step = BigInt(tier.stepPiasters);
  const remainder = amount % step;
  if (remainder === 0n) return Object.freeze({ roundedPiasters: amount, adjustmentPiasters: 0n, stepPiasters: step });
  const adjustment = step - remainder;
  return Object.freeze({ roundedPiasters: amount + adjustment, adjustmentPiasters: adjustment, stepPiasters: step });
}

/**
 * Deterministic proportional allocation using largest-remainder method in BigInt piasters (D051).
 * Never divides by zero; returns unallocatable if total eligible base is 0.
 */
export function allocateProportionally(totalDeltaPiasters, bases) {
  const delta = BigInt(totalDeltaPiasters);
  const sumBase = bases.reduce((s, b) => s + BigInt(b), 0n);
  if (delta === 0n) return Object.freeze({ shares: bases.map(() => 0n), unallocatablePiasters: 0n });
  if (sumBase <= 0n) return Object.freeze({ shares: bases.map(() => 0n), unallocatablePiasters: delta });

  const sign = delta < 0n ? -1n : 1n;
  const absDelta = delta < 0n ? -delta : delta;
  const parts = bases.map((b, index) => {
    const num = absDelta * BigInt(b);
    return { index, floor: num / sumBase, rem: num % sumBase };
  });
  let leftover = absDelta - parts.reduce((s, p) => s + p.floor, 0n);
  const byRem = [...parts].sort((a, b) => (b.rem > a.rem ? 1 : b.rem < a.rem ? -1 : a.index - b.index));
  for (let i = 0; i < byRem.length && leftover > 0n; i += 1) {
    byRem[i].floor += 1n;
    leftover -= 1n;
  }
  return Object.freeze({ shares: parts.map((p) => p.floor * sign), unallocatablePiasters: 0n });
}

function computeDiscount(eligibleBase, discount, field) {
  if (!discount) return 0n;
  const hasFixed = discount.fixedPiasters !== undefined && discount.fixedPiasters !== null && discount.fixedPiasters !== '';
  const hasPct = discount.ratePercent !== undefined && discount.ratePercent !== null && discount.ratePercent !== '';
  if (hasFixed && hasPct) throw invalid('DISCOUNT_INVALID', field, 'اختر خصم مبلغ أو نسبة، ليس الاثنين معًا.');
  let amount = 0n;
  if (hasFixed) amount = toBigIntNonNeg(discount.fixedPiasters, `${field}.fixedPiasters`);
  else if (hasPct) {
    const rate = parsePercentScaled(discount.ratePercent, `${field}.ratePercent`);
    amount = divRoundHalfUp(eligibleBase * rate, 100n * PERCENT_SCALE);
  }
  if (amount > eligibleBase) {
    throw invalid('DISCOUNT_EXCEEDS_ELIGIBLE', field, 'قيمة الخصم تتجاوز قيمة المنتجات المؤهلة.');
  }
  return amount;
}

// Compatible products share the same fixed-orientation rectangular grid. No drawing is rotated.
function sharedSheetCharges(input) {
  const allocations=new Map();
  if (input.shareCompatibleSheets!==true) return allocations;
  const groups=new Map();
  for (const [pi,p] of input.products.entries()) for (const [mi,m] of (Array.isArray(p?.materials) ? p.materials : []).entries()) {
    if (!m || m.customerOwned || !m.materialId || !m.sheetWidthMm || !m.sheetLengthMm || !m.partWidthMm || !m.partLengthMm) continue;
    const count=(p.quantity ?? 1)*(m.partsPerProduct ?? 1);
    if (!Number.isSafeInteger(count) || count<1) continue;
    const key=JSON.stringify([m.materialId,m.sheetWidthMm,m.sheetLengthMm,
      m.marginMm ?? 0,m.kerfMm ?? 0,String(m.referenceUnitPricePiasters),String(m.actualUnitCostPiasters ?? m.referenceUnitPricePiasters)]);
    const group=groups.get(key) || []; group.push({pi,mi,m,count}); groups.set(key,group);
  }
  for (const group of groups.values()) {
    if (group.length<2) continue;
    const total=group.reduce((n,x)=>n+x.count,0);
    if (!Number.isSafeInteger(total)) throw invalid('PRODUCT_QUANTITY_INVALID','products','إجمالي القطع أكبر من النطاق المسموح.');
    const m=group[0].m, base={sheetWidthMm:m.sheetWidthMm,sheetLengthMm:m.sheetLengthMm,partWidthMm:m.partWidthMm,
      partLengthMm:m.partLengthMm,quantity:total,marginMm:m.marginMm ?? 0,kerfMm:m.kerfMm ?? 0};
    if (group.some(x=>x.m.partWidthMm!==m.partWidthMm || x.m.partLengthMm!==m.partLengthMm)) {
      const sheets=planMixedSheets(group), refShares=group.map(()=>0n), actualShares=group.map(()=>0n), equivalents=group.map(()=>0n);
      let pulled=0;
      for (const sheet of sheets) {
        pulled+=sheet.repeat;
        const chargedArea=sheet.fullCharge ? sheet.sheetArea : sheet.usedArea;
        const money=(unit)=>(BigInt(unit)*chargedArea*BigInt(sheet.repeat)+sheet.sheetArea/2n)/sheet.sheetArea;
        const weights=sheet.items.map(p=>p.area);
        const refs=allocateProportionally(money(m.referenceUnitPricePiasters),weights).shares;
        const actuals=allocateProportionally(money(m.actualUnitCostPiasters ?? m.referenceUnitPricePiasters),weights).shares;
        const eq=allocateProportionally(10000n*BigInt(sheet.repeat),weights).shares;
        sheet.items.forEach((p,i)=>{refShares[p.index]+=refs[i];actualShares[p.index]+=actuals[i];equivalents[p.index]+=eq[i];});
      }
      if (equivalents.some(n=>n===0n)) throw invalid('SHARED_SHEET_PRECISION','products','توزيع الألواح أدق من دقة تسجيل الكميات.');
      group.forEach((x,i)=>allocations.set(`${x.pi}:${x.mi}`,{reference:refShares[i],actual:actualShares[i],
        sheetEquivalent:`${equivalents[i]/10000n}.${(equivalents[i]%10000n).toString().padStart(4,'0')}`,
        totalPieces:total,pulledSheets:pulled,groupMaterialId:m.materialId,mixed:true,
        plan:sheets.map(s=>({sheetCount:s.repeat,usedAreaMm2:s.usedArea.toString(),sheetAreaMm2:s.sheetArea.toString(),
          chargedFull:s.fullCharge,parts:s.items.map(p=>({productIndex:group[p.index].pi,materialIndex:group[p.index].mi,quantity:p.count})),
          remainderDisposition:s.fullCharge?'scrap':'review',
          remainderCandidates:s.fullCharge?[]:partitionRectangularRemainders(m.sheetWidthMm,m.sheetLengthMm,m.marginMm??0,
            s.runs.map(r=>({x:r.x,y:r.y,width:r.columns*(r.width+(m.kerfMm??0)),length:r.rows*(r.length+(m.kerfMm??0))}))),
          placements:s.runs.map(r=>({productIndex:group[r.index].pi,materialIndex:group[r.index].mi,xMm:r.x,yMm:r.y,
            columns:r.columns,rows:r.rows,widthMm:r.width,lengthMm:r.length}))}))}));
      continue;
    }
    const ref=calculateExactSheetGrid({...base,sheetUnitCostPiasters:m.referenceUnitPricePiasters});
    const actual=calculateExactSheetGrid({...base,sheetUnitCostPiasters:m.actualUnitCostPiasters ?? m.referenceUnitPricePiasters});
    const weights=group.map(x=>BigInt(x.count));
    const refShares=allocateProportionally(BigInt(ref.materialChargePiasters),weights).shares;
    const actualShares=allocateProportionally(BigInt(actual.materialChargePiasters),weights).shares;
    const sheetShares=allocateProportionally(BigInt(ref.pulledSheets)*10000n,weights).shares;
    if (sheetShares.some(n=>n===0n)) throw invalid('SHARED_SHEET_PRECISION','products','توزيع الألواح أدق من دقة تسجيل الكميات.');
    for (const [i,x] of group.entries()) allocations.set(`${x.pi}:${x.mi}`,{
      reference:refShares[i],actual:actualShares[i],sheetEquivalent:`${sheetShares[i]/10000n}.${(sheetShares[i]%10000n).toString().padStart(4,'0')}`,
      totalPieces:total,pulledSheets:ref.pulledSheets,groupMaterialId:m.materialId
    });
  }
  return allocations;
}

/**
 * Authoritative MADAR V3 Unified Pricing Engine (D002, D003, D011, D012, D019, D020, D027, D050, D051, D052, D058, D073, D079–D082).
 * Pure BigInt integer-piaster calculations. Supports unlimited products and materials.
 */
export function calculateUnifiedQuote(input = {}) {
  if (!input || !Array.isArray(input.products) || input.products.length === 0) {
    throw invalid('QUOTE_PRODUCTS_REQUIRED', 'products', 'عرض السعر لازم يحتوي على منتج واحد على الأقل.');
  }

  const defaultMult = parseMultScaled(input.defaultMultiplier ?? '3', 'defaultMultiplier');
  const defaultConsumablesPct = input.consumablesRatePercent === undefined
    ? 5n * PERCENT_SCALE
    : parsePercentScaled(input.consumablesRatePercent, 'consumablesRatePercent');
  const policyVersion = String(input.policyVersion || 'madar-v3-unified-1');

  // Optional monthly-budget-estimate overhead ratio (exact BigInt numerator/denominator)
  let overheadRatio = null;
  let overheadBasisSource=null;
  if (input.overheadBasis) {
    const b = input.overheadBasis;
    if (!['monthly-budget-estimate','historical-or-monthly'].includes(b.method)) {
      throw invalid('OVERHEAD_BASIS_INVALID', 'overheadBasis', 'طريقة تقدير التشغيل غير مدعومة.');
    }
    const fixed = toBigIntNonNeg(b.monthlyFixedExpensePiasters, 'overheadBasis.monthlyFixedExpensePiasters');
    const target = toBigIntNonNeg(b.monthlySalesTargetPiasters, 'overheadBasis.monthlySalesTargetPiasters');
    const profit = toBigIntNonNeg(b.monthlyProfitTargetPiasters, 'overheadBasis.monthlyProfitTargetPiasters');
    const budget = target - fixed - profit;
    if (budget <= 0n) {
      throw invalid('OVERHEAD_DENOMINATOR_INVALID', 'overheadBasis', 'ميزانية التكلفة المباشرة الشهرية غير موجبة.');
    }
    const historyDirect=b.method==='historical-or-monthly' ? toBigIntNonNeg(b.historicalDirectPiasters ?? '0','historicalDirectPiasters') : 0n;
    const historyOverhead=b.method==='historical-or-monthly' ? toBigIntNonNeg(b.historicalOverheadPiasters ?? '0','historicalOverheadPiasters') : 0n;
    overheadRatio = historyDirect>0n ? {num:historyOverhead,den:historyDirect} : { num: fixed, den: budget };
    overheadBasisSource=historyDirect>0n ? 'approved-order-history' : 'monthly-budget-estimate';
  }

  const shared=sharedSheetCharges(input);
  const products = input.products.map((p, idx) => {
    const quantity = p.quantity ?? 1;
    if (!Number.isSafeInteger(quantity) || quantity < 1) {
      throw invalid('PRODUCT_QUANTITY_INVALID', `products.${idx}.quantity`, 'كمية المنتج لازم تكون عددًا صحيحًا موجبًا.');
    }

    let materialRef = 0n;
    let materialActual = 0n;
    const grids = [];
    const mats = Array.isArray(p.materials) ? p.materials : [];
    for (let mi = 0; mi < mats.length; mi += 1) {
      const m = mats[mi];
      if (m.customerOwned === true) continue; // D079: customer-supplied material excluded from company material cost
      if (m.referenceUnitPricePiasters === undefined || m.referenceUnitPricePiasters === null) {
        throw invalid('MATERIAL_PRICE_MISSING', `products.${idx}.materials.${mi}`, 'لا يُسمح باعتبار سعر الخامة صفرًا تلقائيًا؛ أدخل سعرًا مرجعيًا أو تقديريًا.');
      }
      const refUnit = toBigIntNonNeg(m.referenceUnitPricePiasters, 'referenceUnitPricePiasters');
      if (refUnit === 0n) {
        throw invalid('MATERIAL_PRICE_MISSING', `products.${idx}.materials.${mi}`, 'أدخل سعرًا مرجعيًا أو تقديريًا موجبًا للخامة.');
      }
      const actUnit = m.actualUnitCostPiasters !== undefined && m.actualUnitCostPiasters !== null
        ? toBigIntNonNeg(m.actualUnitCostPiasters, 'actualUnitCostPiasters')
        : refUnit;
      if(actUnit===0n) throw invalid('MATERIAL_PRICE_MISSING',`products.${idx}.materials.${mi}`,'تكلفة الخامة لازم تكون موجبة.');

      if (m.sheetWidthMm && m.sheetLengthMm && m.partWidthMm && m.partLengthMm) {
        const refGrid = calculateExactSheetGrid({
          sheetWidthMm: m.sheetWidthMm, sheetLengthMm: m.sheetLengthMm,
          partWidthMm: m.partWidthMm, partLengthMm: m.partLengthMm,
          quantity: quantity * (m.partsPerProduct ?? 1),
          sheetUnitCostPiasters: refUnit.toString(),
          marginMm: m.marginMm ?? 0, kerfMm: m.kerfMm ?? 0
        });
        const actGrid = calculateExactSheetGrid({
          sheetWidthMm: m.sheetWidthMm, sheetLengthMm: m.sheetLengthMm,
          partWidthMm: m.partWidthMm, partLengthMm: m.partLengthMm,
          quantity: quantity * (m.partsPerProduct ?? 1),
          sheetUnitCostPiasters: actUnit.toString(),
          marginMm: m.marginMm ?? 0, kerfMm: m.kerfMm ?? 0
        });
        const share=shared.get(`${idx}:${mi}`);
        materialRef += share?.reference ?? BigInt(refGrid.materialChargePiasters);
        materialActual += share?.actual ?? BigInt(actGrid.materialChargePiasters);
        grids.push({ materialIndex:mi, materialId: m.materialId ?? null, grid:share ? {...refGrid,materialChargePiasters:share.reference.toString(),
          sharedSheetEquivalent:share.sheetEquivalent,sharedTotalPieces:share.totalPieces,sharedPulledSheets:share.pulledSheets,
          ...(share.mixed ? {mixedPlan:share.plan,rotationAllowed:false} : {})} : refGrid });
      } else {
        materialRef += refUnit;
        materialActual += actUnit;
      }
    }

    const consumablesPct = p.consumablesRatePercent === undefined
      ? defaultConsumablesPct
      : parsePercentScaled(p.consumablesRatePercent, `products.${idx}.consumablesRatePercent`);
    const supplies = p.suppliesPiasters !== undefined
      ? toBigIntNonNeg(p.suppliesPiasters, 'suppliesPiasters')
      : divRoundHalfUp(materialRef * consumablesPct, 100n * PERCENT_SCALE);
    if (p.packagingPlan && p.packagingPiasters !== undefined && toBigIntNonNeg(p.packagingPiasters, 'packagingPiasters') !== 0n) {
      throw invalid('PACKAGING_INPUT_CONFLICT', `products.${idx}.packagingEstimate`, 'اختار حساب التغليف أو التكلفة اليدوية فقط.');
    }
    const packagingEstimate = p.packagingPlan ? estimateProductPackaging(p.packagingPlan, quantity) : null;
    const packaging = packagingEstimate ? BigInt(packagingEstimate.totalPiasters) : toBigIntNonNeg(p.packagingPiasters ?? 0, 'packagingPiasters');
    const serviceCost = toBigIntNonNeg(p.serviceCostPiasters ?? 0, 'serviceCostPiasters');
    const externalActualCost = toBigIntNonNeg(p.externalActualCostPiasters ?? 0, 'externalActualCostPiasters');
    const externalCharge = p.externalChargePiasters !== undefined
      ? toBigIntNonNeg(p.externalChargePiasters, 'externalChargePiasters')
      : externalActualCost;

    const eligibleDirect = materialRef + supplies + packaging + serviceCost;
    const overhead = p.overheadPiasters !== undefined
      ? toBigIntNonNeg(p.overheadPiasters, 'overheadPiasters')
      : (overheadRatio ? divRoundHalfUp(eligibleDirect * overheadRatio.num, overheadRatio.den) : 0n);

    const exceptions = p.lineExceptions && typeof p.lineExceptions === 'object' ? p.lineExceptions : {};
    const multFor = (k) => exceptions[k] !== undefined ? parseMultScaled(exceptions[k], `lineExceptions.${k}`) : defaultMult;

    const proposedSale =
      divRoundHalfUp(materialRef * multFor('material'), MULT_SCALE) +
      divRoundHalfUp(supplies * multFor('supplies'), MULT_SCALE) +
      divRoundHalfUp(packaging * multFor('packaging'), MULT_SCALE) +
      divRoundHalfUp(serviceCost * multFor('service'), MULT_SCALE) +
      divRoundHalfUp(overhead * multFor('overhead'), MULT_SCALE) +
      (p.externalChargePiasters !== undefined ? externalCharge : divRoundHalfUp(externalActualCost * multFor('external'), MULT_SCALE));

    let grossSale = proposedSale;
    let manualOverrideReason = null;
    if (p.manualSaleOverridePiasters !== undefined && p.manualSaleOverridePiasters !== null) {
      if (typeof p.manualOverrideReason !== 'string' || p.manualOverrideReason.trim().length < 3 || p.manualOverrideReason.length > 500) {
        throw invalid('PRICE_OVERRIDE_REASON_REQUIRED', `products.${idx}.manualOverrideReason`, 'تعديل السعر يدويًا يتطلب سببًا موثقًا.');
      }
      grossSale = toBigIntNonNeg(p.manualSaleOverridePiasters, `products.${idx}.manualSaleOverridePiasters`);
      manualOverrideReason = p.manualOverrideReason.trim();
    }

    const lineDiscount = computeDiscount(grossSale, p.discount, `products.${idx}.discount`);
    const afterLineDiscount = grossSale - lineDiscount;
    const actualCost = materialActual + supplies + packaging + serviceCost + overhead + externalActualCost;

    return {
      id: p.id ?? `product-${idx + 1}`,
      description: String(p.description ?? `منتج ${idx + 1}`),
      quantity,
      materialRefPiasters: materialRef,
      materialActualPiasters: materialActual,
      suppliesPiasters: supplies,
      packagingPiasters: packaging,
      packagingEstimate,
      packagingReviewRequired: p.packagingReviewRequired === true && !packagingEstimate,
      serviceCostPiasters: serviceCost,
      overheadPiasters: overhead,
      externalActualCostPiasters: externalActualCost,
      externalChargePiasters: p.externalChargePiasters !== undefined
        ? externalCharge : divRoundHalfUp(externalActualCost * multFor('external'), MULT_SCALE),
      proposedSalePiasters: proposedSale,
      grossSalePiasters: grossSale,
      manualOverrideReason,
      lineDiscountPiasters: lineDiscount,
      afterLineDiscountPiasters: afterLineDiscount,
      actualCostPiasters: actualCost,
      grids
    };
  });

  // D019: Product discounts FIRST, then quote discount on remaining eligible product subtotal
  const productSubtotalAfterLineDiscounts = products.reduce((s, p) => s + p.afterLineDiscountPiasters, 0n);
  const quoteDiscount = computeDiscount(productSubtotalAfterLineDiscounts, input.quoteDiscount, 'quoteDiscount');
  const netProductsBeforeRounding = productSubtotalAfterLineDiscounts - quoteDiscount;

  // D027: Shipping kept strictly outside product discounts
  const shippingCollected = toBigIntNonNeg(input.shippingCollectedPiasters ?? 0, 'shippingCollectedPiasters');
  const shippingActualCost = toBigIntNonNeg(input.shippingActualCostPiasters ?? 0, 'shippingActualCostPiasters');
  const shippingTaxable = input.shippingTaxable === true;

  // D011 / D012: Commercial rounding ONCE on complete quotation pre-tax total
  const preRoundTotal = netProductsBeforeRounding + shippingCollected;
  const roundingTiers = Array.isArray(input.roundingTiers) && input.roundingTiers.length > 0
    ? input.roundingTiers
    : DEFAULT_ROUNDING_TIERS;
  const rounding = input.disableRounding === true
    ? { roundedPiasters: preRoundTotal, adjustmentPiasters: 0n, stepPiasters: 0n }
    : applyCommercialRoundingUp(preRoundTotal, roundingTiers);

  // D051: Proportional allocation of quote discount & rounding adjustment across eligible products
  const bases = products.map((p) => p.afterLineDiscountPiasters);
  const discAlloc = allocateProportionally(quoteDiscount, bases);
  const roundAlloc = allocateProportionally(rounding.adjustmentPiasters, bases);

  const reconciledProducts = products.map((p, idx) => {
    const allocatedQuoteDiscount = discAlloc.shares[idx];
    const allocatedRounding = roundAlloc.shares[idx];
    const finalProductSale = p.afterLineDiscountPiasters - allocatedQuoteDiscount + allocatedRounding;
    return Object.freeze({
      id: p.id,
      description: p.description,
      quantity: p.quantity,
      materialRefPiasters: p.materialRefPiasters.toString(),
      materialActualPiasters: p.materialActualPiasters.toString(),
      suppliesPiasters: p.suppliesPiasters.toString(),
      packagingPiasters: p.packagingPiasters.toString(),
      packagingEstimate: p.packagingEstimate,
      packagingReviewRequired: p.packagingReviewRequired,
      serviceCostPiasters: p.serviceCostPiasters.toString(),
      overheadPiasters: p.overheadPiasters.toString(),
      externalActualCostPiasters: p.externalActualCostPiasters.toString(),
      externalChargePiasters: p.externalChargePiasters.toString(),
      proposedSalePiasters: p.proposedSalePiasters.toString(),
      grossSalePiasters: p.grossSalePiasters.toString(),
      lineDiscountPiasters: p.lineDiscountPiasters.toString(),
      afterLineDiscountPiasters: p.afterLineDiscountPiasters.toString(),
      allocatedQuoteDiscountPiasters: allocatedQuoteDiscount.toString(),
      allocatedRoundingPiasters: allocatedRounding.toString(),
      finalNetSalePiasters: finalProductSale.toString(),
      manualOverrideReason: p.manualOverrideReason,
      actualCostPiasters: p.actualCostPiasters.toString(),
      grids: Object.freeze(p.grids)
    });
  });

  // D052: Workshop KPI = net products after discounts & rounding, before tax, excluding shipping
  const workshopSalesKpi = netProductsBeforeRounding + rounding.adjustmentPiasters - roundAlloc.unallocatablePiasters;
  const taxableBase = shippingTaxable ? rounding.roundedPiasters : workshopSalesKpi;
  const taxRatePct = input.taxRatePercent === undefined ? 0n : parsePercentScaled(input.taxRatePercent, 'taxRatePercent');
  const taxAmount = divRoundHalfUp(taxableBase * taxRatePct, 100n * PERCENT_SCALE);
  const grandTotal = rounding.roundedPiasters + taxAmount;

  const estimatedCost = products.reduce((s, p) => s + p.actualCostPiasters, 0n) + shippingActualCost;
  const estimatedProfit = rounding.roundedPiasters - estimatedCost;

  let marginScaled = 0n;
  if (rounding.roundedPiasters > 0n) {
    const numerator = estimatedProfit * 100n * PERCENT_SCALE;
    const denominator = rounding.roundedPiasters;
    // Round down for display so a sub-threshold margin never appears as 25%.
    marginScaled = numerator >= 0n ? numerator / denominator : -((-numerator + denominator - 1n) / denominator);
  }
  const belowMarginThreshold = rounding.roundedPiasters === 0n
    || estimatedProfit * 100n * PERCENT_SCALE < rounding.roundedPiasters * MARGIN_THRESHOLD_SCALED;

  return Object.freeze({
    policyVersion,
    overheadBasisSource,
    products: Object.freeze(reconciledProducts),
    productSubtotalAfterLineDiscountsPiasters: productSubtotalAfterLineDiscounts.toString(),
    quoteDiscountPiasters: quoteDiscount.toString(),
    shippingCollectedPiasters: shippingCollected.toString(),
    shippingActualCostPiasters: shippingActualCost.toString(),
    shippingContributionPiasters: (shippingCollected - shippingActualCost).toString(),
    shippingTaxable,
    preRoundTotalPiasters: preRoundTotal.toString(),
    roundingStepPiasters: rounding.stepPiasters.toString(),
    roundingAdjustmentPiasters: rounding.adjustmentPiasters.toString(),
    unallocatableRoundingPiasters: roundAlloc.unallocatablePiasters.toString(),
    netSaleBeforeTaxPiasters: rounding.roundedPiasters.toString(),
    workshopSalesKpiPiasters: workshopSalesKpi.toString(),
    taxableBasePiasters: taxableBase.toString(),
    taxRatePercent: formatScaled(taxRatePct, 4),
    taxPiasters: taxAmount.toString(),
    grandTotalWithTaxPiasters: grandTotal.toString(),
    estimatedCostPiasters: estimatedCost.toString(),
    estimatedProfitPiasters: estimatedProfit.toString(),
    marginPercent: formatScaled(marginScaled, 4),
    belowMarginThreshold,
    ownerApprovalRequired: belowMarginThreshold
  });
}

/**
 * Authoritative guard enforcing D050 / FIX-014:
 * margin < 25% requires explicit Administrator approval and a documented reason.
 */
export function assertLowMarginApproval(quoteResult, actor, approval) {
  if (!quoteResult?.belowMarginThreshold) return;
  if (!actor || actor.role !== 'admin') {
    throw new DomainError('MARGIN_APPROVAL_FORBIDDEN', 403, 'اعتماد هامش ربح أقل من 25% متاح للأدمن فقط.');
  }
  const reason = typeof approval?.reason === 'string' ? approval.reason.trim() : '';
  if (approval?.approved !== true || reason.length < 3 || reason.length > 500) {
    throw new DomainError('MARGIN_APPROVAL_REQUIRED', 409, 'الهامش أقل من 25%؛ يلزم اعتماد صريح من الأدمن مع سبب موثق.');
  }
}

/**
 * Authoritative guard rejecting stale or tampered quotation calculations before save.
 */
export function assertConsistentQuoteCalculation(quoteResult, expectedTotals) {
  if (!expectedTotals || typeof expectedTotals !== 'object') return;
  const checks = [
    ['estimatedCostPiasters', quoteResult.estimatedCostPiasters],
    ['netSaleBeforeTaxPiasters', quoteResult.netSaleBeforeTaxPiasters],
    ['grandTotalWithTaxPiasters', quoteResult.grandTotalWithTaxPiasters],
    ['shippingContributionPiasters', quoteResult.shippingContributionPiasters],
    ['workshopSalesKpiPiasters', quoteResult.workshopSalesKpiPiasters]
  ];
  for (const [key, actual] of checks) {
    if (expectedTotals[key] === undefined || expectedTotals[key] === null || expectedTotals[key] === '') continue;
    if (String(expectedTotals[key]) !== String(actual)) {
      throw new DomainError(
        'QUOTE_CALC_MISMATCH',
        409,
        'القيم المحسوبة لم تعد مطابقة لآخر مدخلات العرض؛ أعد الحساب قبل الحفظ.',
        { fieldNames: [key] }
      );
    }
  }
}
