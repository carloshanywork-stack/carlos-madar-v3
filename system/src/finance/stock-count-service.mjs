import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requireFinanceAdmin(principal) {
  if (!principal || principal.role !== 'admin' || !UUID_RE.test(principal.userId ?? '')
      || !Array.isArray(principal.permissionCodes) || !principal.permissionCodes.includes('finance.manage')) {
    throw new DomainError('STOCK_COUNT_FORBIDDEN', 403, 'الجرد والتسوية المخزنية متاحان لأدمن المالية فقط.');
  }
}

function invalid(message, field) {
  throw new DomainError('STOCK_COUNT_INVALID', 400, message, field ? { fieldNames: [field] } : undefined);
}

async function runInTx(db, callback) {
  if (typeof db.transaction === 'function') return db.transaction(callback);
  await db.query('BEGIN');
  try {
    const out = await callback(db);
    await db.query('COMMIT');
    return out;
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {});
    throw err;
  }
}

export async function listStockCounts(db, principal, { limit = 40 } = {}) {
  requireFinanceAdmin(principal);
  const bounded = Math.max(1, Math.min(100, Number(limit) || 40));
  const countsRes = await db.query(`
    SELECT sc.id, sc.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
           sc.counted_at, sc.status, sc.counted_by, sc.approved_by,
           (SELECT COUNT(*)::int FROM stock_count_lines l WHERE l.stock_count_id = sc.id) AS line_count
    FROM stock_counts sc
    JOIN warehouses w ON w.id = sc.warehouse_id
    ORDER BY sc.counted_at DESC
    LIMIT $1
  `, [bounded]);

  const ids = countsRes.rows.map((r) => r.id);
  const linesRes = ids.length
    ? await db.query(`
        SELECT l.id, l.stock_count_id, l.material_id, m.code AS material_code, m.name AS material_name,
               l.offcut_id, l.expected_quantity::float AS expected_quantity,
               l.observed_quantity::float AS observed_quantity,
               (l.observed_quantity - COALESCE(l.expected_quantity, 0))::float AS variance_quantity,
               l.reason
        FROM stock_count_lines l
        LEFT JOIN materials m ON m.id = l.material_id
        WHERE l.stock_count_id = ANY($1::uuid[])
        ORDER BY l.id ASC
      `, [ids])
    : { rows: [] };

  const linesByCount = new Map();
  for (const line of linesRes.rows) {
    const list = linesByCount.get(line.stock_count_id) ?? [];
    list.push(line);
    linesByCount.set(line.stock_count_id, list);
  }

  return Object.freeze({
    counts: countsRes.rows.map((row) => ({
      ...row,
      counted_at: new Date(row.counted_at).toISOString(),
      lines: linesByCount.get(row.id) ?? []
    }))
  });
}

export async function createStockCountSession(db, principal, input) {
  requireFinanceAdmin(principal);
  const warehouseId = input?.warehouseId;
  const lines = input?.lines;
  const operationId = UUID_RE.test(input?.operationId ?? '') ? input.operationId : randomUUID();

  if (!UUID_RE.test(warehouseId ?? '')) invalid('معرّف المخزن غير صالح.', 'warehouseId');
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > 500) {
    invalid('يجب إضافة سطر جرد واحد على الأقل.', 'lines');
  }

  return runInTx(db, async (tx) => {
    const existing = await tx.query('SELECT id, status FROM stock_counts WHERE operation_id = $1', [operationId]);
    if (existing.rows[0]) {
      return Object.freeze({ id: existing.rows[0].id, status: existing.rows[0].status, duplicate: true });
    }
    const wh = await tx.query('SELECT id FROM warehouses WHERE id = $1', [warehouseId]);
    if (!wh.rows[0]) throw new DomainError('WAREHOUSE_NOT_FOUND', 404, 'المخزن غير موجود.');

    const countId = randomUUID();
    await tx.query(`
      INSERT INTO stock_counts (id, warehouse_id, counted_at, status, counted_by, operation_id)
      VALUES ($1, $2, NOW(), 'counted', $3, $4)
    `, [countId, warehouseId, principal.userId, operationId]);

    const summary = [];
    const counted = new Set();
    for (const [idx, line] of lines.entries()) {
      const materialId = UUID_RE.test(line?.materialId ?? '') ? line.materialId : null;
      const offcutId = UUID_RE.test(line?.offcutId ?? '') ? line.offcutId : null;
      if ((materialId === null) === (offcutId === null)) {
        invalid(`السطر ${idx + 1}: حدد خامة أو باقٍ واحد فقط.`, `lines.${idx}`);
      }
      const key = materialId ?? offcutId;
      if (counted.has(key)) invalid('الخامة أو الباقي مكرر في نفس الجرد.', `lines.${idx}`);
      counted.add(key);
      const observedQty = Number(line?.observedQuantity);
      if (!Number.isFinite(observedQty) || observedQty < 0) {
        invalid(`السطر ${idx + 1}: الكمية الفعلية يجب أن تكون رقمًا غير سالب.`, `lines.${idx}.observedQuantity`);
      }
      let expectedQty = 0;
      if (materialId) {
        const balRes = await tx.query(`
          SELECT COALESCE(SUM(quantity_delta), 0)::float AS qty
          FROM stock_movements
          WHERE warehouse_id = $1 AND material_id = $2
        `, [warehouseId, materialId]);
        expectedQty = Number(balRes.rows[0]?.qty ?? 0);
      } else {
        const offRes = await tx.query('SELECT status FROM offcuts WHERE id = $1', [offcutId]);
        if (!offRes.rows[0]) invalid(`السطر ${idx + 1}: الباقي غير موجود.`, `lines.${idx}.offcutId`);
        expectedQty = offRes.rows[0].status === 'available' ? 1 : 0;
      }
      const variance = Number((observedQty - expectedQty).toFixed(4));
      const lineId = randomUUID();
      await tx.query(`
        INSERT INTO stock_count_lines (id, stock_count_id, material_id, offcut_id, expected_quantity, observed_quantity, reason)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `, [lineId, countId, materialId, offcutId, expectedQty, observedQty, typeof line?.reason === 'string' ? line.reason.trim().slice(0, 240) : null]);
      summary.push({ id: lineId, materialId, offcutId, expectedQuantity: expectedQty, observedQuantity: observedQty, varianceQuantity: variance });
    }

    return Object.freeze({ id: countId, warehouseId, status: 'counted', duplicate: false, lines: summary });
  });
}

export async function approveStockCountAdjustment(db, principal, countId, { reason } = {}) {
  requireFinanceAdmin(principal);
  if (!UUID_RE.test(countId ?? '')) invalid('معرّف جلسة الجرد غير صالح.', 'countId');

  return runInTx(db, async (tx) => {
    const countRes = await tx.query(
      'SELECT id, warehouse_id, status FROM stock_counts WHERE id = $1 FOR UPDATE',
      [countId]
    );
    const sc = countRes.rows[0];
    if (!sc) throw new DomainError('STOCK_COUNT_NOT_FOUND', 404, 'جلسة الجرد غير موجودة.');
    if (sc.status === 'posted' || sc.status === 'approved') {
      return Object.freeze({ id: countId, status: sc.status, duplicate: true, adjustmentsPosted: 0 });
    }
    if (sc.status !== 'counted') {
      throw new DomainError('STOCK_COUNT_INVALID_STATE', 409, 'لا يمكن اعتماد جلسة جرد غير مكتملة العدّ.');
    }

    const linesRes = await tx.query(`
      SELECT id, material_id, offcut_id, expected_quantity::float AS expected_qty,
             observed_quantity::float AS observed_qty, reason
      FROM stock_count_lines
      WHERE stock_count_id = $1
    `, [countId]);

    if (linesRes.rows.some(l => Number(l.observed_qty) !== Number(l.expected_qty))
        && (typeof reason !== 'string' || reason.trim().length < 3 || reason.length > 500)) {
      throw new DomainError('STOCK_COUNT_REASON_REQUIRED', 400, 'اكتب سبب اعتماد فرق الجرد.');
    }
    // Reject a stale count before posting any adjustment. Lock in stable order.
    for (const line of [...linesRes.rows].sort((a,b) => String(a.material_id ?? a.offcut_id).localeCompare(String(b.material_id ?? b.offcut_id)))) {
      if (line.material_id) {
        await tx.query('SELECT id FROM materials WHERE id=$1 FOR UPDATE', [line.material_id]);
        const balance = (await tx.query('SELECT COALESCE(SUM(quantity_delta),0)::text AS qty FROM stock_movements WHERE warehouse_id=$1 AND material_id=$2',
          [sc.warehouse_id,line.material_id])).rows[0].qty;
        if (Number(balance).toFixed(4) !== Number(line.expected_qty).toFixed(4))
          throw new DomainError('STOCK_COUNT_STALE', 409, 'رصيد المخزون اتغير بعد العد. اعمل جرد جديد قبل الاعتماد.');
      } else if (line.offcut_id && Number(line.observed_qty) !== Number(line.expected_qty)) {
        throw new DomainError('STOCK_COUNT_OFFCUT_REVIEW_REQUIRED', 409, 'فرق الباقي يحتاج تسوية مستقلة قبل اعتماد الجرد.');
      }
    }

    let adjustmentsPosted = 0;
    const movements = [];
    for (const line of linesRes.rows) {
      const variance = Number((Number(line.observed_qty) - Number(line.expected_qty ?? 0)).toFixed(4));
      if (variance === 0 || !line.material_id) continue;
      const moveId = randomUUID();
      await tx.query(`
        INSERT INTO stock_movements (id, material_id, warehouse_id, movement_kind, quantity_delta, amount_piasters, source_type, source_id, operation_id, occurred_at, created_by)
        VALUES ($1, $2, $3, 'adjustment', $4, 0, 'stock_count', $5, $6, NOW(), $7)
      `, [moveId, line.material_id, sc.warehouse_id, variance, countId, randomUUID(), principal.userId]);
      adjustmentsPosted += 1;
      movements.push({ movementId: moveId, materialId: line.material_id, quantityDelta: variance });
    }

    await tx.query(`
      UPDATE stock_counts SET status = 'posted', approved_by = $2 WHERE id = $1
    `, [countId, principal.userId]);

    await tx.query(`
      INSERT INTO audit_log (id, actor_id, device_id, operation_id, action, entity_type, entity_id, occurred_at, before_data, after_data)
      VALUES ($1, $2, $3, $4, 'inventory.stock_count.posted', 'stock_count', $5, NOW(), $6::jsonb, $7::jsonb)
    `, [
      randomUUID(), principal.userId, principal.deviceId ?? null, randomUUID(), countId,
      JSON.stringify({ status: sc.status }),
      JSON.stringify({ status: 'posted', adjustmentsPosted, reason: reason || null, movements })
    ]);

    return Object.freeze({ id: countId, status: 'posted', duplicate: false, adjustmentsPosted, movements });
  });
}
