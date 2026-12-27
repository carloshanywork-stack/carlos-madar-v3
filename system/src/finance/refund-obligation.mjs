import { DomainError } from '../core/api-errors.mjs';

function toBigIntNonNeg(value, field) {
  if (typeof value === 'bigint' && value >= 0n) return value;
  if (Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  if (typeof value === 'string' && /^(0|[1-9]\d{0,18})$/.test(value.trim())) return BigInt(value.trim());
  throw new DomainError('REFUND_AMOUNT_INVALID', 400, `مبلغ غير صالح للحقل ${field}.`);
}

/**
 * D022 & D102: Resolve refund settlement against available treasury cash.
 * Never allows treasury to go negative; never reports unpaid liability as cash paid.
 */
export function resolveRefundSettlement({ refundApprovedPiasters, treasuryAvailablePiasters } = {}) {
  const refund = toBigIntNonNeg(refundApprovedPiasters, 'refundApprovedPiasters');
  const available = toBigIntNonNeg(treasuryAvailablePiasters, 'treasuryAvailablePiasters');
  if (refund === 0n) {
    return Object.freeze({
      status: 'no_refund_due',
      cashPaidPiasters: '0',
      pendingLiabilityPiasters: '0',
      treasuryAfterPiasters: available.toString()
    });
  }
  if (available >= refund) {
    return Object.freeze({
      status: 'paid_from_treasury',
      cashPaidPiasters: refund.toString(),
      pendingLiabilityPiasters: '0',
      treasuryAfterPiasters: (available - refund).toString()
    });
  }
  return Object.freeze({
    status: 'refund_liability_pending',
    cashPaidPiasters: '0',
    pendingLiabilityPiasters: refund.toString(),
    treasuryAfterPiasters: available.toString()
  });
}
