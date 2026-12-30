import { DomainError } from '../core/api-errors.mjs';

const PERCENT_SCALE = 10_000n;
const MONEY_MAX = 9_223_372_036_854_775_807n;

function invalid(field, message) {
  return new DomainError('POLICY_INPUT_INVALID', 400, message, { fieldNames: [field] });
}

function toBigIntPiasters(value, field) {
  if (Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  if (typeof value === 'string' && /^(0|[1-9]\d{0,18})$/.test(value)) return BigInt(value);
  throw invalid(field, 'المبالغ لازم تكون أعداد قروش صحيحة غير سالبة.');
}

function parsePercentScaled(value, field) {
  const s = typeof value === 'number' ? String(value) : String(value ?? '').trim();
  const m = /^(0|[1-9]\d{0,2})(?:\.(\d{1,4}))?$/.exec(s);
  if (!m) throw invalid(field, 'النسبة المئوية غير صالحة.');
  const scaled = BigInt(m[1]) * PERCENT_SCALE + BigInt((m[2] ?? '').padEnd(4, '0'));
  if (scaled < 0n || scaled > 100n * PERCENT_SCALE) throw invalid(field, 'النسبة يجب أن تكون بين 0 و 100.');
  return scaled;
}

function formatScaled(value, digits = 4) {
  const scale = 10n ** BigInt(digits);
  const whole = value / scale;
  const frac = (value % scale).toString().padStart(digits, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole.toString();
}

function divRound(num, den) {
  return (num + den / 2n) / den;
}

/**
 * New Owner Policy — Stage 06:
 * Exact sheet usage ratio with NO 5% ceiling step.
 *  - At >= 85.00% (inclusive!): client pays 100% of the sheet; remainder is waste/scrap.
 *  - Below 85.00%: client pays the exact usage ratio; reusable remainder returns to sub-warehouse.
 *
 * Legacy policy ('sheet-5-percent') remains in pricing-calculator.mjs for historical records.
 */
export function calculateExactSheetUsageV2(physicalPercent, { reusableRemainder = true } = {}) {
  const actual = parsePercentScaled(physicalPercent, 'physicalPercent');
  if (actual <= 0n) throw invalid('physicalPercent', 'نسبة الاستخدام يجب أن تكون أكبر من صفر.');
  const threshold = 85n * PERCENT_SCALE;
  const chargeFullSheet = actual >= threshold; // >= 85% INCLUSIVE
  const billed = chargeFullSheet ? 100n * PERCENT_SCALE : actual;
  const remainder = 100n * PERCENT_SCALE - actual;
  const canReturnOffcut = !chargeFullSheet && reusableRemainder === true && remainder > 0n;
  return Object.freeze({
    policyVersion: 'exact-85-inclusive',
    physicalPercent: formatScaled(actual, 4),
    billedPercent: formatScaled(billed, 4),
    chargedFullSheet: chargeFullSheet,
    usableRemainderPercent: canReturnOffcut ? formatScaled(remainder, 4) : '0',
    wastePercent: chargeFullSheet ? formatScaled(remainder, 4) : (reusableRemainder ? '0' : formatScaled(remainder, 4)),
    remainderDisposition: canReturnOffcut ? 'usable_offcut' : (remainder > 0n ? 'waste_scrap' : 'none')
  });
}

/**
 * Stage 06 — Manual Rectangular Grid Calculator (NO ROTATION):
 * Exact integer columns × rows after sheet margins and kerf/gap.
 */
export function calculateExactSheetGrid({
  sheetWidthMm,
  sheetLengthMm,
  partWidthMm,
  partLengthMm,
  quantity,
  sheetUnitCostPiasters = 0,
  marginMm = 0,
  kerfMm = 0
} = {}) {
  const positiveInt = (v, name) => {
    if (!Number.isSafeInteger(v) || v <= 0) throw invalid(name, `${name} لازم يكون عددًا صحيحًا موجبًا.`);
    return v;
  };
  const nonNegInt = (v, name) => {
    if (!Number.isSafeInteger(v) || v < 0) throw invalid(name, `${name} لازم يكون عددًا صحيحًا غير سالب.`);
    return v;
  };
  const sw = positiveInt(sheetWidthMm, 'sheetWidthMm');
  const sl = positiveInt(sheetLengthMm, 'sheetLengthMm');
  const pw = positiveInt(partWidthMm, 'partWidthMm');
  const pl = positiveInt(partLengthMm, 'partLengthMm');
  const qty = positiveInt(quantity, 'quantity');
  const margin = nonNegInt(marginMm, 'marginMm');
  const kerf = nonNegInt(kerfMm, 'kerfMm');
  const unitCost = toBigIntPiasters(sheetUnitCostPiasters, 'sheetUnitCostPiasters');

  const usableW = sw - 2 * margin;
  const usableL = sl - 2 * margin;
  if (usableW < pw || usableL < pl) {
    throw invalid('partDimensions', 'مقاس القطعة لا يدخل في المساحة الصافية للوح (بدون تدوير).');
  }

  // Exact integer fit without rotation: N cols where N*pw + (N-1)*kerf <= usableW
  const cols = Math.floor((usableW + kerf) / (pw + kerf));
  const rows = Math.floor((usableL + kerf) / (pl + kerf));
  const piecesPerSheet = cols * rows;
  if (piecesPerSheet < 1) {
    throw invalid('partDimensions', 'مقاس القطعة مستحيل على هذا اللوح.');
  }

  const pulledSheets = Math.ceil(qty / piecesPerSheet);
  const fullSheets = Math.floor(qty / piecesPerSheet);
  const lastSheetPieces = qty % piecesPerSheet;

  let billedSheetsScaled = BigInt(fullSheets) * 100n * PERCENT_SCALE;
  let lastSheetPolicy = null;
  if (lastSheetPieces > 0) {
    // Exact ratio on last sheet: (lastSheetPieces / piecesPerSheet) * 100
    const rawPctScaled = divRound(BigInt(lastSheetPieces) * 100n * PERCENT_SCALE, BigInt(piecesPerSheet));
    lastSheetPolicy = calculateExactSheetUsageV2(formatScaled(rawPctScaled, 4), { reusableRemainder: true });
    billedSheetsScaled += parsePercentScaled(lastSheetPolicy.billedPercent, 'billedPercent');
  }

  const materialChargePiasters = divRound(unitCost * billedSheetsScaled, 100n * PERCENT_SCALE);
  if (materialChargePiasters > MONEY_MAX) throw invalid('materialChargePiasters', 'التكلفة أكبر من الحد المسموح.');

  return Object.freeze({
    policyVersion: 'exact-85-inclusive',
    rotationAllowed: false,
    columns: cols,
    rows,
    piecesPerSheet,
    requestedQuantity: qty,
    pulledSheets,
    fullSheets,
    lastSheetPieces,
    billedSheetsEquivalent: formatScaled(billedSheetsScaled, 6),
    materialChargePiasters: materialChargePiasters.toString(),
    lastSheetPolicy
  });
}

/**
 * Stage 07 — Cost, Pricing & Profitability Engine V2 (owner decisions):
 *  - Default multiplier ×3 on every pricing line (never forces ×4!).
 *  - Line exception sets multiplier = ×1 while keeping its cost intact.
 *  - Default consumables = 5% per material (overridable per order).
 *  - Shipping collected (revenue) and shipping actual cost are tracked separately (no double-counting).
 *  - Optional tax on pre-tax net sale.
 *  - Profit & Margin computed against estimated cost; margin < 25% triggers warning + owner approval required!
 */
export function calculateWorkshopPriceV2(input = {}) {
  const materialRefPiasters = toBigIntPiasters(input.materialRefPiasters ?? 0, 'materialRefPiasters');
  const materialActualPiasters = toBigIntPiasters(input.materialActualPiasters ?? input.materialRefPiasters ?? 0, 'materialActualPiasters');

  // Consumables default 5% of materialRefPiasters unless explicitly overridden
  const consumablesRatePct = input.consumablesRatePercent === undefined ? 5n * PERCENT_SCALE : parsePercentScaled(input.consumablesRatePercent, 'consumablesRatePercent');
  const suppliesPiasters = input.suppliesPiasters !== undefined
    ? toBigIntPiasters(input.suppliesPiasters, 'suppliesPiasters')
    : divRound(materialRefPiasters * consumablesRatePct, 100n * PERCENT_SCALE);

  const packagingPiasters = toBigIntPiasters(input.packagingPiasters ?? 0, 'packagingPiasters');
  const overheadPiasters = toBigIntPiasters(input.overheadPiasters ?? 0, 'overheadPiasters');
  const discountPiasters = toBigIntPiasters(input.discountPiasters ?? 0, 'discountPiasters');
  const shippingCollectedPiasters = toBigIntPiasters(input.shippingCollectedPiasters ?? 0, 'shippingCollectedPiasters');
  const shippingActualCostPiasters = toBigIntPiasters(input.shippingActualCostPiasters ?? 0, 'shippingActualCostPiasters');
  const taxRatePct = input.taxRatePercent === undefined ? 0n : parsePercentScaled(input.taxRatePercent, 'taxRatePercent');

  const defaultMult = parseMult(input.defaultMultiplier ?? '3', 'defaultMultiplier');
  const exceptions = input.lineExceptions && typeof input.lineExceptions === 'object' ? input.lineExceptions : {};

  const lineMult = (key) => {
    if (exceptions[key] === 'passthrough' || exceptions[key] === 1 || exceptions[key] === '1') return 1_000_000n;
    if (exceptions[key] !== undefined && exceptions[key] !== null) return parseMult(exceptions[key], `lineExceptions.${key}`);
    return defaultMult;
  };

  const lines = [
    { key: 'material', cost: materialRefPiasters, mult: lineMult('material') },
    { key: 'supplies', cost: suppliesPiasters, mult: lineMult('supplies') },
    { key: 'packaging', cost: packagingPiasters, mult: lineMult('packaging') },
    { key: 'overhead', cost: overheadPiasters, mult: lineMult('overhead') }
  ].map((l) => {
    const billed = divRound(l.cost * l.mult, 1_000_000n);
    return Object.freeze({
      key: l.key,
      costPiasters: l.cost.toString(),
      multiplier: formatScaled(l.mult, 6),
      billedPiasters: billed.toString()
    });
  });

  const grossBeforeDiscount = lines.reduce((s, l) => s + BigInt(l.billedPiasters), 0n);
  if (discountPiasters > grossBeforeDiscount) {
    throw invalid('discountPiasters', 'الخصم لا يمكن أن يتجاوز إجمالي البيع قبل الخصم.');
  }
  const netBeforeTax = grossBeforeDiscount - discountPiasters + shippingCollectedPiasters;
  const taxPiasters = divRound(netBeforeTax * taxRatePct, 100n * PERCENT_SCALE);
  const grandTotalWithTax = netBeforeTax + taxPiasters;

  const estimatedCostPiasters = materialActualPiasters + suppliesPiasters + packagingPiasters + overheadPiasters + shippingActualCostPiasters;
  const estimatedProfitPiasters = netBeforeTax - estimatedCostPiasters;

  // Margin % = (profit / netBeforeTax) * 100 (explicit zero handling!)
  let marginPercentScaled = 0n;
  let marginPercent = '0';
  if (netBeforeTax > 0n) {
    marginPercentScaled = divRound(estimatedProfitPiasters * 100n * PERCENT_SCALE, netBeforeTax);
    marginPercent = marginPercentScaled < 0n
      ? `-${formatScaled(-marginPercentScaled, 4)}`
      : formatScaled(marginPercentScaled, 4);
  }
  const marginThresholdScaled = 25n * PERCENT_SCALE;
  const belowMarginThreshold = netBeforeTax === 0n || marginPercentScaled < marginThresholdScaled;

  return Object.freeze({
    formulaVersion: 'madar-v3-pricing-2',
    defaultMultiplier: formatScaled(defaultMult, 6),
    lines: Object.freeze(lines),
    materialRefPiasters: materialRefPiasters.toString(),
    materialActualPiasters: materialActualPiasters.toString(),
    suppliesPiasters: suppliesPiasters.toString(),
    packagingPiasters: packagingPiasters.toString(),
    overheadPiasters: overheadPiasters.toString(),
    discountPiasters: discountPiasters.toString(),
    shippingCollectedPiasters: shippingCollectedPiasters.toString(),
    shippingActualCostPiasters: shippingActualCostPiasters.toString(),
    grossBeforeDiscountPiasters: grossBeforeDiscount.toString(),
    netSaleBeforeTaxPiasters: netBeforeTax.toString(),
    taxPiasters: taxPiasters.toString(),
    grandTotalWithTaxPiasters: grandTotalWithTax.toString(),
    estimatedCostPiasters: estimatedCostPiasters.toString(),
    estimatedProfitPiasters: estimatedProfitPiasters.toString(),
    marginPercent,
    belowMarginThreshold,
    ownerApprovalRequired: belowMarginThreshold
  });
}

function parseMult(value, field) {
  const s = typeof value === 'number' ? String(value) : String(value ?? '').trim();
  const m = /^(0|[1-9]\d{0,5})(?:\.(\d{1,6}))?$/.exec(s);
  if (!m) throw invalid(field, 'المعامل غير صالح.');
  const scaled = BigInt(m[1]) * 1_000_000n + BigInt((m[2] ?? '').padEnd(6, '0'));
  if (scaled <= 0n) throw invalid(field, 'المعامل يجب أن يكون أكبر من صفر.');
  return scaled;
}

/**
 * Stage 05 — Cutting / Withdrawal Plan Comparator (Owner Rule):
 * Compares valid candidate plans strictly by:
 *   1) Total cost ASC (lowest cost first)
 *   2) Waste percent ASC (lowest waste tie-breaker)
 * Pure function with exact BigInt math — zero floating-point drift.
 */
export function compareCuttingPlansV2(plans = []) {
  if (!Array.isArray(plans) || plans.length < 1 || plans.length > 50) {
    throw invalid('plans', 'لازم تمرّر خطة واحدة على الأقل (وبحد أقصى 50 خطة) للمقارنة.');
  }
  const seenIds = new Set();
  const allowedSources = new Set(['offcut', 'full_sheet', 'mixed']);
  const normalized = plans.map((plan, idx) => {
    if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
      throw invalid(`plans.${idx}`, 'بيانات خطة الصرف غير صالحة.');
    }
    const id = typeof plan.id === 'string' && plan.id.trim() ? plan.id.trim() : `plan-${idx + 1}`;
    if (seenIds.has(id)) throw invalid(`plans.${idx}.id`, 'معرّف خطة الصرف مكرر.');
    seenIds.add(id);
    const label = typeof plan.label === 'string' && plan.label.trim() ? plan.label.trim().slice(0, 120) : id;
    const sourceKind = allowedSources.has(plan.sourceKind) ? plan.sourceKind : 'full_sheet';
    const totalCostBig = toBigIntPiasters(plan.totalCostPiasters ?? 0, `plans.${idx}.totalCostPiasters`);
    const wasteScaled = parsePercentScaled(plan.wastePercent ?? 0, `plans.${idx}.wastePercent`);
    const sheetsUsed = plan.sheetsUsed === undefined ? null : (Number.isSafeInteger(plan.sheetsUsed) && plan.sheetsUsed >= 0 ? plan.sheetsUsed : (() => { throw invalid(`plans.${idx}.sheetsUsed`, 'عدد الألواح لازم يكون عددًا صحيحًا غير سالب.'); })());
    const offcutsUsed = plan.offcutsUsed === undefined ? null : (Number.isSafeInteger(plan.offcutsUsed) && plan.offcutsUsed >= 0 ? plan.offcutsUsed : (() => { throw invalid(`plans.${idx}.offcutsUsed`, 'عدد البواقي لازم يكون عددًا صحيحًا غير سالب.'); })());
    return {
      id,
      label,
      sourceKind,
      totalCostBig,
      wasteScaled,
      totalCostPiasters: totalCostBig.toString(),
      wastePercent: formatScaled(wasteScaled, 4),
      sheetsUsed,
      offcutsUsed,
      notes: typeof plan.notes === 'string' ? plan.notes.trim().slice(0, 240) : ''
    };
  });

  normalized.sort((a, b) => {
    if (a.totalCostBig !== b.totalCostBig) return a.totalCostBig < b.totalCostBig ? -1 : 1;
    if (a.wasteScaled !== b.wasteScaled) return a.wasteScaled < b.wasteScaled ? -1 : 1;
    return a.id.localeCompare(b.id);
  });

  const bestCost = normalized[0].totalCostBig;
  const rankedPlans = normalized.map((p, index) => Object.freeze({
    rank: index + 1,
    id: p.id,
    label: p.label,
    sourceKind: p.sourceKind,
    totalCostPiasters: p.totalCostPiasters,
    costDeltaFromBestPiasters: (p.totalCostBig - bestCost).toString(),
    wastePercent: p.wastePercent,
    sheetsUsed: p.sheetsUsed,
    offcutsUsed: p.offcutsUsed,
    notes: p.notes,
    recommended: index === 0
  }));

  return Object.freeze({
    comparisonRule: 'cost_then_waste_v2',
    planCount: rankedPlans.length,
    recommendedPlan: rankedPlans[0],
    rankedPlans: Object.freeze(rankedPlans)
  });
}
