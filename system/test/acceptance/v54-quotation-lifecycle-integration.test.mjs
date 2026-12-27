import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { applyPendingSqlMigrations } from '../../src/db/sql-migrations.mjs';
import {
  approveQuotationAndConvert,
  cloneQuotation,
  createQuickQuotation,
  presentQuotation,
  rejectQuotation,
  reviseQuotation,
  updateQuotationClient
} from '../../src/workshop/quotation-approval-service.mjs';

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
  const otherClientId = randomUUID();
  const materialId = randomUUID();

  await db.query(`INSERT INTO departments (id,code,name,created_at,updated_at) VALUES ($1,'WK','Workshop',NOW(),NOW())`, [deptId]);
  await db.query(`INSERT INTO employees (id,department_id,employee_code,full_name,status,created_at,updated_at) VALUES ($1,$2,'E-1','Synthetic Worker','active',NOW(),NOW())`, [empId, deptId]);
  await db.query(`INSERT INTO users (id,employee_id,login,login_key,password_hash,status,created_at,updated_at) VALUES ($1,$2,'owner','owner','hash','active',NOW(),NOW())`, [userId, empId]);
  await db.query(`INSERT INTO devices (id,owner_user_id,app_code,platform,installation_id,status,approved_by,approved_at,created_at) VALUES ($1,$2,'web','web','dev-1','approved',$2,NOW(),NOW())`, [deviceId, userId]);
  await db.query(`INSERT INTO clients (id,client_code,name,status,created_at,updated_at) VALUES ($1,'C-1','Synthetic Client','active',NOW(),NOW()), ($2,'C-2','Second Client','active',NOW(),NOW())`, [clientId, otherClientId]);
  await db.query(`INSERT INTO materials (id,code,name,unit,status,created_at,updated_at)
    VALUES ($1,'MAT-1','لوح تجريبي','sheet','active',NOW(),NOW())`, [materialId]);
  await db.query(`
    INSERT INTO material_prices (id, material_id, price_kind, price_piasters, unit, effective_from, approved_by, operation_id)
    VALUES ($1,$2,'reference',100000,'sheet',NOW(),$3,$4),
           ($5,$2,'actual',80000,'sheet',NOW(),$3,$6)
  `, [randomUUID(), materialId, userId, randomUUID(), randomUUID(), randomUUID()]);
  return { db, userId, deviceId, empId, clientId, otherClientId, materialId };
}

function adminActor(w, entityType, entityId, { appCode = 'web', role = 'admin', requiredPermission = 'finance.manage', operationId = randomUUID() } = {}) {
  return {
    userId: w.userId,
    deviceId: w.deviceId,
    employeeId: w.empId,
    role,
    appCode,
    permissionCodes: ['finance.manage', 'workshop.production'],
    requiredPermission,
    operationId,
    entityType,
    entityId
  };
}

test('V5.4 D065-D069: provisional draft without client, client edit only in draft, present/convert require client, reject keeps history, revision preserves original', async () => {
  const w = await seedWorld();
  try {
    const qId = randomUUID();
    const created = await w.db.transaction((tx) => createQuickQuotation(tx, adminActor(w, 'quotation', qId), {
      displayNumber: 'Q-DRAFT-1',
      items: [{ description: 'Synthetic item', quantity: 2, lineTotalPiasters: 100000 }]
    }));
    assert.equal(created.status, 'applied');
    const draftRow = (await w.db.query('SELECT client_id, status FROM quotations WHERE id=$1', [qId])).rows[0];
    assert.equal(draftRow.client_id, null);
    assert.equal(draftRow.status, 'draft');

    // D069: a client-less provisional draft cannot be presented.
    await assert.rejects(
      w.db.transaction((tx) => presentQuotation(tx, adminActor(w, 'quotation', qId), { quotationId: qId })),
      (err) => err.code === 'QUOTE_CLIENT_REQUIRED' && err.status === 409
    );

    // D065: client can be corrected while still a draft, with audit.
    const changedClientOp = randomUUID();
    const changed = await w.db.transaction((tx) => updateQuotationClient(
      tx,
      adminActor(w, 'quotation', qId, { operationId: changedClientOp }),
      { quotationId: qId, clientId: w.clientId }
    ));
    assert.equal(changed.status, 'applied');
    assert.equal(changed.clientId, w.clientId);
    const audit = (await w.db.query(
      "SELECT before_data, after_data FROM audit_log WHERE operation_id=$1 AND action='quotation.client_changed'",
      [changedClientOp]
    )).rows[0];
    assert.equal(audit.before_data.clientId, null);
    assert.equal(audit.after_data.clientId, w.clientId);

    // Presenting now succeeds.
    await w.db.transaction((tx) => presentQuotation(tx, adminActor(w, 'quotation', qId), { quotationId: qId }));
    assert.equal((await w.db.query('SELECT status FROM quotations WHERE id=$1', [qId])).rows[0].status, 'presented');
    await assert.rejects(
      w.db.transaction((tx) => approveQuotationAndConvert(tx, adminActor(w, 'quotation', qId), { quotationId: qId, approvalDate: TODAY })),
      (err) => err.code === 'QUOTE_DEPOSIT_EXEMPTION_REQUIRED' && err.status === 409
    );
    assert.equal((await w.db.query('SELECT COUNT(*)::int AS n FROM workshop_orders WHERE approved_quote_version_id IN (SELECT id FROM quote_versions WHERE quotation_id=$1)', [qId])).rows[0].n, 0);

    // D065: after sending, changing client requires a new revision instead of silent edit.
    await assert.rejects(
      w.db.transaction((tx) => updateQuotationClient(tx, adminActor(w, 'quotation', qId), {
        quotationId: qId,
        clientId: w.otherClientId
      })),
      (err) => err.code === 'QUOTE_REVISION_REQUIRED' && err.status === 409
    );

    // D068: customer rejection records reason and keeps quotation/items intact.
    const rejectOp = randomUUID();
    const rejected = await w.db.transaction((tx) => rejectQuotation(
      tx,
      adminActor(w, 'quotation', qId, { operationId: rejectOp }),
      { quotationId: qId, reason: 'السعر أعلى من الميزانية' }
    ));
    assert.equal(rejected.quotationStatus, 'rejected');
    assert.equal(rejected.rejectionReason, 'السعر أعلى من الميزانية');
    const rejectedRow = (await w.db.query(
      'SELECT status, rejection_reason, rejected_at FROM quotations WHERE id=$1',
      [qId]
    )).rows[0];
    assert.equal(rejectedRow.status, 'rejected');
    assert.equal(rejectedRow.rejection_reason, 'السعر أعلى من الميزانية');
    assert.ok(rejectedRow.rejected_at);
    const keptItems = (await w.db.query(
      'SELECT COUNT(*)::int AS c FROM quote_items qi JOIN quote_versions qv ON qv.id=qi.quote_version_id WHERE qv.quotation_id=$1',
      [qId]
    )).rows[0].c;
    assert.equal(keptItems, 1);
    // Rejecting an unknown/invalid reason is refused.
    await assert.rejects(
      w.db.transaction((tx) => rejectQuotation(tx, adminActor(w, 'quotation', qId), { quotationId: qId, reason: 'x' })),
      (err) => err.code === 'QUOTE_REJECT_INVALID'
    );

    // D067: revision creates a new draft version while keeping the rejected original.
    const revised = await w.db.transaction((tx) => reviseQuotation(
      tx,
      adminActor(w, 'quotation', qId),
      { quotationId: qId, validUntil: '2027-01-31' }
    ));
    assert.equal(revised.status, 'applied');
    assert.equal(revised.revisionVersion, 2);
    const versions = (await w.db.query(
      'SELECT version, status, valid_until::text AS valid_until FROM quote_versions WHERE quotation_id=$1 ORDER BY version',
      [qId]
    )).rows;
    assert.deepEqual(versions.map((v) => ({ version: v.version, status: v.status })), [
      { version: 1, status: 'superseded' },
      { version: 2, status: 'draft' }
    ]);
    const ledger = (await w.db.query(
      "SELECT status, rejection_reason, version FROM quotations WHERE id=$1",
      [qId]
    )).rows[0];
    assert.equal(ledger.status, 'draft');
    assert.equal(ledger.rejection_reason, null);
    assert.equal(ledger.version, 5);
    const v2Items = (await w.db.query(
      "SELECT description, quantity::text AS quantity, selling_price_piasters FROM quote_items qi JOIN quote_versions qv ON qv.id=qi.quote_version_id WHERE qv.quotation_id=$1 AND qv.version=2",
      [qId]
    )).rows;
    assert.equal(v2Items.length, 1);
    assert.equal(v2Items[0].description, 'Synthetic item');
    assert.equal(Number(v2Items[0].selling_price_piasters), 100000);
    // Revising a draft is refused.
    await assert.rejects(
      w.db.transaction((tx) => reviseQuotation(tx, adminActor(w, 'quotation', qId), { quotationId: qId })),
      (err) => err.code === 'QUOTE_STATE_INVALID'
    );

    // D069 at conversion: a presented quote missing its client must not auto-create a walk-in client.
    await w.db.transaction((tx) => presentQuotation(tx, adminActor(w, 'quotation', qId), { quotationId: qId }));
    assert.equal((await w.db.query('SELECT status FROM quotations WHERE id=$1', [qId])).rows[0].status, 'presented');
    await w.db.query('UPDATE quotations SET client_id=NULL WHERE id=$1', [qId]);
    await assert.rejects(
      w.db.transaction((tx) => approveQuotationAndConvert(tx, adminActor(w, 'quotation', qId), {
        quotationId: qId,
        approvalDate: TODAY
      })),
      (err) => err.code === 'QUOTE_CLIENT_REQUIRED' && err.status === 409
    );
  } finally {
    await w.db.close();
  }
});

test('V5.4 D066: cloning a quotation creates an independent draft with historical or current prices', async () => {
  const w = await seedWorld();
  try {
    const sourceId = randomUUID();
    const unifiedPricing = {
      products: [{
        id: 'prod-1',
        description: 'Synthetic unified product',
        quantity: 1,
        materials: [{
          materialId: w.materialId,
          referenceUnitPricePiasters: 100000,
          actualUnitCostPiasters: 80000
        }]
      }]
    };
    const created = await w.db.transaction((tx) => createQuickQuotation(tx, adminActor(w, 'quotation', sourceId), {
      clientId: w.clientId,
      displayNumber: 'Q-SOURCE-1',
      unifiedPricing
    }));
    assert.equal(created.itemsCount, 1);
    const sourceVersionId = (await w.db.query(
      'SELECT id FROM quote_versions WHERE quotation_id=$1 AND version=1',
      [sourceId]
    )).rows[0].id;

    // Simulate a later material price increase recorded as new effective prices.
    await w.db.query('UPDATE material_prices SET effective_to=NOW() WHERE material_id=$1', [w.materialId]);
    await w.db.query(`
      INSERT INTO material_prices (id, material_id, price_kind, price_piasters, unit, effective_from, approved_by, operation_id)
      VALUES ($1,$2,'reference',150000,'sheet',NOW(),$3,$4),
             ($5,$2,'actual',120000,'sheet',NOW(),$3,$6)
    `, [randomUUID(), w.materialId, w.userId, randomUUID(), randomUUID(), randomUUID()]);

    // D066 historical-price clone.
    const oldCloneId = randomUUID();
    const oldClone = await w.db.transaction((tx) => cloneQuotation(
      tx,
      adminActor(w, 'quotation', oldCloneId),
      { sourceQuotationId: sourceId, displayNumber: 'Q-CLONE-OLD', priceMode: 'old' }
    ));
    assert.equal(oldClone.priceMode, 'old');
    assert.equal(oldClone.usesHistoricalPrices, true);
    assert.equal(oldClone.lineTotalPiasters, created.lineTotalPiasters);
    const oldCloneRow = (await w.db.query(
      'SELECT status, cloned_from_id, client_id FROM quotations WHERE id=$1',
      [oldClone.quotationId]
    )).rows[0];
    assert.equal(oldCloneRow.status, 'draft');
    assert.equal(oldCloneRow.cloned_from_id, sourceId);
    assert.equal(oldCloneRow.client_id, w.clientId);
    const sourceAfter = (await w.db.query(
      'SELECT selling_price_piasters FROM quote_items WHERE quote_version_id=$1',
      [sourceVersionId]
    )).rows[0];
    assert.equal(Number(sourceAfter.selling_price_piasters), created.lineTotalPiasters);

    // D066 current-price clone re-prices from current active material_prices.
    const currentCloneId = randomUUID();
    const currentClone = await w.db.transaction((tx) => cloneQuotation(
      tx,
      adminActor(w, 'quotation', currentCloneId),
      { sourceQuotationId: sourceId, displayNumber: 'Q-CLONE-CURRENT', priceMode: 'current' }
    ));
    assert.equal(currentClone.priceMode, 'current');
    assert.equal(currentClone.usesHistoricalPrices, false);
    assert.ok(currentClone.lineTotalPiasters > created.lineTotalPiasters,
      `expected current-price clone to increase (${currentClone.lineTotalPiasters} > ${created.lineTotalPiasters})`);
    const clonedSnapshot = (await w.db.query(`
      SELECT cs.input_snapshot, cs.formula_version
      FROM quote_versions qv JOIN cost_snapshots cs ON cs.id=qv.selected_cost_snapshot_id
      WHERE qv.quotation_id=$1
    `, [currentClone.quotationId])).rows[0];
    assert.equal(clonedSnapshot.input_snapshot.priceMode, 'current');
    assert.equal(clonedSnapshot.input_snapshot.clonedFromQuotationId, sourceId);
    assert.equal(
      clonedSnapshot.input_snapshot.unifiedPricing.products[0].materials[0].referenceUnitPricePiasters,
      150000
    );

    // Duplicate display number is rejected; invalid price mode is rejected.
    await assert.rejects(
      w.db.transaction((tx) => cloneQuotation(tx, adminActor(w, 'quotation', randomUUID()), {
        sourceQuotationId: sourceId,
        displayNumber: 'Q-CLONE-OLD',
        priceMode: 'old'
      })),
      (err) => err.code === 'QUOTE_NUMBER_TAKEN'
    );
    await assert.rejects(
      w.db.transaction((tx) => cloneQuotation(tx, adminActor(w, 'quotation', randomUUID()), {
        sourceQuotationId: sourceId,
        displayNumber: 'Q-CLONE-BAD-MODE',
        priceMode: 'future'
      })),
      (err) => err.code === 'QUOTE_PRICE_MODE_INVALID'
    );
  } finally {
    await w.db.close();
  }
});
