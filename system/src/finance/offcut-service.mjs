import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { ensureOpenAccountingPeriod } from './open-period.mjs';
import { allocateWorkshopOffcutCost } from './workshop-material-service.mjs';
import { cutRegion, regionContainsRing, rectangleRing } from '../workshop/cut-geometry.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MONEY_MAX = 9_223_372_036_854_775_807n;
const DIMENSION_SCALE = 1_000_000n;

function requireAdmin(actor) {
  if (!actor || actor.role !== 'admin' || actor.requiredPermission !== 'finance.manage'
      || !UUID_RE.test(actor.userId ?? '') || !UUID_RE.test(actor.operationId ?? '') || !UUID_RE.test(actor.entityId ?? '')) {
    throw new DomainError('OFFCUT_FORBIDDEN', 403, 'إدارة بواقي الألواح متاحة للأدمن المعتمد فقط.');
  }
}

function requireAdapter(db) {
  if (!db || typeof db.transaction !== 'function') throw new TypeError('offcut database adapter requires transaction(callback)');
}

function uuid(value, field) {
  if (!UUID_RE.test(value ?? '')) throw new DomainError('OFFCUT_INPUT_INVALID', 400, 'بيانات الباقي محتاجة مراجعة.', { fieldNames: [field] });
  return value;
}

function text(value, field, { required = false, max = 200 } = {}) {
  if (value === undefined || value === null) {
    if (required) throw new DomainError('OFFCUT_INPUT_INVALID', 400, 'بيانات الباقي محتاجة مراجعة.', { fieldNames: [field] });
    return null;
  }
  if (typeof value !== 'string' || value.trim().length < (required ? 2 : 1) || value.length > max) {
    throw new DomainError('OFFCUT_INPUT_INVALID', 400, 'بيانات الباقي محتاجة مراجعة.', { fieldNames: [field] });
  }
  return value.trim();
}

function dimension(value, field) {
  if (typeof value !== 'string') throw new DomainError('OFFCUT_DIMENSION_INVALID', 400, 'الأبعاد لازم تتكتب بالمليمتر لحد ست خانات عشرية.', { fieldNames: [field] });
  const match = /^(0|[1-9]\d{0,11})(?:\.(\d{1,6}))?$/.exec(value);
  if (!match) throw new DomainError('OFFCUT_DIMENSION_INVALID', 400, 'الأبعاد لازم تتكتب بالمليمتر لحد ست خانات عشرية.', { fieldNames: [field] });
  const scaled = BigInt(match[1]) * DIMENSION_SCALE + BigInt((match[2] ?? '').padEnd(6, '0') || '0');
  if (scaled <= 0n) throw new DomainError('OFFCUT_DIMENSION_INVALID', 400, 'كل ضلع لازم يكون أكبر من صفر.', { fieldNames: [field] });
  return scaled;
}

function formatDimension(value) {
  const whole = value / DIMENSION_SCALE;
  const fraction = (value % DIMENSION_SCALE).toString().padStart(6, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

function formatArea(areaScaled) {
  const whole = areaScaled / 100_000_000n;
  const fraction = (areaScaled % 100_000_000n).toString().padStart(8, '0');
  return `${whole}.${fraction}`;
}

function money(value) {
  let amount;
  if (Number.isSafeInteger(value) && value >= 0) amount = BigInt(value);
  else if (typeof value === 'string' && /^(0|[1-9]\d{0,18})$/.test(value)) amount = BigInt(value);
  else throw new DomainError('OFFCUT_VALUE_INVALID', 400, 'قيمة الباقي لازم تتسجل بالقروش كرقم صحيح.');
  if (amount <= 0n || amount > MONEY_MAX) throw new DomainError('OFFCUT_VALUE_REQUIRED', 400, 'الباقي لازم يحتفظ بتكلفته الأصلية الموجبة.');
  return amount;
}

async function recordAudit(tx, actor, action, entityType, entityId, afterData) {
  await tx.query(`
    INSERT INTO audit_log (id, actor_id, operation_id, action, entity_type, entity_id, occurred_at, after_data)
    VALUES ($1,$2,$3,$4,$5,$6,NOW(),$7::jsonb)
  `, [randomUUID(), actor.userId, actor.operationId, action, entityType, entityId, JSON.stringify(afterData)]);
}

function sameStoredRequest(stored, expected, actor) {
  return stored?.id === actor.entityId && Object.entries(expected).every(([key, value]) => stored[key] === value);
}

function normalizeOutline(points,width,length) {
  if (!Array.isArray(points) || points.length<3 || points.length>100) throw new DomainError('OFFCUT_OUTLINE_INVALID',400,'حدد حدود الرسم بثلاث نقاط على الأقل.');
  const coordinate=(v)=>{
    const s=typeof v==='number'&&Number.isFinite(v)?String(v):v;
    return typeof s==='string' && /^0(?:\.0{1,6})?$/.test(s) ? 0n : dimension(s,'outlineMm');
  };
  const p=points.map(point=>{
    if (!Array.isArray(point) || point.length!==2) throw new DomainError('OFFCUT_OUTLINE_INVALID',400,'كل نقطة لازم تحتوي على إحداثيين.');
    const x=coordinate(point[0]), y=coordinate(point[1]);
    if (x>width || y>length) throw new DomainError('OFFCUT_OUTLINE_INVALID',400,'نقاط الرسم لازم تكون داخل المقاسات.');
    return [x,y];
  });
  const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const on=(a,b,c)=>cross(a,b,c)===0n && c[0]>= (a[0]<b[0]?a[0]:b[0]) && c[0]<= (a[0]>b[0]?a[0]:b[0])
    && c[1]>= (a[1]<b[1]?a[1]:b[1]) && c[1]<= (a[1]>b[1]?a[1]:b[1]);
  const intersects=(a,b,c,d)=>{
    const x=cross(a,b,c),y=cross(a,b,d),z=cross(c,d,a),w=cross(c,d,b);
    return (x*y<0n && z*w<0n) || on(a,b,c) || on(a,b,d) || on(c,d,a) || on(c,d,b);
  };
  let twiceArea=0n;
  for (let i=0;i<p.length;i++) {
    const a=p[i],b=p[(i+1)%p.length];
    if (a[0]===b[0] && a[1]===b[1]) throw new DomainError('OFFCUT_OUTLINE_INVALID',400,'الرسم فيه نقطتان متطابقتان.');
    twiceArea+=a[0]*b[1]-b[0]*a[1];
    for (let j=i+1;j<p.length;j++) {
      if (j===i+1 || (i===0 && j===p.length-1)) continue;
      if (intersects(a,b,p[j],p[(j+1)%p.length])) throw new DomainError('OFFCUT_OUTLINE_INVALID',400,'حدود الرسم لا يصح أن تتقاطع.');
    }
  }
  if (twiceArea<0n) twiceArea=-twiceArea;
  const area=(twiceArea+10_000n)/20_000n;
  if (area<=0n) throw new DomainError('OFFCUT_OUTLINE_INVALID',400,'مساحة الرسم غير صالحة.');
  return {points:p.map(([x,y])=>[formatDimension(x),formatDimension(y)]),area};
}

// Conservative containment: touching the outline is rejected for manual reuse.
export function validateManualIrregularPlacement(shape,width,length,requiredWidth,requiredLength,placement,version) {
  if(shape?.geometry!=='irregular'||shape.reviewRequired!==false||!Array.isArray(shape.outlineMm)||
    placement?.confirmed!==true||placement.outlineVersion!==version)
    throw new DomainError('OFFCUT_OUTLINE_REVIEW_REQUIRED',409,'راجع الرسم واعتمد موضع القص على نسخته الحالية.');
  const w=dimension(width,'width'),l=dimension(length,'length'),rw=dimension(requiredWidth,'requiredWidthMm'),rl=dimension(requiredLength,'requiredLengthMm');
  const coord=v=>typeof v==='string'&&/^0(?:\.0{1,6})?$/.test(v)?0n:dimension(v,'position');
  const x=coord(placement.xMm),y=coord(placement.yMm), outline=normalizeOutline(shape.outlineMm,w,l);
  if(shape.holesMm?.length) {
    const region=cutRegion(shape.outlineMm,shape.holesMm,Number(width),Number(length));
    if(!regionContainsRing(region,rectangleRing({x:placement.xMm,y:placement.yMm,width:requiredWidth,length:requiredLength})))
      throw new DomainError('OFFCUT_OUTLINE_DOES_NOT_FIT',409,'القطعة تتداخل مع فتحة أو خارج الرسم.');
    outline.area=BigInt(region.area2)*50_000_000n;
  }
  const poly=outline.points.map(p=>p.map(coord)), rect=[[x,y],[x+rw,y],[x+rw,y+rl],[x,y+rl]];
  const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const between=(a,b,c)=>c>= (a<b?a:b)&&c<= (a>b?a:b);
  const on=(a,b,c)=>cross(a,b,c)===0n&&between(a[0],b[0],c[0])&&between(a[1],b[1],c[1]);
  const intersects=(a,b,c,d)=>{const p=cross(a,b,c),q=cross(a,b,d),r=cross(c,d,a),s=cross(c,d,b);
    return p*q<0n&&r*s<0n||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b);};
  const inside=p=>{let winding=0;for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length];
    if(on(a,b,p))return false;
    if(a[1]<=p[1]&&b[1]>p[1]&&cross(a,b,p)>0n)winding++;
    if(a[1]>p[1]&&b[1]<=p[1]&&cross(a,b,p)<0n)winding--;
  }return winding!==0;};
  if(x+rw>w||y+rl>l||rect.some(p=>!inside(p))||poly.some((a,i)=>rect.some((b,j)=>
    intersects(a,poly[(i+1)%poly.length],b,rect[(j+1)%4]))))
    throw new DomainError('OFFCUT_OUTLINE_DOES_NOT_FIT',409,'القطعة لازم تقع بالكامل داخل حدود الرسم الفعلية.');
  return {xMm:formatDimension(x),yMm:formatDimension(y),outlineVersion:version,confirmed:true,sourceAreaScaled:outline.area.toString()};
}

export async function createManualOffcut(db, actor, request) {
  requireAdmin(actor); requireAdapter(db);
  const allowed = new Set(['materialId', 'warehouseId', 'widthMm', 'lengthMm', 'thicknessMm', 'bookValuePiasters', 'quality', 'reason', 'color', 'orientation', 'sourcePurchaseId', 'sourceQuantity','geometry','outlineMm','holesMm','workshopOrderId']);
  if (!request || typeof request !== 'object' || Object.keys(request).some((key) => !allowed.has(key))) {
    throw new DomainError('OFFCUT_INPUT_INVALID', 400, 'بيانات الباقي ناقصة أو فيها حقول غير معروفة.');
  }
  const materialId = uuid(request?.materialId, 'materialId');
  const warehouseId = uuid(request?.warehouseId, 'warehouseId');
  const width = dimension(request?.widthMm, 'widthMm');
  const length = dimension(request?.lengthMm, 'lengthMm');
  const requestedThickness = request?.thicknessMm == null || request.thicknessMm === '' ? null : dimension(request.thicknessMm, 'thicknessMm');
  const bookValue = money(request?.bookValuePiasters);
  const sourcePurchaseId = request.sourcePurchaseId == null || request.sourcePurchaseId === '' ? null : uuid(request.sourcePurchaseId, 'sourcePurchaseId');
  const workshopOrderId=request.workshopOrderId ? uuid(request.workshopOrderId,'workshopOrderId') : null;
  if (workshopOrderId && !sourcePurchaseId) throw new DomainError('OFFCUT_SOURCE_REQUIRED',400,'اربط شراء المصدر بباقي أمر الورشة.');
  const sourceQuantity = request.sourceQuantity == null || request.sourceQuantity === '' ? null : request.sourceQuantity;
  if ((sourcePurchaseId && (typeof sourceQuantity !== 'string' || !/^(0|[1-9]\d{0,13})(?:\.\d{1,4})?$/.test(sourceQuantity)))
      || (!sourcePurchaseId && sourceQuantity !== null)) {
    throw new DomainError('OFFCUT_SOURCE_QUANTITY_INVALID', 400, 'اربط الباقي بشراء الورشة وحدد كمية المصدر بدقة، أو اترك الاثنين فارغين.');
  }
  const quality = request?.quality ?? 'usable';
  if (!['usable', 'limited'].includes(quality)) throw new DomainError('OFFCUT_QUALITY_INVALID', 400, 'الباقي اليدوي لازم يكون صالحًا أو محدود الصلاحية.');
  const reason = text(request?.reason, 'reason', { required: true, max: 500 });
  const color = text(request?.color, 'color', { max: 80 });
  const orientation = text(request?.orientation, 'orientation', { max: 80 });
  const geometry=request.geometry ?? 'rectangle';
  if (!['rectangle','irregular'].includes(geometry) || (geometry==='rectangle' && request.outlineMm != null)) {
    throw new DomainError('OFFCUT_OUTLINE_INVALID',400,'حدد شكل الباقي الصحيح.');
  }
  const outline=geometry==='irregular' && request.outlineMm != null ? normalizeOutline(request.outlineMm,width,length) : null;
  const region=request.holesMm!=null?cutRegion(request.outlineMm,request.holesMm,Number(request.widthMm),Number(request.lengthMm)):null;
  if(region&&geometry!=='irregular') throw new DomainError('OFFCUT_OUTLINE_INVALID',400,'الفتحات تخص الرسم غير المنتظم.');
  if(region&&outline) outline.area=BigInt(region.area2)*50_000_000n;
  const needsReview=geometry==='irregular';
  const expected = { material_id: materialId, warehouse_id: warehouseId, width: formatDimension(width), length: formatDimension(length),
    thickness_mm: requestedThickness === null ? null : formatDimension(requestedThickness),
    book_value_piasters: bookValue.toString(), quality: needsReview ? 'review' : quality, reason, color, orientation,
    source_purchase_id: sourcePurchaseId, source_quantity: sourcePurchaseId ? sourceQuantity : null,
    ...(workshopOrderId ? {workshop_order_id:workshopOrderId} : {}),
    ...(needsReview ? {geometry,requested_quality:quality,outline_json:JSON.stringify(outline?.points ?? null)} : {}) };
  return db.transaction(async (tx) => {
    const prior = (await tx.query(`
      SELECT id, material_id, warehouse_id, width::text AS width, length::text AS length,
             book_value_piasters::text AS book_value_piasters, quality, source_purchase_id
      FROM offcuts WHERE operation_id=$1
    `, [actor.operationId])).rows[0];
    if (prior) {
      const audit = (await tx.query("SELECT after_data FROM audit_log WHERE operation_id=$1 AND action='inventory.offcut.create'", [actor.operationId])).rows[0]?.after_data;
      const stored = { ...prior, width: formatDimension(dimension(prior.width, 'width')), length: formatDimension(dimension(prior.length, 'length')), ...(audit ?? {}) };
      if (!sameStoredRequest(stored, expected, actor)) throw new DomainError('OFFCUT_OPERATION_ID_REUSED', 409, 'معرّف إدخال الباقي مستخدم بتفاصيل مختلفة.');
      return Object.freeze({ status: 'applied', duplicate: true, offcutId: prior.id, entityVersion: 1 });
    }
    const material = await tx.query("SELECT id, thickness::text AS thickness FROM materials WHERE id=$1 AND status='active' FOR SHARE", [materialId]);
    if (!material.rows[0]) throw new DomainError('OFFCUT_MATERIAL_INACTIVE', 409, 'الخامة غير نشطة أو مش موجودة.');
    if (workshopOrderId) {
      const order=await tx.query(`SELECT wo.id FROM workshop_orders wo JOIN quote_items qi ON qi.quote_version_id=wo.approved_quote_version_id
        JOIN item_components ic ON ic.quote_item_id=qi.id WHERE wo.id=$1 AND ic.material_id=$2
        AND wo.status IN ('in_progress','quality_review','ready','delivered','cancelled') LIMIT 1 FOR SHARE OF wo`,[workshopOrderId,materialId]);
      if (!order.rows[0]) throw new DomainError('OFFCUT_ORDER_MISMATCH',409,'الخامة مش ضمن أمر الورشة المحدد.');
    }
    const catalogThickness = material.rows[0].thickness === null ? null : dimension(material.rows[0].thickness, 'material.thickness');
    if (catalogThickness !== null && requestedThickness !== null && catalogThickness !== requestedThickness) {
      throw new DomainError('OFFCUT_THICKNESS_MISMATCH', 409, 'السُمك المسجل لا يطابق سُمك الخامة في الكتالوج.');
    }
    const thickness = requestedThickness ?? catalogThickness;
    const warehouse = await tx.query("SELECT id FROM warehouses WHERE id=$1 AND kind='offcuts' AND active=TRUE FOR SHARE", [warehouseId]);
    if (!warehouse.rows[0]) throw new DomainError('OFFCUT_WAREHOUSE_INVALID', 409, 'اختار مخزن بواقي نشطًا.');
    const areaScaled = needsReview ? (outline?.area ?? 0n) : (width * length + 5_000n) / 10_000n;
    if ((!needsReview && areaScaled <= 0n) || areaScaled >= 10n ** 24n) throw new DomainError('OFFCUT_AREA_INVALID', 400, 'مساحة الباقي خارج الحد المسموح.');
    const area = formatArea(areaScaled);
    const shape = { dimensionUnit:'mm',geometry:needsReview ? 'irregular' : 'rectangle',color,orientation,
      ...(needsReview ? {outlineMm:outline?.points ?? null,holesMm:region?.holesMm??[],reviewRequired:true} : {}) };
    await tx.query(`
      INSERT INTO offcuts (id, material_id, origin_type, origin_id, width, length, thickness_mm, shape, remaining_area,
        book_value_piasters, quality, warehouse_id, status, created_at, version, operation_id, created_by, source_purchase_id)
      VALUES ($1,$2,$15,$16,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$14,NOW(),1,$3,$12,$13)
    `, [actor.entityId, materialId, actor.operationId, formatDimension(width), formatDimension(length),
      thickness === null ? null : formatDimension(thickness), JSON.stringify(shape), area, bookValue.toString(), needsReview ? 'review' : quality, warehouseId, actor.userId, sourcePurchaseId,needsReview ? 'review' : 'available',
      workshopOrderId ? 'workshop_order' : 'manual_import',workshopOrderId ?? actor.operationId]);
    if (sourcePurchaseId) await allocateWorkshopOffcutCost(tx, { actor, purchaseId: sourcePurchaseId, materialId, offcutId: actor.entityId,
      sourceQuantity, amountPiasters: bookValue.toString(), reason,workshopOrderId });
    await recordAudit(tx, actor, 'inventory.offcut.create', 'offcut', actor.entityId, { ...expected, dimension_unit: 'mm' });
    return Object.freeze({ status: 'applied', duplicate: false, offcutId: actor.entityId, areaSquareMm: area,
      sourcePurchaseId, bookValuePiasters: bookValue.toString(), entityVersion: 1 });
  });
}

// Irregular pieces remain in review and never enter rectangular automatic reservations.
export async function reviewOffcutOutline(db,actor,request) {
  requireAdmin(actor); requireAdapter(db);
  const offcutId=uuid(request?.offcutId,'offcutId');
  if (actor.entityId!==offcutId || !Number.isSafeInteger(request?.expectedVersion) || request.expectedVersion<1)
    throw new DomainError('OFFCUT_INPUT_INVALID',400,'راجع معرّف الباقي ونسخته.');
  const reason=text(request.reason,'reason',{required:true,max:500});
  return db.transaction(async tx=>{
    const row=(await tx.query(`SELECT id,width::text AS width,length::text AS length,remaining_area::text AS area,shape,status,version FROM offcuts
      WHERE id=$1 FOR UPDATE`,[offcutId])).rows[0];
    if (!row || row.status!=='review' || row.shape?.reviewRequired!==true || !['irregular','rectangle'].includes(row.shape?.geometry) || row.version!==request.expectedVersion)
      throw new DomainError('OFFCUT_REVIEW_CONFLICT',409,'الباقي اتغير أو مش في المراجعة.');
    const outline=normalizeOutline(request.outlineMm,dimension(row.width,'width'),dimension(row.length,'length'));
    const holes=request.holesMm??row.shape.holesMm??[];
    if(row.shape.cutPlanId) {
      const original=cutRegion(row.shape.outlineMm,row.shape.holesMm??[],Number(row.width),Number(row.length));
      const proposed=cutRegion(request.outlineMm,holes,Number(row.width),Number(row.length));
      if(JSON.stringify(original.outlineMm)!==JSON.stringify(proposed.outlineMm)||JSON.stringify(original.holesMm)!==JSON.stringify(proposed.holesMm)||proposed.area2/2!==Number(row.area))
        throw new DomainError('OFFCUT_REVIEW_GEOMETRY_CHANGED',409,'الرسم مرتبط بتسوية مرحلة؛ لا تغيره دون تسوية تصحيح مستقلة.');
    }
    if(row.shape.geometry==='rectangle') {
      const w=Number(row.width),l=Number(row.length),r=cutRegion(request.outlineMm,holes,w,l);
      if(holes.length||r.area2!==2*w*l) throw new DomainError('OFFCUT_OUTLINE_INVALID',400,'راجع حدود المستطيل قبل الإتاحة.');
    }
    if(holes.length) {const r=cutRegion(request.outlineMm,holes,Number(row.width),Number(row.length));outline.area=BigInt(r.area2)*50_000_000n;}
    const shape={...row.shape,outlineMm:outline.points,holesMm:holes,reviewRequired:false};
    const updated=(await tx.query(`UPDATE offcuts SET shape=$2::jsonb,remaining_area=$3,quality=$4,status='available',version=version+1
      WHERE id=$1 RETURNING version`,[offcutId,JSON.stringify(shape),formatArea(outline.area),row.shape.geometry==='rectangle'?'usable':'limited'])).rows[0];
    await recordAudit(tx,actor,'inventory.offcut.outline.review','offcut',offcutId,{outlineMm:outline.points,holesMm:holes,reason,version:updated.version});
    return {status:'applied',entityVersion:updated.version,details:{offcutId}};
  });
}

function fits(requiredWidth, requiredLength, offcutWidth, offcutLength, allowRotation) {
  const direct = requiredWidth <= offcutWidth && requiredLength <= offcutLength;
  const rotated = allowRotation && requiredLength <= offcutWidth && requiredWidth <= offcutLength;
  return direct || rotated;
}

export async function reserveOffcut(db, actor, request) {
  requireAdmin(actor); requireAdapter(db);
  const offcutId = uuid(request?.offcutId, 'offcutId');
  const workshopOrderId = uuid(request?.workshopOrderId, 'workshopOrderId');
  const requiredWidth = dimension(request?.requiredWidthMm, 'requiredWidthMm');
  const requiredLength = dimension(request?.requiredLengthMm, 'requiredLengthMm');
  const requiredThickness = request?.requiredThicknessMm == null || request.requiredThicknessMm === ''
    ? null : dimension(request.requiredThicknessMm, 'requiredThicknessMm');
  if (request?.allowRotation !== undefined && typeof request.allowRotation !== 'boolean') {
    throw new DomainError('OFFCUT_ROTATION_INVALID', 400, 'اختيار تدوير اللوح لازم يكون نعم أو لا.');
  }
  const allowRotation = request?.allowRotation === true;
  if(request.manualPlacement!=null&&allowRotation) throw new DomainError('OFFCUT_ROTATION_INVALID',400,'القص اليدوي يحافظ على اتجاه العميل.');
  if (!Number.isSafeInteger(request?.expectedVersion) || request.expectedVersion < 1) {
    throw new DomainError('OFFCUT_VERSION_INVALID', 400, 'نسخة الباقي مطلوبة قبل الحجز.');
  }
  const cutPlanId = request?.cutPlanId == null ? null : uuid(request.cutPlanId, 'cutPlanId');
  const expected = { offcut_id: offcutId, workshop_order_id: workshopOrderId, cut_plan_id: cutPlanId,
    required_width_mm: formatDimension(requiredWidth), required_length_mm: formatDimension(requiredLength), allow_rotation: allowRotation,
    required_thickness_mm: requiredThickness === null ? null : formatDimension(requiredThickness), expected_version: request.expectedVersion,
    ...(request.manualPlacement?{manual_placement_request:request.manualPlacement}:{}) };
  return db.transaction(async (tx) => {
    const prior = (await tx.query(`
      SELECT id, offcut_id, workshop_order_id, cut_plan_id, status FROM offcut_allocations WHERE operation_id=$1
    `, [actor.operationId])).rows[0];
    if (prior) {
      const audit = (await tx.query("SELECT after_data FROM audit_log WHERE operation_id=$1 AND action='inventory.offcut.reserve'", [actor.operationId])).rows[0]?.after_data;
      const stored = { ...prior, ...(audit ?? {}) };
      if (!sameStoredRequest(stored, expected, actor)) throw new DomainError('OFFCUT_OPERATION_ID_REUSED', 409, 'معرّف حجز الباقي مستخدم بتفاصيل مختلفة.');
      return Object.freeze({ status: 'applied', duplicate: true, allocationId: prior.id, offcutId, entityVersion: audit?.entity_version ?? null });
    }
    const offcut = (await tx.query(`
      SELECT id, material_id, width::text AS width, length::text AS length, thickness_mm::text AS "thicknessMm",
             shape, quality, status, version, warehouse_id
      FROM offcuts WHERE id=$1 FOR UPDATE
    `, [offcutId])).rows[0];
    if (!offcut || offcut.status !== 'available') throw new DomainError('OFFCUT_UNAVAILABLE', 409, 'الباقي لم يعد متاحًا؛ راجع البدائل المتاحة قبل تغيير السعر.');
    if (offcut.version !== request.expectedVersion) throw new DomainError('OFFCUT_VERSION_CONFLICT', 409, 'الباقي اتغير؛ حدّث القائمة قبل الحجز.');
    let manualPlacement=null;
    if(request.manualPlacement) {
      if(offcut.quality!=='limited'||offcut.shape?.dimensionUnit!=='mm') throw new DomainError('OFFCUT_SHAPE_UNSUPPORTED',409,'الباقي غير معتمد للمراجعة اليدوية.');
      manualPlacement=validateManualIrregularPlacement(offcut.shape,offcut.width,offcut.length,formatDimension(requiredWidth),formatDimension(requiredLength),request.manualPlacement,offcut.version);
    } else if (offcut.quality !== 'usable' || offcut.shape?.dimensionUnit !== 'mm' || offcut.shape?.geometry !== 'rectangle') {
      throw new DomainError('OFFCUT_SHAPE_UNSUPPORTED', 409, 'الباقي محدود أو أبعاده غير معتمدة للحجز الآلي.');
    }
    if (requiredThickness !== null && (offcut.thicknessMm === null || dimension(offcut.thicknessMm, 'offcut.thicknessMm') !== requiredThickness)) {
      throw new DomainError('OFFCUT_THICKNESS_MISMATCH', 409, 'سُمك الباقي لا يطابق سُمك الجزء المطلوب.');
    }
    const width = dimension(offcut.width, 'offcut.width'); const length = dimension(offcut.length, 'offcut.length');
    if (!fits(requiredWidth, requiredLength, width, length, allowRotation)) throw new DomainError('OFFCUT_DOES_NOT_FIT', 409, 'المقاس المطلوب لا يدخل في الباقي بالأبعاد المعتمدة.');
    if (cutPlanId) {
      const plan = await tx.query(`
        SELECT cp.id FROM cut_plans cp JOIN cut_sheets cs ON cs.cut_plan_id=cp.id
        WHERE cp.id=$1 AND cp.workshop_order_id=$2 AND cp.status IN ('proposed','selected') AND cs.material_id=$3
        LIMIT 1 FOR SHARE OF cp
      `, [cutPlanId, workshopOrderId, offcut.material_id]);
      if (!plan.rows[0]) throw new DomainError('OFFCUT_ORDER_MATERIAL_MISMATCH', 409, 'خامة الباقي لا تطابق خامة خطة القص والأمر.');
    } else {
      const order = await tx.query(`
        SELECT wo.id FROM workshop_orders wo
        JOIN quote_items qi ON qi.quote_version_id=wo.approved_quote_version_id
        JOIN item_components ic ON ic.quote_item_id=qi.id AND ic.material_id=$2
        JOIN quote_versions qv ON qv.id=wo.approved_quote_version_id AND qv.status='approved'
        WHERE wo.id=$1 AND wo.status IN ('approved','queued','in_progress','quality_review','ready')
        LIMIT 1 FOR SHARE OF wo
      `, [workshopOrderId, offcut.material_id]);
      if (!order.rows[0]) throw new DomainError('OFFCUT_ORDER_MATERIAL_MISMATCH', 409, 'الأمر غير مفتوح أو خامة الباقي مش ضمن مكوناته المعتمدة.');
    }
    const warehouse = await tx.query("SELECT id FROM warehouses WHERE id=$1 AND kind='offcuts' AND active=TRUE FOR SHARE", [offcut.warehouse_id]);
    if (!warehouse.rows[0]) throw new DomainError('OFFCUT_WAREHOUSE_INVALID', 409, 'مخزن البواقي غير نشط.');
    await tx.query(`
      INSERT INTO offcut_allocations (id, offcut_id, cut_plan_id, workshop_order_id, planned_width, planned_length,
        allow_rotation, quantity, status, operation_id, created_at,manual_placement)
      VALUES ($1,$2,$3,$4,$5,$6,$7,1,'reserved',$8,NOW(),$9::jsonb)
    `, [actor.entityId, offcutId, cutPlanId, workshopOrderId, formatDimension(requiredWidth), formatDimension(requiredLength),
      allowRotation, actor.operationId,manualPlacement?JSON.stringify(manualPlacement):null]);
    const updated = await tx.query(`
      UPDATE offcuts SET status='reserved', version=version+1 WHERE id=$1 AND version=$2 AND status='available'
      RETURNING version
    `, [offcutId, offcut.version]);
    if (!updated.rows[0]) throw new DomainError('OFFCUT_VERSION_CONFLICT', 409, 'الباقي اتغير قبل الحفظ؛ حدّث القائمة.');
    await recordAudit(tx, actor, 'inventory.offcut.reserve', 'offcut_allocation', actor.entityId, { ...expected, entity_version: updated.rows[0].version });
    return Object.freeze({ status: 'applied', duplicate: false, allocationId: actor.entityId, offcutId, entityVersion: updated.rows[0].version });
  });
}

export async function releaseOffcutReservation(db, actor, request) {
  requireAdmin(actor); requireAdapter(db);
  const allocationId = uuid(request?.allocationId, 'allocationId');
  const reason = text(request?.reason, 'reason', { required: true, max: 500 });
  return db.transaction(async (tx) => {
    if(!actor.planRelease&&(await tx.query("SELECT 1 FROM workshop_cut_plan_sources WHERE allocation_id=$1 AND status='reserved'",[allocationId])).rows[0])
      throw new DomainError('OFFCUT_PLAN_RESERVED',409,'حرر الحجز من إصدار مخطط القص نفسه.');
    const priorAudit = (await tx.query("SELECT after_data FROM audit_log WHERE operation_id=$1 AND action='inventory.offcut.release'", [actor.operationId])).rows[0]?.after_data;
    if (priorAudit) {
      if (priorAudit.allocation_id !== allocationId || priorAudit.reason !== reason) throw new DomainError('OFFCUT_OPERATION_ID_REUSED', 409, 'معرّف تحرير الحجز مستخدم بتفاصيل مختلفة.');
      return Object.freeze({ status: 'applied', duplicate: true, allocationId, entityVersion: priorAudit.entity_version ?? null });
    }
    const allocation = (await tx.query(`
      SELECT oa.id, oa.offcut_id, oa.status AS allocation_status, o.status AS offcut_status, o.version
      FROM offcut_allocations oa JOIN offcuts o ON o.id=oa.offcut_id WHERE oa.id=$1 FOR UPDATE OF oa,o
    `, [allocationId])).rows[0];
    if (!allocation || allocation.allocation_status !== 'reserved' || allocation.offcut_status !== 'reserved') {
      throw new DomainError('OFFCUT_RESERVATION_NOT_ACTIVE', 409, 'الحجز غير نشط أو سبق استهلاكه؛ ما اتغيرش شيء.');
    }
    await tx.query("UPDATE offcut_allocations SET status='released' WHERE id=$1 AND status='reserved'", [allocationId]);
    const updated = await tx.query("UPDATE offcuts SET status='available', version=version+1 WHERE id=$1 AND status='reserved' RETURNING version", [allocation.offcut_id]);
    if (!updated.rows[0]) throw new DomainError('OFFCUT_VERSION_CONFLICT', 409, 'حالة الباقي اتغيرت؛ لم يتم تحرير الحجز.');
    await recordAudit(tx, actor, 'inventory.offcut.release', 'offcut_allocation', allocationId, {
      allocation_id: allocationId, offcut_id: allocation.offcut_id, reason, entity_version: updated.rows[0].version
    });
    return Object.freeze({ status: 'applied', duplicate: false, allocationId, entityVersion: updated.rows[0].version });
  });
}

export async function sellOffcutAndDeposit(db, actor, request) {
  requireAdmin(actor); requireAdapter(db);
  if (actor.entityType !== 'offcut_sale') throw new DomainError('OFFCUT_SALE_ENTITY_INVALID', 400, 'نوع العملية لازم يكون بيع باقي.');
  const allowed = new Set(['offcutId', 'expectedVersion', 'amountPiasters', 'receivedDate', 'method', 'reason']);
  if (!request || typeof request !== 'object' || Array.isArray(request)
      || Object.keys(request).some((key) => !allowed.has(key))) {
    throw new DomainError('OFFCUT_SALE_INPUT_INVALID', 400, 'بيانات بيع الباقي غير صالحة.');
  }
  const offcutId = uuid(request.offcutId, 'offcutId');
  if (!Number.isSafeInteger(request.expectedVersion) || request.expectedVersion < 1) throw new DomainError('OFFCUT_VERSION_INVALID', 400, 'نسخة الباقي مطلوبة قبل البيع.');
  const amount = money(request.amountPiasters);
  const reason = text(request.reason, 'reason', { required: true, max: 500 });
  const method = request.method ?? 'cash';
  if (!['cash', 'bank', 'cib', 'other'].includes(method)) throw new DomainError('OFFCUT_SALE_METHOD_INVALID', 400, 'طريقة التحصيل غير مدعومة.');
  const date = request.receivedDate;
  const parsedDate = typeof date === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)
    ? new Date(`${date}T00:00:00.000Z`) : null;
  if (!parsedDate || !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
    throw new DomainError('OFFCUT_SALE_DATE_INVALID', 400, 'تاريخ التحصيل غير صالح.');
  }
  return db.transaction(async (tx) => {
    const prior = (await tx.query(`SELECT id, offcut_id, sold_for_piasters::text AS amount, receipt_id, treasury_entry_id
      FROM offcut_sales WHERE operation_id=$1 FOR UPDATE`, [actor.operationId])).rows[0];
    if (prior) {
      const audit = (await tx.query("SELECT after_data FROM audit_log WHERE operation_id=$1 AND action='inventory.offcut.sold'", [actor.operationId])).rows[0]?.after_data ?? {};
      if (prior.id !== actor.entityId || prior.offcut_id !== offcutId || prior.amount !== amount.toString()
          || audit.reason !== reason || audit.method !== method || audit.receivedDate !== date) {
        throw new DomainError('OFFCUT_OPERATION_ID_REUSED', 409, 'معرّف عملية البيع مستخدم بتفاصيل مختلفة.');
      }
      return Object.freeze({ status: 'applied', duplicate: true, saleId: prior.id, receiptId: prior.receipt_id,
        treasuryEntryId: prior.treasury_entry_id, entityVersion: 1 });
    }
    const offcut = (await tx.query(`SELECT id, status, version, book_value_piasters::text AS book_value
      FROM offcuts WHERE id=$1 FOR UPDATE`, [offcutId])).rows[0];
    if (!offcut || offcut.status !== 'available' || offcut.version !== request.expectedVersion) {
      throw new DomainError('OFFCUT_UNAVAILABLE', 409, 'الباقي غير متاح أو تغير؛ حدّث القائمة قبل البيع.');
    }
    const period = { id: await ensureOpenAccountingPeriod(tx, date, actor?.userId) };
    async function account(key, type) {
      const row = (await tx.query(`SELECT a.id, a.account_type FROM account_mappings m JOIN accounts a ON a.id=m.account_id
        WHERE m.mapping_key=$1 AND m.approved=TRUE AND a.active=TRUE FOR SHARE OF m,a`, [key])).rows[0];
      if (!row || row.account_type !== type) throw new DomainError('FINANCE_ACCOUNT_MAPPING_REQUIRED', 409, `تعيين حساب ${key} معتمد مطلوب قبل البيع.`);
      return row.id;
    }
    const cashId = await account('treasury_cash', 'asset');
    const inventoryId = await account('inventory_materials', 'asset');
    const bookValue = BigInt(offcut.book_value);
    const gainId = amount > bookValue ? await account('inventory_disposal_gain', 'revenue') : null;
    const lossId = amount < bookValue ? await account('inventory_disposal_loss', 'expense') : null;
    const receivedAt = `(($5::date::timestamp + time '12:00') AT TIME ZONE 'Africa/Cairo')`;
    const receiptId = randomUUID(); const treasuryEntryId = randomUUID();
    await tx.query(`INSERT INTO treasury_entries
      (id,direction,kind,amount_piasters,source_type,source_id,operation_id,occurred_at,posted_by,status)
      VALUES ($1,'in','offcut_sale',$2,'offcut_sale',$3,$4,${receivedAt},$6,'posted')`,
    [treasuryEntryId, amount.toString(), actor.entityId, actor.operationId, date, actor.userId]);
    await tx.query(`INSERT INTO receipts
      (id,treasury_entry_id,document_number,payer,method,amount_piasters,received_at,received_by,operation_id)
      VALUES ($1,$2,NULL,$3,$4,$5,(($6::date::timestamp + time '12:00') AT TIME ZONE 'Africa/Cairo'),$7,$8)`,
    [receiptId, treasuryEntryId, `بيع باقي ${offcutId}`, method, amount.toString(), date, actor.userId, actor.operationId]);
    const sale = await tx.query(`INSERT INTO offcut_sales
      (id,offcut_id,sold_for_piasters,book_value_piasters,receipt_id,treasury_entry_id,operation_id,sold_at,sold_by,reason)
      VALUES ($1,$2,$3,$4,$5,$6,$7,(($8::date::timestamp + time '12:00') AT TIME ZONE 'Africa/Cairo'),$9,$10) RETURNING id`,
    [actor.entityId, offcutId, amount.toString(), bookValue.toString(), receiptId, treasuryEntryId, actor.operationId, date, actor.userId, reason]);
    if (!sale.rows[0]) throw new DomainError('OFFCUT_SALE_FAILED', 409, 'لم يكتمل تسجيل بيع الباقي.');
    const lines = [{ accountId: cashId, debit: amount, credit: 0n }];
    if (bookValue > 0n) lines.push({ accountId: inventoryId, debit: 0n, credit: bookValue });
    if (amount > bookValue) lines.push({ accountId: gainId, debit: 0n, credit: amount - bookValue });
    if (bookValue > amount) lines.push({ accountId: lossId, debit: bookValue - amount, credit: 0n });
    if (lines.reduce((sum, line) => sum + line.debit, 0n) !== lines.reduce((sum, line) => sum + line.credit, 0n)) {
      throw new DomainError('JOURNAL_NOT_BALANCED', 409, 'قيد بيع الباقي غير متوازن.');
    }
    const journalId = randomUUID();
    await tx.query(`INSERT INTO journal_entries (id,period_id,source_type,source_id,event_id,status,occurred_at,posted_at,posted_by,description)
      VALUES ($1,$2,'offcut_sale',$3,$4,'posted',(($5::date::timestamp + time '12:00') AT TIME ZONE 'Africa/Cairo'),
        (($5::date::timestamp + time '12:00') AT TIME ZONE 'Africa/Cairo'),$6,$7)`,
    [journalId, period.id, actor.entityId, actor.operationId, date, actor.userId, `Offcut sale ${offcutId}`]);
    for (const line of lines) await tx.query(`INSERT INTO journal_lines
      (id,journal_entry_id,account_id,cost_center_id,debit_piasters,credit_piasters,description)
      VALUES ($1,$2,$3,NULL,$4,$5,$6)`,
    [randomUUID(), journalId, line.accountId, line.debit.toString(), line.credit.toString(), `Offcut sale ${offcutId}`]);
    const updated = await tx.query("UPDATE offcuts SET status='sold',version=version+1 WHERE id=$1 AND status='available' AND version=$2 RETURNING version",
      [offcutId, request.expectedVersion]);
    if (!updated.rows[0]) throw new DomainError('OFFCUT_VERSION_CONFLICT', 409, 'الباقي تغير أثناء البيع؛ ألغيت المعاملة.');
    await recordAudit(tx, actor, 'inventory.offcut.sold', 'offcut_sale', actor.entityId, {
      offcutId, amountPiasters: amount.toString(), bookValuePiasters: bookValue.toString(), method, receivedDate: date,
      reason, receiptId, treasuryEntryId, entityVersion: updated.rows[0].version
    });
    return Object.freeze({ status: 'applied', duplicate: false, saleId: actor.entityId, offcutId,
      receiptId, treasuryEntryId, amountPiasters: amount.toString(), bookValuePiasters: bookValue.toString(),
      entityVersion: updated.rows[0].version });
  });
}
