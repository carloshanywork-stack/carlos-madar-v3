import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID, webcrypto } from 'node:crypto';
import { File } from 'node:buffer';
import { Readable } from 'node:stream';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { PGlite } from '@electric-sql/pglite';
import sharp from 'sharp';
import { createApiHandler } from '../../apps/api/server.mjs';
import { createV3ApiIntegrations } from '../../apps/api/integrations.mjs';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import { createMemoryFileStores } from '../helpers/memory-file-stores.mjs';

const env = { MADAR_V3_MODE: 'local-test', MADAR_V3_HOST: '127.0.0.1',
  MADAR_V3_API_PORT: '4174', MADAR_V3_WEB_PORT: '4173', MADAR_V3_DATA_ROOT: './.local-data' };
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const token = () => randomBytes(32).toString('base64url');

function adapterFor(pg) {
  return { query: (sql, params) => pg.query(sql, params), async transaction(fn) {
    await pg.query('BEGIN');
    try { const result = await fn(pg); await pg.query('COMMIT'); return result; }
    catch (error) { await pg.query('ROLLBACK'); throw error; }
  } };
}

async function addRep(pg, adminId, index) {
  const employeeId = randomUUID(), userId = randomUUID(), deviceId = randomUUID(), sessionId = randomUUID();
  const bearer = token();
  const department = (await pg.query('SELECT id FROM departments LIMIT 1')).rows[0].id;
  await pg.query(`INSERT INTO employees(id,department_id,employee_code,full_name,start_date,status,created_at,updated_at)
    VALUES($1,$2,$3,'مندوب صناعي',CURRENT_DATE,'active',NOW(),NOW())`, [employeeId, department, 'R18-' + index]);
  await pg.query(`INSERT INTO users(id,employee_id,login,login_key,password_hash,status,created_at,updated_at)
    VALUES($1,$2,$3,$3,'synthetic','active',NOW(),NOW())`, [userId, employeeId, 'r18rep' + index]);
  await pg.query(`INSERT INTO user_roles(user_id,role_id,app_code,valid_from)
    SELECT $1,id,'rep-android',NOW()-INTERVAL '1 minute' FROM roles WHERE code='rep'`, [userId]);
  await pg.query("INSERT INTO app_access(user_id,app_code,enabled,changed_by,changed_at) VALUES($1,'rep-android',TRUE,$2,NOW())", [userId, adminId]);
  await pg.query(`INSERT INTO devices(id,owner_user_id,app_code,platform,installation_id,status,version,approved_by,approved_at,created_at)
    VALUES($1,$2,'rep-android','android',$3,'approved',1,$4,NOW(),NOW())`, [deviceId,userId,'r18-device-' + index,adminId]);
  await pg.query(`INSERT INTO sessions(id,user_id,device_id,token_hash,issued_at,expires_at)
    VALUES($1,$2,$3,$4,NOW(),NOW()+INTERVAL '1 day')`, [sessionId,userId,deviceId,hash(bearer)]);
  return { employeeId, userId, bearer };
}

function handlerFor(db, stores) {
  return createApiHandler(env, createV3ApiIntegrations(db, {
    fileStore: stores.files, transferStagingStore: stores.staging, env
  }));
}

async function request(handler, bearer, path, options = {}) {
  const body = options.body === undefined ? Buffer.alloc(0) :
    typeof options.body === 'string' ? Buffer.from(options.body) : Buffer.from(options.body);
  const req = Readable.from(body.length ? [body] : []);
  req.method = options.method || 'GET'; req.url = path;
  req.headers = { authorization: 'Bearer ' + bearer, ...options.headers };
  if (options.body !== undefined) {
    req.headers['content-length'] = String(body.length);
    req.headers['content-type'] ??= 'application/json';
  }
  const res = { writeHead(status, headers) { this.status = status; this.headers = headers; },
    end(value) { this.body = value == null ? Buffer.alloc(0) : Buffer.from(value); } };
  await handler(req, res);
  const json = res.headers?.['content-type']?.startsWith('application/json') ? JSON.parse(res.body.toString()) : null;
  return { ok: res.status >= 200 && res.status < 300, status: res.status, json,
    async jsonBody() { return json; }, async arrayBuffer() { return Uint8Array.from(res.body).buffer; } };
}

async function browser(handler, bearer, storage, lose = () => false) {
  const source = await readFile(new URL('../../apps/web/assets/app.mjs', import.meta.url), 'utf8');
  const start = source.indexOf('const fileTransferAttempts = new Map();');
  const end = source.indexOf('async function openInvoiceFilesDialog', start);
  assert.ok(start >= 0 && end > start);
  let downloaded = null;
  const fetch = async (path, options) => {
    const response = await request(handler, bearer, path, options);
    if (response.ok && lose(path, options)) throw new Error('synthetic response lost');
    return { ...response, json: response.jsonBody };
  };
  const apiRequest = async (path, options) => {
    const response = await fetch(path, options);
    const value = await response.json();
    if (!response.ok) throw new Error(value?.error?.message || 'API rejected');
    return value;
  };
  const context = { state: { profile: { userId: bearer } }, crypto: webcrypto, File, Blob, TextEncoder, Uint8Array,
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key) },
    apiRequest, authorizedFetch: fetch,
    URL: { createObjectURL(blob) { downloaded = blob; return 'blob:synthetic'; }, revokeObjectURL() {} },
    document: { createElement() { return { click() {}, remove() {} }; }, body: { append() {} } },
    window: { setTimeout(fn) { fn(); } } };
  const ui = runInNewContext(source.slice(start, end) + '\n;({uploadLinkedFile, downloadLinkedFile})', context);
  return { ...ui, downloaded: () => downloaded };
}

async function financialSnapshot(pg) {
  const tables = ['treasury_entries','payments','payment_allocations','stock_movements','offcuts','invoices'];
  const result = {};
  for (const table of tables) result[table] = (await pg.query(`SELECT row_to_json(t)::text AS row FROM ${table} t ORDER BY id`)).rows.map(r => r.row);
  return result;
}

test('R18 actual upload/download handlers recover lost replies and recheck assignment after synthetic restore', async () => {
  const initial = await createSyntheticDemoDatabase();
  let pg = initial.pg, db = initial.adapter;
  let stores = createMemoryFileStores();
  try {
    const adminBearer = token();
    await pg.query("INSERT INTO sessions(id,user_id,device_id,token_hash,issued_at,expires_at) VALUES($1,$2,$3,$4,NOW(),NOW()+INTERVAL '1 day')",
      [randomUUID(),initial.meta.adminUserId,initial.meta.adminDeviceId,hash(adminBearer)]);
    for (const key of ['treasury_cash','inventory_materials','accounts_receivable']) {
      const account = randomUUID();
      await pg.query("INSERT INTO accounts(id,code,name,account_type,active,created_at) VALUES($1,$2,$2,'asset',TRUE,NOW())", [account,'R18-' + key]);
      await pg.query("INSERT INTO account_mappings(id,mapping_key,account_id,approved,updated_at) VALUES($1,$2,$3,TRUE,NOW())", [randomUUID(),key,account]);
    }
    const warehouse = randomUUID(), material = randomUUID();
    await pg.query("INSERT INTO warehouses(id,code,name,kind,active) VALUES($1,'R18-W','Synthetic warehouse','maintenance_stock',TRUE)", [warehouse]);
    await pg.query("INSERT INTO materials(id,code,name,unit,status,created_at,updated_at) VALUES($1,'R18-M','Synthetic material','piece','active',NOW(),NOW())", [material]);
    const invoice = (await pg.query("SELECT id,client_id FROM invoices WHERE status='issued' ORDER BY id LIMIT 1")).rows[0];
    const operation = (command, entityType, payload) => ({ command, payload, envelope: {
      operationId: randomUUID(), entityId: randomUUID(), entityType, schemaVersion: 1,
      baseVersion: null, occurredAt: new Date().toISOString()
    } });
    const operations = [
      operation('inventory.purchase.create','purchase',{ warehouseId: warehouse, purchaseDate: '2026-12-27',
        paidFrom: 'treasury', lines: [{ materialId: material, quantity: '2', unit: 'piece', unitCostPiasters: 1000 }] }),
      operation('sales.payment.collect','payment',{ clientId: invoice.client_id, receivedDate: '2026-12-27',
        amountPiasters: 100, allocations: [{ invoiceId: invoice.id, amountPiasters: 100 }] })
    ];
    const push = async h => request(h, adminBearer, '/api/v3/sync/push', {
      method: 'POST', body: JSON.stringify({ operations })
    });
    const applied = await push(handlerFor(db, stores));
    assert.equal(applied.status, 200);
    assert.deepEqual(applied.json.results.map(r => r.response?.status), ['applied','applied'], JSON.stringify(applied.json.results));
    assert.equal((await pg.query('SELECT count(*)::int AS n FROM stock_movements WHERE material_id=$1', [material])).rows[0].n, 1);
    assert.equal((await pg.query("SELECT count(*)::int AS n FROM treasury_entries WHERE source_type='payment' AND source_id=$1",
      [operations[1].envelope.entityId])).rows[0].n, 1);
    const first = await addRep(pg, initial.meta.adminUserId, 1);
    const second = await addRep(pg, initial.meta.adminUserId, 2);
    const { id: machine, client_id: client } = (await pg.query('SELECT id,client_id FROM machines ORDER BY id LIMIT 1')).rows[0];
    const cycle = randomUUID(), order = randomUUID(), card = randomUUID(), visit = randomUUID();
    const assignment = randomUUID();
    await pg.query("INSERT INTO maintenance_cycles(id,client_id,month,status,created_at,created_by) VALUES($1,$2,'2099-01','open',NOW(),$3)", [cycle,client,initial.meta.adminUserId]);
    await pg.query("INSERT INTO maintenance_orders(id,cycle_id,status,created_at,created_by) VALUES($1,$2,'assigned',NOW(),$3)", [order,cycle,initial.meta.adminUserId]);
    await pg.query("INSERT INTO order_assignments(id,order_id,employee_id,assigned_by,assigned_at,status) VALUES($1,$2,$3,$4,NOW(),'assigned')", [assignment,order,first.employeeId,initial.meta.adminUserId]);
    await pg.query("INSERT INTO maintenance_cards(id,order_id,machine_id,status,created_at,updated_at) VALUES($1,$2,$3,'assigned',NOW(),NOW())", [card,order,machine]);
    await pg.query("INSERT INTO visits(id,card_id,rep_employee_id,started_at,outcome,source_operation_id,created_at) VALUES($1,$2,$3,NOW(),'completed',$4,NOW())", [visit,card,first.employeeId,randomUUID()]);
    const baseline = await financialSnapshot(pg);
    const bytes = await sharp(randomBytes(768 * 400 * 3), { raw: { width: 768, height: 400, channels: 3 } })
      .png({ compressionLevel: 0 }).toBuffer();
    assert.ok(bytes.length > 262144);
    const file = new File([bytes], 'synthetic-visit.png', { type: 'image/png' });
    const storage = new Map();
    let loseChunk = true, loseLink = true;
    let handler = handlerFor(db, stores);
    let ui = await browser(handler, first.bearer, storage, path => {
      if (loseChunk && path.endsWith('/chunks')) { loseChunk = false; return true; } return false;
    });
    await assert.rejects(() => ui.uploadLinkedFile(file,'visit',visit,'after'), /response lost/);
    assert.equal((await pg.query("SELECT completed_bytes FROM file_transfers WHERE direction='upload'")).rows[0].completed_bytes, 262144);
    // Reopen both the browser and staging adapter, retaining only their persisted state.
    stores = createMemoryFileStores(stores.state);
    handler = handlerFor(db, stores);
    ui = await browser(handler, first.bearer, storage, path => {
      if (loseLink && path.endsWith('/links')) { loseLink = false; return true; } return false;
    });
    await assert.rejects(() => ui.uploadLinkedFile(file,'visit',visit,'after'), /response lost/);
    ui = await browser(handler, first.bearer, storage);
    const link = await ui.uploadLinkedFile(file,'visit',visit,'after');
    assert.equal(storage.size, 0);
    assert.equal((await pg.query('SELECT count(*)::int AS n FROM file_links WHERE entity_id=$1 AND deleted_at IS NULL', [visit])).rows[0].n, 1);
    assert.equal(link.sha256, hash(bytes));
    assert.equal((await pg.query('SELECT mime_type FROM files WHERE id=$1', [link.fileId])).rows[0].mime_type, 'image/png');
    const linkOperation = (await pg.query("SELECT operation_id FROM file_operations WHERE operation_kind='attach' AND details->>'link_id'=$1", [link.linkId])).rows[0].operation_id;
    let response = await request(handler, first.bearer, '/api/v3/files/' + link.fileId + '/links', {
      method: 'POST', body: JSON.stringify({ operationId: linkOperation, entityType: 'visit', entityId: visit, role: 'before', displayPosition: 0 })
    });
    assert.equal(response.status, 409);
    // Corrupt a persisted partial chunk and confirm the real handler refuses to index it.
    const badBytes = Buffer.from('synthetic corrupted upload');
    response = await request(handler, first.bearer, '/api/v3/files/transfers', { method: 'POST',
      body: JSON.stringify({ operationId: randomUUID(), expectedSha256: hash(badBytes), expectedBytes: badBytes.length, displayName: 'corrupt.bin' }) });
    assert.equal(response.status, 201);
    const badTransfer = response.json.transferId;
    const put = (offset, part) => request(handler, first.bearer, '/api/v3/files/transfers/' + badTransfer + '/chunks',
      { method: 'PUT', headers: { 'content-type': 'application/octet-stream', 'upload-offset': String(offset) }, body: part });
    assert.equal((await put(0, badBytes.subarray(0, 5))).status, 200);
    assert.equal((await put(0, Buffer.from('wrong'))).status, 409);
    stores.state.chunks.set(badTransfer + '/0', Buffer.from('wrong'));
    assert.equal((await put(5, badBytes.subarray(5))).status, 422);
    assert.equal((await pg.query('SELECT state FROM file_transfers WHERE id=$1', [badTransfer])).rows[0].state, 'failed');
    assert.equal((await pg.query('SELECT count(*)::int AS n FROM file_links WHERE entity_id=$1 AND deleted_at IS NULL', [visit])).rows[0].n, 1);
    await pg.query("UPDATE files SET scan_state='accepted' WHERE id=$1", [link.fileId]);
    const downloadable = { ...link, downloadable: true };
    let loseDownload = true;
    ui = await browser(handler, first.bearer, storage, path => {
      if (loseDownload && path.includes('/downloads/') && path.includes('/chunks?')) { loseDownload = false; return true; } return false;
    });
    await assert.rejects(() => ui.downloadLinkedFile(downloadable,'visit',visit), /response lost/);
    ui = await browser(handler, first.bearer, storage);
    await ui.downloadLinkedFile(downloadable,'visit',visit);
    assert.deepEqual(Buffer.from(await ui.downloaded().arrayBuffer()), bytes);
    const transfer = (await pg.query("SELECT id,operation_id FROM file_transfers WHERE direction='download'")).rows[0];
    response = await request(handler, first.bearer, '/api/v3/files/' + link.fileId + '/links', {
      method: 'POST', body: JSON.stringify({ operationId: randomUUID(), entityType: 'maintenance_card', entityId: card, role: 'after' })
    });
    assert.equal(response.status, 201);
    response = await request(handler, first.bearer, '/api/v3/files/downloads/' + transfer.id +
      '/chunks?entityType=maintenance_card&entityId=' + card + '&offset=0&size=1');
    assert.equal(response.status, 403);
    assert.equal(response.json.error.code, 'FILE_TRANSFER_SCOPE_MISMATCH');
    await pg.query('UPDATE file_transfers SET scope_entity_type=NULL,scope_entity_id=NULL WHERE id=$1', [transfer.id]);
    response = await request(handler, first.bearer, '/api/v3/files/downloads/' + transfer.id +
      '/chunks?entityType=visit&entityId=' + visit + '&offset=0&size=1');
    assert.equal(response.status, 409);
    assert.equal(response.json.error.code, 'FILE_TRANSFER_SCOPE_UNKNOWN');
    await pg.query("UPDATE file_transfers SET scope_entity_type='visit',scope_entity_id=$2 WHERE id=$1", [transfer.id,visit]);
    const blobKey = [...stores.state.blobs.keys()][0], original = stores.state.blobs.get(blobKey);
    stores.state.blobs.set(blobKey, Buffer.alloc(bytes.length, 0));
    response = await request(handler, first.bearer, '/api/v3/files/downloads/' + transfer.id +
      '/chunks?entityType=visit&entityId=' + visit + '&offset=0&size=1');
    assert.equal(response.status, 422);
    stores.state.blobs.set(blobKey, original);
    const snapshot = await pg.dumpDataDir('none');
    const saved = await financialSnapshot(pg);
    await pg.close();
    pg = new PGlite({ loadDataDir: snapshot }); db = adapterFor(pg);
    stores = createMemoryFileStores(stores.state); handler = handlerFor(db, stores);
    assert.deepEqual(await financialSnapshot(pg), saved);
    assert.deepEqual(saved, baseline);
    const replay = await push(handler);
    assert.deepEqual(replay.json.results.map(r => r.response?.status), ['applied','applied']);
    assert.ok(replay.json.results.every(r => r.response.duplicate === true));
    assert.deepEqual(await financialSnapshot(pg), saved);
    assert.equal(hash(await stores.files.get(blobKey)), link.sha256);
    // Reassignment invalidates old visit access, including replayed links and downloads.
    await pg.query("UPDATE order_assignments SET unassigned_at=NOW(),status='cancelled' WHERE id=$1", [assignment]);
    await pg.query("INSERT INTO order_assignments(id,order_id,employee_id,assigned_by,assigned_at,status) VALUES($1,$2,$3,$4,NOW(),'assigned')",
      [randomUUID(),order,second.employeeId,initial.meta.adminUserId]);
    response = await request(handler, first.bearer, '/api/v3/files/links?entityType=visit&entityId=' + visit);
    assert.equal(response.status, 403);
    response = await request(handler, first.bearer, '/api/v3/files/downloads/' + transfer.id +
      '/chunks?entityType=visit&entityId=' + visit + '&offset=0&size=1');
    assert.equal(response.status, 403);
    response = await request(handler, first.bearer, '/api/v3/files/' + link.fileId + '/links', {
      method: 'POST', body: JSON.stringify({ operationId: linkOperation, entityType: 'visit', entityId: visit, role: 'after', displayPosition: 0 })
    });
    assert.equal(response.status, 403);
    response = await request(handler, second.bearer, '/api/v3/files/links?entityType=maintenance_card&entityId=' + card);
    assert.equal(response.status, 200);
    await pg.query("UPDATE app_access SET enabled=FALSE WHERE user_id=$1 AND app_code='rep-android'", [second.userId]);
    response = await request(handler, second.bearer, '/api/v3/files/links?entityType=maintenance_card&entityId=' + card);
    assert.equal(response.status, 401);
    assert.deepEqual(await financialSnapshot(pg), baseline);
  } finally { await pg.close(); }
});
