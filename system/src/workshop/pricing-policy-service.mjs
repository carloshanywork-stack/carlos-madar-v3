import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { calculateUnifiedQuote, DEFAULT_ROUNDING_TIERS } from './unified-pricing-engine.mjs';

const defaults = () => ({ defaultMultiplier:'3', roundingTiers:DEFAULT_ROUNDING_TIERS.map(t => ({
  minPiasters:String(t.minPiasters),maxExclusivePiasters:t.maxExclusivePiasters === null ? null : String(t.maxExclusivePiasters),
  stepPiasters:String(t.stepPiasters)
})) });
const invalid = () => { throw new DomainError('PRICING_POLICY_INVALID',400,'راجع معامل التسعير وحدود التقريب وسبب التعديل.'); };
function validate(input) {
  const multiplier=String(input?.defaultMultiplier ?? '');
  if (!/^(?:0|[1-9]\d{0,5})(?:\.\d{1,6})?$/.test(multiplier) || Number(multiplier)<=0) invalid();
  const tiers=input?.roundingTiers;
  if (!Array.isArray(tiers) || !tiers.length || tiers.length>20) invalid();
  const amount=v=>typeof v==='string' && /^(0|[1-9]\d{0,14})$/.test(v);
  let next='0';
  const normalized=tiers.map((t,i)=>{
    if (!t || !amount(t.minPiasters) || t.minPiasters!==next || !amount(t.stepPiasters) || BigInt(t.stepPiasters)<=0n
      || (i===tiers.length-1 ? t.maxExclusivePiasters!==null : !amount(t.maxExclusivePiasters) || BigInt(t.maxExclusivePiasters)<=BigInt(next))) invalid();
    next=t.maxExclusivePiasters;
    return {minPiasters:t.minPiasters,maxExclusivePiasters:next,stepPiasters:t.stepPiasters};
  });
  return {defaultMultiplier:multiplier,roundingTiers:normalized};
}
export async function getPricingPolicy(db) {
  const row=(await db.query('SELECT version,config,created_at,reason FROM pricing_policy_versions ORDER BY version DESC LIMIT 1')).rows[0];
  return row ? {version:Number(row.version),...row.config,createdAt:row.created_at,reason:row.reason}
    : {version:0,...defaults(),createdAt:null,reason:null};
}
export function applyPricingPolicy(input, policy) {
  // Preserve historical behavior until an administrator explicitly activates a policy.
  if (!policy.version) return input;
  return {...input,defaultMultiplier:policy.defaultMultiplier,roundingTiers:policy.roundingTiers,
    disableRounding:false,policyVersion:`madar-pricing-${policy.version}`};
}
export async function savePricingPolicy(tx, actor, input) {
  if (actor?.role!=='admin' || actor.requiredPermission!=='finance.manage') throw new DomainError('FORBIDDEN',403,'تعديل سياسة التسعير للأدمن فقط.');
  const config=validate(input), reason=String(input?.reason ?? '').trim();
  if (reason.length<3 || reason.length>500) invalid();
  await tx.query("SELECT pg_advisory_xact_lock(hashtext('madar-pricing-policy'))");
  const previous=await getPricingPolicy(tx), version=previous.version+1;
  await tx.query('INSERT INTO pricing_policy_versions (version,config,created_by,reason) VALUES ($1,$2::jsonb,$3,$4)',
    [version,JSON.stringify(config),actor.userId,reason]);
  const policy={version,...config};
  const drafts=(await tx.query(`SELECT q.id AS quotation_id,qv.id AS version_id,s.input_snapshot,s.total_cost_piasters::text AS old_cost
    FROM quotations q JOIN quote_versions qv ON qv.quotation_id=q.id
    JOIN cost_snapshots s ON s.id=qv.selected_cost_snapshot_id
    WHERE q.status='draft' AND qv.status='draft' AND s.input_snapshot ? 'unifiedPricing' FOR UPDATE OF q,qv`)).rows;
  let updated=0;
  for (const draft of drafts) {
    const old=draft.input_snapshot, pricing=applyPricingPolicy(old.unifiedPricing,policy);
    const calc=calculateUnifiedQuote(pricing);
    const oldTotal=old.calculation?.netSaleBeforeTaxPiasters ?? null;
    const change={previousPolicyVersion:old.calculation?.policyVersion ?? null,oldTotalPiasters:oldTotal,
      newTotalPiasters:calc.netSaleBeforeTaxPiasters,previousCostPiasters:draft.old_cost};
    const snapshotId=randomUUID();
    await tx.query(`INSERT INTO cost_snapshots (id,quote_version_id,formula_version,input_snapshot,total_cost_piasters,calculated_at,calculated_by)
      VALUES ($1,$2,$3,$4::jsonb,$5,NOW(),$6)`,[snapshotId,draft.version_id,calc.policyVersion,
      JSON.stringify({unifiedPricing:pricing,calculation:calc,policyChange:change,lowMarginApproval:null}),calc.estimatedCostPiasters,actor.userId]);
    for (let i=0;i<calc.products.length;i++) await tx.query(`UPDATE quote_items SET selling_price_piasters=$3
      WHERE quote_version_id=$1 AND display_position=$2`,[draft.version_id,i+1,calc.products[i].finalNetSalePiasters]);
    await tx.query('UPDATE quote_versions SET selected_cost_snapshot_id=$2 WHERE id=$1',[draft.version_id,snapshotId]);
    await tx.query('UPDATE quotations SET version=version+1 WHERE id=$1',[draft.quotation_id]);
    await tx.query(`INSERT INTO audit_log (id,actor_id,device_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
      VALUES ($1,$2,$3,$4,'quotation.policy_repriced','quotation',$5,NOW(),$6::jsonb)`,
    [randomUUID(),actor.userId,actor.deviceId,actor.operationId,draft.quotation_id,JSON.stringify(change)]);
    updated++;
  }
  const sent=(await tx.query(`SELECT q.id,q.display_number,q.created_by FROM quotations q
    JOIN quote_versions v ON v.quotation_id=q.id JOIN cost_snapshots s ON s.id=v.selected_cost_snapshot_id
    WHERE q.status='presented' AND v.status='presented' AND s.input_snapshot ? 'unifiedPricing'
      AND v.version=(SELECT MAX(x.version) FROM quote_versions x WHERE x.quotation_id=q.id)`)).rows;
  for (const quote of sent) {
    await tx.query(`INSERT INTO notifications (id,recipient_user_id,app_code,event_type,payload,created_at,operation_id)
      VALUES ($1,$2,'web','quotation.pricing_policy_changed',$3::jsonb,NOW(),$4)`,
    [randomUUID(),quote.created_by ?? actor.userId,JSON.stringify({quotationId:quote.id,
      displayNumber:quote.display_number,policyVersion:version,pricePreserved:true}),randomUUID()]);
  }
  // Autosaves may be incomplete. Keep their inputs and mark them for recalculation on restore.
  const autosaves=(await tx.query('SELECT user_id,draft_key,payload_json FROM quotation_draft_autosaves FOR UPDATE')).rows;
  for (const draft of autosaves) {
    const payload=draft.payload_json;
    if (!payload || !Array.isArray(payload.products) || !payload.products.length) continue;
    let before=null, after=null;
    try { before=calculateUnifiedQuote(applyPricingPolicy(payload,previous)).netSaleBeforeTaxPiasters; }
    catch (error) { if (!(error instanceof DomainError)) throw error; }
    try { after=calculateUnifiedQuote(applyPricingPolicy(payload,policy)).netSaleBeforeTaxPiasters; }
    catch (error) { if (!(error instanceof DomainError)) throw error; }
    const changed={...payload,policyChange:{previousPolicyVersion:previous.version,policyVersion:version,
      oldTotalPiasters:before,newTotalPiasters:after}};
    await tx.query(`UPDATE quotation_draft_autosaves SET payload_json=$3::jsonb,version=version+1,updated_at=NOW()
      WHERE user_id=$1 AND draft_key=$2`,[draft.user_id,draft.draft_key,JSON.stringify(changed)]);
  }
  await tx.query(`INSERT INTO audit_log (id,actor_id,device_id,operation_id,action,entity_type,entity_id,occurred_at,before_data,after_data)
    VALUES ($1,$2,$3,$4,'pricing.policy_activated','pricing_policy',$5,NOW(),$6::jsonb,$7::jsonb)`,
  [randomUUID(),actor.userId,actor.deviceId,actor.operationId,actor.entityId,JSON.stringify(previous),JSON.stringify({version,config,reason,updated,notified:sent.length})]);
  return {status:'applied',entityVersion:version,details:{version,updated,notified:sent.length}};
}
