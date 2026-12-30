import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import { createStockCountSession, approveStockCountAdjustment } from '../../src/finance/stock-count-service.mjs';

test('R21 stock count requires reason and current balance, posts once with audit', async () => {
  const { pg, adapter, meta } = await createSyntheticDemoDatabase();
  const admin = { userId: meta.adminUserId, role: 'admin', permissionCodes: ['finance.manage'] };
  const warehouseId = randomUUID(), materialId = randomUUID();
  const move = qty => pg.query(`INSERT INTO stock_movements(id,material_id,warehouse_id,movement_kind,quantity_delta,
    amount_piasters,source_type,source_id,operation_id,occurred_at,created_by)
    VALUES($1,$2,$3,'purchase',$4,0,'manual',$5,$6,NOW(),$7)`,
  [randomUUID(), materialId, warehouseId, qty, randomUUID(), randomUUID(), meta.adminUserId]);
  const balance = async () => Number((await pg.query('SELECT SUM(quantity_delta)::text AS qty FROM stock_movements WHERE material_id=$1 AND warehouse_id=$2', [materialId, warehouseId])).rows[0].qty);
  try {
    await pg.query("INSERT INTO warehouses(id,code,name,kind,active) VALUES($1,'R21-W','Synthetic','maintenance_stock',TRUE)", [warehouseId]);
    await pg.query("INSERT INTO materials(id,code,name,unit,status,created_at,updated_at) VALUES($1,'R21-C','Synthetic','piece','active',NOW(),NOW())", [materialId]);
    await move(10);
    const line = { materialId, observedQuantity: 7 };
    await assert.rejects(() => createStockCountSession(adapter, { ...admin, role: 'operations' }, { warehouseId, lines: [line] }), { code: 'STOCK_COUNT_FORBIDDEN' });
    await assert.rejects(() => createStockCountSession(adapter, admin, { warehouseId, lines: [line,line] }), { code: 'STOCK_COUNT_INVALID' });
    const old = await createStockCountSession(adapter, admin, { warehouseId, lines: [line] });
    await assert.rejects(() => approveStockCountAdjustment(adapter, admin, old.id), { code: 'STOCK_COUNT_REASON_REQUIRED' });
    await move(2);
    await assert.rejects(() => approveStockCountAdjustment(adapter, admin, old.id, { reason: 'Reviewed' }), { code: 'STOCK_COUNT_STALE' });
    assert.equal(await balance(), 12);
    const current = await createStockCountSession(adapter, admin, { warehouseId, lines: [line] });
    assert.equal((await approveStockCountAdjustment(adapter, admin, current.id, { reason: 'Reviewed' })).adjustmentsPosted, 1);
    assert.equal((await approveStockCountAdjustment(adapter, admin, current.id, { reason: 'Reviewed' })).duplicate, true);
    assert.equal(await balance(), 7);
    assert.equal((await pg.query("SELECT COUNT(*)::int AS n FROM audit_log WHERE entity_id=$1 AND action='inventory.stock_count.posted'", [current.id])).rows[0].n, 1);
  } finally { await pg.close(); }
});
