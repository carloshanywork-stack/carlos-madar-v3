import { randomUUID } from 'node:crypto';
import { calculateUnifiedQuote } from './unified-pricing-engine.mjs';
import { calculateSheetQuote } from './sheet-quote-pricing.mjs';
import { getPricingPolicy, applyPricingPolicy } from './pricing-policy-service.mjs';
import { resolveWorkshopOverheadBasis } from './overhead-basis-service.mjs';
import { DomainError } from '../core/api-errors.mjs';

// Called inside the reference-price transaction. Sent versions retain their
// snapshots; only drafts receive a new immutable cost snapshot.
export async function repriceQuotationsForMaterial(tx, actor, materialId, pricePiasters) {
  await tx.query("SELECT pg_advisory_xact_lock_shared(hashtext('madar-pricing-policy'))");
  const unified=JSON.stringify({unifiedPricing:{products:[{materials:[{materialId}]}]}});
  const sheet=JSON.stringify({sheetPricing:{materials:[{materialId}]}});
  const quotes=(await tx.query(`SELECT q.id,q.display_number,q.status,q.created_by,qv.id AS version_id,
      s.input_snapshot,s.total_cost_piasters::text AS old_cost
    FROM quotations q JOIN quote_versions qv ON qv.quotation_id=q.id
    JOIN cost_snapshots s ON s.id=qv.selected_cost_snapshot_id
    WHERE q.status IN ('draft','presented') AND qv.status=q.status
      AND qv.version=(SELECT MAX(v.version) FROM quote_versions v WHERE v.quotation_id=q.id)
      AND (s.input_snapshot @> $1::jsonb OR s.input_snapshot @> $2::jsonb)
    ORDER BY q.id FOR UPDATE OF q,qv`,[unified,sheet])).rows;
  let updated=0, notified=0;
  for (const quote of quotes) {
    const snapshot=quote.input_snapshot;
    const pricing=structuredClone(snapshot.unifiedPricing ?? snapshot.sheetPricing);
    const materials=pricing.products ? pricing.products.flatMap(p=>p.materials ?? []) : pricing.materials;
    const affected=materials.filter(m=>m.materialId===materialId && !m.customerOwned
      && String(m.referenceUnitPricePiasters)!==String(pricePiasters));
    if (!affected.length) continue;
    for (const material of affected) {
      material.referenceUnitPricePiasters=String(pricePiasters);
    }
    if (quote.status==='presented') {
      await tx.query(`INSERT INTO notifications (id,recipient_user_id,app_code,event_type,payload,created_at,operation_id)
        VALUES ($1,$2,'web','quotation.material_price_changed',$3::jsonb,NOW(),$4)`,
      [randomUUID(),quote.created_by ?? actor.userId,JSON.stringify({quotationId:quote.id,displayNumber:quote.display_number,
        materialId,referencePricePiasters:String(pricePiasters),pricePreserved:true}),randomUUID()]);
      notified++;
      continue;
    }
    const isUnified=Boolean(snapshot.unifiedPricing);
    const input=isUnified ? await resolveWorkshopOverheadBasis(tx,applyPricingPolicy(pricing,await getPricingPolicy(tx))) : pricing;
    let calculation;
    try { calculation=isUnified ? calculateUnifiedQuote(input) : calculateSheetQuote(input); }
    catch (error) {
      if (!(error instanceof DomainError)) throw error;
      await tx.query(`INSERT INTO notifications (id,recipient_user_id,app_code,event_type,payload,created_at,operation_id)
        VALUES ($1,$2,'web','quotation.repricing_requires_review',$3::jsonb,NOW(),$4)`,
      [randomUUID(),quote.created_by ?? actor.userId,JSON.stringify({quotationId:quote.id,displayNumber:quote.display_number,
        materialId,referencePricePiasters:String(pricePiasters),reason:error.code}),randomUUID()]);
      notified++;
      continue;
    }
    const cost=isUnified ? calculation.estimatedCostPiasters : calculation.price.estimatedCostPiasters;
    const totals=isUnified ? calculation.products.map(p=>p.finalNetSalePiasters) : [calculation.netPiasters];
    const change={materialId,referencePricePiasters:String(pricePiasters),previousCostPiasters:quote.old_cost,newCostPiasters:cost,
      oldTotalPiasters:snapshot.calculation?.netSaleBeforeTaxPiasters ?? snapshot.calculation?.netPiasters ?? null,
      newTotalPiasters:isUnified ? calculation.netSaleBeforeTaxPiasters : calculation.netPiasters};
    const snapshotId=randomUUID();
    await tx.query(`INSERT INTO cost_snapshots (id,quote_version_id,formula_version,input_snapshot,total_cost_piasters,calculated_at,calculated_by)
      VALUES ($1,$2,$3,$4::jsonb,$5,NOW(),$6)`,[snapshotId,quote.version_id,
      isUnified ? calculation.policyVersion : calculation.price.formulaVersion,
      JSON.stringify({[isUnified?'unifiedPricing':'sheetPricing']:input,calculation,lowMarginApproval:null,materialPriceChange:change}),cost,actor.userId]);
    for (let i=0;i<totals.length;i++) await tx.query(`UPDATE quote_items SET selling_price_piasters=$3
      WHERE quote_version_id=$1 AND display_position=$2`,[quote.version_id,i+1,totals[i]]);
    await tx.query('UPDATE quote_versions SET selected_cost_snapshot_id=$2 WHERE id=$1',[quote.version_id,snapshotId]);
    await tx.query('UPDATE quotations SET version=version+1 WHERE id=$1',[quote.id]);
    await tx.query(`INSERT INTO audit_log (id,actor_id,device_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
      VALUES ($1,$2,$3,$4,'quotation.material_price_recalculated','quotation',$5,NOW(),$6::jsonb)`,
    [randomUUID(),actor.userId,actor.deviceId,actor.operationId,quote.id,JSON.stringify(change)]);
    updated++;
  }
  return {updated,notified};
}
