import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { validateManualIrregularPlacement } from '../finance/offcut-service.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DIMENSION_SCALE = 1_000_000n;

function requireWorker(actor) {
  if (!actor || actor.role !== 'operations' || actor.requiredPermission !== 'workshop.production'
      || !UUID_RE.test(actor.userId ?? '') || !UUID_RE.test(actor.employeeId ?? '')
      || !UUID_RE.test(actor.operationId ?? '') || !UUID_RE.test(actor.entityId ?? '')) {
    throw new DomainError('WORKSHOP_FORBIDDEN', 403, 'تأكيد القص متاح لعامل الورشة المسؤول عن الأمر فقط.');
  }
}

function requireAdapter(db) {
  if (!db || typeof db.transaction !== 'function') throw new TypeError('workshop offcut database adapter requires transaction(callback)');
}

function uuid(value, field) {
  if (!UUID_RE.test(value ?? '')) throw new DomainError('OFFCUT_CUT_INPUT_INVALID', 400, 'بيانات تأكيد القص محتاجة مراجعة.', { fieldNames: [field] });
  return value;
}

function dimension(value, field) {
  if (typeof value !== 'string') throw new DomainError('OFFCUT_CUT_DIMENSION_INVALID', 400, 'الأبعاد الفعلية لازم تتكتب بالمليمتر بدقة لحد 6 خانات.', { fieldNames: [field] });
  const match = /^(0|[1-9]\d{0,11})(?:\.(\d{1,6}))?$/.exec(value);
  if (!match) throw new DomainError('OFFCUT_CUT_DIMENSION_INVALID', 400, 'الأبعاد الفعلية لازم تتكتب بالمليمتر بدقة لحد 6 خانات.', { fieldNames: [field] });
  const scaled = BigInt(match[1]) * DIMENSION_SCALE + BigInt((match[2] ?? '').padEnd(6, '0') || '0');
  if (scaled <= 0n) throw new DomainError('OFFCUT_CUT_DIMENSION_INVALID', 400, 'كل ضلع للقطعة الفعلية لازم يكون أكبر من صفر.', { fieldNames: [field] });
  return scaled;
}

function formatDimension(value) {
  const whole = value / DIMENSION_SCALE;
  const fraction = (value % DIMENSION_SCALE).toString().padStart(6, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

function formatDimensionDelta(value) {
  const negative = value < 0n;
  return `${negative ? '-' : ''}${formatDimension(negative ? -value : value)}`;
}

function areaScaled(width, length) {
  return (width * length + 5_000n) / 10_000n;
}

function formatArea(value) {
  return `${value / 100_000_000n}.${(value % 100_000_000n).toString().padStart(8, '0')}`;
}

function coordinate(value, field) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,11})(?:\.\d{1,6})?$/.test(value)) {
    throw new DomainError('OFFCUT_REMAINDER_POSITION_INVALID', 400, 'موضع الباقي لازم يكون بالمليمتر وغير سالب.', { fieldNames:[field] });
  }
  const [whole, fraction=''] = value.split('.');
  return BigInt(whole)*DIMENSION_SCALE + BigInt(fraction.padEnd(6,'0'));
}

function customPieces(raw, sourceWidth, sourceLength, cutWidth, cutLength, kerf) {
  if (!Array.isArray(raw) || !raw.length || raw.length > 1000) {
    throw new DomainError('OFFCUT_REMAINDER_PIECES_INVALID', 400, 'أدخل قطعة باقية واحدة على الأقل، بحد أقصى ١٠٠٠ قطعة.');
  }
  const occupied = [{x:0n,y:0n,width:cutWidth,length:cutLength}];
  const pieces = [];
  for (const [i,p] of raw.entries()) {
    if (!p || Object.keys(p).some(k=>!['xMm','yMm','widthMm','lengthMm'].includes(k))) {
      throw new DomainError('OFFCUT_REMAINDER_PIECES_INVALID', 400, 'بيانات القطعة الباقية غير صالحة.');
    }
    const rect = { x:coordinate(p.xMm,`remainderPieces.${i}.xMm`), y:coordinate(p.yMm,`remainderPieces.${i}.yMm`),
      width:dimension(p.widthMm,'widthMm'), length:dimension(p.lengthMm,'lengthMm') };
    if (rect.x+rect.width>sourceWidth || rect.y+rect.length>sourceLength || occupied.some(r=>
      !(rect.x>=r.x+r.width+kerf || r.x>=rect.x+rect.width+kerf || rect.y>=r.y+r.length+kerf || r.y>=rect.y+rect.length+kerf))) {
      throw new DomainError('OFFCUT_REMAINDER_OVERLAP', 409, 'البواقي لازم تكون داخل المصدر ومن غير تداخل مع القص أو بعضها، مع مراعاة سُمك القص.');
    }
    occupied.push(rect); pieces.push(rect);
  }
  return pieces;
}

async function recordAudit(tx, actor, entityId, afterData) {
  await tx.query(`
    INSERT INTO audit_log (id, actor_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
    VALUES ($1,$2,$3,'inventory.offcut.cut.confirm','offcut_allocation',$4,NOW(),$5::jsonb)
  `, [randomUUID(), actor.userId, actor.operationId, entityId, JSON.stringify(afterData)]);
}

export async function confirmOffcutCut(db, actor, request) {
  requireWorker(actor); requireAdapter(db);
  const allocationId = uuid(request?.allocationId, 'allocationId');
  if (actor.entityId !== allocationId) throw new DomainError('OFFCUT_CUT_ENTITY_MISMATCH', 400, 'معرّف العملية لازم يطابق حجز الباقي.');
  const actualWidth = dimension(request?.actualWidthMm, 'actualWidthMm');
  const actualLength = dimension(request?.actualLengthMm, 'actualLengthMm');
  const actualRotation = request?.actualRotation === true;
  if (request?.actualRotation !== undefined && typeof request.actualRotation !== 'boolean') {
    throw new DomainError('OFFCUT_CUT_ROTATION_INVALID', 400, 'اختيار اتجاه القطعة الفعلية لازم يكون نعم أو لا.');
  }
  const disposition = request?.remainderDisposition;
  if (!['usable', 'scrap'].includes(disposition)) throw new DomainError('OFFCUT_REMAINDER_INVALID', 400, 'حدد الباقي الصالح أو الهالك.');
  const side = request?.remainderSide ?? null;
  if ((disposition === 'usable' && !['right', 'bottom', 'both', 'custom'].includes(side)) || (disposition === 'scrap' && side !== null)
      || (side !== 'custom' && (request.remainderPieces !== undefined || request.kerfMm !== undefined))) {
    throw new DomainError('OFFCUT_REMAINDER_SIDE_INVALID', 400, 'اختار موضع الباقي المستطيل أو سجله هالكًا.');
  }
  let reason = null;
  if (request?.reason !== undefined && request.reason !== null) {
    if (typeof request.reason !== 'string' || request.reason.trim().length < 2 || request.reason.length > 500) {
      throw new DomainError('OFFCUT_CUT_REASON_REQUIRED', 400, 'السبب لازم يحتوي على الأقل حرفين ومايزيدش عن 500.');
    }
    reason = request.reason.trim();
  }
  if (disposition === 'scrap' && reason === null) {
    throw new DomainError('OFFCUT_CUT_REASON_REQUIRED', 400, 'تفسير الهالك مطلوب، والسبب لازم يحتوي على الأقل حرفين.');
  }
  if (!Number.isSafeInteger(request?.expectedVersion) || request.expectedVersion < 1) {
    throw new DomainError('OFFCUT_CUT_VERSION_INVALID', 400, 'نسخة الحجز مطلوبة قبل تأكيد القص.');
  }
  const expected = {
    allocation_id: allocationId, actual_width_mm: formatDimension(actualWidth), actual_length_mm: formatDimension(actualLength),
    actual_rotation: actualRotation, remainder_disposition: disposition, remainder_side: side, reason,
    expected_version: request.expectedVersion,
    custom_pieces: side === 'custom' ? JSON.stringify(request.remainderPieces ?? null) : null,
    kerf_mm: side === 'custom' ? String(request.kerfMm ?? '0') : null
  };
  return db.transaction(async (tx) => {
    if((await tx.query("SELECT 1 FROM workshop_cut_plan_sources WHERE allocation_id=$1 AND status='reserved'",[allocationId])).rows[0])
      throw new DomainError('OFFCUT_PLAN_RESERVED',409,'أكد القص من المخطط المحفوظ.');
    const prior = (await tx.query(`
      SELECT id, allocation_id, source_offcut_id, remainder_offcut_id, remainder_disposition, confirmed_by, cost_status
      FROM offcut_cut_confirmations WHERE operation_id=$1
    `, [actor.operationId])).rows[0];
    if (prior) {
      const audit = (await tx.query("SELECT after_data FROM audit_log WHERE operation_id=$1 AND action='inventory.offcut.cut.confirm'", [actor.operationId])).rows[0]?.after_data;
      if (prior.allocation_id !== allocationId || prior.confirmed_by !== actor.userId || !audit
          || Object.entries(expected).some(([key, value]) => audit[key] !== value)) {
        throw new DomainError('OFFCUT_CUT_OPERATION_ID_REUSED', 409, 'معرّف تأكيد القص مستخدم بتفاصيل مختلفة.');
      }
      return Object.freeze({ status: 'applied', duplicate: true, allocationId, remainderOffcutId: prior.remainder_offcut_id,
        remainderDisposition: prior.remainder_disposition, costStatus: prior.cost_status, entityVersion: audit.entity_version });
    }

    const record = (await tx.query(`
      SELECT oa.id AS allocation_id, oa.status AS allocation_status, oa.manual_placement, oa.planned_width::text AS planned_width,
             oa.planned_length::text AS planned_length, o.id AS offcut_id, o.material_id, o.width::text AS offcut_width,
             o.length::text AS offcut_length, o.thickness_mm::text AS thickness_mm, o.book_value_piasters::text AS book_value_piasters,
             o.quality, o.status AS offcut_status, o.version, o.warehouse_id, o.shape, o.source_purchase_id, oa.workshop_order_id,
             wo.status AS order_status, wo.responsible_employee_id, oa.cut_plan_id
      FROM offcut_allocations oa JOIN offcuts o ON o.id=oa.offcut_id JOIN workshop_orders wo ON wo.id=oa.workshop_order_id
      WHERE oa.id=$1 FOR UPDATE OF oa,o,wo
    `, [allocationId])).rows[0];
    if (!record || record.allocation_status !== 'reserved' || record.offcut_status !== 'reserved') {
      throw new DomainError('OFFCUT_RESERVATION_NOT_ACTIVE', 409, 'الحجز مش نشط أو سبق تأكيد قصه.');
    }
    if (record.responsible_employee_id !== actor.employeeId) throw new DomainError('WORKSHOP_ORDER_NOT_ASSIGNED', 403, 'الأمر مش مسند لحساب العامل الحالي.');
    if (!['in_progress', 'quality_review'].includes(record.order_status)) throw new DomainError('WORKSHOP_ORDER_NOT_CUTTING', 409, 'الأمر مش في مرحلة تسمح بتأكيد القص.');
    if (record.version !== request.expectedVersion) throw new DomainError('OFFCUT_CUT_VERSION_CONFLICT', 409, 'نسخة الباقي اتغيرت؛ حدّث الأمر قبل تأكيد القص.');
    if (record.planned_width === null || record.planned_length === null) throw new DomainError('OFFCUT_PLAN_MISSING', 409, 'الحجز مفيهوش مقاس مخطط للمقارنة.');
    if (record.source_purchase_id) {
      const costAllocation = (await tx.query(`SELECT id, amount_piasters::text AS amount_piasters
        FROM workshop_material_cost_allocations WHERE purchase_id=$1 AND offcut_id=$2 AND allocation_kind='offcut' AND status='posted'
        FOR UPDATE`, [record.source_purchase_id, record.offcut_id])).rows[0];
      if (!costAllocation || costAllocation.amount_piasters !== record.book_value_piasters) {
        throw new DomainError('OFFCUT_COST_SOURCE_INVALID', 409, 'تكلفة الباقي المرتبط بالشراء محتاجة مراجعة إدارية قبل تأكيد القص.');
      }
    }

    const sourceWidth = dimension(record.offcut_width, 'offcut.width');
    const sourceLength = dimension(record.offcut_length, 'offcut.length');
    const cutWidth = actualRotation ? actualLength : actualWidth;
    const cutLength = actualRotation ? actualWidth : actualLength;
    if (cutWidth > sourceWidth || cutLength > sourceLength) {
      throw new DomainError('OFFCUT_ACTUAL_CUT_TOO_LARGE', 409, 'المقاس الفعلي أكبر من أبعاد الباقي المحجوز.');
    }
    const plannedWidth = dimension(record.planned_width, 'planned.width');
    const plannedLength = dimension(record.planned_length, 'planned.length');
    let irregular=null;
    if(record.shape?.geometry==='irregular') {
      if(!record.manual_placement||record.version!==record.manual_placement.outlineVersion+1||actualRotation||actualWidth!==plannedWidth||actualLength!==plannedLength||disposition!=='scrap')
        throw new DomainError('OFFCUT_IRREGULAR_REVIEW_REQUIRED',409,'القص غير المنتظم يحتاج موضعًا معتمدًا مطابقًا، والمتبقي يسجل هالكًا للمراجعة.');
      irregular=validateManualIrregularPlacement(record.shape,record.offcut_width,record.offcut_length,record.planned_width,record.planned_length,
        record.manual_placement,record.manual_placement.outlineVersion);
    } else if(record.manual_placement) throw new DomainError('OFFCUT_IRREGULAR_REVIEW_REQUIRED',409,'شكل الباقي اتغير.');
    const pieces=[];
    if (disposition === 'usable') {
      if (side === 'custom') pieces.push(...customPieces(request.remainderPieces,sourceWidth,sourceLength,cutWidth,cutLength,
        coordinate(request.kerfMm ?? '0','kerfMm')));
      else if (side === 'right') pieces.push({width:sourceWidth-cutWidth,length:sourceLength});
      else if (side === 'bottom') pieces.push({width:sourceWidth,length:sourceLength-cutLength});
      else {
        // Disjoint rectangles when the cut starts at the source origin.
        if (sourceWidth>cutWidth) pieces.push({width:sourceWidth-cutWidth,length:cutLength});
        if (sourceLength>cutLength) pieces.push({width:sourceWidth,length:sourceLength-cutLength});
      }
      if (!pieces.length || pieces.some(p=>p.width<=0n || p.length<=0n)) {
        throw new DomainError('OFFCUT_REMAINDER_EMPTY', 409, 'المقاس الفعلي سابش قطعة مستطيلة قابلة للتخزين؛ سجل الجزء كهالك.');
      }
    }

    const sourceArea = irregular?BigInt(irregular.sourceAreaScaled):areaScaled(sourceWidth, sourceLength);
    const consumedArea = areaScaled(cutWidth, cutLength);
    for (const piece of pieces) piece.area=areaScaled(piece.width,piece.length);
    const remainderArea = pieces.reduce((sum,p)=>sum+p.area,0n);
    if (sourceArea <= 0n || consumedArea <= 0n || remainderArea >= sourceArea || consumedArea + remainderArea > sourceArea) {
      throw new DomainError('OFFCUT_AREA_INVALID', 409, 'مساحة القص أو الباقي خارج النطاق المحاسبي.');
    }
    const sourceValue = BigInt(record.book_value_piasters);
    const remainderValue = remainderArea === 0n ? 0n : (sourceValue * remainderArea + sourceArea / 2n) / sourceArea;
    const consumedValue = sourceValue - remainderValue;
    const confirmationId = randomUUID();
    let unallocatedValue=remainderValue;
    const remainderPieces=[];
    for (const [index,piece] of pieces.entries()) {
      const remainderOffcutId=randomUUID();
      const value=index===pieces.length-1 ? unallocatedValue : (remainderValue*piece.area+remainderArea/2n)/remainderArea;
      unallocatedValue-=value;
      remainderPieces.push({id:remainderOffcutId,widthMm:formatDimension(piece.width),lengthMm:formatDimension(piece.length),
        areaMm2:formatArea(piece.area),valuePiasters:value.toString()});
      const originType = record.cut_plan_id ? 'cut_plan' : 'workshop_order';
      const originId = record.cut_plan_id ?? record.workshop_order_id;
      const shape = { ...(record.shape ?? {}), dimensionUnit: 'mm', geometry: 'rectangle', sourceOffcutId: record.offcut_id,
        confirmedCut: { actualWidthMm: formatDimension(actualWidth), actualLengthMm: formatDimension(actualLength),
          actualRotation, remainderSide: side,
          ...(side === 'custom' ? { originXMm:formatDimension(piece.x), originYMm:formatDimension(piece.y), kerfMm:String(request.kerfMm ?? '0') } : {}) } };
      await tx.query(`
        INSERT INTO offcuts (id, material_id, origin_type, origin_id, width, length, thickness_mm, shape, remaining_area,
          book_value_piasters, quality, warehouse_id, status, created_at, version, operation_id, created_by, source_purchase_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,'usable',$11,'available',NOW(),1,$12,$13,$14)
      `, [remainderOffcutId, record.material_id, originType, originId, formatDimension(piece.width), formatDimension(piece.length),
        record.thickness_mm, JSON.stringify(shape), formatArea(piece.area), value.toString(), record.warehouse_id,
        index===0 ? actor.operationId : randomUUID(), actor.userId, record.source_purchase_id]);
    }
    const remainderOffcutId=remainderPieces[0]?.id ?? null;
    await tx.query("UPDATE offcut_allocations SET status='consumed' WHERE id=$1 AND status='reserved'", [allocationId]);
    const consumed = await tx.query("UPDATE offcuts SET status='consumed', version=version+1 WHERE id=$1 AND version=$2 AND status='reserved' RETURNING version",
      [record.offcut_id, record.version]);
    if (!consumed.rows[0]) throw new DomainError('OFFCUT_CUT_VERSION_CONFLICT', 409, 'حالة الباقي اتغيرت؛ أعد تحميل الأمر.');
    await tx.query(`
      INSERT INTO offcut_cut_confirmations (id, allocation_id, source_offcut_id, workshop_order_id, operation_id, confirmed_by,
        planned_width, planned_length, actual_width, actual_length, actual_rotation, remainder_disposition, remainder_side,
        remainder_offcut_id, consumed_area, remainder_area, consumed_value_piasters, remainder_value_piasters, reason, cost_status, confirmed_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,NOW())
    `, [confirmationId, allocationId, record.offcut_id, record.workshop_order_id, actor.operationId, actor.userId,
      record.planned_width, record.planned_length, formatDimension(actualWidth), formatDimension(actualLength), actualRotation,
      disposition, side, remainderOffcutId, formatArea(consumedArea), formatArea(remainderArea), consumedValue.toString(), remainderValue.toString(), reason,
      record.source_purchase_id ? 'pending' : 'not_applicable']);
    for (const [index,piece] of remainderPieces.entries()) await tx.query(`INSERT INTO offcut_cut_remainders
      (confirmation_id,offcut_id,position) VALUES ($1,$2,$3)`,[confirmationId,piece.id,index+1]);
    const differences = { planned_width_mm: formatDimension(plannedWidth), planned_length_mm: formatDimension(plannedLength),
      actual_width_mm: formatDimension(actualWidth), actual_length_mm: formatDimension(actualLength), actual_rotation: actualRotation,
      difference_width_mm: formatDimensionDelta(actualWidth - plannedWidth), difference_length_mm: formatDimensionDelta(actualLength - plannedLength) };
    await recordAudit(tx, actor, allocationId, {
      ...expected, ...(irregular?{manual_placement:irregular,irregular_residual_disposition:'scrap'}:{}), source_offcut_id: record.offcut_id, remainder_offcut_id: remainderOffcutId,
      remainder_width_mm: remainderPieces[0]?.widthMm ?? null,
      remainder_length_mm: remainderPieces[0]?.lengthMm ?? null, remainder_pieces:remainderPieces,
      consumed_area_mm2: formatArea(consumedArea), remainder_area_mm2: formatArea(remainderArea),
      consumed_value_piasters: consumedValue.toString(), remainder_value_piasters: remainderValue.toString(),
      cost_status: record.source_purchase_id ? 'pending' : 'not_applicable', source_purchase_id: record.source_purchase_id,
      difference_width_mm: differences.difference_width_mm, difference_length_mm: differences.difference_length_mm,
      entity_version: consumed.rows[0].version
    });
    return Object.freeze({ status: 'applied', duplicate: false, allocationId, remainderOffcutId,
      remainderDisposition: disposition, remainderWidthMm: remainderPieces[0]?.widthMm ?? null,
      remainderLengthMm: remainderPieces[0]?.lengthMm ?? null,
      remainderPieces:remainderPieces.map(({id,widthMm,lengthMm,areaMm2})=>({id,widthMm,lengthMm,areaMm2})),
      costStatus: record.source_purchase_id ? 'pending' : 'not_applicable', entityVersion: consumed.rows[0].version });
  });
}
