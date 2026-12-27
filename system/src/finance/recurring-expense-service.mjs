import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { recordTreasuryExpense } from './treasury-service.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
function admin(actor) {
  if (actor?.role !== 'admin' || actor.requiredPermission !== 'finance.manage') {
    throw new DomainError('FINANCE_FORBIDDEN', 403, 'المصروفات المتكررة متاحة للأدمن المالي فقط.');
  }
}
function validateRate(month, amount) {
  if (!MONTH.test(month ?? '') || !Number.isSafeInteger(amount) || amount <= 0) {
    throw new DomainError('RECURRING_RATE_INVALID', 400, 'حدد شهرًا ومبلغًا صحيحين.');
  }
}
function nextMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

export async function createRecurringExpense(tx, actor, input) {
  admin(actor);
  validateRate(input?.startMonth, input?.amountPiasters);
  const description = String(input.description ?? '').trim();
  if (!UUID.test(input.categoryId ?? '') || description.length < 3 || description.length > 500) {
    throw new DomainError('RECURRING_INPUT_INVALID', 400, 'حدد بند المصروف ووصفه.');
  }
  const category = (await tx.query('SELECT id FROM expense_categories WHERE id=$1 AND active=TRUE', [input.categoryId])).rows[0];
  if (!category) throw new DomainError('EXPENSE_CATEGORY_REQUIRED', 409, 'بند المصروف غير متاح.');
  await tx.query('INSERT INTO recurring_expense_rules (id,category_id,description,start_month,created_by) VALUES ($1,$2,$3,$4,$5)',
    [actor.entityId, input.categoryId, description, input.startMonth, actor.userId]);
  await tx.query('INSERT INTO recurring_expense_rates (rule_id,effective_month,amount_piasters,actor_id,operation_id) VALUES ($1,$2,$3,$4,$5)',
    [actor.entityId, input.startMonth, input.amountPiasters, actor.userId, actor.operationId]);
  return Object.freeze({ status: 'applied', entityVersion: 1, ruleId: actor.entityId });
}

export async function changeRecurringExpenseRate(tx, actor, input) {
  admin(actor);
  validateRate(input?.effectiveMonth, input?.amountPiasters);
  if (!UUID.test(input.ruleId ?? '')) throw new DomainError('RECURRING_INPUT_INVALID', 400, 'حدد المصروف المتكرر.');
  const rule = (await tx.query('SELECT start_month FROM recurring_expense_rules WHERE id=$1 FOR UPDATE', [input.ruleId])).rows[0];
  if (!rule || input.effectiveMonth < rule.start_month) throw new DomainError('RECURRING_RULE_INVALID', 409, 'شهر السريان غير صالح.');
  const conflict = (await tx.query(`SELECT 1 FROM recurring_expense_rates WHERE rule_id=$1 AND effective_month=$2
    UNION ALL SELECT 1 FROM recurring_expense_obligations WHERE rule_id=$1 AND due_month >= $2 LIMIT 1`, [input.ruleId, input.effectiveMonth])).rows[0];
  if (conflict) throw new DomainError('RECURRING_HISTORY_EXISTS', 409, 'اختر شهرًا لاحقًا للاستحقاقات المسجلة.');
  await tx.query('INSERT INTO recurring_expense_rates (rule_id,effective_month,amount_piasters,actor_id,operation_id) VALUES ($1,$2,$3,$4,$5)',
    [input.ruleId, input.effectiveMonth, input.amountPiasters, actor.userId, actor.operationId]);
  return Object.freeze({ status: 'applied', entityVersion: 1, ruleId: input.ruleId });
}

export async function generateRecurringExpenseObligations(tx, actor, input) {
  admin(actor);
  if (!MONTH.test(input?.throughMonth ?? '') || !UUID.test(input?.ruleId ?? '')) {
    throw new DomainError('RECURRING_INPUT_INVALID', 400, 'حدد المصروف وشهر الاستحقاق.');
  }
  const rule = (await tx.query('SELECT start_month FROM recurring_expense_rules WHERE id=$1 FOR UPDATE', [input.ruleId])).rows[0];
  if (!rule) throw new DomainError('RECURRING_RULE_INVALID', 404, 'المصروف المتكرر غير موجود.');
  const rates = (await tx.query('SELECT effective_month, amount_piasters FROM recurring_expense_rates WHERE rule_id=$1 ORDER BY effective_month', [input.ruleId])).rows;
  let month = rule.start_month;
  let count = 0;
  let steps = 0;
  while (month <= input.throughMonth) {
    if (++steps > 240) throw new DomainError('RECURRING_RANGE_INVALID', 400, 'الفترة المطلوبة أطول من عشرين سنة.');
    const rate = rates.filter((r) => r.effective_month <= month).at(-1);
    if (!rate) throw new DomainError('RECURRING_RATE_INVALID', 409, 'لا توجد قيمة معتمدة للشهر.');
    const inserted = await tx.query(`INSERT INTO recurring_expense_obligations (id,rule_id,due_month,amount_piasters)
      VALUES ($1,$2,$3,$4) ON CONFLICT (rule_id,due_month) DO NOTHING RETURNING id`, [randomUUID(), input.ruleId, month, rate.amount_piasters]);
    count += inserted.rows.length;
    month = nextMonth(month);
  }
  return Object.freeze({ status: 'applied', entityVersion: 1, created: count });
}

export async function payRecurringExpense(tx, actor, input) {
  admin(actor);
  if (!UUID.test(input?.obligationId ?? '') || !Number.isSafeInteger(input.amountPiasters) || input.amountPiasters <= 0) {
    throw new DomainError('RECURRING_PAYMENT_INVALID', 400, 'حدد الاستحقاق ومبلغ السداد.');
  }
  const row = (await tx.query(`SELECT o.amount_piasters, o.paid_piasters, r.category_id, r.description
    FROM recurring_expense_obligations o JOIN recurring_expense_rules r ON r.id=o.rule_id
    WHERE o.id=$1 FOR UPDATE OF o`, [input.obligationId])).rows[0];
  if (!row || BigInt(input.amountPiasters) > BigInt(row.amount_piasters) - BigInt(row.paid_piasters)) {
    throw new DomainError('RECURRING_PAYMENT_EXCEEDS_BALANCE', 409, 'المبلغ أكبر من المتبقي على الاستحقاق.');
  }
  await recordTreasuryExpense({ transaction: (fn) => fn(tx) }, actor, {
    categoryId: row.category_id, description: row.description, amountPiasters: input.amountPiasters, spentDate: input.spentDate
  });
  await tx.query('INSERT INTO recurring_expense_payments (id,obligation_id,expense_id,amount_piasters,operation_id) VALUES ($1,$2,$3,$4,$5)',
    [randomUUID(), input.obligationId, actor.entityId, input.amountPiasters, actor.operationId]);
  await tx.query('UPDATE recurring_expense_obligations SET paid_piasters=paid_piasters+$2 WHERE id=$1', [input.obligationId, input.amountPiasters]);
  return Object.freeze({ status: 'applied', entityVersion: 1, obligationId: input.obligationId });
}
