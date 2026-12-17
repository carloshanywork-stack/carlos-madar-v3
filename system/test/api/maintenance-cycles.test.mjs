import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createApiHandler } from '../../apps/api/server.mjs';
import { createV3ApiIntegrations } from '../../apps/api/integrations.mjs';

const principal = { userId: '123e4567-e89b-42d3-a456-426614174010', role: 'admin', permissionCodes: ['maintenance.manage'] };
const ids = {
  clientId: '123e4567-e89b-42d3-a456-426614174011',
  cycleId: '123e4567-e89b-42d3-a456-426614174012',
  operationId: '123e4567-e89b-42d3-a456-426614174013',
  areaId: '123e4567-e89b-42d3-a456-426614174014',
  repEmployeeId: '123e4567-e89b-42d3-a456-426614174015',
  orderId: '123e4567-e89b-42d3-a456-426614174016'
};
const env = { MADAR_V3_MODE: 'local-test', MADAR_V3_HOST: '127.0.0.1', MADAR_V3_API_PORT: '4174', MADAR_V3_WEB_PORT: '4173', MADAR_V3_DATA_ROOT: './.local-data' };

async function call(handler, method, url, { authenticated = true, body } = {}) {
  const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  request.method = method;
  request.url = url;
  request.headers = authenticated ? { authorization: 'Bearer synthetic-token', ...(body === undefined ? {} : { 'content-type': 'application/json' }) } : {};
  const response = { writeHead(statusCode, headers) { this.statusCode = statusCode; this.headers = headers; }, end(value) { this.body = value; } };
  await handler(request, response);
  return { ...response, json: JSON.parse(response.body) };
}

test('maintenance cycle API authenticates and strictly validates cycle creation and area publication requests', async () => {
  const calls = [];
  const handler = createApiHandler(env, {
    resolvePrincipal: async (request) => request.headers.authorization ? principal : null,
    listMonthlyMaintenanceCycles: async (actor, limit) => {
      calls.push(['list', actor, limit]);
      return [{ cycleId: ids.cycleId, month: '2026-12' }];
    },
    listMaintenanceCycleReferences: async (actor) => {
      calls.push(['references', actor]);
      return { clients: [], areas: [], representatives: [] };
    },
    createMonthlyMaintenanceCycle: async (actor, input) => {
      calls.push(['cycle', actor, input]);
      return { status: 'applied', cycleId: input.cycleId, cycleStatus: 'open' };
    },
    publishMaintenanceArea: async (actor, cycleId, input) => {
      calls.push(['publish', actor, cycleId, input]);
      return { status: 'applied', cycleId, areaId: input.areaId, orderId: input.orderId };
    }
  });
  const cycleInput = { clientId: ids.clientId, month: '2026-12', cycleId: ids.cycleId, operationId: ids.operationId };
  const listed = await call(handler, 'GET', '/api/v3/admin/maintenance/cycles?limit=5');
  assert.equal(listed.statusCode, 200);
  assert.equal(listed.json.cycles[0].cycleId, ids.cycleId);
  const references = await call(handler, 'GET', '/api/v3/admin/maintenance/cycle-references');
  assert.equal(references.statusCode, 200);
  assert.equal((await call(handler, 'POST', '/api/v3/admin/maintenance/cycles', { authenticated: false, body: cycleInput })).statusCode, 401);
  assert.equal((await call(handler, 'POST', '/api/v3/admin/maintenance/cycles', { body: cycleInput })).statusCode, 201);
  assert.equal((await call(handler, 'POST', '/api/v3/admin/maintenance/cycles?month=2026-12', { body: cycleInput })).statusCode, 400);
  assert.equal((await call(handler, 'POST', '/api/v3/admin/maintenance/cycles', { body: { ...cycleInput, unsupported: true } })).statusCode, 400);
  const publishInput = { operationId: ids.operationId, orderId: ids.orderId, areaId: ids.areaId, repEmployeeId: ids.repEmployeeId, note: 'تكليف تجريبي' };
  const published = await call(handler, 'POST', `/api/v3/admin/maintenance/cycles/${ids.cycleId}/areas`, { body: publishInput });
  assert.equal(published.statusCode, 201);
  assert.equal(published.json.areaId, ids.areaId);
  assert.equal((await call(handler, 'POST', `/api/v3/admin/maintenance/cycles/${ids.cycleId}/areas`, { body: { ...publishInput, unknown: 1 } })).statusCode, 400);
  assert.deepEqual(calls, [
    ['list', principal, 5],
    ['references', principal],
    ['cycle', principal, cycleInput],
    ['publish', principal, ids.cycleId, publishInput]
  ]);
});

test('cycle integrations enforce maintenance.manage before deriving trusted service actor permissions', async () => {
  const db = {
    query: async () => { throw new Error('unexpected database query for a denied principal'); },
    transaction: async () => { throw new Error('unexpected database transaction for a denied principal'); }
  };
  const integrations = createV3ApiIntegrations(db);
  const unprivilegedAdmin = { ...principal, permissionCodes: [] };
  assert.throws(
    () => integrations.createMonthlyMaintenanceCycle(unprivilegedAdmin, {
      clientId: ids.clientId, month: '2026-12', cycleId: ids.cycleId, operationId: ids.operationId
    }),
    (error) => error.code === 'FORBIDDEN'
  );
  assert.throws(
    () => integrations.publishMaintenanceArea(unprivilegedAdmin, ids.cycleId, {
      operationId: ids.operationId, orderId: ids.orderId, areaId: ids.areaId, repEmployeeId: ids.repEmployeeId
    }),
    (error) => error.code === 'FORBIDDEN'
  );
});
