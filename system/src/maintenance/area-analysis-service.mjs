import { DomainError } from '../core/api-errors.mjs';
import { buildXlsxWorkbook } from '../core/excel-export-service.mjs';
import { compareMaintenanceAreas, compareMachineCodes } from './maintenance-sort.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MAX_ROWS = 5000;

function requireAdmin(principal) {
  if (!principal || principal.role !== 'admin' || !Array.isArray(principal.permissionCodes)
      || !principal.permissionCodes.includes('maintenance.manage')) {
    throw new DomainError('MAINTENANCE_FORBIDDEN', 403, 'تحليل الصيانة متاح لأدمن الصيانة فقط.');
  }
}

function invalid(message) {
  throw new DomainError('ANALYSIS_FILTER_INVALID', 400, message);
}

function normalizeFilters(filters = {}) {
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) throw new DomainError('ANALYSIS_FILTER_INVALID', 400, 'فلاتر تحليل الصيانة غير صالحة.');
  const pick = (name) => {
    const value = filters[name];
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string') invalid('قيمة أحد فلاتر تحليل الصيانة غير صالحة.');
    return value.trim();
  };
  const month = pick('month');
  const from = pick('from');
  const to = pick('to');
  const clientId = pick('clientId');
  const areaId = pick('areaId');
  const machineId = pick('machineId');
  if (month && !MONTH_RE.test(month)) invalid('شهر التحليل غير صالح.');
  if (from && !DATE_RE.test(from)) invalid('تاريخ البداية غير صالح.');
  if (to && !DATE_RE.test(to)) invalid('تاريخ النهاية غير صالح.');
  if (from && to && from > to) invalid('تاريخ البداية لازم يكون قبل تاريخ النهاية.');
  if (clientId && !UUID_RE.test(clientId)) invalid('فلتر العميل غير صالح.');
  if (areaId && !UUID_RE.test(areaId)) invalid('فلتر المنطقة غير صالح.');
  if (machineId && !UUID_RE.test(machineId)) invalid('فلتر الماكينة غير صالح.');
  return { month, from, to, clientId, areaId, machineId };
}

function applyCardFilters(conditions, params, filters) {
  if (filters.clientId) {
    params.push(filters.clientId);
    conditions.push(`m.client_id=$${params.length}`);
  }
  if (filters.month) {
    params.push(filters.month);
    conditions.push(`cyc.month=$${params.length}`);
  }
  if (filters.from) {
    params.push(filters.from.slice(0, 7));
    conditions.push(`cyc.month>=$${params.length}`);
  }
  if (filters.to) {
    params.push(filters.to.slice(0, 7));
    conditions.push(`cyc.month<=$${params.length}`);
  }
  if (filters.areaId) {
    params.push(filters.areaId);
    conditions.push(`a.id=$${params.length}`);
  }
  if (filters.machineId) {
    params.push(filters.machineId);
    conditions.push(`m.id=$${params.length}`);
  }
}

export async function getAreaAnalysis(db, principal, filtersInput = {}) {
  requireAdmin(principal);
  const filters = normalizeFilters(filtersInput);
  const conditions = ["m.status='active'", 'm.deleted_at IS NULL'];
  const params = [];
  if (filters.clientId) {
    params.push(filters.clientId);
    conditions.push(`m.client_id=$${params.length}`);
  }
  if (filters.areaId) {
    params.push(filters.areaId);
    conditions.push(`a.id=$${params.length}`);
  }
  if (filters.machineId) {
    params.push(filters.machineId);
    conditions.push(`m.id=$${params.length}`);
  }
  const machinesResult = await db.query(`
    SELECT a.id AS area_id, a.name AS area_name, m.id AS machine_id, m.code, m.name_ar, m.name_en
    FROM machines m
    JOIN sites s ON s.id=m.site_id
    JOIN areas a ON a.id=s.area_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY a.normalized_name, m.code
  `, params);
  const cardConditions = ['mc.deleted_at IS NULL', 'mo.deleted_at IS NULL', 'mc.status=\'completed\''];
  const cardParams = [];
  applyCardFilters(cardConditions, cardParams, filters);
  const completedResult = await db.query(`
    SELECT DISTINCT mc.machine_id
    FROM maintenance_cards mc
    JOIN maintenance_orders mo ON mo.id=mc.order_id
    JOIN maintenance_cycles cyc ON cyc.id=mo.cycle_id
    JOIN machines m ON m.id=mc.machine_id
    JOIN sites s ON s.id=m.site_id
    JOIN areas a ON a.id=s.area_id
    WHERE ${cardConditions.join(' AND ')}
  `, cardParams);
  const completedIds = new Set(completedResult.rows.map((row) => row.machine_id));
  const areaMap = new Map();
  for (const row of machinesResult.rows) {
    let area = areaMap.get(row.area_id);
    if (!area) {
      area = { areaId: row.area_id, area: row.area_name, totalCount: 0, completedCount: 0, missingMachines: [] };
      areaMap.set(row.area_id, area);
    }
    area.totalCount += 1;
    if (completedIds.has(row.machine_id)) area.completedCount += 1;
    else area.missingMachines.push({ id: row.machine_id, code: row.code, nameAr: row.name_ar, nameEn: row.name_en });
  }
  const areas = [...areaMap.values()]
    .map((area) => ({
      ...area,
      missingCount: area.totalCount - area.completedCount,
      completionRatio: area.totalCount ? area.completedCount / area.totalCount : 0,
      missingMachines: area.missingMachines.toSorted((left, right) => compareMachineCodes(left.code, right.code))
    }))
    .sort((left, right) => compareMaintenanceAreas(left.area, right.area));
  return Object.freeze({
    filters: Object.freeze({ ...filters }),
    totals: Object.freeze({
      areas: areas.length,
      machines: areas.reduce((sum, area) => sum + area.totalCount, 0),
      completed: areas.reduce((sum, area) => sum + area.completedCount, 0),
      missing: areas.reduce((sum, area) => sum + area.missingCount, 0)
    }),
    areas: Object.freeze(areas.map((area) => Object.freeze(area)))
  });
}

export async function getAreaNotes(db, principal, filtersInput = {}) {
  requireAdmin(principal);
  const filters = normalizeFilters(filtersInput);
  const conditions = ["m.status='active'", 'm.deleted_at IS NULL'];
  const params = [];
  if (filters.clientId) {
    params.push(filters.clientId);
    conditions.push(`m.client_id=$${params.length}`);
  }
  if (filters.areaId) {
    params.push(filters.areaId);
    conditions.push(`a.id=$${params.length}`);
  }
  if (filters.machineId) {
    params.push(filters.machineId);
    conditions.push(`m.id=$${params.length}`);
  }
  const result = await db.query(`
    SELECT a.id AS area_id, a.name AS area_name, m.id AS machine_id, m.code, m.name_ar, m.name_en,
           m.maintenance_note,
           latest.public_note AS latest_public_note, latest.month AS latest_public_note_month
    FROM machines m
    JOIN sites s ON s.id=m.site_id
    JOIN areas a ON a.id=s.area_id
    LEFT JOIN LATERAL (
      SELECT mc.public_note, cyc.month
      FROM maintenance_cards mc
      JOIN maintenance_orders mo ON mo.id=mc.order_id AND mo.deleted_at IS NULL
      JOIN maintenance_cycles cyc ON cyc.id=mo.cycle_id
      WHERE mc.machine_id=m.id AND mc.deleted_at IS NULL
        AND mc.public_note IS NOT NULL AND BTRIM(mc.public_note) <> ''
      ORDER BY cyc.month DESC, mc.updated_at DESC, mc.id DESC LIMIT 1
    ) latest ON TRUE
    WHERE ${conditions.join(' AND ')}
    ORDER BY a.normalized_name, m.code
  `, params);
  const areaMap = new Map();
  for (const row of result.rows) {
    let area = areaMap.get(row.area_id);
    if (!area) {
      area = { areaId: row.area_id, area: row.area_name, machines: [] };
      areaMap.set(row.area_id, area);
    }
    area.machines.push({
      machineId: row.machine_id,
      code: row.code,
      nameAr: row.name_ar ?? '',
      nameEn: row.name_en ?? '',
      maintenanceNote: row.maintenance_note ?? '',
      latestPublicNote: row.latest_public_note ?? '',
      latestPublicNoteMonth: row.latest_public_note_month ?? null
    });
  }
  const areas = [...areaMap.values()].sort((left, right) => compareMaintenanceAreas(left.area, right.area));
  return Object.freeze({ filters: Object.freeze({ ...filters }), areas: Object.freeze(areas) });
}

export async function getMachineNoteHistory(db, principal, machineId) {
  requireAdmin(principal);
  if (!UUID_RE.test(machineId ?? '')) throw new DomainError('MACHINE_NOT_FOUND', 404, 'الماكينة غير موجودة.');
  const machine = await db.query('SELECT id, code, name_ar FROM machines WHERE id=$1 AND deleted_at IS NULL', [machineId]);
  if (!machine.rows[0]) throw new DomainError('MACHINE_NOT_FOUND', 404, 'الماكينة غير موجودة.');
  const result = await db.query(`
    SELECT v.id AS visit_id, v.card_id, mc.order_id, cyc.month, v.started_at, v.ended_at, v.outcome,
           v.public_reason, v.private_note, mc.public_note,
           e.full_name AS rep_name, mo.closed_at, mo.created_at AS order_created_at
    FROM visits v
    JOIN maintenance_cards mc ON mc.id=v.card_id AND mc.deleted_at IS NULL
    JOIN maintenance_orders mo ON mo.id=mc.order_id AND mo.deleted_at IS NULL
    JOIN maintenance_cycles cyc ON cyc.id=mo.cycle_id
    JOIN employees e ON e.id=v.rep_employee_id
    WHERE mc.machine_id=$1
      AND (NULLIF(BTRIM(COALESCE(v.public_reason, '')), '') IS NOT NULL
        OR NULLIF(BTRIM(COALESCE(v.private_note, '')), '') IS NOT NULL
        OR NULLIF(BTRIM(COALESCE(mc.public_note, '')), '') IS NOT NULL)
    ORDER BY v.started_at DESC, v.id DESC
    LIMIT 200
  `, [machineId]);
  const formatter = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  });
  return Object.freeze({
    machine: Object.freeze({ id: machine.rows[0].id, code: machine.rows[0].code, nameAr: machine.rows[0].name_ar }),
    entries: Object.freeze(result.rows.map((row) => Object.freeze({
      visitId: row.visit_id,
      cardId: row.card_id,
      orderId: row.order_id,
      month: row.month,
      startedAt: row.started_at instanceof Date ? row.started_at.toISOString() : row.started_at,
      formattedDate: row.started_at ? formatter.format(new Date(row.started_at)) : '',
      outcome: row.outcome,
      repName: row.rep_name,
      publicReason: row.public_reason ?? '',
      privateNote: row.private_note ?? '',
      publicNote: row.public_note ?? ''
    })))
  });
}

export async function getMaintenanceAnalysisRecords(db, principal, filtersInput = {}) {
  requireAdmin(principal);
  const filters = normalizeFilters(filtersInput);
  const conditions = ['mc.deleted_at IS NULL', 'mo.deleted_at IS NULL'];
  const params = [];
  applyCardFilters(conditions, params, filters);
  const result = await db.query(`
    SELECT mc.id AS card_id, mc.status AS card_status, mc.machine_id, m.code AS machine_code,
           m.name_ar AS machine_name, a.id AS area_id, a.name AS area_name, s.name AS site_name,
           mo.id AS order_id, cyc.month, COALESCE(mo.closed_at, mo.created_at) AS service_date,
           mc.public_note
    FROM maintenance_cards mc
    JOIN maintenance_orders mo ON mo.id=mc.order_id
    JOIN maintenance_cycles cyc ON cyc.id=mo.cycle_id
    JOIN machines m ON m.id=mc.machine_id
    LEFT JOIN sites s ON s.id=m.site_id
    LEFT JOIN areas a ON a.id=s.area_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY a.normalized_name NULLS LAST, m.code, cyc.month DESC, mc.id
    LIMIT ${MAX_ROWS + 1}
  `, params);
  if (result.rows.length > MAX_ROWS) throw new DomainError('ANALYSIS_TOO_LARGE', 413, 'نتائج تحليل الصيانة أكبر من الحد الآمن للتصدير.');
  const cardIds = result.rows.map((row) => row.card_id);
  const linesByCard = new Map();
  if (cardIds.length) {
    const lines = await db.query(`
      SELECT cr.card_id, cr.display_position, rv.label, rc.label AS category, at.label AS action_label,
             r.action_meaning, at.code AS action_code, cr.quantity, cr.unit_snapshot, cr.part_label
      FROM card_reasons cr
      JOIN reason_versions rv ON rv.id=cr.reason_version_id
      JOIN reasons r ON r.id=rv.reason_id
      JOIN reason_categories rc ON rc.id=r.category_id
      LEFT JOIN action_types at ON at.id=cr.action_type_id
      WHERE cr.card_id=ANY($1::uuid[])
      ORDER BY cr.card_id, cr.display_position, rv.id
    `, [cardIds]).catch(() => ({ rows: [] }));
    for (const row of lines.rows) {
      const list = linesByCard.get(row.card_id) ?? [];
      list.push({
        label: row.label,
        category: row.category ?? '',
        action: row.action_label ?? 'غير مسجّل',
        actionMeaning: row.action_meaning ?? 'observation',
        quantity: row.quantity === null || row.quantity === undefined ? null : Number(row.quantity),
        unit: row.unit_snapshot ?? null,
        part: row.part_label ?? ''
      });
      linesByCard.set(row.card_id, list);
    }
  }
  const statusLabels = { pending: 'معلق', assigned: 'مُسند', in_progress: 'قيد التنفيذ', visited: 'تمت الزيارة', completed: 'مكتمل', deferred: 'مؤجل', cancelled: 'ملغي' };
  const records = result.rows.map((row) => {
    const lines = linesByCard.get(row.card_id) ?? [];
    const totalQuantity = lines.reduce((sum, line) => sum + (line.quantity ?? 0), 0);
    return {
      cardId: row.card_id,
      cardStatus: row.card_status,
      statusLabel: statusLabels[row.card_status] ?? row.card_status,
      machineId: row.machine_id,
      machineCode: row.machine_code,
      machineName: row.machine_name ?? '',
      areaId: row.area_id,
      area: row.area_name ?? '',
      siteName: row.site_name ?? '',
      orderId: row.order_id,
      month: row.month,
      serviceDate: row.service_date instanceof Date ? row.service_date.toISOString() : row.service_date,
      publicNote: row.public_note ?? '',
      lines,
      totalQuantity
    };
  });
  return Object.freeze({
    filters: Object.freeze({ ...filters }),
    records: Object.freeze(records.map((record) => Object.freeze(record)))
  });
}

export async function buildMaintenanceAnalysisWorkbook(db, principal, filtersInput = {}) {
  requireAdmin(principal);
  const [analysis, recordsResult, notesResult] = await Promise.all([
    getAreaAnalysis(db, principal, filtersInput),
    getMaintenanceAnalysisRecords(db, principal, filtersInput),
    getAreaNotes(db, principal, filtersInput)
  ]);
  const records = recordsResult.records.toSorted((left, right) => (
    compareMaintenanceAreas(left.area, right.area) || compareMachineCodes(left.machineCode, right.machineCode)
  ));
  const recordRows = records.map((record) => [
    record.area,
    record.machineCode,
    record.machineName,
    record.orderId,
    [...new Set(record.lines.map((line) => line.category).filter(Boolean))].join('، '),
    [...new Set(record.lines.map((line) => line.label).filter(Boolean))].join('، '),
    [...new Set(record.lines.map((line) => line.action).filter(Boolean))].join('، '),
    record.lines.map((line) => [line.part, line.quantity === null ? '' : `${line.quantity} ${line.unit ?? ''}`].filter(Boolean).join(' ')).filter(Boolean).join('، '),
    record.publicNote,
    record.serviceDate,
    record.statusLabel,
    record.month
  ]);
  const areaRows = analysis.areas.map((area) => [
    area.area, area.totalCount, area.completedCount, area.missingCount,
    `${Math.round(area.completionRatio * 10000) / 100}%`,
    area.missingMachines.map((machine) => `${machine.code} ${machine.nameAr || machine.nameEn || ''}`.trim()).join('، ')
  ]);
  const noteRows = notesResult.areas.flatMap((area) => area.machines.map((machine) => [
    area.area, machine.code, machine.nameAr, machine.nameEn, machine.maintenanceNote, machine.latestPublicNote, machine.latestPublicNoteMonth ?? ''
  ]));
  return buildXlsxWorkbook([
    {
      name: 'تحليل الصيانة',
      columns: [
        { title: 'المنطقة / Area', width: 24 }, { title: 'كود الماكينة', width: 18 }, { title: 'اسم الماكينة', width: 30 },
        { title: 'أمر الصيانة', width: 38 }, { title: 'التصنيف', width: 24 }, { title: 'سبب الفحص', width: 34 },
        { title: 'الإجراء', width: 22 }, { title: 'الجزء والكمية', width: 26 }, { title: 'الملاحظة العامة', width: 40 },
        { title: 'تاريخ الخدمة', width: 22 }, { title: 'الحالة', width: 16 }, { title: 'الشهر', width: 14 }
      ],
      rows: recordRows
    },
    {
      name: 'إنجاز المناطق',
      columns: [
        { title: 'المنطقة', width: 26 }, { title: 'إجمالي الماكينات', width: 16 }, { title: 'المكتمل', width: 14 },
        { title: 'المتبقي', width: 14 }, { title: 'نسبة الإنجاز', width: 16 }, { title: 'الماكينات المتبقية', width: 60 }
      ],
      rows: areaRows
    },
    {
      name: 'ملاحظات المناطق',
      columns: [
        { title: 'المنطقة', width: 24 }, { title: 'كود الماكينة', width: 18 }, { title: 'الاسم بالعربي', width: 30 },
        { title: 'الاسم بالإنجليزي', width: 30 }, { title: 'ملاحظة الصيانة', width: 40 },
        { title: 'آخر ملاحظة عامة', width: 40 }, { title: 'شهر الملاحظة', width: 14 }
      ],
      rows: noteRows
    }
  ]);
}
