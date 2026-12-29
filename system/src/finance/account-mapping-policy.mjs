import { DomainError } from '../core/api-errors.mjs';

// Mapping names describe business purposes. No account is selected automatically.
const definitions = {
  treasury_cash:['asset','الخزنة الرئيسية'],primary_bank:['asset','البنك'],
  accounts_receivable:['asset','ذمم العملاء'],inventory_materials:['asset','مخزون الخامات'],
  workshop_materials_unallocated:['asset','خامات الورشة غير الموزعة'],
  employee_advances:['asset','سلف الموظفين'],employee_custody_advances:['asset','عهد الموظفين'],
  sales_tax_payable:['liability','ضريبة المبيعات المستحقة'],payroll_payable:['liability','الرواتب المستحقة'],
  main_account_transfer_clearing:['liability','تسوية التحويلات'],sales_revenue:['revenue','إيراد المبيعات'],
  operating_revenue:['revenue','إيراد التشغيل'],inventory_disposal_gain:['revenue','إيراد بيع المخزون'],
  inventory_revaluation_gain:['revenue','فروق تقييم المخزون الدائنة'],inventory_revaluation_loss:['expense','فروق تقييم المخزون المدينة'],
  inventory_offcuts:['asset','مخزون البواقي'],payroll_overpayment_receivable:['asset','مستحقات زيادة الرواتب'],
  payroll_correction_offset:['expense','تسويات مصروف الرواتب'],workshop_material_consumption:['expense','استهلاك خامات الورشة'],
  payroll_expense:['expense','مصروف الرواتب'],inventory_disposal_loss:['expense','خسائر المخزون'],
  customer_refunds_payable:['liability','مستحقات رد العملاء'],cash_count_gain:['revenue','فائض جرد الخزنة'],
  cash_count_loss:['expense','عجز جرد الخزنة'],carrier_shipping_expense:['expense','مصروف شركة الشحن'],
  carrier_payable:['liability','مستحقات شركة الشحن'],carrier_compensation_receivable:['asset','تعويض مستحق من الناقل'],
  carrier_compensation_income:['revenue','إيراد تعويض الناقل']
};
export const ACCOUNT_MAPPING_POLICY=Object.freeze(Object.fromEntries(Object.entries(definitions)
  .map(([key,[type,label]])=>[key,Object.freeze({type,label})])));
export function accountMappingRequired(key) {
  const definition=Object.hasOwn(ACCOUNT_MAPPING_POLICY,key)?ACCOUNT_MAPPING_POLICY[key]:null;
  if(!definition) return new DomainError('FINANCE_ACCOUNT_MAPPING_REQUIRED',409,'راجع ربط الحسابات قبل الترحيل.');
  return new DomainError('FINANCE_ACCOUNT_MAPPING_REQUIRED',409,'اعتمد ربط حساب '+definition.label+' قبل الترحيل.',{mappingKey:key});
}
