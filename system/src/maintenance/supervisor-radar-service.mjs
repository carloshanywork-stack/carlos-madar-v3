import { randomUUID } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { DomainError } from '../core/api-errors.mjs';
import { buildXlsxWorkbook } from '../core/excel-export-service.mjs';
import {
  collapseStationaryGpsJitter,
  distanceMetersBetweenPoints,
  splitGpsTrackSegments
} from '../../apps/web/assets/gps-track-presentation.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function requireAdmin(principal) {
  if (!principal || principal.role !== 'admin' || !UUID_RE.test(principal.userId ?? '')
      || !Array.isArray(principal.permissionCodes) || !principal.permissionCodes.includes('maintenance.manage')) {
    throw new DomainError('SUPERVISOR_FORBIDDEN', 403, 'رادار المشرف متاح لأدمن الصيانة فقط.');
  }
}

function cairoToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}

function cairoDateOf(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(d);
}

function classifySignal(lastAtIso) {
  if (!lastAtIso) return 'none';
  const ageSec = (Date.now() - Date.parse(lastAtIso)) / 1000;
  if (!Number.isFinite(ageSec)) return 'none';
  if (ageSec <= 120) return 'fresh';
  if (ageSec <= 600) return 'delayed';
  return 'stale';
}

export async function getSupervisorRadarOverview(db, principal) {
  requireAdmin(principal);
  const businessDate = cairoToday();

  const [repsRes, overdueRes, locationsRes] = await Promise.all([
    db.query(`
      SELECT e.id AS rep_id, e.employee_code, e.full_name AS rep_name,
             ds.id AS duty_session_id, ds.status AS duty_status, ds.started_at, ds.ended_at,
             lp.latitude, lp.longitude, lp.accuracy_meters, lp.observed_at AS last_signal,
             pp.latitude AS prev_lat, pp.longitude AS prev_lng, pp.observed_at AS prev_signal,
             pp.accuracy_meters AS prev_accuracy
      FROM employees e
      LEFT JOIN LATERAL (
        SELECT id, status, started_at, ended_at
        FROM duty_sessions
        WHERE employee_id = e.id
          AND (status = 'open' OR started_at >= ($1::date::timestamp AT TIME ZONE 'Africa/Cairo'))
        ORDER BY started_at DESC
        LIMIT 1
      ) ds ON TRUE
      LEFT JOIN LATERAL (
        SELECT latitude, longitude, accuracy_meters, observed_at
        FROM gps_points
        WHERE duty_session_id = ds.id
        ORDER BY observed_at DESC, id DESC
        LIMIT 1
      ) lp ON ds.id IS NOT NULL
      LEFT JOIN LATERAL (
        SELECT latitude, longitude, observed_at, accuracy_meters
        FROM gps_points
        WHERE duty_session_id = ds.id AND observed_at < lp.observed_at
        ORDER BY observed_at DESC, id DESC
        LIMIT 1
      ) pp ON lp.observed_at IS NOT NULL
      WHERE e.deleted_at IS NULL AND e.status = 'active'
        AND EXISTS (SELECT 1 FROM users u WHERE u.employee_id = e.id AND u.status = 'active')
      ORDER BY (ds.status = 'open') DESC NULLS LAST, e.full_name ASC
      LIMIT 100
    `, [businessDate]),
    db.query(`
      SELECT ds.id AS duty_session_id, e.id AS rep_id, e.full_name AS rep_name, ds.started_at,
             ROUND(EXTRACT(EPOCH FROM (NOW() - ds.started_at)) / 3600.0, 1)::float AS overdue_hours
      FROM duty_sessions ds
      JOIN employees e ON e.id = ds.employee_id
      WHERE ds.status = 'open' AND ds.started_at < NOW() - INTERVAL '10 hours'
      ORDER BY ds.started_at ASC
    `),
    db.query(`
      SELECT m.id AS machine_id, m.code AS machine_code, m.name_ar AS machine_name,
             s.latitude, s.longitude, a.name AS area_name, c.client_code,
             COALESCE(mcr.status, 'approved') AS review_status
      FROM machines m
      JOIN clients c ON c.id = m.client_id
      JOIN sites s ON s.id = m.site_id
      JOIN areas a ON a.id = s.area_id AND a.client_id = m.client_id
      LEFT JOIN LATERAL (
        SELECT status FROM machine_change_requests
        WHERE machine_id = m.id
        ORDER BY created_at DESC LIMIT 1
      ) mcr ON TRUE
      WHERE m.status = 'active' AND s.latitude IS NOT NULL AND s.longitude IS NOT NULL
      ORDER BY m.code ASC
      LIMIT 250
    `)
  ]);

  const reps = repsRes.rows.map((r) => {
    const onDuty = r.duty_status === 'open';
    const lastSignal = r.last_signal ? new Date(r.last_signal).toISOString() : null;
    const ageStatus = onDuty ? classifySignal(lastSignal) : (lastSignal ? 'stale' : 'none');
    const signalStatus = ageStatus === 'fresh' && (r.accuracy_meters == null || Number(r.accuracy_meters) > 100)
      ? 'low_accuracy' : ageStatus;
    let speedKmh = 0;
    let motionStatus = 'unknown';
    if (r.latitude !== null && r.longitude !== null && r.prev_lat !== null && r.prev_lng !== null && r.last_signal && r.prev_signal
        && r.accuracy_meters != null && Number(r.accuracy_meters) <= 100
        && r.prev_accuracy != null && Number(r.prev_accuracy) <= 100) {
      const distM = distanceMetersBetweenPoints(
        { latitude: Number(r.prev_lat), longitude: Number(r.prev_lng) },
        { latitude: Number(r.latitude), longitude: Number(r.longitude) }
      );
      const dtHours = (Date.parse(r.last_signal) - Date.parse(r.prev_signal)) / 3_600_000;
      if (dtHours > 0 && dtHours <= 300 / 3600 && Number.isFinite(distM)) {
        const rawSpeed = (distM / 1000) / dtHours;
        if (rawSpeed <= 180) {
          speedKmh = Number(rawSpeed.toFixed(1));
          motionStatus = speedKmh >= 3 ? 'moving' : 'stationary';
        }
      }
    }
    return {
      repId: r.rep_id,
      employeeCode: r.employee_code,
      repName: r.rep_name,
      dutySessionId: r.duty_session_id,
      onDuty,
      signalStatus,
      motionStatus,
      lastSignal,
      speedKmh,
      lastLocation: r.latitude !== null && r.longitude !== null
        ? {
            lat: Number(r.latitude),
            lng: Number(r.longitude),
            accuracy: r.accuracy_meters !== null ? Number(r.accuracy_meters) : null
          }
        : null
    };
  });

  return Object.freeze({
    businessDate,
    reps,
    overdueAttendance: overdueRes.rows.map((r) => ({
      dutySessionId: r.duty_session_id,
      repId: r.rep_id,
      repName: r.rep_name,
      startedAt: new Date(r.started_at).toISOString(),
      overdueHours: Number(r.overdue_hours)
    })),
    maintenanceLocations: locationsRes.rows.map((r) => ({
      machineId: r.machine_id,
      machineCode: r.machine_code,
      machineName: r.machine_name,
      areaName: r.area_name,
      clientCode: r.client_code,
      reviewStatus: r.review_status,
      lat: Number(r.latitude),
      lng: Number(r.longitude)
    }))
  });
}

export async function getSupervisorRepRoute(db, principal, repId, { date, from, to } = {}) {
  requireAdmin(principal);
  if (!UUID_RE.test(repId ?? '')) {
    throw new DomainError('INVALID_REP_ID', 400, 'معرّف المندوب غير صالح.');
  }
  const startDate = DATE_RE.test(from ?? '') ? from : (DATE_RE.test(date ?? '') ? date : cairoToday());
  const endDate = DATE_RE.test(to ?? '') ? to : startDate;
  const spanDays = Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000) + 1;
  if (!Number.isFinite(spanDays) || spanDays < 1 || spanDays > 31) {
    throw new DomainError('INVALID_DATE_RANGE', 400, 'نطاق التاريخ يجب أن يكون بين يوم واحد و31 يوماً.');
  }

  const pointsRes = await db.query(`
    SELECT gp.id, gp.duty_session_id, gp.observed_at, gp.latitude, gp.longitude, gp.accuracy_meters, gp.source
    FROM gps_points gp
    JOIN duty_sessions ds ON ds.id = gp.duty_session_id
    WHERE ds.employee_id = $1
      AND gp.observed_at >= ($2::date::timestamp AT TIME ZONE 'Africa/Cairo')
      AND gp.observed_at < (($3::date + INTERVAL '1 day')::timestamp AT TIME ZONE 'Africa/Cairo')
    ORDER BY gp.observed_at ASC, gp.id ASC
    LIMIT 10000
  `, [repId, startDate, endDate]);

  const rawPoints = pointsRes.rows.map((r) => ({
    id: r.id,
    observedAt: new Date(r.observed_at).toISOString(),
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    accuracyMeters: r.accuracy_meters !== null ? Number(r.accuracy_meters) : null,
    source: r.source
  }));

  const byDay = new Map();
  for (let i = 0; i < spanDays; i += 1) {
    const d = new Date(Date.parse(`${startDate}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
    byDay.set(d, []);
  }
  for (const pt of rawPoints) {
    const d = cairoDateOf(pt.observedAt);
    if (d && byDay.has(d)) byDay.get(d).push(pt);
  }

  let totalDistanceM = 0;
  let totalMovingSec = 0;
  let totalStoppedSec = 0;
  let totalStopCount = 0;
  let unknownAccuracyCount = 0;
  let gapCount = 0;
  let totalGapSec = 0;
  let daysWithData = 0;

  const days = [];
  for (const [dayDate, dayPoints] of byDay.entries()) {
    if (dayPoints.length === 0) {
      days.push({ date: dayDate, dataStatus: 'no_data', segments: [], stops: [], gaps: [] });
      continue;
    }
    daysWithData += 1;
    for (const pt of dayPoints) {
      if (pt.accuracyMeters === null || !Number.isFinite(pt.accuracyMeters)) unknownAccuracyCount += 1;
    }

    const rawSegments = splitGpsTrackSegments(dayPoints, 300);
    const dayGaps = [];
    for (let i = 1; i < rawSegments.length; i += 1) {
      const prevEnd = rawSegments[i - 1][rawSegments[i - 1].length - 1];
      const nextStart = rawSegments[i][0];
      const gapSec = Math.round((Date.parse(nextStart.observedAt) - Date.parse(prevEnd.observedAt)) / 1000);
      gapCount += 1;
      totalGapSec += gapSec;
      dayGaps.push({
        fromAt: prevEnd.observedAt,
        toAt: nextStart.observedAt,
        durationMinutes: Math.round(gapSec / 60),
        reason: 'signal_gap'
      });
    }

    const cleanSegments = [];
    const dayStops = [];
    for (const seg of rawSegments) {
      const filteredSeg = [];
      for (const pt of seg) {
        if (filteredSeg.length > 0) {
          const prev = filteredSeg[filteredSeg.length - 1];
          const dtH = (Date.parse(pt.observedAt) - Date.parse(prev.observedAt)) / 3_600_000;
          const distM = distanceMetersBetweenPoints(prev, pt);
          if (dtH > 0 && (distM / 1000) / dtH > 180) {
            gapCount += 1;
            dayGaps.push({ fromAt: prev.observedAt, toAt: pt.observedAt, durationMinutes: Math.round(dtH * 60), reason: 'impossible_jump' });
            continue;
          }
        }
        filteredSeg.push(pt);
      }

      const collapsed = collapseStationaryGpsJitter(filteredSeg, 12);
      for (let i = 1; i < filteredSeg.length; i += 1) {
        const a = filteredSeg[i - 1];
        const b = filteredSeg[i];
        const dtSec = Math.max(0, (Date.parse(b.observedAt) - Date.parse(a.observedAt)) / 1000);
        const distM = distanceMetersBetweenPoints(a, b);
        if (distM < 12) {
          totalStoppedSec += dtSec;
        } else {
          totalDistanceM += distM;
          totalMovingSec += dtSec;
        }
      }

      let stopStart = null;
      for (let i = 1; i < filteredSeg.length; i += 1) {
        const prev = stopStart || filteredSeg[i - 1];
        const curr = filteredSeg[i];
        const distM = distanceMetersBetweenPoints(prev, curr);
        if (distM < 12) {
          if (!stopStart) stopStart = filteredSeg[i - 1];
        } else if (stopStart) {
          const durMin = Math.round((Date.parse(filteredSeg[i - 1].observedAt) - Date.parse(stopStart.observedAt)) / 60_000);
          if (durMin >= 3) {
            totalStopCount += 1;
            dayStops.push({
              lat: stopStart.latitude,
              lng: stopStart.longitude,
              startedAt: stopStart.observedAt,
              endedAt: filteredSeg[i - 1].observedAt,
              durationMinutes: durMin,
              longStop: durMin >= 30
            });
          }
          stopStart = null;
        }
      }
      if (stopStart) {
        const last = filteredSeg[filteredSeg.length - 1];
        const durMin = Math.round((Date.parse(last.observedAt) - Date.parse(stopStart.observedAt)) / 60_000);
        if (durMin >= 3) {
          totalStopCount += 1;
          dayStops.push({
            lat: stopStart.latitude,
            lng: stopStart.longitude,
            startedAt: stopStart.observedAt,
            endedAt: last.observedAt,
            durationMinutes: durMin,
            longStop: durMin >= 30
          });
        }
      }

      cleanSegments.push(collapsed);
    }

    days.push({ date: dayDate, dataStatus: 'available', segments: cleanSegments, stops: dayStops, gaps: dayGaps });
  }

  const distanceKm = Number((totalDistanceM / 1000).toFixed(2));
  const movingTimeMinutes = Math.round(totalMovingSec / 60);
  const stoppedTimeMinutes = Math.round(totalStoppedSec / 60);
  const movingAverageKmh = totalMovingSec > 0 ? Number(((totalDistanceM / 1000) / (totalMovingSec / 3600)).toFixed(1)) : 0;
  const coveragePercent = Math.round((daysWithData / spanDays) * 100);
  const gapMinutes = Math.round(totalGapSec / 60);

  return Object.freeze({
    repId,
    from: startDate,
    to: endDate,
    pointCount: rawPoints.length,
    summary: {
      distanceKm,
      movingAverageKmh,
      movingTimeMinutes,
      stoppedTimeMinutes,
      stopCount: totalStopCount,
      coveragePercent,
      unknownAccuracyCount,
      gapCount,
      gapMinutes
    },
    days
  });
}

export async function listLocationConfirmations(db, principal, { status = 'pending' } = {}) {
  requireAdmin(principal);
  const targetStatus = ['pending', 'approved', 'rejected', 'all'].includes(status) ? status : 'pending';
  const result = await db.query(`
    SELECT mcr.id, mcr.machine_id, mcr.status, mcr.requested_fields, mcr.evidence,
           mcr.decision_reason, mcr.created_at, mcr.reviewed_at,
           m.code AS machine_code, m.name_ar AS machine_name,
           s.id AS site_id, s.name AS site_name, s.latitude AS current_lat, s.longitude AS current_lng,
           a.name AS area_name, c.name_ar AS client_name, u.login AS requester_login
    FROM machine_change_requests mcr
    JOIN machines m ON m.id = mcr.machine_id
    JOIN clients c ON c.id = m.client_id
    JOIN sites s ON s.id = m.site_id
    JOIN areas a ON a.id = s.area_id AND a.client_id = m.client_id
    JOIN users u ON u.id = mcr.requester_id
    WHERE ($1 = 'all' OR mcr.status = $1)
    ORDER BY mcr.created_at DESC
    LIMIT 100
  `, [targetStatus]);

  return result.rows.map((r) => {
    const req = r.requested_fields ?? {};
    return {
      id: r.id,
      machineId: r.machine_id,
      machineCode: r.machine_code,
      machineName: r.machine_name,
      siteId: r.site_id,
      siteName: r.site_name,
      areaName: r.area_name,
      clientName: r.client_name,
      requesterLogin: r.requester_login,
      status: r.status,
      currentLocation: r.current_lat !== null && r.current_lng !== null
        ? { lat: Number(r.current_lat), lng: Number(r.current_lng) }
        : null,
      proposedLocation: req.latitude !== undefined && req.longitude !== undefined
        ? {
            lat: Number(req.latitude),
            lng: Number(req.longitude),
            accuracy: req.accuracyMeters !== undefined ? Number(req.accuracyMeters) : null
          }
        : null,
      decisionReason: r.decision_reason,
      createdAt: new Date(r.created_at).toISOString()
    };
  });
}

export async function decideLocationCorrection(db, principal, requestId, { decision, reason } = {}) {
  requireAdmin(principal);
  if (!UUID_RE.test(requestId ?? '')) throw new DomainError('INVALID_REQUEST_ID', 400, 'معرّف طلب التصحيح غير صالح.');
  if (!['approved', 'rejected'].includes(decision)) {
    throw new DomainError('INVALID_MACHINE_REQUEST_DECISION', 400, 'قرار طلب التصحيح لازم يكون approved أو rejected.');
  }

  return db.transaction(async (tx) => {
    const rowRes = await tx.query(`
      SELECT mcr.id, mcr.machine_id, mcr.status, mcr.requested_fields, m.site_id, s.latitude AS old_lat, s.longitude AS old_lng
      FROM machine_change_requests mcr
      JOIN machines m ON m.id = mcr.machine_id
      JOIN sites s ON s.id = m.site_id
      JOIN areas a ON a.id = s.area_id AND a.client_id = m.client_id
      WHERE mcr.id = $1 FOR UPDATE
    `, [requestId]);
    const row = rowRes.rows[0];
    if (!row) throw new DomainError('MACHINE_REQUEST_NOT_FOUND', 404, 'طلب التصحيح غير موجود أو خارج نطاق العميل.');
    if (row.status !== 'pending') throw new DomainError('MACHINE_REQUEST_ALREADY_DECIDED', 409, 'الطلب تم البت فيه مسبقاً.');

    const req = row.requested_fields ?? {};
    const newLat = req.latitude !== undefined ? Number(req.latitude) : null;
    const newLng = req.longitude !== undefined ? Number(req.longitude) : null;

    if (decision === 'approved' && newLat !== null && newLng !== null) {
      if (!Number.isFinite(newLat) || !Number.isFinite(newLng) || newLat < -90 || newLat > 90 || newLng < -180 || newLng > 180) {
        throw new DomainError('INVALID_COORDINATES', 400, 'الإحداثيات المقترحة غير صالحة.');
      }
      await tx.query('UPDATE sites SET latitude = $2, longitude = $3 WHERE id = $1', [row.site_id, newLat, newLng]);
    }

    await tx.query(`
      UPDATE machine_change_requests
      SET status = $2, reviewer_id = $3, reviewed_at = NOW(), decision_reason = $4
      WHERE id = $1
    `, [requestId, decision, principal.userId, reason ? String(reason).trim() : null]);

    await tx.query(`
      INSERT INTO audit_log (id, actor_id, device_id, operation_id, action, entity_type, entity_id, occurred_at, before_data, after_data)
      VALUES ($1, $2, $3, $4, $5, 'machine_change_request', $6, NOW(), $7::jsonb, $8::jsonb)
    `, [
      randomUUID(),
      principal.userId,
      principal.deviceId ?? null,
      randomUUID(),
      `supervisor.location.${decision}`,
      requestId,
      JSON.stringify({ lat: row.old_lat !== null ? Number(row.old_lat) : null, lng: row.old_lng !== null ? Number(row.old_lng) : null }),
      JSON.stringify({ lat: newLat, lng: newLng, reason: reason || null })
    ]);

    return Object.freeze({ id: requestId, status: decision, machineId: row.machine_id, siteId: row.site_id });
  });
}

export async function getSupervisorQaQueue(db, principal) {
  requireAdmin(principal);
  const visitsRes = await db.query(`
    SELECT v.id AS visit_id, v.card_id, v.rep_employee_id, e.full_name AS rep_name,
           v.started_at, v.ended_at, v.outcome, v.public_reason, v.private_note,
           mc.id AS card_id, mc.order_id, m.code AS machine_code, m.name_ar AS machine_name,
           a.name AS area_name, s.name AS site_name, c.name_ar AS client_name,
           vr.decision AS review_decision, vr.reason AS review_reason, vr.reviewed_at
    FROM visits v
    JOIN employees e ON e.id = v.rep_employee_id
    JOIN maintenance_cards mc ON mc.id = v.card_id AND mc.deleted_at IS NULL
    JOIN machines m ON m.id = mc.machine_id
    JOIN clients c ON c.id = m.client_id
    LEFT JOIN sites s ON s.id = m.site_id
    LEFT JOIN areas a ON a.id = s.area_id AND a.client_id = m.client_id
    LEFT JOIN LATERAL (
      SELECT decision, reason, reviewed_at FROM visit_reviews WHERE visit_id = v.id ORDER BY reviewed_at DESC LIMIT 1
    ) vr ON TRUE
    WHERE v.ended_at IS NOT NULL AND (vr.decision IS NULL OR vr.decision = 'needs_changes')
    ORDER BY v.started_at DESC
    LIMIT 60
  `);

  const visitIds = visitsRes.rows.map((r) => r.visit_id);
  const cardIds = [...new Set(visitsRes.rows.map((r) => r.card_id))];

  const [photosRes, reasonsRes] = visitIds.length
    ? await Promise.all([
        db.query(`
          SELECT fl.id AS link_id, fl.file_id, fl.entity_id AS visit_id, fl.role,
                 fl.display_position, COALESCE(fl.rotation_angle, 0) AS rotation_angle,
                 fl.created_at, f.display_name, f.scan_state, pr.decision AS photo_decision
          FROM file_links fl
          JOIN files f ON f.id = fl.file_id
          LEFT JOIN LATERAL (
            SELECT after_data->>'decision' AS decision FROM audit_log
            WHERE entity_type='file_link' AND entity_id=fl.id AND action='maintenance.photo.reviewed'
            ORDER BY occurred_at DESC,id DESC LIMIT 1
          ) pr ON TRUE
          WHERE fl.entity_type = 'visit' AND fl.entity_id = ANY($1::uuid[])
            AND fl.role IN ('before', 'after') AND fl.deleted_at IS NULL
          ORDER BY fl.role ASC, fl.display_position ASC, fl.created_at ASC
        `, [visitIds]),
        db.query(`
          SELECT cr.card_id, rv.label AS reason_label, at.label AS action_label,
                 cr.part_label, cr.detail_note, cr.quantity, cr.unit_snapshot
          FROM card_reasons cr
          JOIN reason_versions rv ON rv.id = cr.reason_version_id
          LEFT JOIN action_types at ON at.id = cr.action_type_id
          WHERE cr.card_id = ANY($1::uuid[])
          ORDER BY cr.display_position ASC
        `, [cardIds])
      ])
    : [{ rows: [] }, { rows: [] }];

  const photosByVisit = new Map();
  for (const p of photosRes.rows) {
    const list = photosByVisit.get(p.visit_id) ?? [];
    list.push({
      linkId: p.link_id,
      fileId: p.file_id,
      role: p.role,
      rotationAngle: Number(p.rotation_angle ?? 0),
      displayName: p.display_name,
      scanState: p.scan_state,
      reviewDecision: p.photo_decision ?? 'pending',
      createdAt: new Date(p.created_at).toISOString()
    });
    photosByVisit.set(p.visit_id, list);
  }

  const reasonsByCard = new Map();
  for (const r of reasonsRes.rows) {
    const list = reasonsByCard.get(r.card_id) ?? [];
    list.push(r);
    reasonsByCard.set(r.card_id, list);
  }

  return visitsRes.rows.map((v) => {
    const photos = photosByVisit.get(v.visit_id) ?? [];
    const beforeTimes = photos.filter((p) => p.role === 'before').map((p) => Date.parse(p.createdAt));
    const afterTimes = photos.filter((p) => p.role === 'after').map((p) => Date.parse(p.createdAt));
    let durationMinutesBetweenPhotos = null;
    if (beforeTimes.length && afterTimes.length) {
      durationMinutesBetweenPhotos = Math.max(0, Math.round((Math.max(...afterTimes) - Math.min(...beforeTimes)) / 60_000));
    }
    const crList = reasonsByCard.get(v.card_id) ?? [];
    return {
      visitId: v.visit_id,
      cardId: v.card_id,
      orderId: v.order_id,
      repName: v.rep_name,
      clientName: v.client_name,
      areaName: v.area_name,
      siteName: v.site_name,
      machineCode: v.machine_code,
      machineName: v.machine_name,
      startedAt: new Date(v.started_at).toISOString(),
      endedAt: v.ended_at ? new Date(v.ended_at).toISOString() : null,
      outcome: v.outcome,
      publicReason: v.public_reason,
      privateNote: v.private_note,
      reviewDecision: v.review_decision === 'needs_changes' ? 'reshoot' : (v.review_decision ?? 'pending'),
      reviewReason: v.review_reason,
      photos,
      durationMinutesBetweenPhotos,
      reasonNames: crList.map((r) => r.reason_label),
      inspectionItems: crList.map((r) => ({
        reasonLabel: r.reason_label,
        actionLabel: r.action_label,
        partLabel: r.part_label,
        detailNote: r.detail_note
      })),
      maintenanceLines: crList
        .filter((r) => r.quantity !== null && r.quantity !== undefined)
        .map((r) => ({
          reasonLabel: r.reason_label,
          quantity: Number(r.quantity),
          unit: r.unit_snapshot || 'piece'
        }))
    };
  });
}

export async function reviewSupervisorVisit(db, principal, visitId, { decision, reason } = {}) {
  requireAdmin(principal);
  if (!UUID_RE.test(visitId ?? '')) throw new DomainError('INVALID_VISIT_ID', 400, 'معرّف الزيارة غير صالح.');
  if (!['approve', 'reshoot'].includes(decision)) {
    throw new DomainError('INVALID_REVIEW_DECISION', 400, 'قرار المراجعة لازم يكون approve أو reshoot.');
  }
  const cleanReason = typeof reason === 'string' ? reason.trim() : '';
  if (decision === 'reshoot' && !cleanReason) {
    throw new DomainError('RESHOOT_REASON_REQUIRED', 400, 'طلب إعادة التصوير يتطلب كتابة ملاحظة توضيحية.');
  }
  const dbDecision = decision === 'approve' ? 'approved' : 'needs_changes';
  return db.transaction(async (tx) => {
    const visit = await tx.query('SELECT id,ended_at FROM visits WHERE id=$1 FOR UPDATE', [visitId]);
    if (!visit.rows[0]) throw new DomainError('VISIT_NOT_FOUND', 404, 'الزيارة غير موجودة.');
    if (!visit.rows[0].ended_at) throw new DomainError('VISIT_REVIEW_IN_PROGRESS', 409, 'راجع الزيارة بعد انتهائها.');
    if (decision === 'approve') {
      const blocked = await tx.query(`SELECT 1 FROM file_links fl JOIN files f ON f.id=fl.file_id
        LEFT JOIN LATERAL (SELECT after_data->>'decision' AS decision FROM audit_log
          WHERE entity_type='file_link' AND entity_id=fl.id AND action='maintenance.photo.reviewed'
          ORDER BY occurred_at DESC,id DESC LIMIT 1) pr ON TRUE
        WHERE fl.entity_type='visit' AND fl.entity_id=$1 AND fl.deleted_at IS NULL
          AND (f.scan_state<>'accepted' OR pr.decision='reshoot') LIMIT 1`, [visitId]);
      if (blocked.rows.length) throw new DomainError('VISIT_PHOTO_REVIEW_REQUIRED', 409, 'فيه صورة غير مقبولة محتاجة مراجعة.');
    }
    const previous = await tx.query('SELECT id,decision,reason FROM visit_reviews WHERE visit_id=$1 ORDER BY reviewed_at DESC,id DESC LIMIT 1', [visitId]);
    if (previous.rows[0]?.decision === dbDecision && (previous.rows[0].reason ?? '') === cleanReason) {
      return Object.freeze({ id: previous.rows[0].id, visitId, decision: dbDecision, duplicate: true });
    }
    const reviewId = randomUUID();
    await tx.query(`
      INSERT INTO visit_reviews (id, visit_id, reviewer_id, decision, reason, reviewed_at, operation_id)
      VALUES ($1, $2, $3, $4, $5, NOW(), $6)
    `, [reviewId, visitId, principal.userId, dbDecision, cleanReason || null, randomUUID()]);
    return Object.freeze({ id: reviewId, visitId, decision: dbDecision });
  });
}

export async function reviewCardPhoto(db, principal, linkId, { decision, reason } = {}) {
  requireAdmin(principal);
  if (!UUID_RE.test(linkId ?? '')) throw new DomainError('INVALID_LINK_ID', 400, 'معرّف رابط الصورة غير صالح.');
  if (!['approve', 'reshoot'].includes(decision)) {
    throw new DomainError('INVALID_REVIEW_DECISION', 400, 'قرار مراجعة الصورة لازم يكون approve أو reshoot.');
  }
  const cleanReason = typeof reason === 'string' ? reason.trim() : '';
  if (decision === 'reshoot' && !cleanReason) {
    throw new DomainError('RESHOOT_REASON_REQUIRED', 400, 'طلب إعادة التصوير يتطلب ملاحظة.');
  }
  return db.transaction(async (tx) => {
    const link = await tx.query(`SELECT l.id,l.file_id,l.entity_type,l.entity_id,f.scan_state FROM file_links l
      JOIN files f ON f.id=l.file_id WHERE l.id=$1 AND l.deleted_at IS NULL FOR UPDATE OF l`, [linkId]);
    if (!link.rows[0]) throw new DomainError('PHOTO_LINK_NOT_FOUND', 404, 'رابط الصورة غير موجود.');
    if (!['visit','maintenance_card'].includes(link.rows[0].entity_type)) throw new DomainError('PHOTO_LINK_INVALID', 409, 'الصورة مش مرتبطة بصيانة.');
    if (decision === 'approve' && link.rows[0].scan_state !== 'accepted') {
      throw new DomainError('PHOTO_NOT_READY', 409, 'الصورة لسه غير مقبولة للفحص.');
    }
    const previous = await tx.query(`SELECT after_data FROM audit_log WHERE entity_type='file_link'
      AND entity_id=$1 AND action='maintenance.photo.reviewed' ORDER BY occurred_at DESC,id DESC LIMIT 1`, [linkId]);
    if (previous.rows[0]?.after_data?.decision === decision && (previous.rows[0].after_data.reason ?? '') === cleanReason) {
      return Object.freeze({ linkId, fileId: link.rows[0].file_id, decision, duplicate: true });
    }
    await tx.query(`INSERT INTO audit_log (id,actor_id,action,entity_type,entity_id,occurred_at,before_data,after_data)
      VALUES ($1,$2,'maintenance.photo.reviewed','file_link',$3,clock_timestamp(),$4::jsonb,$5::jsonb)`,
    [randomUUID(), principal.userId, linkId, JSON.stringify(previous.rows[0]?.after_data ?? {}),
      JSON.stringify({ decision, reason: cleanReason || null, fileId: link.rows[0].file_id })]);
    return Object.freeze({ linkId, fileId: link.rows[0].file_id, decision, duplicate: false });
  });
}

export async function approveAllSupervisorVisits(db, principal, { visitIds } = {}) {
  requireAdmin(principal);
  if (!Array.isArray(visitIds) || visitIds.length === 0 || visitIds.length > 200 || visitIds.some((id) => !UUID_RE.test(id ?? ''))) {
    throw new DomainError('INVALID_VISIT_IDS', 400, 'قائمة الزيارات للاعتماد الجماعي غير صالحة.');
  }

  return db.transaction(async (tx) => {
    const uniqueIds = [...new Set(visitIds)];
    const visits = await tx.query(`
      SELECT v.id, v.ended_at, vr.decision AS latest_decision,
             EXISTS (
               SELECT 1 FROM file_links fl JOIN files f ON f.id = fl.file_id
               WHERE fl.entity_type = 'visit' AND fl.entity_id = v.id AND fl.deleted_at IS NULL
                 AND (f.scan_state <> 'accepted' OR EXISTS (
                   SELECT 1 FROM LATERAL (
                     SELECT after_data->>'decision' AS decision FROM audit_log
                     WHERE entity_type='file_link' AND entity_id=fl.id AND action='maintenance.photo.reviewed'
                     ORDER BY occurred_at DESC,id DESC LIMIT 1
                   ) pr WHERE pr.decision='reshoot'
                 ))
             ) AS has_unscanned_photo
      FROM visits v
      LEFT JOIN LATERAL (
        SELECT decision FROM visit_reviews WHERE visit_id = v.id ORDER BY reviewed_at DESC LIMIT 1
      ) vr ON TRUE
      WHERE v.id = ANY($1::uuid[])
      FOR UPDATE OF v
    `, [uniqueIds]);

    if (visits.rows.length !== uniqueIds.length) {
      throw new DomainError('SUPERVISOR_APPROVE_ALL_CONFLICT', 409, 'توجد زيارة غير موجودة ضمن التحديد؛ تم إيقاف الاعتماد الجماعي.');
    }
    for (const row of visits.rows) {
      if (!row.ended_at || row.latest_decision === 'needs_changes' || row.has_unscanned_photo) {
        throw new DomainError('SUPERVISOR_APPROVE_ALL_CONFLICT', 409, 'توجد زيارة بها طلب إعادة تصوير أو صورة غير مفحوصة؛ تم إلغاء الاعتماد الجماعي بالكامل.');
      }
    }

    for (const id of uniqueIds) {
      await tx.query(`
        INSERT INTO visit_reviews (id, visit_id, reviewer_id, decision, reason, reviewed_at, operation_id)
        VALUES ($1, $2, $3, 'approved', 'اعتماد جماعي من رادار المشرف', NOW(), $4)
      `, [randomUUID(), id, principal.userId, randomUUID()]);
    }
    return Object.freeze({ approvedCount: uniqueIds.length, visitIds: uniqueIds });
  });
}

export async function exportApprovedVisitsExcel(db, principal, { day } = {}) {
  requireAdmin(principal);
  const targetDay = DATE_RE.test(day ?? '') ? day : cairoToday();
  const rowsRes = await db.query(`
    SELECT v.id, m.code AS machine_code, m.name_ar AS machine_name, c.name_ar AS client_name,
           a.name AS area_name, e.full_name AS rep_name, v.started_at, v.public_reason,
           vr.reviewed_at
    FROM visits v
    JOIN employees e ON e.id = v.rep_employee_id
    JOIN maintenance_cards mc ON mc.id = v.card_id
    JOIN machines m ON m.id = mc.machine_id
    JOIN clients c ON c.id = m.client_id
    LEFT JOIN sites s ON s.id = m.site_id
    LEFT JOIN areas a ON a.id = s.area_id AND a.client_id = m.client_id
    JOIN LATERAL (
      SELECT decision, reviewed_at FROM visit_reviews WHERE visit_id = v.id ORDER BY reviewed_at DESC LIMIT 1
    ) vr ON vr.decision = 'approved'
    WHERE v.started_at >= ($1::date::timestamp AT TIME ZONE 'Africa/Cairo')
      AND v.started_at < (($1::date + INTERVAL '1 day')::timestamp AT TIME ZONE 'Africa/Cairo')
    ORDER BY v.started_at ASC
  `, [targetDay]);

  const rows = [
    ['كود الماكينة', 'اسم الماكينة', 'العميل', 'المنطقة', 'المندوب', 'وقت الزيارة', 'السبب العام', 'وقت الاعتماد'],
    ...rowsRes.rows.map((r) => [
      r.machine_code,
      r.machine_name,
      r.client_name,
      r.area_name || '—',
      r.rep_name,
      new Date(r.started_at).toISOString(),
      r.public_reason || '—',
      new Date(r.reviewed_at).toISOString()
    ])
  ];
  return buildXlsxWorkbook([
    { name: `Approved-${targetDay}`, rows, rightToLeft: true }
  ]);
}

export function resolveMapTilesRoot(dataRoot = '.local-data', env = process.env) {
  const configured = String(env?.MADAR_MAP_TILES_ROOT || '').trim();
  return configured ? resolve(configured) : resolve(dataRoot, 'map-tiles');
}

export async function getSupervisorMapStatus({ dataRoot = '.local-data', env = process.env } = {}) {
  const tilesRoot = resolveMapTilesRoot(dataRoot, env);
  let zoomFolders = [];
  try {
    const info = await stat(tilesRoot);
    if (info.isDirectory()) {
      const entries = await readdir(tilesRoot, { withFileTypes: true });
      zoomFolders = entries.filter((e) => e.isDirectory() && /^\d{1,2}$/.test(e.name)).map((e) => Number(e.name)).sort((a, b) => a - b);
    }
  } catch {
    zoomFolders = [];
  }
  const hasTiles = zoomFolders.length > 0;
  return Object.freeze({
    mode: hasTiles ? 'local_tiles' : 'offline_grid',
    localTilesConfigured: hasTiles,
    availableZoomLevels: zoomFolders,
    status: 'ready'
  });
}

export async function getSupervisorMapTile(z, x, y, dataRoot = '.local-data', env = process.env) {
  const zs = String(z ?? '');
  const xs = String(x ?? '');
  const ys = String(y ?? '');
  if (!/^\d{1,2}$/.test(zs) || !/^\d{1,6}$/.test(xs) || !/^\d{1,6}$/.test(ys)) {
    return null;
  }
  const tilesRoot = resolveMapTilesRoot(dataRoot, env);
  const candidate = resolve(tilesRoot, zs, xs, `${ys}.png`);
  const normalizedRoot = tilesRoot.endsWith(sep) ? tilesRoot : `${tilesRoot}${sep}`;
  if (!candidate.startsWith(normalizedRoot)) {
    return null;
  }
  try {
    return await readFile(candidate);
  } catch {
    return null;
  }
}
