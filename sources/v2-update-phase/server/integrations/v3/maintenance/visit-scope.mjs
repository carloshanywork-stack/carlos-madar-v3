import { HttpError } from '../../../modules/http.js';
import { cycleEligibleMachines } from '../../../modules/maintenance/maintenance-cycles.js';
import { assertMemoryDatabase } from './memory-database.mjs';

const conflict=()=>{throw new HttpError(409,'Maintenance cycle scope requires review.');};

// V2's mobile payload identifies a card, not a client/branch. Resolve the
// additional cycle scope from server-owned records. Legacy orders retain the
// existing V2 card checks and are never assigned an inferred branch.
export function resolveMemoryVisitScope(db,cardId,expected=null) {
  assertMemoryDatabase(db);
  const card=db.prepare(`SELECT c.id,c.order_id,c.machine_id,o.client_id,o.status,o.deleted_at,o.area
    FROM maintenance_cards c JOIN maintenance_orders o ON o.id=c.order_id
    WHERE c.id=? AND c.deleted_at IS NULL`).get(cardId);
  if (!card || card.deleted_at || card.status!=='in_progress') return conflict();
  if (expected && (expected.cardId!==card.id || expected.orderId!==card.order_id || expected.machineId!==card.machine_id))
    return conflict();
  const p=db.prepare(`SELECT p.*,c.client_id,c.month,c.status AS cycle_status,a.client_id AS area_client,a.legacy_area,
      s.service_month
    FROM maintenance_cycle_publications p
    LEFT JOIN maintenance_cycles c ON c.id=p.cycle_id
    LEFT JOIN maintenance_directory_areas a ON a.id=p.area_id
    LEFT JOIN maintenance_order_scopes s ON s.order_id=p.order_id WHERE p.order_id=?`).get(card.order_id);
  if (!p) {
    const audit=db.prepare("SELECT new_values_json FROM audit_log WHERE entity_type='maintenance_order' AND entity_id=? AND action='create'").all(card.order_id);
    let cycleAudit=false;
    try {cycleAudit=audit.some(r=>Boolean(JSON.parse(r.new_values_json)?.cycleId));} catch {return conflict();}
    if (expected?.cycleId || cycleAudit) return conflict();
    return null;
  }
  const norm=v=>String(v??'').normalize('NFKC').trim().toLocaleLowerCase('ar');
  if (!p.client_id || p.client_id!==card.client_id || p.area_client!==card.client_id
      || !norm(card.area) || norm(card.area)!==norm(p.legacy_area) || p.service_month!==p.month || !['open','in_progress'].includes(p.cycle_status)) return conflict();
  // The original S04 creation audit identifies the explicitly selected
  // machines. A later change to a card must not expand that selection.
  const entries=db.prepare("SELECT new_values_json FROM audit_log WHERE entity_type='maintenance_order' AND entity_id=? AND action='create'").all(card.order_id);
  let originals;
  try { originals=entries.map(e=>JSON.parse(e.new_values_json)).filter(v=>v?.cycleId===p.cycle_id); }
  catch { return conflict(); }
  if (originals.length!==1 || originals[0].areaId!==p.area_id || originals[0].clientId!==p.client_id
      || originals[0].branchId!==p.branch_id || originals[0].siteId!==p.site_id
      || originals[0].serviceMonth!==p.month || !Array.isArray(originals[0].machineIds)
      || !originals[0].machineIds.includes(card.machine_id)) return conflict();
  const eligible=cycleEligibleMachines(db,p.client_id,p.month,p.area_id,p.branch_id,p.site_id)
    .find(m=>m.id===card.machine_id);
  if (!eligible) return conflict();
  const other=db.prepare(`SELECT 1 FROM maintenance_machine_eligibility_reviews r
    WHERE r.machine_id=? AND r.client_id<>? AND r.kind<>'unknown' AND NOT EXISTS
      (SELECT 1 FROM maintenance_machine_eligibility_reviews n WHERE n.client_id=r.client_id
       AND n.machine_id=r.machine_id AND n.sequence>r.sequence)`).get(card.machine_id,p.client_id);
  if (other) return conflict();
  const review=db.prepare(`SELECT review_id FROM maintenance_machine_eligibility_reviews
    WHERE client_id=? AND machine_id=? ORDER BY sequence DESC LIMIT 1`).get(p.client_id,card.machine_id);
  if (!review) return conflict();
  return {cycleId:p.cycle_id,clientId:p.client_id,areaId:p.area_id,branchId:p.branch_id,siteId:p.site_id,
    serviceMonth:p.month,machineId:card.machine_id,orderId:card.order_id,cardId:card.id,
    machineSiteId:eligible.site_id,machineBranchId:eligible.branch_id,eligibilityReviewId:review.review_id};
}
