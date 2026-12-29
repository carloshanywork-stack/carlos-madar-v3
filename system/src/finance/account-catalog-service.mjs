import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TYPES = new Set(['asset','liability','equity','revenue','expense']);
const MAPPINGS = Object.freeze({
  treasury_cash:'asset',primary_bank:'asset',accounts_receivable:'asset',inventory_materials:'asset',
  workshop_materials_unallocated:'asset',employee_advances:'asset',employee_custody_advances:'asset',
  sales_tax_payable:'liability',payroll_payable:'liability',main_account_transfer_clearing:'liability',
  sales_revenue:'revenue',operating_revenue:'revenue',inventory_disposal_gain:'revenue',
  inventory_revaluation_gain:'revenue',inventory_revaluation_loss:'expense',inventory_offcuts:'asset',
  payroll_overpayment_receivable:'asset',payroll_correction_offset:'expense',
  workshop_material_consumption:'expense',payroll_expense:'expense',inventory_disposal_loss:'expense',
  customer_refunds_payable:'liability',cash_count_gain:'revenue',cash_count_loss:'expense',
  carrier_shipping_expense:'expense',carrier_payable:'liability',
  carrier_compensation_receivable:'asset',carrier_compensation_income:'revenue'
});
export const ACCOUNT_MAPPING_KEYS = Object.freeze(Object.keys(MAPPINGS));
const STARTER = Object.freeze([
  ['100','الخزنة الرئيسية','treasury_cash'],['101','البنك','primary_bank'],
  ['110','العملاء','accounts_receivable'],['120','مخزون الخامات','inventory_materials'],
  ['121','خامات الورشة غير الموزعة','workshop_materials_unallocated'],
  ['130','سلف الموظفين','employee_advances'],['131','العهد النقدية للموظفين','employee_custody_advances'],
  ['200','ضريبة المبيعات المستحقة','sales_tax_payable'],['201','الرواتب المستحقة','payroll_payable'],
  ['202','تسوية التحويلات','main_account_transfer_clearing'],['400','إيرادات المبيعات','sales_revenue'],
  ['401','إيرادات التشغيل','operating_revenue'],['402','فائض بيع المخزون','inventory_disposal_gain'],
  ['500','استهلاك خامات الورشة','workshop_material_consumption'],['501','مصروف الرواتب','payroll_expense'],
  ['502','خسائر المخزون','inventory_disposal_loss']
]);
function invalid() { throw new DomainError('ACCOUNT_CATALOG_INVALID',400,'راجع بيانات دليل الحسابات.'); }
function id(value) { if (!ID.test(value ?? '')) invalid(); return value; }
function name(value) { const s = String(value ?? '').trim().replace(/\s+/g,' '); if (s.length < 2 || s.length > 150) invalid(); return s; }
function admin(actor) {
  if (actor?.role !== 'admin' || actor.requiredPermission !== 'finance.manage')
    throw new DomainError('FORBIDDEN',403,'إدارة دليل الحسابات للأدمن فقط.');
}
async function audit(tx,actor,entityType,entityId,before,after) {
  await tx.query(`INSERT INTO audit_log (id,actor_id,device_id,operation_id,action,entity_type,entity_id,occurred_at,before_data,after_data)
    VALUES ($1,$2,$3,$4,'finance.catalog.update',$5,$6,NOW(),$7::jsonb,$8::jsonb)`,
  [randomUUID(),actor.userId,actor.deviceId ?? null,actor.operationId,entityType,entityId,before === null ? null : JSON.stringify(before),JSON.stringify(after)]);
}
export async function saveAccountCatalogEntry(tx,actor,input) {
  admin(actor);
  const kind = input?.kind;
  if (!['account','category','mapping'].includes(kind)) invalid();
  if (kind === 'account') {
    const accountId = id(input.id ?? actor.entityId), label = name(input.name);
    const code = String(input.code ?? '').trim(), type = input.accountType;
    const parent = input.parentId ? id(input.parentId) : null;
    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(code) || !TYPES.has(type) || typeof input.active !== 'boolean' || parent === accountId
      || (input.isFixedExpense != null && (typeof input.isFixedExpense !== 'boolean' || type!=='expense'))) invalid();
    const old = (await tx.query('SELECT * FROM accounts WHERE id=$1 FOR UPDATE',[accountId])).rows[0] ?? null;
    if (old && (old.code !== code || old.account_type !== type)) invalid();
    if (parent) {
      const p = (await tx.query('SELECT id,account_type,active FROM accounts WHERE id=$1 FOR SHARE',[parent])).rows[0];
      if (!p || !p.active || p.account_type !== type) invalid();
      const cycle = (await tx.query(`WITH RECURSIVE ancestors AS (
        SELECT id,parent_id FROM accounts WHERE id=$1 UNION SELECT a.id,a.parent_id FROM accounts a JOIN ancestors x ON a.id=x.parent_id
      ) SELECT id FROM ancestors WHERE id=$2`,[parent,accountId])).rows[0];
      if (cycle) invalid();
    }
    if (!input.active) {
      const used = (await tx.query('SELECT id FROM account_mappings WHERE account_id=$1 AND approved=TRUE LIMIT 1',[accountId])).rows[0];
      const child = (await tx.query('SELECT id FROM accounts WHERE parent_id=$1 AND active=TRUE LIMIT 1',[accountId])).rows[0];
      if (used || child) throw new DomainError('ACCOUNT_IN_USE',409,'فك الربط المعتمد أو عطل الحسابات الفرعية أولًا.');
    }
    const isFixedExpense=type==='expense' ? (input.isFixedExpense===undefined ? old?.is_fixed_expense ?? null : input.isFixedExpense) : null;
    if (old) await tx.query('UPDATE accounts SET name=$2,parent_id=$3,active=$4,is_fixed_expense=$5 WHERE id=$1',[accountId,label,parent,input.active,isFixedExpense]);
    else {
      if (await duplicateCode(tx,'accounts',code)) throw new DomainError('ACCOUNT_CODE_EXISTS',409,'كود الحساب موجود بالفعل.');
      await tx.query('INSERT INTO accounts (id,code,name,account_type,parent_id,active,is_fixed_expense,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())',
        [accountId,code,label,type,parent,input.active,isFixedExpense]);
    }
    await audit(tx,actor,'account',accountId,old,{code,name:label,accountType:type,parentId:parent,active:input.active,isFixedExpense});
    return {status:'applied',entityVersion:1,id:accountId};
  }
  if (kind === 'category') {
    const categoryId = id(input.id ?? actor.entityId), label = name(input.name), code = String(input.code ?? '').trim();
    const accountId = id(input.accountId);
    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(code) || typeof input.active !== 'boolean'
      || (input.isFixed !== undefined && input.isFixed !== null && typeof input.isFixed !== 'boolean')) invalid();
    const account = (await tx.query("SELECT id FROM accounts WHERE id=$1 AND account_type='expense' AND active=TRUE FOR SHARE",[accountId])).rows[0];
    if (!account) throw new DomainError('EXPENSE_ACCOUNT_REQUIRED',409,'اختار حساب مصروف نشط.');
    const old = (await tx.query('SELECT * FROM expense_categories WHERE id=$1 FOR UPDATE',[categoryId])).rows[0] ?? null;
    if (old && old.code !== code) invalid();
    const normalized = label.toLocaleLowerCase('ar');
    const duplicate = (await tx.query('SELECT id FROM expense_categories WHERE (code=$1 OR normalized_name=$2) AND id<>$3',[code,normalized,categoryId])).rows[0];
    if (duplicate) throw new DomainError('CATEGORY_EXISTS',409,'بند المصروف أو كوده موجود.');
    const isFixed=input.isFixed===undefined ? (old?.is_fixed ?? null) : input.isFixed;
    if (old) await tx.query('UPDATE expense_categories SET name=$2,normalized_name=$3,account_id=$4,active=$5,is_fixed=$6,updated_at=NOW() WHERE id=$1',
      [categoryId,label,normalized,accountId,input.active,isFixed]);
    else await tx.query('INSERT INTO expense_categories (id,code,name,normalized_name,account_id,active,is_fixed,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),NOW())',
      [categoryId,code,label,normalized,accountId,input.active,isFixed]);
    await audit(tx,actor,'expense_category',categoryId,old,{code,name:label,accountId,active:input.active,isFixed});
    return {status:'applied',entityVersion:1,id:categoryId};
  }
  const key = input.mappingKey, accountId = id(input.accountId);
  if (!Object.hasOwn(MAPPINGS,key) || typeof input.approved !== 'boolean') invalid();
  const account = (await tx.query('SELECT id FROM accounts WHERE id=$1 AND account_type=$2 AND active=TRUE FOR SHARE',[accountId,MAPPINGS[key]])).rows[0];
  if (!account) throw new DomainError('ACCOUNT_TYPE_MISMATCH',409,'الحساب غير نشط أو نوعه غير مناسب للربط.');
  const old = (await tx.query('SELECT * FROM account_mappings WHERE mapping_key=$1 FOR UPDATE',[key])).rows[0] ?? null;
  await tx.query(`INSERT INTO account_mappings (id,mapping_key,account_id,approved,updated_by,updated_at) VALUES ($1,$2,$3,$4,$5,NOW())
    ON CONFLICT (mapping_key) DO UPDATE SET account_id=EXCLUDED.account_id,approved=EXCLUDED.approved,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,
  [old?.id ?? randomUUID(),key,accountId,input.approved,actor.userId]);
  await audit(tx,actor,'account_mapping',accountId,old,{mappingKey:key,accountId,approved:input.approved});
  return {status:'applied',entityVersion:1};
}
export async function initializeAccountCatalog(tx,actor) {
  admin(actor);
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',['madar_v3_starter_accounts']);
  let created = 0;
  for (const [code,label,key] of STARTER) {
    const existing = (await tx.query('SELECT id FROM accounts WHERE system_key=$1',[key])).rows[0];
    let accountId = existing?.id;
    if (!accountId) {
      accountId = randomUUID();
      const inserted = await tx.query(`INSERT INTO accounts (id,code,name,account_type,active,system_key,created_at)
        VALUES ($1,$2,$3,$4,TRUE,$5,NOW()) ON CONFLICT DO NOTHING RETURNING id`,
      [accountId,'MAD-'+code,label,MAPPINGS[key],key]);
      if (!inserted.rows[0]) continue;
      created++;
    }
    await tx.query(`INSERT INTO account_mappings (id,mapping_key,account_id,approved,updated_at)
      VALUES ($1,$2,$3,FALSE,NOW()) ON CONFLICT (mapping_key) DO NOTHING`,[randomUUID(),key,accountId]);
  }
  await audit(tx,actor,'account_catalog',actor.entityId,null,{created,action:'initialize'});
  return {status:'applied',entityVersion:1,created};
}
async function duplicateCode(tx,table,code) {
  // Table names are fixed by the caller.
  return (await tx.query('SELECT id FROM ' + table + ' WHERE code=$1',[code])).rows[0];
}
