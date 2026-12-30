import { HttpError } from '../http.js';
import { assertOrderAssigned } from './assignment-access.js';
const regionKey = value => String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase('ar');
const hasUniversalAccess = regions => !Array.isArray(regions) || regions.length === 0 ||
  regions.some(region => ['*','all','الكل'].includes(regionKey(region)));

export function findRepVisitCard(rep, visit, database) {
  const card = database.prepare(`
    SELECT card.id AS card_id, card.order_id, card.machine_id, card.before_photos_json,
      card.after_photos_json, card.reason_id, card.reason_ids_json, card.notes AS card_notes,
      card.status AS card_status, order_record.order_code, order_record.area AS order_area,
      order_record.status AS order_status,
      client.code AS client_code, client.deleted_at AS client_deleted_at,
       machine.code AS machine_code, machine.name_ar AS machine_name_ar, machine.area AS machine_area,
       machine.area_name, machine.latitude, machine.longitude, machine.is_location_locked,
       machine.geofence_radius_meters, machine.active AS machine_active,
       machine.deleted_at AS machine_deleted_at,
       EXISTS (SELECT 1 FROM machine_correction_requests correction
         WHERE correction.machine_id = machine.id AND correction.status = 'pending'
           AND correction.request_type = 'machine_identity') AS correction_pending
    FROM maintenance_cards card
    JOIN maintenance_orders order_record ON order_record.id = card.order_id
    JOIN clients client ON client.id = order_record.client_id
    JOIN machines machine ON machine.id = card.machine_id
    WHERE card.id = ? AND card.deleted_at IS NULL AND order_record.deleted_at IS NULL
  `).get(visit.cardId);
  if (!card || card.client_deleted_at || card.machine_deleted_at || !card.machine_active
    || card.card_status === 'excluded' || card.order_status === 'archived' || card.order_status === 'review') {
    throw new HttpError(409, 'This machine visit is no longer available on the active route.');
  }
  if (card.correction_pending) {
    throw new HttpError(409, 'A wrong-machine report is awaiting administrator review. Visits stay paused until it is resolved.');
  }
  assertOrderAssigned(database, card.order_id, rep.id);
  if (!hasUniversalAccess(rep.assignedRegions)) {
    const assigned = new Set(rep.assignedRegions.map(regionKey));
    if (!assigned.has(regionKey(card.machine_area))) {
      throw new HttpError(403, 'This machine is outside your assigned regions.');
    }
  }
  const orderAreas = String(card.order_area ?? '').split(/[،,]/).map(regionKey).filter(Boolean);
  if (orderAreas.length && !orderAreas.includes(regionKey(card.machine_area))) {
    throw new HttpError(403, 'This machine is outside the work order regions.');
  }
  const submittedRegion = regionKey(visit.regionName);
  // Older Android clients saved the route's display area in their offline queue.
  const matchesRegion = submittedRegion === regionKey(card.machine_area)
    || (Boolean(card.area_name) && submittedRegion === regionKey(card.area_name));
  if (!matchesRegion
    || visit.machineCode.normalize('NFKC').toLocaleLowerCase('en-US')
    !== card.machine_code.normalize('NFKC').toLocaleLowerCase('en-US')) {
    throw new HttpError(409, 'The selected machine changed since this route was downloaded. Refresh the route and try again.');
  }
  if (visit.reasonIds.length) {
    const placeholders = visit.reasonIds.map(() => '?').join(',');
    const rows = database.prepare(`SELECT id, active FROM maintenance_reasons WHERE id IN (${placeholders})`)
      .all(...visit.reasonIds);
    const activeIds = new Set(rows.filter((row) => row.active).map((row) => Number(row.id)));
    if (visit.reasonIds.some((id) => !activeIds.has(id))) {
      throw new HttpError(409, 'One or more selected maintenance reasons are no longer active. Refresh the reasons and try again.');
    }
  }
  const actionIds = [...new Set((visit.inspectionItems ?? [])
    .map((item) => item.actionTypeId)
    .filter((id) => id !== null))];
  if (actionIds.length) {
    const placeholders = actionIds.map(() => '?').join(',');
    const activeActions = new Set(
      database.prepare(`SELECT id FROM maintenance_action_types WHERE active = 1 AND id IN (${placeholders})`)
        .all(...actionIds)
        .map((row) => Number(row.id)),
    );
    if (actionIds.some((id) => !activeActions.has(id))) {
      throw new HttpError(409, 'One or more selected maintenance actions are no longer active. Refresh and try again.');
    }
  }
  const configuredReasons = visit.reasonIds.length
    ? database.prepare(`SELECT id, name, category, action_meaning, is_countable, unit
      FROM maintenance_reasons WHERE id IN (${visit.reasonIds.map(() => '?').join(',')})`).all(...visit.reasonIds)
    : [];
  const countableIds = new Set(configuredReasons.filter((reason) => reason.is_countable).map((reason) => Number(reason.id)));
  const submittedIds = new Set(visit.maintenanceLines.map((line) => line.reasonId));
  for (const line of visit.maintenanceLines) {
    if (!countableIds.has(line.reasonId)) throw new HttpError(400, `Reason ${line.reasonId} is not a selected countable maintenance item.`);
  }
  for (const reasonId of countableIds) {
    if (!submittedIds.has(reasonId)) {
      throw new HttpError(visit.maintenanceLines.length ? 400 : 426,
        `This maintenance reason requires an explicitly entered quantity. Update the application and provide a quantity for reason ${reasonId}.`,
        { apiCode: visit.maintenanceLines.length ? 'MAINTENANCE_QUANTITY_REQUIRED' : 'MAINTENANCE_STRUCTURED_LINES_REQUIRED' });
    }
  }
  if (Number(card.is_location_locked) !== 1
    || !Number.isFinite(card.latitude) || !Number.isFinite(card.longitude)) {
    const pendingConfirmation = database.prepare(`
      SELECT 1 FROM machine_correction_requests
      WHERE machine_id = ? AND request_type = 'location_confirmation' AND status = 'pending'
      LIMIT 1
    `).get(card.machine_id);
    if (!pendingConfirmation) {
      throw new HttpError(409, 'يلزم تثبيت موقع الماكينة قبل رفع صور الزيارة.');
    }
  }
  return card;
}

