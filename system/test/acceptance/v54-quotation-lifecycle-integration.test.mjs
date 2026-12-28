import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID,createHash } from 'node:crypto';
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
  saveQuotationDraft,
  listQuotationsOverview,
  updateQuotationClient
} from '../../src/workshop/quotation-approval-service.mjs';
import { quickCreateClient,changeClientPrimaryPhone,addClientBranch,mergeClients,listClientPhoneHistory,addClientPhone } from '../../src/maintenance/client-master-service.mjs';
import { attachFileLink,detachFileLink } from '../../src/files/file-link-service.mjs';
import { assertActiveFileLink } from '../../src/files/file-link-service.mjs';
import { createFileDownloadTransfer,readFileDownloadChunk } from '../../src/files/file-transfer-service.mjs';
import { createV3OperationDispatcher } from '../../src/sync/v3-operation-dispatcher.mjs';
import { createWorkshopUiDriver } from '../helpers/exercise-workshop-ui.mjs';
import { seedSystemAuthorization } from '../../src/auth/authorization-seed.mjs';

test('R9 D063–073: phone history, merge, frozen versions, draft repricing and explicit prior acceptance', async()=>{
  const w=await seedWorld(), db=w.db;
  const admin={userId:w.userId,role:'admin',permissionCodes:['directory.manage','finance.manage','file.upload','maintenance.manage']};
  const actor=id=>adminActor(w,'quotation',id);
  const run=(fn,id,p)=>db.transaction(async tx=>{
    const a=actor(id);
    if(fn===approveQuotationAndConvert) await tx.query(`INSERT INTO sync_operations
      (operation_id,device_id,actor_id,entity_type,entity_id,schema_version,occurred_at,received_at,payload_hash,payload,state)
      VALUES ($1,$2,$3,'quotation',$4,1,NOW(),NOW(),$5,'{}','received')`,
      [a.operationId,w.deviceId,w.userId,id,'0'.repeat(64)]);
    return fn(tx,a,p);
  });
  try {
    const target=await quickCreateClient(db,admin,{name:'R9 target',phone:'01055550101',extraPhones:['01155550101'],branches:[{label:'HQ2',address:'Synthetic street'}]});
    const source=await quickCreateClient(db,admin,{name:'R9 source',phone:'01255550102',branches:[{label:'Branch',address:'Synthetic branch'}]});
    await assert.rejects(()=>quickCreateClient(db,admin,{name:'Duplicate',phone:'+201155550101'}),{code:'CLIENT_PHONE_EXISTS'});
    await assert.rejects(()=>addClientPhone(db,admin,source.id,{phone:'01055550101'}),{code:'CLIENT_PHONE_EXISTS'});
    await changeClientPrimaryPhone(db,admin,target.id,{phone:'01555550101',reason:'تغيير الرقم',expectedVersion:1});
    const history=await listClientPhoneHistory(db,admin,target.id);
    assert.ok(history.phones.some(p=>p.normalized_phone==='201055550101'&&!p.is_primary));
    assert.ok(history.phones.some(p=>p.normalized_phone==='201555550101'&&p.is_primary));
    assert.equal(history.mergeHistory[0].after_data.reason,'تغيير الرقم');
    await assert.rejects(()=>mergeClients(db,admin,target.id,{sourceClientId:source.id,reason:'duplicate'}),{code:'CLIENT_MERGE_APPROVAL_REQUIRED'});
    await assert.rejects(()=>mergeClients(db,{...admin,role:'operations'},target.id,{sourceClientId:source.id,reason:'duplicate',confirmed:true}),{code:'FORBIDDEN'});
    const branch=source.branches[0].id, q=randomUUID();
    const pricing={products:[{id:'p',description:'Frame',quantity:1,materials:[{materialId:w.materialId,referenceUnitPricePiasters:100000,actualUnitCostPiasters:80000}]}]};
    const created=await run(createQuickQuotation,q,{clientId:source.id,clientBranchId:branch,displayNumber:'R9-Q',unifiedPricing:pricing});
    const v1=created.quoteVersionId;
    const fileId=randomUUID(),bytes=Buffer.from('x'),hash=createHash('sha256').update(bytes).digest('hex');
    await db.query("INSERT INTO files(id,sha256,byte_size,mime_type,display_name,scan_state,created_by,created_at) VALUES ($1,$2,1,'image/png','r9.png','accepted',$3,NOW())",[fileId,hash,w.userId]);
    await db.query("INSERT INTO file_locations(id,file_id,storage_target,relative_key,verified_at,verified_sha256,status) VALUES ($1,$2,'synthetic','r9',NOW(),$3,'verified')",[randomUUID(),fileId,hash]);
    const link=await attachFileLink(db,admin,{operationId:randomUUID(),fileId,entityType:'quotation_version',entityId:v1,role:'attachment'});
    await db.transaction(tx=>assertActiveFileLink(tx,admin,fileId,'quotation_version',v1));
    await assert.rejects(()=>db.transaction(tx=>assertActiveFileLink(tx,{...admin,role:'operations'},fileId,'quotation_version',v1)),{code:'FORBIDDEN'});
    const fileAdmin={...admin,deviceId:w.deviceId};
    const transfer=await createFileDownloadTransfer(db,fileAdmin,{operationId:randomUUID(),fileId,entityType:'quotation_version',entityId:v1});
    const chunk=await readFileDownloadChunk(db,fileAdmin,{get:async()=>bytes},transfer.transferId,'quotation_version',v1,0);
    assert.deepEqual(chunk.bytes,bytes);
    await assert.rejects(()=>createFileDownloadTransfer(db,{...fileAdmin,role:'operations'},
      {operationId:randomUUID(),fileId,entityType:'quotation_version',entityId:v1}),{code:'FORBIDDEN'});
    await run(presentQuotation,q,{quotationId:q});
    await assert.rejects(()=>detachFileLink(db,admin,link.linkId,randomUUID()),{code:'QUOTE_VERSION_FROZEN'});
    await assert.rejects(()=>run(saveQuotationDraft,q,{quotationId:q,expectedVersion:2,clientId:source.id,items:[{description:'x',quantity:1,unitPricePiasters:1}]}),{code:'QUOTE_REVISION_REQUIRED'});
    const invoiceId=randomUUID(),paymentId=randomUUID();
    await db.query("INSERT INTO invoices(id,document_number,kind,client_id,status,subtotal_piasters,total_piasters,created_at,issued_at,created_by) VALUES ($1,'R9-INV','sales',$2,'partially_paid',10000,10000,NOW(),NOW(),$3)",[invoiceId,source.id,w.userId]);
    await db.query("INSERT INTO invoice_versions(id,invoice_id,version,snapshot,changed_at,reason) VALUES ($1,$2,1,'{}',NOW(),'synthetic')",[randomUUID(),invoiceId]);
    await db.query("INSERT INTO payments(id,client_id,method,amount_piasters,received_at,operation_id,status) VALUES ($1,$2,'cash',3000,NOW(),$3,'posted')",[paymentId,source.id,randomUUID()]);
    await db.query("INSERT INTO payment_allocations(id,payment_id,invoice_id,amount_piasters,operation_id,created_at) VALUES ($1,$2,$3,3000,$4,NOW())",[randomUUID(),paymentId,invoiceId,randomUUID()]);
    await mergeClients(db,admin,target.id,{sourceClientId:source.id,reason:'دمج موثق',confirmed:true});
    assert.equal((await db.query('SELECT client_id FROM client_branches WHERE id=$1',[branch])).rows[0].client_id,target.id);
    assert.equal((await db.query('SELECT client_id FROM quote_versions WHERE id=$1',[v1])).rows[0].client_id,target.id);
    assert.equal((await db.query('SELECT client_id FROM invoices WHERE id=$1',[invoiceId])).rows[0].client_id,target.id);
    assert.equal((await db.query('SELECT client_id FROM payments WHERE id=$1',[paymentId])).rows[0].client_id,target.id);
    assert.equal(Number((await db.query('SELECT i.total_piasters-a.amount_piasters AS balance FROM invoices i JOIN payment_allocations a ON a.invoice_id=i.id WHERE i.id=$1',[invoiceId])).rows[0].balance),7000);
    const rev=await run(reviseQuotation,q,{quotationId:q});
    const qrow=(await db.query('SELECT version FROM quotations WHERE id=$1',[q])).rows[0];
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM file_links WHERE entity_type='quotation_version' AND entity_id=$1 AND file_id=$2",[rev.quoteVersionId,fileId])).rows[0].n,1);
    const changed=structuredClone(pricing);changed.products[0].materials[0].referenceUnitPricePiasters=150000;
    changed.products[0].materials[0].actualUnitCostPiasters=120000;
    await run(saveQuotationDraft,q,{quotationId:q,expectedVersion:Number(qrow.version),clientId:target.id,clientBranchId:branch,unifiedPricing:changed});
    await assert.rejects(()=>run(saveQuotationDraft,q,{quotationId:q,expectedVersion:Number(qrow.version),clientId:target.id,unifiedPricing:changed}),{code:'QUOTE_VERSION_CONFLICT'});
    await run(presentQuotation,q,{quotationId:q});
    await assert.rejects(()=>run(approveQuotationAndConvert,q,{quotationId:q,quoteVersionId:v1,approvalDate:TODAY}),{code:'QUOTE_PREVIOUS_VERSION_CONFIRMATION'});
    const zero=structuredClone(pricing);zero.products[0].materials[0].referenceUnitPricePiasters=0;zero.products[0].materials[0].allowZeroEstimate=true;
    await assert.rejects(()=>run(createQuickQuotation,randomUUID(),{displayNumber:'R9-ZERO',unifiedPricing:zero,estimatedPriceApproval:{approved:true,reason:'test'}}),{code:'MATERIAL_PRICE_MISSING'});
    const unknown=await quickCreateClient(db,admin,{name:'Other',phone:'01055550103'});
    await db.query("INSERT INTO maintenance_cycles(id,client_id,month,status,created_at,created_by) VALUES ($1,$2,'2026-01','open',NOW(),$3),($4,$5,'2026-01','open',NOW(),$3)",
      [randomUUID(),target.id,w.userId,randomUUID(),unknown.id]);
    await assert.rejects(()=>mergeClients(db,admin,target.id,{sourceClientId:unknown.id,reason:'duplicate',confirmed:true}),{code:'CLIENT_MERGE_CONFLICT'});
    assert.equal((await db.query('SELECT deleted_at FROM clients WHERE id=$1',[unknown.id])).rows[0].deleted_at,null);
    const estimated=structuredClone(pricing);delete estimated.products[0].materials[0].materialId;
    await assert.rejects(()=>run(createQuickQuotation,randomUUID(),{displayNumber:'R9-EST',clientId:unknown.id,unifiedPricing:estimated}),{code:'MATERIAL_ESTIMATE_APPROVAL_REQUIRED'});
    await run(createQuickQuotation,randomUUID(),{displayNumber:'R9-EST-OK',clientId:unknown.id,unifiedPricing:estimated,estimatedPriceApproval:{approved:true,reason:'تقدير معتمد'}});
    // Conversion needs explicitly configured accounting mappings and an open period.
    const period=TODAY.slice(0,7);
    await db.query("INSERT INTO accounting_periods(id,month,status,created_at) VALUES ($1,$2,'open',NOW())",[randomUUID(),period]);
    const receivable=randomUUID(),revenue=randomUUID();
    await db.query("INSERT INTO accounts(id,code,name,account_type,active,created_at) VALUES ($1,'R9-AR','AR','asset',TRUE,NOW()),($2,'R9-REV','Revenue','revenue',TRUE,NOW())",[receivable,revenue]);
    await db.query("INSERT INTO account_mappings(id,mapping_key,account_id,approved,updated_at) VALUES ($1,'accounts_receivable',$2,TRUE,NOW()),($3,'sales_revenue',$4,TRUE,NOW())",[randomUUID(),receivable,randomUUID(),revenue]);
    const listing=(await listQuotationsOverview(db,admin)).quotations.find(row=>row.id===q);
    await seedSystemAuthorization(db);
    const sessionId=randomUUID();
    await db.query("INSERT INTO sessions(id,user_id,device_id,token_hash,issued_at,expires_at) VALUES ($1,$2,$3,$4,NOW(),NOW()+INTERVAL '1 hour')",
      [sessionId,w.userId,w.deviceId,'b'.repeat(64)]);
    await db.query("INSERT INTO app_access(user_id,app_code,enabled,changed_at) VALUES ($1,'web',TRUE,NOW())",[w.userId]);
    await db.query("INSERT INTO user_roles(user_id,role_id,app_code,valid_from) SELECT $1,id,'web',NOW()-INTERVAL '1 minute' FROM roles WHERE code='admin'",[w.userId]);
    const dispatch=createV3OperationDispatcher(db);
    let submitted;
    const ui=await createWorkshopUiDriver(async(path,options)=>{
      assert.equal(path,'/api/v3/sync/push');
      const op=JSON.parse(options.body).operations[0];submitted=op;
      return dispatch({...actor(q),sessionId,permissionCodes:admin.permissionCodes},[op]);
    });
    await ui.quoteWithVersions(q,listing.versions,{quoteVersionId:v1,depositEgp:'0',depositExemptionReason:'اختبار'});
    assert.equal(submitted.payload.acknowledgePreviousVersion,true);
    assert.equal(submitted.payload.quoteVersionId,v1);
    const audit=(await db.query("SELECT after_data FROM audit_log WHERE entity_id=$1 AND action='quotation.approved_and_converted'",[q])).rows[0].after_data;
    assert.equal(audit.acceptedPreviousVersion,true);
    assert.ok(BigInt(audit.versionComparison.costDifferencePiasters)>0n);
    const retry=await run(approveQuotationAndConvert,q,{quotationId:q,quoteVersionId:v1,acknowledgePreviousVersion:true});
    assert.equal(retry.duplicate,true);
    assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM workshop_orders WHERE approved_quote_version_id IN (SELECT id FROM quote_versions WHERE quotation_id=$1)',[q])).rows[0].n,1);
  } finally {await db.close();}
});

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
