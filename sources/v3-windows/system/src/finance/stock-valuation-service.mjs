import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { ensureOpenAccountingPeriod } from './open-period.mjs';
import { accountMappingRequired } from './account-mapping-policy.mjs';

export async function lockMaterialValuation(tx, materialId) {
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`madar_v3_material_valuation:${materialId}`]);
}

async function approvedAccount(tx, key, type) {
  return (await tx.query(`SELECT a.id FROM account_mappings m JOIN accounts a ON a.id=m.account_id
    WHERE m.mapping_key=$1 AND m.approved AND a.active AND a.account_type=$2 FOR SHARE OF m,a`, [key,type])).rows[0]?.id;
}

// Post only when the owner has approved both mappings. The value ledger remains
// independent of cash, sales and quantity movements, including while mapping is pending.
export async function postStockValuation(tx, actor, id) {
  if (actor?.role !== 'admin' || actor.requiredPermission !== 'finance.manage' || !actor.userId) throw new DomainError('FORBIDDEN',403,'تسوية التقييم للأدمن فقط.');
  const row = (await tx.query('SELECT * FROM stock_valuation_adjustments WHERE id=$1 FOR UPDATE', [id])).rows[0];
  if (!row) throw new DomainError('VALUATION_NOT_FOUND',404,'فرق التقييم غير موجود.');
  if (row.posting_status === 'posted') return { status:'applied', entityVersion:1, duplicate:true };
  const delta = BigInt(row.delta_piasters);
  const inventory = await approvedAccount(tx,'inventory_materials','asset');
  const offset = await approvedAccount(tx,delta > 0n ? 'inventory_revaluation_gain' : 'inventory_revaluation_loss',delta > 0n ? 'revenue' : 'expense');
  if (!inventory || !offset) return { status:'pending_mapping', entityVersion:1,
    mappingKey:!inventory?'inventory_materials':delta>0n?'inventory_revaluation_gain':'inventory_revaluation_loss' };
  const period = await ensureOpenAccountingPeriod(tx, new Date(row.valued_at).toISOString().slice(0,10), actor.userId);
  const journal = randomUUID(), amount = (delta < 0n ? -delta : delta).toString();
  await tx.query(`INSERT INTO journal_entries (id,period_id,source_type,source_id,event_id,status,occurred_at,posted_at,posted_by,description)
    VALUES ($1,$2,'stock_valuation',$3,$4,'posted',$5,NOW(),$6,'Inventory value adjustment')`, [journal,period,id,randomUUID(),row.valued_at,actor.userId]);
  for (const [account,debit,credit] of [[inventory,delta>0n?amount:'0',delta<0n?amount:'0'],[offset,delta<0n?amount:'0',delta>0n?amount:'0']]) {
    await tx.query(`INSERT INTO journal_lines (id,journal_entry_id,account_id,debit_piasters,credit_piasters,description)
      VALUES ($1,$2,$3,$4,$5,'Inventory value adjustment')`, [randomUUID(),journal,account,debit,credit]);
  }
  await tx.query("UPDATE stock_valuation_adjustments SET posting_status='posted',journal_id=$2 WHERE id=$1", [id,journal]);
  return { status:'applied', entityVersion:1, journalId:journal };
}

export async function requestPostStockValuation(tx, actor) {
  const result = await postStockValuation(tx, actor, actor.entityId);
  if (result.status === 'pending_mapping') throw accountMappingRequired(result.mappingKey);
  return result;
}

export async function postOffcutValuation(tx, actor, id, requireMapping = false) {
  if (actor?.role !== 'admin' || actor.requiredPermission !== 'finance.manage' || !actor.userId) throw new DomainError('FORBIDDEN',403,'تسوية التقييم للأدمن فقط.');
  const row=(await tx.query('SELECT * FROM inventory_revaluation_history WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if (!row) throw new DomainError('VALUATION_NOT_FOUND',404,'فرق تقييم الباقي غير موجود.');
  if (row.posting_status==='posted') return {status:'applied',entityVersion:1,duplicate:true};
  const delta=BigInt(row.delta_piasters);
  const asset=await approvedAccount(tx,'inventory_offcuts','asset');
  const offset=await approvedAccount(tx,delta>0n?'inventory_revaluation_gain':'inventory_revaluation_loss',delta>0n?'revenue':'expense');
  if (!asset || !offset) {
    const mappingKey=!asset?'inventory_offcuts':delta>0n?'inventory_revaluation_gain':'inventory_revaluation_loss';
    if (requireMapping) throw accountMappingRequired(mappingKey);
    return {status:'pending_mapping',mappingKey};
  }
  const period=await ensureOpenAccountingPeriod(tx,new Date(row.revalued_at).toISOString().slice(0,10),actor.userId);
  const journal=randomUUID(), amount=(delta<0n?-delta:delta).toString();
  await tx.query(`INSERT INTO journal_entries (id,period_id,source_type,source_id,event_id,status,occurred_at,posted_at,posted_by,description)
    VALUES ($1,$2,'offcut_valuation',$3,$4,'posted',$5,NOW(),$6,'Offcut value adjustment')`,[journal,period,id,randomUUID(),row.revalued_at,actor.userId]);
  for (const [acct,d,c] of [[asset,delta>0n?amount:'0',delta<0n?amount:'0'],[offset,delta<0n?amount:'0',delta>0n?amount:'0']])
    await tx.query(`INSERT INTO journal_lines (id,journal_entry_id,account_id,debit_piasters,credit_piasters,description)
      VALUES ($1,$2,$3,$4,$5,'Offcut value adjustment')`,[randomUUID(),journal,acct,d,c]);
  await tx.query("UPDATE inventory_revaluation_history SET posting_status='posted',journal_id=$2 WHERE id=$1",[id,journal]);
  return {status:'applied',entityVersion:1,journalId:journal};
}

export async function revalueWarehouseStock(tx, actor, { materialId, unit, unitPricePiasters, sourceId, date }) {
  // The caller holds the material advisory lock before writing stock movements.
  const positions = (await tx.query(`SELECT sm.warehouse_id, SUM(sm.quantity_delta)::text AS quantity,
    COALESCE(SUM(CASE WHEN sm.quantity_delta>0 THEN sm.amount_piasters ELSE -sm.amount_piasters END),0)::text AS movement_value,
    COUNT(*) FILTER (WHERE sm.amount_piasters IS NULL)::int AS unknown
    FROM stock_movements sm JOIN warehouses w ON w.id=sm.warehouse_id
    WHERE sm.material_id=$1 AND w.kind <> 'custody' GROUP BY sm.warehouse_id
    HAVING SUM(sm.quantity_delta)>0 ORDER BY sm.warehouse_id`, [materialId])).rows;
  for (const p of positions) {
    if (p.unknown) throw new DomainError('INVENTORY_VALUATION_REQUIRED',409,'راجع الحركات غير المقيمة قبل إعادة التقييم.');
    const prior = (await tx.query(`SELECT id FROM stock_valuation_adjustments WHERE source_id=$1 AND material_id=$2 AND warehouse_id=$3`, [sourceId,materialId,p.warehouse_id])).rows[0];
    if (prior) continue;
    const values = (await tx.query(`SELECT ($1::numeric + COALESCE(SUM(delta_piasters),0))::text AS old,
      round($2::numeric * $3::numeric)::text AS next FROM stock_valuation_adjustments WHERE warehouse_id=$4 AND material_id=$5`,
    [p.movement_value,p.quantity,String(unitPricePiasters),p.warehouse_id,materialId])).rows[0];
    const old = BigInt(values.old), next = BigInt(values.next), delta = next-old;
    if (old < 0n || next < 0n) throw new DomainError('INVENTORY_BALANCE_INVALID',409,'قيمة المخزون محتاجة مراجعة.');
    if (!delta) continue;
    const id = randomUUID();
    await tx.query(`INSERT INTO stock_valuation_adjustments
      (id,material_id,warehouse_id,source_id,operation_id,quantity,unit_price_piasters,previous_piasters,new_piasters,delta_piasters,valued_at,actor_id,posting_status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,($11::date::timestamp + time '12:00') AT TIME ZONE 'Africa/Cairo',$12,'pending_mapping')`,
    [id,materialId,p.warehouse_id,sourceId,actor.operationId,p.quantity,String(unitPricePiasters),old.toString(),next.toString(),delta.toString(),date,actor.userId]);
    await postStockValuation(tx, actor, id);
  }
}
