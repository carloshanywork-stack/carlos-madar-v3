import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import { archiveMasterRecord } from '../../src/maintenance/master-archive-service.mjs';
import { createDirectoryArea } from '../../src/maintenance/directory-service.mjs';
import { getV3OperationRegistry, createV3OperationDispatcher } from '../../src/sync/v3-operation-dispatcher.mjs';
import { cloneQuotation } from '../../src/workshop/quotation-approval-service.mjs';

test('R22 archive retains referenced records and rejects new use, open stock and unsettled employees', async () => {
  const { pg, adapter, meta } = await createSyntheticDemoDatabase();
  const actor = (kind,id,version=1) => ({ role:'admin', userId:meta.adminUserId, operationId:randomUUID(), entityId:id,
    baseVersion:version, requiredPermission:{client:'directory.manage',material:'finance.manage',employee:'payroll.manage'}[kind] });
  const archive = (kind,id,version=1) => adapter.transaction(tx => archiveMasterRecord(tx,actor(kind,id,version),{kind,reason:'Synthetic review'}));
  try {
    const client = (await pg.query('SELECT client_id FROM invoices WHERE client_id IS NOT NULL LIMIT 1')).rows[0].client_id;
    const invoiceCount = async () => (await pg.query('SELECT COUNT(*)::int AS n FROM invoices WHERE client_id=$1',[client])).rows[0].n;
    const before = await invoiceCount(); assert.ok(before > 0);
    await assert.rejects(() => adapter.transaction(tx => archiveMasterRecord(tx,{...actor('client',client),role:'operations'},{kind:'client',reason:'Review'})),{code:'ARCHIVE_FORBIDDEN'});
    assert.equal((await archive('client',client)).entityVersion,2);
    assert.equal(await invoiceCount(),before);
    await assert.rejects(() => archive('client',client,1),{code:'ARCHIVE_VERSION_CONFLICT'});
    assert.equal((await archive('client',client,2)).duplicate,true);
    await assert.rejects(() => adapter.transaction(tx => createDirectoryArea(tx,{...actor('client',randomUUID()),baseVersion:null},{clientId:client,name:'New area'})),{code:'CLIENT_NOT_ACTIVE'});

    const material=randomUUID(), warehouse=randomUUID();
    await pg.query("INSERT INTO materials(id,code,name,unit,status,created_at,updated_at) VALUES($1,'R22-M','Synthetic','piece','active',NOW(),NOW())",[material]);
    await pg.query("INSERT INTO warehouses(id,code,name,kind,active) VALUES($1,'R22-W','Synthetic','maintenance_stock',TRUE)",[warehouse]);
    const quote=(await pg.query('SELECT quotation_id,id FROM quote_versions ORDER BY id LIMIT 1')).rows[0], item=randomUUID();
    await pg.query("INSERT INTO quote_items(id,quote_version_id,description,quantity,selling_price_piasters,display_position) VALUES($1,$2,'Synthetic',1,100,0)",[item,quote.id]);
    await pg.query("INSERT INTO item_components(id,quote_item_id,material_id,dimensions,quantity,unit,display_position) VALUES($1,$2,$3,'{}',1,'piece',0)",[randomUUID(),item,material]);
    const move = qty => pg.query(`INSERT INTO stock_movements(id,material_id,warehouse_id,movement_kind,quantity_delta,source_type,source_id,operation_id,occurred_at,created_by)
      VALUES($1,$2,$3,'adjustment',$4,'synthetic',$5,$6,NOW(),$7)`,[randomUUID(),material,warehouse,qty,randomUUID(),randomUUID(),meta.adminUserId]);
    await move(1); await assert.rejects(() => archive('material',material),{code:'ARCHIVE_STOCK_REMAINS'});
    await move(-1); await archive('material',material);
    await assert.rejects(() => adapter.transaction(tx => cloneQuotation(tx,{...actor('material',randomUUID()),requiredPermission:'finance.manage',appCode:'web',deviceId:meta.adminDeviceId},
      {sourceQuotationId:quote.quotation_id,displayNumber:'R22-COPY'})),{code:'QUOTE_MATERIAL_UNAVAILABLE'});
    assert.equal((await pg.query('SELECT COUNT(*)::int AS n FROM stock_movements WHERE material_id=$1',[material])).rows[0].n,2);

    const employee=(await pg.query("SELECT id FROM employees WHERE employee_code='DEMO-WRK'")).rows[0].id;
    await assert.rejects(() => archive('employee',employee),{code:'EMPLOYEE_EXIT_REQUIRED'});
    await pg.query("UPDATE employees SET status='inactive' WHERE id=$1",[employee]);
    await assert.rejects(() => archive('employee',employee),{code:'EMPLOYEE_EXIT_REQUIRED'});
    await pg.query(`INSERT INTO employee_exit_settlements(id,employee_id,exit_date,status,method,reason,requested_by,operation_id)
      VALUES($1,$2,CURRENT_DATE,'closed','no_outstanding','Synthetic exit',$3,$4)`,[randomUUID(),employee,meta.adminUserId,randomUUID()]);
    await archive('employee',employee);
    const audit=(await pg.query("SELECT entity_type,after_data FROM audit_log WHERE action='master.archived' ORDER BY entity_type")).rows;
    assert.deepEqual(audit.map(r=>r.entity_type),['client','employee','material']);
    assert.ok(audit.every(r=>r.after_data.reason==='Synthetic review'));
    const routes=getV3OperationRegistry();
    assert.equal(routes['directory.client.archive'].requiredPermission,'directory.manage');
    assert.equal(routes['inventory.material.archive'].requiredPermission,'finance.manage');
    assert.equal(routes['payroll.employee.archive'].requiredPermission,'payroll.manage');
    const other=(await pg.query("SELECT id,version FROM clients WHERE status='active' AND deleted_at IS NULL LIMIT 1")).rows[0];
    const sessionId=randomUUID();
    await pg.query(`INSERT INTO sessions(id,user_id,device_id,token_hash,issued_at,expires_at)
      VALUES($1,$2,$3,$4,NOW(),NOW()+INTERVAL '1 hour')`,[sessionId,meta.adminUserId,meta.adminDeviceId,'a'.repeat(64)]);
    const principal={userId:meta.adminUserId,deviceId:meta.adminDeviceId,sessionId,role:'admin',appCode:'web',permissionCodes:['directory.manage']};
    const operation={command:'directory.client.archive',envelope:{operationId:randomUUID(),entityType:'client',entityId:other.id,
      schemaVersion:1,baseVersion:other.version,occurredAt:new Date().toISOString()},payload:{reason:'Synthetic dispatch'}};
    const dispatch=createV3OperationDispatcher(adapter);
    const denied=(await dispatch({...principal,permissionCodes:[]},[operation])).results[0];
    assert.equal(denied.status,403);
    const first=(await dispatch(principal,[operation])).results[0];
    assert.equal(first.response?.status,'applied',JSON.stringify(first));
    const retry=(await dispatch(principal,[operation])).results[0];
    assert.equal(retry.response?.status,'applied');
    assert.equal((await pg.query("SELECT COUNT(*)::int AS n FROM audit_log WHERE entity_id=$1 AND action='master.archived'",[other.id])).rows[0].n,1);
  } finally { await pg.close(); }
});
