import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { applyPendingSqlMigrations } from '../../src/db/sql-migrations.mjs';
import {
  advanceCashCustody,
  consumeMaterialCustody,
  createInventoryMaterial,
  createMaintenanceWarehouse,
  createInventoryPurchase,
  issueMaterialCustody,
  openCustodyAccount,
  returnCashCustody,
  returnMaterialCustody,
  setReferenceMaterialPrice
} from '../../src/finance/inventory-custody-service.mjs';
import { getInventoryOverview } from '../../src/finance/inventory-query-service.mjs';
import { getV3OperationRegistry } from '../../src/sync/v3-operation-dispatcher.mjs';
import { requestPostStockValuation } from '../../src/finance/stock-valuation-service.mjs';
import { exerciseCustodyCashUi } from '../helpers/exercise-custody-cash-ui.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql',
  'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql',
  'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];

function actor(userId, entityId = randomUUID(), operationId = randomUUID(), role = 'admin') {
  return { userId, entityId, operationId, role, requiredPermission: 'finance.manage' };
}

async function seedDatabase() {
  const db = new PGlite();
  for (const file of schemaFiles) await db.exec(await readFile(resolve(root, 'db/design', file), 'utf8'));
  const ids = {
    admin: randomUUID(), employee: randomUUID(), client: randomUUID(), cycle: randomUUID(), order: randomUUID(),
    centralWarehouse: randomUUID(), wire: randomUUID(), connector: randomUUID(), tool: randomUUID(), costCenter: randomUUID()
  };
  await db.query(`INSERT INTO users (id, login, login_key, password_hash, status, created_at, updated_at)
    VALUES ($1,'inventory.test.admin','inventory.test.admin','synthetic-only','active',NOW(),NOW())`, [ids.admin]);
  await db.query(`INSERT INTO employees (id, employee_code, full_name, status, created_at, updated_at)
    VALUES ($1,'REP-INV-01','Synthetic Inventory Rep','active',NOW(),NOW())`, [ids.employee]);
  await db.query(`INSERT INTO clients (id, client_code, name, status, created_at, updated_at)
    VALUES ($1,'INV-CLIENT','Synthetic Inventory Client','active',NOW(),NOW())`, [ids.client]);
  await db.query(`INSERT INTO maintenance_cycles (id, client_id, month, status, created_at)
    VALUES ($1,$2,'2026-12','open',NOW())`, [ids.cycle, ids.client]);
  await db.query(`INSERT INTO maintenance_orders (id, cycle_id, status, created_at)
    VALUES ($1,$2,'in_progress',NOW())`, [ids.order, ids.cycle]);
  await db.query(`INSERT INTO warehouses (id, code, name, kind, active)
    VALUES ($1,'MAINT-STORE','Maintenance store','maintenance_stock',TRUE)`, [ids.centralWarehouse]);
  for (const [id, code, name, unit] of [
    [ids.wire, 'WIRE-M', 'Wire', 'meter'], [ids.connector, 'CONN-PC', 'Connector', 'piece'], [ids.tool, 'TOOL-PC', 'Returnable tool', 'piece']
  ]) {
    await db.query(`INSERT INTO materials (id, code, name, unit, status, created_at, updated_at)
      VALUES ($1,$2,$3,$4,'active',NOW(),NOW())`, [id, code, name, unit]);
  }
  await db.query('INSERT INTO cost_centers (id, code, name, active) VALUES ($1,\'MAINT\',\'Maintenance\',TRUE)', [ids.costCenter]);
  for (const month of ['2026-12', '2027-01']) {
    await db.query('INSERT INTO accounting_periods (id, month, status, created_at) VALUES ($1,$2,\'open\',NOW())', [randomUUID(), month]);
  }

  const accountIds = {
    treasury: randomUUID(), advance: randomUUID(), inventory: randomUUID(), maintenanceExpense: randomUUID()
  };
  for (const [id, code, name, type] of [
    [accountIds.treasury, 'CASH', 'Operating cash', 'asset'],
    [accountIds.advance, 'EMP_ADV', 'Employee custody advances', 'asset'],
    [accountIds.inventory, 'INV_MAT', 'Inventory materials', 'asset'],
    [accountIds.maintenanceExpense, 'MAINT_MAT_EXP', 'Maintenance material consumption', 'expense']
  ]) {
    await db.query('INSERT INTO accounts (id, code, name, account_type, active, created_at) VALUES ($1,$2,$3,$4,TRUE,NOW())', [id, code, name, type]);
  }
  for (const [mappingKey, accountId] of [
    ['treasury_cash', accountIds.treasury], ['employee_custody_advances', accountIds.advance],
    ['inventory_materials', accountIds.inventory], ['maintenance_material_consumption', accountIds.maintenanceExpense]
  ]) {
    await db.query('INSERT INTO account_mappings (id, mapping_key, account_id, approved, updated_at) VALUES ($1,$2,$3,TRUE,NOW())', [randomUUID(), mappingKey, accountId]);
  }
  await db.query(`
    INSERT INTO treasury_entries (id, direction, kind, amount_piasters, source_type, source_id, operation_id, occurred_at, status)
    VALUES ($1,'in','synthetic_opening_fund',5000,'test',$2,$3,NOW(),'posted')
  `, [randomUUID(), randomUUID(), randomUUID()]);
  await applyPendingSqlMigrations(db);
  return { db, ids, accountIds };
}

function purchaseActor(adminId, id = randomUUID(), operationId = randomUUID()) {
  return actor(adminId, id, operationId);
}

test('latest purchase revalues remaining stock without rewriting prior issues or reference prices', async (t) => {
  const { db, ids } = await seedDatabase(); t.after(() => db.close());
  await db.query(`INSERT INTO treasury_entries (id,direction,kind,amount_piasters,source_type,source_id,operation_id,occurred_at,status)
    VALUES ($1,'in','synthetic',1000000,'test',$2,$3,NOW(),'posted')`, [randomUUID(),randomUUID(),randomUUID()]);
  const account = randomUUID();
  await openCustodyAccount(db, actor(ids.admin,account), { employeeId:ids.employee, kind:'material' });
  await setReferenceMaterialPrice(db, actor(ids.admin), { materialId:ids.tool, unit:'piece', pricePiasters:110000, reason:'Approved reference' });
  const buy = async (quantity, unitCostPiasters, who=actor(ids.admin)) => createInventoryPurchase(db, who, {
    warehouseId:ids.centralWarehouse, purchaseDate:'2026-12-14', paidFrom:'treasury',
    lines:[{ materialId:ids.tool, quantity, unit:'piece', unitCostPiasters }]
  });
  const issue = async (who=actor(ids.admin)) => issueMaterialCustody(db, who, {
    custodyAccountId:account, warehouseId:ids.centralWarehouse, materialId:ids.tool, quantity:'1', movementDate:'2026-12-14'
  });
  await buy('2',100000); const first = await issue(); assert.equal(first.amountPiasters,'100000');
  const purchase = actor(ids.admin); await buy('1',140000,purchase); await buy('1',140000,purchase);
  const adjustment = (await db.query(`SELECT quantity::text AS qty,previous_piasters::text AS old,new_piasters::text AS next,
    delta_piasters::text AS delta,posting_status FROM stock_valuation_adjustments WHERE source_id=$1`,[purchase.entityId])).rows;
  assert.deepEqual(adjustment,[{qty:'2.0000',old:'240000',next:'280000',delta:'40000',posting_status:'pending_mapping'}]);
  const second = await issue(); assert.equal(second.amountPiasters,'140000');
  const lower = actor(ids.admin); await buy('1',80000,lower);
  assert.equal((await db.query('SELECT delta_piasters::text AS delta FROM stock_valuation_adjustments WHERE source_id=$1',[lower.entityId])).rows[0].delta,'-60000');
  const old = (await db.query('SELECT amount_piasters::text AS amount FROM custody_movements WHERE id=$1',[first.movementId])).rows[0];
  assert.equal(old.amount,'100000');
  assert.equal((await db.query("SELECT price_piasters::text AS value FROM material_prices WHERE material_id=$1 AND price_kind='reference' AND effective_to IS NULL",[ids.tool])).rows[0].value,'110000');
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM journal_entries WHERE source_type='stock_valuation'")).rows[0].n,0);
  const gain=randomUUID(), loss=randomUUID();
  await db.query(`INSERT INTO accounts (id,code,name,account_type,active,created_at) VALUES
    ($1,'VAL-G','Synthetic gain','revenue',TRUE,NOW()),($2,'VAL-L','Synthetic loss','expense',TRUE,NOW())`,[gain,loss]);
  await db.query(`INSERT INTO account_mappings (id,mapping_key,account_id,approved,updated_at) VALUES
    ($1,'inventory_revaluation_gain',$2,TRUE,NOW()),($3,'inventory_revaluation_loss',$4,TRUE,NOW())`,[randomUUID(),gain,randomUUID(),loss]);
  const idsToPost=(await db.query('SELECT id FROM stock_valuation_adjustments ORDER BY delta_piasters DESC')).rows;
  const treasuryBefore=(await db.query('SELECT COUNT(*)::int AS n FROM treasury_entries')).rows[0].n;
  for (const item of idsToPost) {
    await db.transaction(tx=>requestPostStockValuation(tx,actor(ids.admin,item.id)));
    await db.transaction(tx=>requestPostStockValuation(tx,actor(ids.admin,item.id)));
  }
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM journal_entries WHERE source_type='stock_valuation'")).rows[0].n,2);
  assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM treasury_entries')).rows[0].n,treasuryBefore);
  const balance=(await db.query(`SELECT SUM(l.debit_piasters)::text AS d,SUM(l.credit_piasters)::text AS c
    FROM journal_lines l JOIN journal_entries j ON j.id=l.journal_entry_id WHERE j.source_type='stock_valuation'`)).rows[0];
  assert.equal(balance.d,balance.c);
});

test('cash custody accounts remain independent and rejected or repeated advances do not move money', async (t) => {
  const { db, ids } = await seedDatabase();
  t.after(() => db.close());
  const secondEmployee = randomUUID();
  await db.query(`INSERT INTO employees (id, employee_code, full_name, status, created_at, updated_at)
    VALUES ($1,'REP-INV-02','Synthetic second rep','active',NOW(),NOW())`, [secondEmployee]);
  const first = randomUUID(), second = randomUUID();
  await openCustodyAccount(db, actor(ids.admin, first), { employeeId: ids.employee, kind: 'cash' });
  await openCustodyAccount(db, actor(ids.admin, second), { employeeId: secondEmployee, kind: 'cash' });
  async function balances() {
    const treasury = (await db.query(`SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS balance
      FROM treasury_entries WHERE status='posted'`)).rows[0].balance;
    const custody = (await db.query(`SELECT custody_account_id, SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END)::text AS balance
      FROM custody_movements WHERE material_id IS NULL GROUP BY custody_account_id`)).rows;
    return [treasury, custody.find(r => r.custody_account_id === first)?.balance ?? '0', custody.find(r => r.custody_account_id === second)?.balance ?? '0'];
  }
  const advance = actor(ids.admin);
  const request = { custodyAccountId: first, amountPiasters: 3000, issueDate: '2026-12-14' };
  const cashUi=(action,actor,account,amount)=>exerciseCustodyCashUi(action,{custodyAccountId:account,amount,
    issueDate:'2026-12-14',returnDate:'2026-12-14'},(command,type,payload)=>{
      assert.equal(type,'custody_movement');
      return (command==='custody.cash.advance'?advanceCashCustody:returnCashCustody)(db,actor,JSON.parse(JSON.stringify(payload)));
    });
  await cashUi('cash-advance',advance,first,'30');
  assert.deepEqual(await balances(), ['2000', '3000', '0']);
  assert.equal((await cashUi('cash-advance',advance,first,'30')).duplicate, true);
  await assert.rejects(advanceCashCustody(db, actor(ids.admin), { ...request, custodyAccountId: second }), e => e.code === 'TREASURY_INSUFFICIENT');
  await assert.rejects(advanceCashCustody(db, actor(ids.admin, randomUUID(), randomUUID(), 'rep'), { ...request, amountPiasters: 1 }), e => e.code === 'INVENTORY_FORBIDDEN');
  await assert.rejects(returnCashCustody(db, actor(ids.admin), { custodyAccountId: second, amountPiasters: 1, returnDate: '2026-12-14' }), e => e.code === 'CUSTODY_CASH_INSUFFICIENT');
  assert.deepEqual(await balances(), ['2000', '3000', '0']);
  await cashUi('cash-advance',actor(ids.admin),second,'10');
  const returned = actor(ids.admin);
  await cashUi('cash-return',returned,first,'5');
  assert.equal((await cashUi('cash-return',returned,first,'5')).duplicate, true);
  assert.deepEqual(await balances(), ['1500', '2500', '1000']);
  assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM custody_movements')).rows[0].n, 3);
  await db.query('UPDATE materials SET width=1000, length=1000 WHERE id=$1', [ids.tool]);
  const offcut = randomUUID();
  await db.query(`INSERT INTO offcuts (id,material_id,origin_type,origin_id,width,length,remaining_area,book_value_piasters,quality,status,created_at,operation_id)
    VALUES ($1,$2,'manual_import',$3,500,1000,500000,400,'usable','available',NOW(),$4)`, [offcut, ids.tool, randomUUID(), randomUUID()]);
  const purchase = actor(ids.admin), purchaseRequest = { warehouseId: ids.centralWarehouse, purchaseDate: '2026-12-14',
    paidFrom: 'treasury', lines: [{ materialId: ids.tool, quantity: '1', unit: 'piece', unitCostPiasters: 1000 }] };
  await createInventoryPurchase(db, purchase, purchaseRequest);
  assert.equal((await createInventoryPurchase(db, purchase, purchaseRequest)).duplicate, true);
  assert.deepEqual(await balances(), ['500', '2500', '1000']);
  assert.equal((await db.query('SELECT book_value_piasters::text AS value FROM offcuts WHERE id=$1', [offcut])).rows[0].value, '500');
  assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM inventory_revaluation_history WHERE offcut_id=$1', [offcut])).rows[0].n, 1);
});

test('cash and material custody keeps treasury, inventory, and consumed cost separate across months', async (t) => {
  const { db, ids } = await seedDatabase();
  t.after(() => db.close());
  const registry = getV3OperationRegistry();
  for (const command of [
    'custody.account.open', 'custody.cash.advance', 'custody.cash.return', 'inventory.purchase.create',
    'inventory.material.create', 'inventory.warehouse.create', 'inventory.reference-price.set',
    'custody.material.issue', 'custody.material.consume', 'custody.material.return'
  ]) assert.equal(registry[command]?.requiredPermission, 'finance.manage');

  const catalogMaterialId = randomUUID();
  const catalogMaterialRequest = { code: 'wire-new', name: 'New stock wire', unit: 'meter' };
  assert.equal((await createInventoryMaterial(db, purchaseActor(ids.admin, catalogMaterialId), catalogMaterialRequest)).status, 'applied');
  assert.equal((await db.query('SELECT code, unit FROM materials WHERE id=$1', [catalogMaterialId])).rows[0].code, 'WIRE-NEW');
  await assert.rejects(createInventoryMaterial(db, purchaseActor(ids.admin), { ...catalogMaterialRequest, code: 'other', unit: 'meter-square' }),
    (error) => error.code === 'INVENTORY_UNIT_INVALID');
  await assert.rejects(createInventoryMaterial(db, purchaseActor(ids.admin), { ...catalogMaterialRequest, code: 'WIRE-M' }),
    (error) => error.code === 'INVENTORY_MATERIAL_CODE_EXISTS');
  const referencePriceActor = purchaseActor(ids.admin);
  const referencePriceRequest = { materialId: ids.wire, unit: 'meter', pricePiasters: '120', reason: 'Synthetic market reference' };
  assert.equal((await setReferenceMaterialPrice(db, referencePriceActor, referencePriceRequest)).pricePiasters, '120');
  assert.equal((await setReferenceMaterialPrice(db, referencePriceActor, referencePriceRequest)).duplicate, true);
  await assert.rejects(setReferenceMaterialPrice(db, referencePriceActor, { ...referencePriceRequest, pricePiasters: '121' }),
    (error) => error.code === 'INVENTORY_OPERATION_ID_REUSED');
  assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM purchases')).rows[0].count, 0);
  assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM treasury_entries')).rows[0].count, 1);
  const catalogWarehouseId = randomUUID();
  assert.equal((await createMaintenanceWarehouse(db, purchaseActor(ids.admin, catalogWarehouseId), { code: 'branch-1', name: 'Branch stock', location: 'Synthetic' })).status, 'applied');
  assert.equal((await db.query('SELECT kind FROM warehouses WHERE id=$1', [catalogWarehouseId])).rows[0].kind, 'maintenance_stock');
  const offcutsWarehouseId = randomUUID();
  await createMaintenanceWarehouse(db, purchaseActor(ids.admin, offcutsWarehouseId), { code: 'offcuts-store', name: 'Offcut store', kind: 'offcuts' });
  assert.equal((await db.query('SELECT kind FROM warehouses WHERE id=$1', [offcutsWarehouseId])).rows[0].kind, 'offcuts');
  await assert.rejects(createMaintenanceWarehouse(db, purchaseActor(ids.admin), { code: 'BAD-KIND', name: 'Bad kind', kind: 'custody' }),
    (error) => error.code === 'INVENTORY_WAREHOUSE_KIND_INVALID');
  await assert.rejects(createMaintenanceWarehouse(db, purchaseActor(ids.admin), { code: 'MAINT-STORE', name: 'Duplicate' }),
    (error) => error.code === 'INVENTORY_WAREHOUSE_CODE_EXISTS');

  const cashAccountId = randomUUID();
  const materialAccountId = randomUUID();
  const toolAccountId = randomUUID();
  await openCustodyAccount(db, purchaseActor(ids.admin, cashAccountId), { employeeId: ids.employee, kind: 'cash' });
  await openCustodyAccount(db, purchaseActor(ids.admin, materialAccountId), { employeeId: ids.employee, kind: 'material' });
  await openCustodyAccount(db, purchaseActor(ids.admin, toolAccountId), { employeeId: ids.employee, kind: 'tool' });

  await assert.rejects(
    openCustodyAccount(db, purchaseActor(ids.admin), { employeeId: ids.employee, kind: 'cash' }),
    (error) => error.code === 'CUSTODY_ACCOUNT_ALREADY_OPEN'
  );
  await assert.rejects(
    advanceCashCustody(db, actor(ids.admin, randomUUID(), randomUUID(), 'rep'), { custodyAccountId: cashAccountId, amountPiasters: 100, issueDate: '2026-12-14' }),
    (error) => error.code === 'INVENTORY_FORBIDDEN'
  );

  const centralPurchase = purchaseActor(ids.admin);
  const centralPurchaseRequest = {
    warehouseId: ids.centralWarehouse,
    purchaseDate: '2026-12-14',
    paidFrom: 'treasury',
    lines: [{ materialId: ids.wire, quantity: '10', unit: 'meter', unitCostPiasters: 100 }]
  };
  const purchase = await createInventoryPurchase(db, centralPurchase, centralPurchaseRequest);
  assert.equal(purchase.totalPiasters, '1000');
  assert.equal((await createInventoryPurchase(db, centralPurchase, centralPurchaseRequest)).duplicate, true);
  assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM purchases')).rows[0].count, 1);
  await assert.rejects(
    createInventoryPurchase(db, centralPurchase, { ...centralPurchaseRequest, lines: [{ ...centralPurchaseRequest.lines[0], unitCostPiasters: 101 }] }),
    (error) => error.code === 'INVENTORY_OPERATION_ID_REUSED'
  );

  const advanceActor = purchaseActor(ids.admin);
  const advanceRequest = { custodyAccountId: cashAccountId, amountPiasters: 1000, issueDate: '2026-12-14' };
  await advanceCashCustody(db, advanceActor, advanceRequest);
  assert.equal((await advanceCashCustody(db, advanceActor, advanceRequest)).duplicate, true);
  await assert.rejects(
    advanceCashCustody(db, advanceActor, { ...advanceRequest, issueDate: '2026-12-15' }),
    (error) => error.code === 'INVENTORY_OPERATION_ID_REUSED'
  );

  const repPurchaseActor = purchaseActor(ids.admin);
  const repPurchaseRequest = {
    warehouseId: ids.centralWarehouse,
    purchaseDate: '2027-01-15',
    paidFrom: 'custody',
    custodyAccountId: cashAccountId,
    lines: [{ materialId: ids.connector, quantity: '1', unit: 'piece', unitCostPiasters: '350' }]
  };
  const repPurchase = await createInventoryPurchase(db, repPurchaseActor, repPurchaseRequest);
  assert.equal(repPurchase.totalPiasters, '350');
  assert.equal((await createInventoryPurchase(db, repPurchaseActor, repPurchaseRequest)).duplicate, true);

  const cashReturnActor = purchaseActor(ids.admin);
  const cashReturnRequest = { custodyAccountId: cashAccountId, amountPiasters: 200, returnDate: '2027-01-15' };
  await returnCashCustody(db, cashReturnActor, cashReturnRequest);
  assert.equal((await returnCashCustody(db, cashReturnActor, cashReturnRequest)).duplicate, true);
  const cashBalance = await db.query(`
    SELECT SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END)::text AS balance
    FROM custody_movements WHERE custody_account_id=$1
  `, [cashAccountId]);
  assert.equal(cashBalance.rows[0].balance, '450');

  const issueActor = purchaseActor(ids.admin);
  const issueRequest = {
    custodyAccountId: materialAccountId, warehouseId: ids.centralWarehouse, materialId: ids.wire,
    quantity: '10', movementDate: '2026-12-14'
  };
  const issue = await issueMaterialCustody(db, issueActor, issueRequest);
  assert.equal(issue.amountPiasters, '1000');
  assert.equal((await issueMaterialCustody(db, issueActor, issueRequest)).duplicate, true);

  const useActor = purchaseActor(ids.admin);
  const useRequest = {
    custodyAccountId: materialAccountId, materialId: ids.wire, quantity: '4', movementDate: '2027-01-15',
    maintenanceOrderId: ids.order, costCenterId: ids.costCenter
  };
  const used = await consumeMaterialCustody(db, useActor, useRequest);
  assert.equal(used.amountPiasters, '400');
  assert.equal((await consumeMaterialCustody(db, useActor, useRequest)).duplicate, true);

  const returnActor = purchaseActor(ids.admin);
  const returnRequest = {
    custodyAccountId: materialAccountId, warehouseId: ids.centralWarehouse, materialId: ids.wire,
    quantity: '2', movementDate: '2027-01-15', maintenanceOrderId: ids.order
  };
  const returned = await returnMaterialCustody(db, returnActor, returnRequest);
  assert.equal(returned.amountPiasters, '200');
  assert.equal((await returnMaterialCustody(db, returnActor, returnRequest)).duplicate, true);

  await assert.rejects(
    issueMaterialCustody(db, purchaseActor(ids.admin), {
      custodyAccountId: materialAccountId, warehouseId: ids.centralWarehouse, materialId: ids.wire,
      quantity: '3', movementDate: '2027-01-15'
    }),
    (error) => error.code === 'INVENTORY_STOCK_INSUFFICIENT'
  );
  await assert.rejects(
    returnCashCustody(db, purchaseActor(ids.admin), { custodyAccountId: cashAccountId, amountPiasters: 451, returnDate: '2027-01-15' }),
    (error) => error.code === 'CUSTODY_CASH_INSUFFICIENT'
  );

  const toolPurchaseActor = purchaseActor(ids.admin);
  await createInventoryPurchase(db, toolPurchaseActor, {
    warehouseId: ids.centralWarehouse, purchaseDate: '2027-01-15', paidFrom: 'treasury',
    lines: [{ materialId: ids.tool, quantity: '1', unit: 'piece', unitCostPiasters: 500 }]
  });
  await issueMaterialCustody(db, purchaseActor(ids.admin), {
    custodyAccountId: toolAccountId, warehouseId: ids.centralWarehouse, materialId: ids.tool,
    quantity: '1', movementDate: '2027-01-15'
  });
  await assert.rejects(
    consumeMaterialCustody(db, purchaseActor(ids.admin), {
      custodyAccountId: toolAccountId, materialId: ids.tool, quantity: '1', movementDate: '2027-01-15',
      maintenanceOrderId: ids.order, costCenterId: ids.costCenter
    }),
    (error) => error.code === 'CUSTODY_ACCOUNT_KIND_INVALID'
  );

  const wireCustody = await db.query(`
    SELECT SUM(CASE WHEN direction='in' THEN quantity ELSE -quantity END)::text AS quantity,
           SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END)::text AS value_piasters
    FROM custody_movements WHERE custody_account_id=$1 AND material_id=$2
  `, [materialAccountId, ids.wire]);
  assert.equal(wireCustody.rows[0].quantity, '4.0000');
  assert.equal(wireCustody.rows[0].value_piasters, '400');
  const wireWarehouse = await db.query(`
    SELECT SUM(quantity_delta)::text AS quantity,
           SUM(CASE WHEN quantity_delta > 0 THEN amount_piasters ELSE -amount_piasters END)::text AS value_piasters
    FROM stock_movements WHERE warehouse_id=$1 AND material_id=$2
  `, [ids.centralWarehouse, ids.wire]);
  assert.equal(wireWarehouse.rows[0].quantity, '2.0000');
  assert.equal(wireWarehouse.rows[0].value_piasters, '200');

  const treasury = await db.query(`
    SELECT SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END)::text AS balance
    FROM treasury_entries WHERE status='posted'
  `);
  assert.equal(treasury.rows[0].balance, '2700');
  const journals = await db.query(`
    SELECT COUNT(DISTINCT j.id)::int AS entries,
           SUM(l.debit_piasters)::text AS debits, SUM(l.credit_piasters)::text AS credits
    FROM journal_entries j JOIN journal_lines l ON l.journal_entry_id=j.id WHERE j.status='posted'
  `);
  assert.equal(journals.rows[0].entries, 6);
  assert.equal(journals.rows[0].debits, journals.rows[0].credits);
  assert.equal(journals.rows[0].debits, '3450');
  assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM expenses')).rows[0].count, 0);
  assert.equal((await db.query("SELECT COUNT(*)::int AS count FROM journal_entries WHERE source_type='maintenance_material_consumption'")).rows[0].count, 1);
  const overviewPrincipal = { role: 'admin', appCode: 'web', permissionCodes: ['finance.manage'], userId: ids.admin, deviceId: randomUUID() };
  const overview = await getInventoryOverview(db, overviewPrincipal);
  assert.equal(overview.stockBalances.find((row) => row.materialId === ids.wire && row.warehouseId === ids.centralWarehouse)?.quantity, '2.0000');
  assert.equal(overview.custodyMaterials.find((row) => row.custodyAccountId === materialAccountId && row.materialId === ids.wire)?.quantity, '4.0000');
  assert.equal(overview.custodyAccounts.find((row) => row.id === cashAccountId)?.cashBalancePiasters, '450');
  assert.equal(overview.lastActualPrices.find((row) => row.materialId === ids.wire)?.pricePiasters, '100');
  assert.equal(overview.lastReferencePrices.find((row) => row.materialId === ids.wire)?.pricePiasters, '120');
  await assert.rejects(getInventoryOverview(db, { ...overviewPrincipal, role: 'rep' }), (error) => error.code === 'FORBIDDEN');

  await assert.rejects(
    createInventoryPurchase(db, purchaseActor(ids.admin), {
      warehouseId: ids.centralWarehouse, purchaseDate: '2027-01-15', paidFrom: 'treasury',
      lines: [{ materialId: ids.wire, quantity: '1', unit: 'meter', unitCostPiasters: 5000 }]
    }),
    (error) => error.code === 'TREASURY_INSUFFICIENT'
  );
  await assert.rejects(
    createInventoryPurchase(db, purchaseActor(ids.admin), {
      warehouseId: ids.centralWarehouse, purchaseDate: '2027-01-15', paidFrom: 'treasury',
      lines: [{ materialId: ids.wire, quantity: '0.1', unit: 'meter', unitCostPiasters: 1 }]
    }),
    (error) => error.code === 'INVENTORY_LINE_VALUE_PRECISION'
  );
  await assert.rejects(
    createInventoryPurchase(db, purchaseActor(ids.admin), {
      warehouseId: ids.centralWarehouse, purchaseDate: '2027-01-15', paidFrom: 'treasury',
      lines: [{ materialId: ids.wire, quantity: 0.1, unit: 'meter', unitCostPiasters: 1000 }]
    }),
    (error) => error.code === 'INVENTORY_QUANTITY_INVALID'
  );
  await assert.rejects(
    createInventoryPurchase(db, purchaseActor(ids.admin), {
      warehouseId: ids.centralWarehouse, purchaseDate: '2027-01-15', paidFrom: 'treasury',
      lines: [{ materialId: ids.wire, quantity: '1', unit: 'piece', unitCostPiasters: 1000 }]
    }),
    (error) => error.code === 'INVENTORY_UNIT_MISMATCH'
  );
});
