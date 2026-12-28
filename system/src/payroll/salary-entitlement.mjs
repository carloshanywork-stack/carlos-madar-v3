import { DomainError } from '../core/api-errors.mjs';

// The payroll day basis is 30. A change on day 31 needs an explicit reviewed amount.
export function salaryEntitlementForPeriod(history,month,startDay,endDay,manualPiasters) {
  if (!history.length) throw new DomainError('SALARY_HISTORY_REQUIRED',409,'الأجر المعتمد مطلوب للشهر.');
  if (manualPiasters!==undefined) {
    if (!Number.isSafeInteger(manualPiasters) || manualPiasters<0) throw new DomainError('SALARY_ENTITLEMENT_INVALID',400,'راجع قيمة الاستحقاق المعتمدة.');
    return {amount:manualPiasters,source:'manual_review'};
  }
  const changes=history.filter(h=>h.date.startsWith(month) && Number(h.date.slice(8))>1);
  if (!changes.length) return null;
  if (startDay===31 || changes.some(h=>h.date.endsWith('-31')))
    throw new DomainError('SALARY_ENTITLEMENT_REVIEW_REQUIRED',409,'تغيير أجر يوم 31 يحتاج قيمة استحقاق تراجعها قبل التحضير.');
  let total=0n;
  for (let day=startDay;day<=Math.min(endDay,30);day++) {
    const date=month+'-'+String(day).padStart(2,'0');
    const rate=[...history].reverse().find(h=>h.date<=date);
    if (!rate) throw new DomainError('SALARY_HISTORY_REQUIRED',409,'مفيش أجر معتمد لبداية الفترة.');
    total+=BigInt(rate.basic_piasters);
  }
  const amount=Number((total+15n)/30n);
  if (!Number.isSafeInteger(amount)) throw new DomainError('PAYROLL_AMOUNT_OVERFLOW',409,'قيمة الاستحقاق تحتاج مراجعة.');
  return {amount,source:'dated_salary_history'};
}
