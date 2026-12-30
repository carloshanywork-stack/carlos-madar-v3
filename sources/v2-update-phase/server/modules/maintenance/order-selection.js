import { createHash } from 'node:crypto';
import { HttpError } from '../http.js';

export function validateCreationMetadata(requestId, month) {
  if (requestId !== undefined && (typeof requestId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId))) {
    throw new HttpError(400, 'requestId must be a UUID v4.');
  }
  if (month !== undefined && (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))) {
    throw new HttpError(400, 'serviceMonth must use YYYY-MM.');
  }
}

export function creationFingerprint(payload) {
  const sorted = (values) => [...values].sort((a, b) => String(a).localeCompare(String(b)));
  const normalized = { ...payload, areas: sorted(payload.areas), employeeIds: sorted(payload.employeeIds),
    repUserIds: sorted(payload.repUserIds), machineIds: payload.machineIds === null ? null : sorted(payload.machineIds) };
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

// A machine is eligible only when it is already actively linked to this client.
// Creating a work order must never create or reactivate client-machine ownership.
export function selectOrderMachines(database, { clientId, areas, machineIds, autoPopulate, allowEmpty = false }) {
  if (machineIds !== null && (!Array.isArray(machineIds) || machineIds.some((id) => !Number.isSafeInteger(id) || id < 1)
    || new Set(machineIds).size !== machineIds.length)) {
    throw new HttpError(400, 'machineIds must contain distinct positive integers.');
  }
  if (Array.isArray(machineIds) && !machineIds.length) throw new HttpError(400, 'Select at least one machine.');
  if (machineIds === null && !autoPopulate) return [];
  if (!areas.length) throw new HttpError(400, 'Select at least one area.');
  const rows = database.prepare(`
    SELECT m.id, m.code, m.name_ar, m.area FROM machines m
    JOIN client_machines cm ON cm.machine_id = m.id AND cm.client_id = ? AND cm.active = 1
    WHERE m.active = 1 AND m.deleted_at IS NULL
      AND m.area COLLATE NOCASE IN (${areas.map(() => '?').join(',')})
    ORDER BY m.area COLLATE NOCASE, m.code COLLATE NOCASE, m.id
  `).all(clientId, ...areas);
  if (machineIds !== null) {
    const selected = new Set(machineIds);
    const result = rows.filter((row) => selected.has(Number(row.id)));
    if (result.length !== selected.size) throw new HttpError(400, 'Selected machines do not belong to the active client and areas.');
    return result;
  }
  if (!rows.length && !allowEmpty) throw new HttpError(400, 'No active client machines were found in the selected areas.');
  return rows;
}

export function findCreationReplay(database, requestId, fingerprint, actorId) {
  if (!requestId) return null;
  const row = database.prepare('SELECT order_id, fingerprint, actor_id FROM maintenance_creation_requests WHERE request_id = ?').get(requestId);
  if (!row) return null;
  if (row.fingerprint !== fingerprint || (row.actor_id ?? null) !== (actorId ?? null)) {
    throw new HttpError(409, 'This requestId was already used for a different order.');
  }
  return Number(row.order_id);
}

export function recordCreation(database, { requestId, fingerprint, actorId, orderId, serviceMonth }) {
  if (serviceMonth) database.prepare('INSERT INTO maintenance_order_scopes (order_id, service_month) VALUES (?, ?)').run(orderId, serviceMonth);
  if (requestId) database.prepare('INSERT INTO maintenance_creation_requests (request_id, order_id, fingerprint, actor_id) VALUES (?, ?, ?, ?)').run(requestId, orderId, fingerprint, actorId ?? null);
}
