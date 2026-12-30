import test from 'node:test';
import { approveSyntheticWorkshopQuality } from '../helpers/synthetic-workshop-quality.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import {
  cancelWorkshopOrderWithSettlement,
  confirmWorkshopDelivery,
  startWorkshopSession,
  acceptWorkshopOrder,
  startWorkshopOrder
} from '../../src/workshop/work-order-service.mjs';
import {
  createQuickQuotation,
  presentQuotation,
  approveQuotationAndConvert
} from '../../src/workshop/quotation-approval-service.mjs';
import { collectSalesPayment } from '../../src/finance/sales-invoice-service.mjs';
import { applyPendingSqlMigrations } from '../../src/db/sql-migrations.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql',
  'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql',
  'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];

const TODAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
}).format(new Date());

async function seedWorld() {
  const db = new PGlite();
  for (const file of schemaFiles) {
    await db.exec(await readFile(resolve(root, 'db/design', file), 'utf8'));
  }
  await applyPendingSqlMigrations(db);
  const userId = randomUUID();
  const deviceId = randomUUID();
  const empId = randomUUID();
  const deptId = randomUUID();
  const clientId = randomUUID();
  const periodId = randomUUID();

  await db.query(`INSERT INTO departments (id,code,name,created_at,updated_at) VALUES ($1,'WK','Workshop',NOW(),NOW())`, [deptId]);
  await db.query(`INSERT INTO employees (id,department_id,employee_code,full_name,status,created_at,updated_at) VALUES ($1,$2,'E-1','Synthetic Worker','active',NOW(),NOW())`, [empId, deptId]);
  await db.query(`INSERT INTO users (id,employee_id,login,login_key,password_hash,status,created_at,updated_at) VALUES ($1,$2,'owner','owner','hash','active',NOW(),NOW())`, [userId, empId]);
  await db.query(`INSERT INTO devices (id,owner_user_id,app_code,platform,installation_id,status,approved_by,approved_at,created_at) VALUES ($1,$2,'web','web','dev-1','approved',$2,NOW(),NOW())`, [deviceId, userId]);
  await db.query(`INSERT INTO clients (id,client_code,name,status,created_at,updated_at) VALUES ($1,'C-1','عميل صناعي','active',NOW(),NOW())`, [clientId]);
  await db.query(`INSERT INTO accounting_periods (id,month,status,created_at) VALUES ($1,$2,'open',NOW())`, [periodId, TODAY.slice(0, 7)]);

  const accounts = [
    ['1001', 'Treasury Cash', 'asset', 'treasury_cash'],
    ['1200', 'Accounts Receivable', 'asset', 'accounts_receivable'],
    ['4000', 'Sales Revenue', 'revenue', 'sales_revenue'],
    ['2100', 'Sales Tax Payable', 'liability', 'sales_tax_payable']
  ];
  for (const [code, name, type, key] of accounts) {
    const accId = randomUUID();
    await db.query(`INSERT INTO accounts (id,code,name,account_type,active,created_at) VALUES ($1,$2,$3,$4,TRUE,NOW())`, [accId, code, name, type]);
    await db.query(`INSERT INTO account_mappings (id,mapping_key,account_id,approved,updated_by,updated_at) VALUES ($1,$2,$3,TRUE,$4,NOW())`, [randomUUID(), key, accId, userId]);
  }

  return { db, userId, deviceId, empId, clientId };
}

function adminActor(w, entityType, entityId, requiredPermission = 'finance.manage') {
  return {
    userId: w.userId,
    deviceId: w.deviceId,
    employeeId: w.empId,
    role: 'admin',
    appCode: 'web',
    permissionCodes: ['finance.manage', 'workshop.production'],
    requiredPermission,
    operationId: randomUUID(),
    entityType,
    entityId
  };
}

async function recordSyncOp(tx, actor) {
  await tx.query(`
    INSERT INTO sync_operations (operation_id,device_id,actor_id,entity_type,entity_id,schema_version,occurred_at,payload_hash,payload,state)
    VALUES ($1,$2,$3,$4,$5,1,NOW(),$6,'{}'::jsonb,'applied')
  `, [actor.operationId, actor.deviceId, actor.userId, actor.entityType, actor.entityId, 'b'.repeat(64)]);
  return actor;
}

function workerActor(w, entityId) {
  return {
    userId: w.userId,
    deviceId: w.deviceId,
    employeeId: w.empId,
    role: 'operations',
    appCode: 'web',
    permissionCodes: ['workshop.production'],
    requiredPermission: 'workshop.production',
    operationId: randomUUID(),
    entityType: 'workshop_order',
    entityId
  };
}

test('Stage 08 + 10: 10,000 EGP order with 7,000 EGP deposit — cancel BEFORE start refunds 7,000 and releases reserved offcut', async () => {
  const w = await seedWorld();
  try {
    const qId = randomUUID();
    await w.db.transaction(async (tx) => {
      await createQuickQuotation(tx, adminActor(w, 'quotation', qId), {
        clientId: w.clientId,
        displayNumber: 'Q-CANCEL-BEFORE',
        items: [{ description: 'لوح أكريليك تجريبي', quantity: 1, unitPricePiasters: 1_000_000 }]
      });
      await presentQuotation(tx, adminActor(w, 'quotation', qId), { quotationId: qId });
    });

    const converted = await w.db.transaction(async (tx) => {
      const act = await recordSyncOp(tx, adminActor(w, 'quotation', qId));
      return approveQuotationAndConvert(tx, act, {
        quotationId: qId,
        approvalDate: TODAY,
        depositAmountPiasters: 700_000
      });
    });
    assert.equal(converted.invoiceTotalPiasters, 1_000_000);
    assert.equal(converted.depositAmountPiasters, 700_000);
    assert.equal(converted.invoiceStatus, 'partially_paid');
    assert.ok(converted.depositReceiptNumber);

    // Reserve an offcut for this order
    const matId = randomUUID();
    const offcutId = randomUUID();
    await w.db.query(`INSERT INTO materials (id,code,name,unit,status,created_at,updated_at) VALUES ($1,'ACR-1','أكريليك','sheet','active',NOW(),NOW())`, [matId]);
    await w.db.query(`INSERT INTO offcuts (id,material_id,origin_type,origin_id,width,length,remaining_area,book_value_piasters,quality,status,created_at,operation_id)
      VALUES ($1,$2,'manual_import',$3,500,500,250000,10000,'usable','reserved',NOW(),$4)`, [offcutId, matId, randomUUID(), randomUUID()]);
    await w.db.query(`INSERT INTO offcut_allocations (id,offcut_id,workshop_order_id,quantity,status,operation_id,created_at)
      VALUES ($1,$2,$3,1,'reserved',$4,NOW())`, [randomUUID(), offcutId, converted.workOrderId, randomUUID()]);

    // Non-admin cannot cancel
    await assert.rejects(
      w.db.transaction((tx) => cancelWorkshopOrderWithSettlement(tx, workerActor(w, converted.workOrderId), {
        cancellationDate: TODAY,
        reason: 'محاولة غير مصرحة'
      })),
      (err) => err.code === 'WORKSHOP_FORBIDDEN'
    );

    const cancelOpId = randomUUID();
    const cancelled = await w.db.transaction((tx) =>
      cancelWorkshopOrderWithSettlement(tx, { ...adminActor(w, 'workshop_order', converted.workOrderId), operationId: cancelOpId }, {
        cancellationDate: TODAY,
        reason: 'طلب العميل قبل البدء'
      })
    );
    assert.equal(cancelled.phase, 'before_start');
    assert.equal(cancelled.refundedPiasters, 700_000);
    assert.equal(cancelled.retainedPiasters, 0);
    assert.equal(cancelled.releasedOffcutsCount, 1);

    // Offcut is released back to available
    const offcutStatus = (await w.db.query(`SELECT status FROM offcuts WHERE id=$1`, [offcutId])).rows[0].status;
    assert.equal(offcutStatus, 'available');

    // Treasury net balance is exactly 0 (+7,000 in, -7,000 refunded)
    const netTreasury = (await w.db.query(`SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS bal FROM treasury_entries WHERE status='posted'`)).rows[0].bal;
    assert.equal(netTreasury, '0');

    // Idempotent replay with same operationId returns duplicate:true without double refund
    const replay = await w.db.transaction((tx) =>
      cancelWorkshopOrderWithSettlement(tx, { ...adminActor(w, 'workshop_order', converted.workOrderId), operationId: cancelOpId }, {
        cancellationDate: TODAY,
        reason: 'طلب العميل قبل البدء'
      })
    );
    assert.equal(replay.duplicate, true);
  } finally {
    await w.db.close();
  }
});

test('Stage 10: 10,000 EGP order with 7,000 EGP paid — cancel AFTER start retains 7,000, refunds 0, waives remaining 3,000', async () => {
  const w = await seedWorld();
  try {
    const qId = randomUUID();
    await w.db.transaction(async (tx) => {
      await createQuickQuotation(tx, adminActor(w, 'quotation', qId), {
        clientId: w.clientId,
        displayNumber: 'Q-CANCEL-AFTER',
        items: [{ description: 'تصنيع خشب مخصص', quantity: 1, unitPricePiasters: 1_000_000 }]
      });
      await presentQuotation(tx, adminActor(w, 'quotation', qId), { quotationId: qId });
    });

    const converted = await w.db.transaction(async (tx) => {
      const act = await recordSyncOp(tx, adminActor(w, 'quotation', qId));
      return approveQuotationAndConvert(tx, act, {
        quotationId: qId,
        approvalDate: TODAY,
        depositExemptionReason: 'موافقة المالك بالبدء أولًا'
      });
    });
    assert.equal(converted.depositAmountPiasters, 0);
    assert.equal(converted.depositExemptionReason, 'موافقة المالك بالبدء أولًا');
    assert.equal(converted.invoiceStatus, 'issued');

    // Collect 7,000 EGP separately
    await w.db.transaction((tx) =>
      collectSalesPayment(tx, adminActor(w, 'payment', randomUUID()), {
        clientId: w.clientId,
        receivedDate: TODAY,
        amountPiasters: 700_000,
        allocations: [{ invoiceId: converted.invoiceId, amountPiasters: 700_000 }]
      })
    );

    // Start order & timer
    await w.db.transaction(async (tx) => {
      await acceptWorkshopOrder(tx, workerActor(w, converted.workOrderId));
      await startWorkshopOrder(tx, workerActor(w, converted.workOrderId));
      await startWorkshopSession(tx, workerActor(w, converted.workOrderId));
    });

    const cancelled = await w.db.transaction((tx) =>
      cancelWorkshopOrderWithSettlement(tx, adminActor(w, 'workshop_order', converted.workOrderId), {
        cancellationDate: TODAY,
        reason: 'إيقاف العميل بعد بدء القص'
      })
    );
    assert.equal(cancelled.phase, 'after_start');
    assert.equal(cancelled.refundedPiasters, 0);
    assert.equal(cancelled.retainedPiasters, 700_000);
    assert.equal(cancelled.waivedRemainingPiasters, 300_000);

    // Running timer ended cleanly
    const running = (await w.db.query(`SELECT COUNT(*)::int AS cnt FROM work_sessions WHERE workshop_order_id=$1 AND status='running'`, [converted.workOrderId])).rows[0].cnt;
    assert.equal(running, 0);

    // Treasury retains full 7,000 EGP
    const netTreasury = (await w.db.query(`SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS bal FROM treasury_entries WHERE status='posted'`)).rows[0].bal;
    assert.equal(netTreasury, '700000');

    // Invoice cancelled (remaining = 0)
    const invStatus = (await w.db.query(`SELECT status FROM invoices WHERE id=$1`, [converted.invoiceId])).rows[0].status;
    assert.equal(invStatus, 'cancelled');
  } finally {
    await w.db.close();
  }
});

test('Stage 10: delivery enforces mandatory quality photo when requested and prevents double delivery', async () => {
  const w = await seedWorld();
  try {
    const qId = randomUUID();
    await w.db.transaction(async (tx) => {
      await createQuickQuotation(tx, adminActor(w, 'quotation', qId), {
        clientId: w.clientId,
        displayNumber: 'Q-PHOTO',
        items: [{ description: 'علبة أكريليك', quantity: 2, unitPricePiasters: 50_000 }]
      });
      await presentQuotation(tx, adminActor(w, 'quotation', qId), { quotationId: qId });
    });
    const converted = await w.db.transaction(async (tx) => {
      const act = await recordSyncOp(tx, adminActor(w, 'quotation', qId));
      return approveQuotationAndConvert(tx, act, { quotationId: qId, approvalDate: TODAY, depositExemptionReason: 'موافقة اختبار التسليم' });
    });
    await w.db.query(`UPDATE workshop_orders SET status='ready' WHERE id=$1`, [converted.workOrderId]);

    // Quality approval is mandatory even when a caller requests an exemption.
    await assert.rejects(
      w.db.transaction((tx) => confirmWorkshopDelivery(tx, adminActor(w, 'workshop_order', converted.workOrderId, 'workshop.production'), {
        deliveredQuantity: '2',
        customerAccepted: true,
        requireQualityPhoto: false
      })),
      (err) => err.code === 'WORKSHOP_QUALITY_APPROVAL_REQUIRED'
    );

    const fileId = await approveSyntheticWorkshopQuality(w.db,
      adminActor(w, 'workshop_order', converted.workOrderId, 'workshop.production'));

    const delivered = await w.db.transaction((tx) => confirmWorkshopDelivery(tx, adminActor(w, 'workshop_order', converted.workOrderId, 'workshop.production'), {
      deliveredQuantity: '2',
      customerAccepted: true,
      evidenceFileId: fileId,
      requireQualityPhoto: true
    }));
    assert.equal(delivered.status, 'applied');
    assert.equal(delivered.evidenceFileId, fileId);

    // Double delivery rejected
    await assert.rejects(
      w.db.transaction((tx) => confirmWorkshopDelivery(tx, adminActor(w, 'workshop_order', converted.workOrderId, 'workshop.production'), {
        deliveredQuantity: '2',
        customerAccepted: true,
        evidenceFileId: fileId,
        requireQualityPhoto: true
      })),
      (err) => err.code === 'WORKSHOP_ORDER_NOT_READY'
    );
  } finally {
    await w.db.close();
  }
});
