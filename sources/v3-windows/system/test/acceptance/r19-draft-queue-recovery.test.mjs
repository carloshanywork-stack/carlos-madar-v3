import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID, createHash, webcrypto } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { runInNewContext } from 'node:vm';
import { createApiHandler } from '../../apps/api/server.mjs';
import { createV3ApiIntegrations } from '../../apps/api/integrations.mjs';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import { createQuoteDraftRecovery } from '../../apps/web/assets/quote-draft-recovery.mjs';
import { enqueueOperation, syncReadyOperations } from '../../src/sync/local-queue.mjs';
import { createLoopbackSyncTransport } from '../../src/sync/loopback-sync-transport.mjs';

const env = { MADAR_V3_MODE: 'local-test', MADAR_V3_HOST: '127.0.0.1',
  MADAR_V3_API_PORT: '4174', MADAR_V3_WEB_PORT: '4173', MADAR_V3_DATA_ROOT: './.local-data' };

class MemoryQueue {
  constructor(state = { operations: new Map(), drafts: [], mutations: [] }) { this.state = state; }
  async listOperations() { return [...this.state.operations.values()]; }
  async transaction(fn) {
    const snapshot = structuredClone(this.state);
    try {
      return await fn({
        getOperation: async id => this.state.operations.get(id) ?? null,
        insertOperation: async op => { if (this.state.operations.has(op.operationId)) throw new Error('duplicate'); this.state.operations.set(op.operationId, op); },
        updateOperation: async op => this.state.operations.set(op.operationId, op),
        listOperations: () => this.listOperations(),
        applyMutation: async value => this.state.mutations.push(value),
        saveDraft: async value => this.state.drafts.push(value)
      });
    } catch (error) { this.state = snapshot; throw error; }
  }
}

async function inProcess(handler, token, path, options = {}) {
  const body = Buffer.from(options.body ?? '');
  const req = Readable.from(body.length ? [body] : []);
  req.method = options.method ?? 'GET'; req.url = path;
  req.headers = { authorization: 'Bearer ' + token,
    ...(body.length ? { 'content-type': 'application/json', 'content-length': String(body.length) } : {}) };
  const res = { writeHead(status, headers) { this.status = status; this.headers = headers; },
    end(bytes) { this.body = bytes?.toString() ?? ''; } };
  await handler(req, res);
  return { ok: res.status >= 200 && res.status < 300, status: res.status,
    headers: { get: key => res.headers?.[key] ?? null }, async text() { return res.body; },
    json: JSON.parse(res.body) };
}

async function mountDraft(storage, apiRequest, userId) {
  const app = await readFile(new URL('../../apps/web/assets/app.mjs', import.meta.url), 'utf8');
  const workflow = await readFile(new URL('../../apps/web/assets/v5-workflows.mjs', import.meta.url), 'utf8');
  const submitStart = app.indexOf('async function submitV3SyncOperation(');
  const submitEnd = app.indexOf('function renderCutSourceOutline', submitStart);
  const saveStart = workflow.indexOf('    async function performAutosave()');
  const saveEnd = workflow.indexOf('    function scheduleAutosave()', saveStart);
  const reviewStart = workflow.indexOf("    bodyEl.querySelector('#v5-resolve-draft-conflict')?.addEventListener");
  const reviewEnd = workflow.indexOf('    function restoreDraft(', reviewStart);
  assert.ok(submitStart >= 0 && submitEnd > submitStart && saveStart >= 0 && saveEnd > saveStart && reviewStart >= 0 && reviewEnd > reviewStart);
  const controls = new Map(), pills = [];
  let resolveTwo;
  const twoSaves = new Promise(resolve => { resolveTwo = resolve; });
  const bodyEl = { querySelector(selector) {
    if (!controls.has(selector)) controls.set(selector, { hidden: true, textContent: '', handlers: {},
      addEventListener(event, fn) { this.handlers[event] = fn; } });
    return controls.get(selector);
  } };
  const recovery = createQuoteDraftRecovery(storage, userId, 'new-quote', randomUUID);
  const context = { recovery, apiRequest, crypto: webcrypto, bodyEl, formEl: { isConnected: true },
    setPill: (text, state) => {
      pills.push({ text, state });
      if (pills.filter(p => p.state === 'is-saved').length === 2) resolveTwo();
    }, notify: text => pills.push({ text }),
    setTimeout: () => 1, clearTimeout() {} };
  runInNewContext(`let draftVersion=null, savingDraft=false, saveAgain=false, retryTimer=null, retryCount=0, reviewedServerVersion, recoveryChoicePending=false;
    const draftKey='new-quote', submitOp=submitV3SyncOperation;
    ` + app.slice(submitStart, submitEnd) + workflow.slice(saveStart, saveEnd) +
    workflow.slice(reviewStart, reviewEnd) + '\n;globalThis.save=performAutosave;', context);
  return { recovery, save: context.save, bodyEl, pills, twoSaves };
}

test('D120 real draft save, lost acknowledgement, conflict review and queued replay preserve one effect', async () => {
  const { pg, adapter, meta } = await createSyntheticDemoDatabase();
  try {
    const token = randomBytes(32).toString('base64url');
    await pg.query("INSERT INTO sessions(id,user_id,device_id,token_hash,issued_at,expires_at) VALUES($1,$2,$3,$4,NOW(),NOW()+INTERVAL '1 day')",
      [randomUUID(), meta.adminUserId, meta.adminDeviceId, createHash('sha256').update(token).digest('hex')]);
    const handler = createApiHandler(env, createV3ApiIntegrations(adapter, { env }));
    let lose = true;
    const api = async (path, options) => {
      const res = await inProcess(handler, token, path, options);
      if (lose && path.endsWith('/sync/push')) { lose = false; throw new Error('synthetic lost reply'); }
      if (!res.ok) throw new Error(res.json.error?.code ?? 'API_FAILED');
      return res.json;
    };
    const values = new Map(), storage = { getItem: k => values.get(k) ?? null,
      setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k) };
    let ui = await mountDraft(storage, api, meta.adminUserId);
    ui.recovery.edit({ products: [{ description: 'first' }] }, null);
    const pending = ui.recovery.begin();
    await ui.save();
    assert.equal(ui.pills.at(-1).state, 'is-error');
    assert.equal((await pg.query("SELECT version FROM quotation_draft_autosaves WHERE user_id=$1 AND draft_key='new-quote'", [meta.adminUserId])).rows[0].version, 1);
    ui.recovery.edit({ products: [{ description: 'newer offline edit' }] }, null);
    ui = await mountDraft(storage, api, meta.adminUserId);
    assert.equal(ui.recovery.begin().operationId, pending.operationId);
    await ui.save();
    await ui.twoSaves;
    assert.equal(ui.recovery.read(), null);
    assert.equal((await pg.query('SELECT count(*)::int AS n FROM sync_operations WHERE operation_id=$1', [pending.operationId])).rows[0].n, 1);
    assert.equal((await pg.query("SELECT version FROM quotation_draft_autosaves WHERE user_id=$1 AND draft_key='new-quote'", [meta.adminUserId])).rows[0].version, 2);
    ui.recovery.edit({ products: [{ description: 'local edit' }] }, 2);
    const remote = { command: 'quotation.draft.autosave', envelope: { operationId: randomUUID(), entityId: randomUUID(),
      entityType: 'quotation', schemaVersion: 1, baseVersion: null, occurredAt: new Date().toISOString() },
      payload: { draftKey: 'new-quote', payload: { products: [{ description: 'remote edit' }] }, expectedVersion: 2 } };
    const changed = await api('/api/v3/sync/push', { method: 'POST', body: JSON.stringify({ operations: [remote] }) });
    assert.equal(changed.results[0].response.details.version, 3);
    await ui.save();
    const resolve = ui.bodyEl.querySelector('#v5-resolve-draft-conflict');
    assert.equal(resolve.hidden, false);
    await resolve.handlers.click();
    assert.match(ui.bodyEl.querySelector('#v5-draft-conflict-content').textContent, /remote edit/);
    await ui.bodyEl.querySelector('#v5-confirm-draft-rebase').handlers.click();
    const saved = (await pg.query("SELECT version,payload_json FROM quotation_draft_autosaves WHERE user_id=$1 AND draft_key='new-quote'", [meta.adminUserId])).rows[0];
    assert.equal(saved.version, 4);
    assert.equal(saved.payload_json.products[0].description, 'local edit');
    assert.equal(ui.recovery.read(), null);

    const session = { userId: meta.adminUserId, deviceId: meta.adminDeviceId, accessToken: token };
    let queue = new MemoryQueue();
    const op = { command: 'quotation.draft.autosave', envelope: { operationId: randomUUID(), entityId: randomUUID(),
      entityType: 'quotation', schemaVersion: 1, baseVersion: null, occurredAt: new Date().toISOString() },
      payload: { draftKey: 'queued-draft', payload: { products: [{ description: 'queued' }] }, expectedVersion: null } };
    await enqueueOperation(queue, session, op, { now: 1000 });
    let sends = 0, loseQueueReply = true;
    const transport = createLoopbackSyncTransport({ sessionProvider: async () => session,
      fetchImpl: async (_url, options) => {
        sends++;
        const res = await inProcess(handler, token, '/api/v3/sync/push', options);
        if (loseQueueReply) { loseQueueReply = false; throw new Error('lost'); }
        return res;
      } });
    const worker = (owner, now) => syncReadyOperations(queue, { session: owner, connectivity: 'online',
      now, baseDelayMs: 100, maxDelayMs: 1000, transport });
    assert.equal((await worker(session, 1000))[0].status, 'queued');
    queue = new MemoryQueue(structuredClone(queue.state));
    assert.deepEqual(await worker({ ...session, userId: randomUUID() }, 1100), []);
    await assert.rejects(() => transport({ ...queue.state.operations.get(op.envelope.operationId), deviceId: randomUUID() }),
      e => e.code === 'SYNC_SESSION_MISMATCH');
    assert.equal(sends, 1);
    assert.equal((await worker(session, 1100))[0].status, 'applied');
    assert.equal(sends, 2);
    assert.equal((await pg.query("SELECT version FROM quotation_draft_autosaves WHERE user_id=$1 AND draft_key='queued-draft'", [meta.adminUserId])).rows[0].version, 1);
    assert.equal((await pg.query('SELECT count(*)::int AS n FROM sync_receipts WHERE operation_id=$1', [op.envelope.operationId])).rows[0].n, 1);
    const workerDevice = randomUUID(), workerToken = randomBytes(32).toString('base64url');
    await pg.query("INSERT INTO user_roles(user_id,role_id,app_code,valid_from) SELECT $1,id,'web',NOW()-INTERVAL '1 minute' FROM roles WHERE code='operations'", [meta.workerUserId]);
    await pg.query("INSERT INTO app_access(user_id,app_code,enabled,changed_by,changed_at) VALUES($1,'web',TRUE,$2,NOW())", [meta.workerUserId,meta.adminUserId]);
    await pg.query("INSERT INTO devices(id,owner_user_id,app_code,platform,installation_id,status,version,approved_by,approved_at,created_at) VALUES($1,$2,'web','web','r19-worker-device','approved',1,$3,NOW(),NOW())",
      [workerDevice,meta.workerUserId,meta.adminUserId]);
    await pg.query("INSERT INTO sessions(id,user_id,device_id,token_hash,issued_at,expires_at) VALUES($1,$2,$3,$4,NOW(),NOW()+INTERVAL '1 day')",
      [randomUUID(),meta.workerUserId,workerDevice,createHash('sha256').update(workerToken).digest('hex')]);
    const forbiddenOp = { ...op, envelope: { ...op.envelope, operationId: randomUUID(), entityId: randomUUID() } };
    const denied = await inProcess(handler, workerToken, '/api/v3/sync/push', { method: 'POST',
      body: JSON.stringify({ operations: [forbiddenOp] }) });
    assert.equal(denied.json.results[0].status, 403);
    assert.equal((await pg.query('SELECT count(*)::int AS n FROM sync_operations WHERE operation_id=$1', [forbiddenOp.envelope.operationId])).rows[0].n, 0);
    await pg.query('UPDATE sessions SET revoked_at=NOW() WHERE user_id=$1', [meta.adminUserId]);
    assert.equal((await inProcess(handler, token, '/api/v3/v5/overview')).status, 401);
  } finally { await pg.close(); }
});
