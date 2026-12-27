import { DomainError } from '../core/api-errors.mjs';

function toBigIntSigned(value, field) {
  if (typeof value === 'bigint') return value;
  if (Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === 'string' && /^-?(0|[1-9]\d{0,18})$/.test(value.trim())) return BigInt(value.trim());
  throw new DomainError('KPI_VALUE_INVALID', 400, `قيمة غير صالحة للحقل ${field}.`);
}

/**
 * Convert an ISO timestamp string or YYYY-MM-DD date to Africa/Cairo YYYY-MM business month.
 */
export function cairoBusinessMonth(timestampOrDate) {
  if (!timestampOrDate) return null;
  const s = String(timestampOrDate).trim();
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) return s;
  if (/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(s)) return s.slice(0, 7);
  const d = new Date(s);
  if (!Number.isFinite(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit'
  }).format(d).slice(0, 7);
}

/**
 * D052 / FIX-027: Authoritative workshop monthly sales target & actual reconciliation.
 * Filters strictly by selected Africa/Cairo business month when `month` is provided.
 * Uses net workshop sales at invoice issuance AFTER discounts & commercial rounding,
 * BEFORE tax, EXCLUDING shipping, net of authorized cancellations/corrections.
 * Collections and overhead are tracked strictly separately.
 */
export function computeWorkshopTargetKpi({
  documents = [],
  collectionsPiasters = 0,
  month = null,
  monthlySalesTargetPiasters = 150_000_000, // 1,500,000 EGP
  monthlyFixedExpensePiasters = 50_000_000, // 500,000 EGP
  monthlyProfitTargetPiasters = 50_000_000  // 500,000 EGP
} = {}) {
  let netWorkshopSales = 0n;
  let shippingRevenueExcluded = 0n;
  let taxExcluded = 0n;
  let maintenanceRevenueExcluded = 0n;
  let otherMonthsExcluded = 0;

  for (const doc of documents) {
    if (month) {
      const docMonth = cairoBusinessMonth(doc.issuedAt ?? doc.businessDate ?? doc.month);
      if (docMonth !== month) {
        otherMonthsExcluded += 1;
        continue;
      }
    }
    if (doc.activity === 'maintenance') {
      maintenanceRevenueExcluded += toBigIntSigned(doc.netProductsPiasters ?? 0, 'doc.netProductsPiasters');
      continue;
    }
    if (doc.activity && doc.activity !== 'workshop') continue;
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
    month: month ?? null,
    monthlySalesTargetPiasters: target.toString(),
    monthlyFixedExpensePiasters: toBigIntSigned(monthlyFixedExpensePiasters, 'monthlyFixedExpensePiasters').toString(),
    monthlyProfitTargetPiasters: toBigIntSigned(monthlyProfitTargetPiasters, 'monthlyProfitTargetPiasters').toString(),
    netWorkshopSalesPiasters: netWorkshopSales.toString(),
    remainingToTargetPiasters: remaining.toString(),
    salesAchievementPercent: `${achievementScaled / 100n}.${String(achievementScaled % 100n < 0n ? -(achievementScaled % 100n) : achievementScaled % 100n).padStart(2, '0')}`,
    collectionsPiasters: collected.toString(),
    shippingRevenueExcludedPiasters: shippingRevenueExcluded.toString(),
    taxExcludedPiasters: taxExcluded.toString(),
    maintenanceRevenueExcludedPiasters: maintenanceRevenueExcluded.toString(),
    otherMonthsExcluded
  });
}
