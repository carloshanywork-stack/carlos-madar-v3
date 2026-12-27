import { DomainError } from '../core/api-errors.mjs';

function toBigIntSigned(value, field) {
  if (typeof value === 'bigint') return value;
  if (Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === 'string' && /^-?(0|[1-9]\d{0,18})$/.test(value.trim())) return BigInt(value.trim());
  throw new DomainError('KPI_VALUE_INVALID', 400, `قيمة غير صالحة للحقل ${field}.`);
}

/**
 * D052 / FIX-027: Authoritative workshop monthly sales target & actual reconciliation.
 * Uses net workshop sales at invoice issuance AFTER discounts & commercial rounding,
 * BEFORE tax, EXCLUDING shipping, net of authorized cancellations/corrections.
 * Collections are tracked strictly separately.
 */
export function computeWorkshopTargetKpi({
  documents = [],
  collectionsPiasters = 0,
  monthlySalesTargetPiasters = 150_000_000, // 1,500,000 EGP
  monthlyFixedExpensePiasters = 50_000_000, // 500,000 EGP
  monthlyProfitTargetPiasters = 50_000_000  // 500,000 EGP
} = {}) {
  let netWorkshopSales = 0n;
  let shippingRevenueExcluded = 0n;
  let taxExcluded = 0n;
  let maintenanceRevenueExcluded = 0n;

  for (const doc of documents) {
    if (doc.activity === 'maintenance') {
      maintenanceRevenueExcluded += toBigIntSigned(doc.netProductsPiasters ?? 0, 'doc.netProductsPiasters');
      continue;
    }
    const sign = doc.kind === 'cancellation_adjustment' || doc.kind === 'credit_return' ? -1n : 1n;
    netWorkshopSales += sign * toBigIntSigned(doc.netProductsPiasters ?? 0, 'doc.netProductsPiasters');
    shippingRevenueExcluded += sign * toBigIntSigned(doc.shippingPiasters ?? 0, 'doc.shippingPiasters');
    taxExcluded += sign * toBigIntSigned(doc.taxPiasters ?? 0, 'doc.taxPiasters');
  }

  const target = toBigIntSigned(monthlySalesTargetPiasters, 'monthlySalesTargetPiasters');
  const collected = toBigIntSigned(collectionsPiasters, 'collectionsPiasters');
  const achievementScaled = target > 0n ? (netWorkshopSales * 10_000n) / target : 0n;
  const remaining = target > netWorkshopSales ? target - netWorkshopSales : 0n;

  return Object.freeze({
    monthlySalesTargetPiasters: target.toString(),
    monthlyFixedExpensePiasters: toBigIntSigned(monthlyFixedExpensePiasters, 'monthlyFixedExpensePiasters').toString(),
    monthlyProfitTargetPiasters: toBigIntSigned(monthlyProfitTargetPiasters, 'monthlyProfitTargetPiasters').toString(),
    netWorkshopSalesPiasters: netWorkshopSales.toString(),
    remainingToTargetPiasters: remaining.toString(),
    salesAchievementPercent: `${achievementScaled / 100n}.${String(achievementScaled % 100n < 0n ? -(achievementScaled % 100n) : achievementScaled % 100n).padStart(2, '0')}`,
    collectionsPiasters: collected.toString(),
    shippingRevenueExcludedPiasters: shippingRevenueExcluded.toString(),
    taxExcludedPiasters: taxExcluded.toString(),
    maintenanceRevenueExcludedPiasters: maintenanceRevenueExcluded.toString()
  });
}
