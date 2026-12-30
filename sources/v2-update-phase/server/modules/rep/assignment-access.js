import { HttpError } from '../http.js';

export function assertOrderAssigned(database, orderId, repId) {
  if (!database.prepare('SELECT 1 FROM maintenance_order_reps WHERE order_id = ? AND user_id = ?').get(orderId, repId)) {
    throw new HttpError(403, 'This work order is not assigned to your account.');
  }
}

export function listAssignedRouteCards(database, repId) {
  return database.prepare(`
    SELECT order_record.id AS order_id, order_record.order_code, order_record.status AS order_status,
      order_record.archived_at,
      card.id AS card_id, card.status AS card_status, card.before_photos_json, card.after_photos_json,
      card.reason_id, card.reason_ids_json,
      machine.id AS machine_id, machine.code AS machine_code,
      machine.name_ar AS machine_name_ar, machine.area AS region_name,
      machine.area_name, machine.latitude, machine.longitude, machine.is_location_locked,
      machine.geofence_radius_meters,
      client.name AS client_name, client.address AS client_address
    FROM maintenance_orders order_record
    JOIN maintenance_order_reps assignment
      ON assignment.order_id = order_record.id AND assignment.user_id = ?
    JOIN clients client ON client.id = order_record.client_id
    JOIN maintenance_cards card ON card.order_id = order_record.id
    JOIN machines machine ON machine.id = card.machine_id
    WHERE order_record.deleted_at IS NULL
      AND client.deleted_at IS NULL
      AND card.deleted_at IS NULL
      AND card.status != 'excluded'
      AND machine.active = 1 AND machine.deleted_at IS NULL
      AND order_record.status = 'in_progress'
    ORDER BY machine.area COLLATE NOCASE, machine.code COLLATE NOCASE,
      order_record.created_at DESC, order_record.id DESC, card.id DESC
  `).all(repId);
}

export function requireVisitOwner(existing, repId, payloadHash) {
  if (Number(existing.rep_user_id) !== Number(repId) || existing.payload_sha256 !== payloadHash) {
    throw new HttpError(409, 'This visit UUID was already used with different content.');
  }
}

