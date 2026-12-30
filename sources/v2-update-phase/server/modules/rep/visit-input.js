import { HttpError, allowOnlyKeys, requireObject, requireText, positiveId, optionalText } from '../http.js';

export function normalizeRepLocation(value, label = 'location') {
  const point = requireObject(value, label);
  allowOnlyKeys(point, ['latitude', 'longitude', 'accuracy', 'updatedAt', 'speed', 'isMock', 'is_mock', 'mocked', 'mock_flag']);
  const { latitude, longitude, accuracy } = point;
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || !Number.isFinite(longitude) || longitude < -180 || longitude > 180
    || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100000) {
    throw new HttpError(400, `${label} must contain valid latitude, longitude, and accuracy values.`);
  }
  const updatedAt = requireText(point.updatedAt, `${label}.updatedAt`, { maxLength: 64 });
  const captured = new Date(updatedAt);
  if (Number.isNaN(captured.valueOf())) throw new HttpError(400, `${label}.updatedAt must be a valid date and time.`);
  for (const flag of ['isMock', 'is_mock', 'mocked', 'mock_flag']) {
    if (point[flag] !== undefined && typeof point[flag] !== 'boolean') {
      throw new HttpError(400, `${label}.${flag} must be a boolean when provided.`);
    }
  }
  const isMock = point.isMock === true || point.is_mock === true || point.mocked === true || point.mock_flag === true;
  return {
    latitude,
    longitude,
    accuracy,
    ...(point.speed !== undefined && point.speed !== null && typeof point.speed === 'number' && Number.isFinite(point.speed) ? { speed: point.speed } : {}),
    updatedAt: captured.toISOString(),
    ...(isMock ? { isMock: true } : {}),
  };
}

export function normalizeVisitInput(input) {
  const body = requireObject(input, 'visit');
  allowOnlyKeys(body, [
    'visitUuid', 'cardId', 'machineCode', 'regionName', 'machineCondition', 'reasonIds', 'maintenanceLines', 'inspectionItems', 'notes',
    'capturedAt', 'beforeCapturedAt', 'afterCapturedAt', 'location', 'photoPolicyVersion',
  ]);
  const visitUuid = requireText(body.visitUuid, 'visitUuid', { maxLength: 36 });
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(visitUuid)) {
    throw new HttpError(400, 'visitUuid must be a valid UUID.');
  }
  const cardId = positiveId(body.cardId, 'cardId');
  const machineCode = requireText(body.machineCode, 'machineCode', { maxLength: 64 });
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(machineCode)) {
    throw new HttpError(400, 'machineCode contains unsupported characters.');
  }
  const regionName = requireText(body.regionName, 'regionName', { maxLength: 160 });
  const machineCondition = body.machineCondition ?? 'working';
  if (!['working', 'faulty', 'preventive_maintenance'].includes(machineCondition)) {
    throw new HttpError(400, 'machineCondition must be working, faulty, or preventive_maintenance.');
  }
  let explicitReasonIds = [];
  if (body.reasonIds !== undefined && body.reasonIds !== null) {
    if (!Array.isArray(body.reasonIds) || body.reasonIds.length > 50) {
      throw new HttpError(400, 'reasonIds must be an array containing at most 50 reason IDs.');
    }
    explicitReasonIds = body.reasonIds.map((id, index) => positiveId(id, `reasonIds[${index}]`));
  }
  let maintenanceLines = [];
  if (body.maintenanceLines !== undefined) {
    if (!Array.isArray(body.maintenanceLines)) throw new HttpError(400, 'maintenanceLines must be an array.');
    const seenLineReasons = new Set();
    maintenanceLines = body.maintenanceLines.map((rawLine, index) => {
      const line = requireObject(rawLine, `maintenanceLines[${index}]`);
      // Existing Android APKs send unit as catalog/display metadata. The server
      // snapshots the configured reason unit below, so omit this hint from the
      // canonical visit payload/hash while remaining backward compatible.
      allowOnlyKeys(line, ['reasonId', 'quantity', 'unit']);
      const reasonId = positiveId(line.reasonId, `maintenanceLines[${index}].reasonId`);
      if (seenLineReasons.has(reasonId)) throw new HttpError(400, `Duplicate maintenance line for reason ${reasonId}.`);
      seenLineReasons.add(reasonId);
      if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
        throw new HttpError(400, `maintenanceLines[${index}].quantity must be a positive whole number.`);
      }
      return { reasonId, quantity: line.quantity };
    });
    maintenanceLines.sort((left, right) => left.reasonId - right.reasonId);
  }
  let inspectionItems;
  if (body.inspectionItems !== undefined) {
    if (!Array.isArray(body.inspectionItems) || body.inspectionItems.length > 50) {
      throw new HttpError(400, 'inspectionItems must be an array containing at most 50 items.');
    }
    const seenInspectionReasons = new Set();
    inspectionItems = body.inspectionItems.map((rawItem, index) => {
      const item = requireObject(rawItem, `inspectionItems[${index}]`);
      allowOnlyKeys(item, ['reasonId', 'actionTypeId', 'part', 'note']);
      const reasonId = positiveId(item.reasonId, `inspectionItems[${index}].reasonId`);
      if (seenInspectionReasons.has(reasonId)) {
        throw new HttpError(400, `Duplicate inspection item for reason ${reasonId}.`);
      }
      seenInspectionReasons.add(reasonId);
      const actionTypeId = item.actionTypeId === undefined || item.actionTypeId === null || item.actionTypeId === ''
        ? null : positiveId(item.actionTypeId, `inspectionItems[${index}].actionTypeId`);
      const part = item.part === undefined || item.part === null
        ? null : optionalText(item.part, `inspectionItems[${index}].part`, { maxLength: 200 });
      const note = item.note === undefined || item.note === null
        ? null : optionalText(item.note, `inspectionItems[${index}].note`, { maxLength: 3000 });
      return { reasonId, actionTypeId, part, note };
    });
    inspectionItems.sort((left, right) => left.reasonId - right.reasonId);
  }
  const reasonIds = [
    ...new Set([
      ...explicitReasonIds,
      ...maintenanceLines.map((line) => line.reasonId),
      ...(inspectionItems ?? []).map((item) => item.reasonId),
    ]),
  ];
  const notes = optionalText(body.notes, 'notes', { maxLength: 10000 });
  const capturedAt = requireText(body.capturedAt, 'capturedAt', { maxLength: 64 });
  const capturedDate = new Date(capturedAt);
  if (Number.isNaN(capturedDate.valueOf())) throw new HttpError(400, 'capturedAt must be a valid date and time.');

  const location = body.location === undefined || body.location === null
    ? null
    : normalizeRepLocation(body.location);

  return {
    ...(body.photoPolicyVersion === undefined ? {} : { photoPolicyVersion: body.photoPolicyVersion }),
    visitUuid: visitUuid.toLowerCase(),
    cardId,
    machineCode,
    regionName,
    machineCondition,
    reasonIds,
    maintenanceLines,
    ...(inspectionItems === undefined ? {} : { inspectionItems }),
    notes,
    capturedAt: capturedDate.toISOString(),
    beforeCapturedAt: parseCapturedTimestamps(body.beforeCapturedAt, capturedDate, 'beforeCapturedAt'),
    afterCapturedAt: parseCapturedTimestamps(body.afterCapturedAt, capturedDate, 'afterCapturedAt', { optional: true }),
    location,
  };
}

function parseCapturedTimestamps(value, fallback, field, { optional = false } = {}) {
  const values = value === undefined || value === null || value === ''
    ? (optional ? [] : [fallback.toISOString()])
    : Array.isArray(value) ? value : [value];
  if (values.length > 20) throw new HttpError(400, `${field} must contain no more than twenty timestamps.`);
  if (!values.length && !optional) throw new HttpError(400, `${field} must include a timestamp for every photo.`);
  return values.map((item, index) => {
    const text = requireText(item, `${field}[${index}]`, { maxLength: 64 });
    const date = new Date(text);
    if (Number.isNaN(date.valueOf())) throw new HttpError(400, `${field}[${index}] must be a valid date and time.`);
    return date.toISOString();
  });
}


// Legacy queues may carry only a visit-level timestamp. Preserve that value
// as a fallback for each image; policy 2 always requires per-photo timestamps.
export function alignLegacyPhotoTimes(visit,beforeCount,afterCount) {
  if(visit.photoPolicyVersion!==undefined) return visit;
  const before=visit.beforeCapturedAt.length===1 && beforeCount>1
    ? Array(beforeCount).fill(visit.beforeCapturedAt[0]) : visit.beforeCapturedAt;
  const after=visit.afterCapturedAt.length===0 && afterCount>0
    ? Array(afterCount).fill(visit.capturedAt)
    : visit.afterCapturedAt.length===1 && afterCount>1
      ? Array(afterCount).fill(visit.afterCapturedAt[0]) : visit.afterCapturedAt;
  return {...visit,beforeCapturedAt:before,afterCapturedAt:after};
}
