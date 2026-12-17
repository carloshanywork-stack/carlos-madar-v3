import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createApiHandler } from '../../apps/api/server.mjs';
import { createV3ApiIntegrations } from '../../apps/api/integrations.mjs';

const env = {
  MADAR_V3_MODE: 'local-test',
  MADAR_V3_HOST: '127.0.0.1',
  MADAR_V3_API_PORT: '4174',
  MADAR_V3_WEB_PORT: '4173',
  MADAR_V3_DATA_ROOT: './.local-data'
};
const admin = {
  userId: '24000000-0000-4000-8000-000000000001',
  deviceId: '24000000-0000-4000-8000-000000000002',
  role: 'admin',
  roleCode: 'admin',
  deviceApproved: true,
  permissionCodes: ['users.manage', 'conflicts.manage']
};

async function call(handler, method, url, { principal = admin, body = null } = {}) {
  const request = Readable.from(body === null ? [] : [JSON.stringify(body)]);
  request.method = method;
  request.url = url;
  request.headers = {
    ...(principal ? { authorization: 'Bearer synthetic-token' } : {}),
    ...(body === null ? {} : { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(JSON.stringify(body))) })
  };
  const response = {
    writeHead(statusCode, headers) { this.statusCode = statusCode; this.headers = headers; },
    end(value) { this.body = value; }
  };
  await handler(request, response);
  return { statusCode: response.statusCode, json: JSON.parse(response.body) };
}

test('emergency API authenticates, records an approved peer heartbeat, and returns a read-only reconciliation plan', async () => {
  const handler = createApiHandler(env, {
    resolvePrincipal: async (request) => request.headers.authorization ? admin : null,
    getEmergencyStatus: (principal) => ({ principalId: principal.userId, mode: 'normal', peers: [] }),
    registerEmergencyHeartbeat: (principal, input) => ({
      ...input,
      authenticatedUserId: principal.userId,
      approved: principal.deviceApproved
    }),
    planEmergencyReconciliation: (principal, input) => ({
      principalId: principal.userId,
      proposals: input.localOperations.map((operation) => ({ operationId: operation.operationId, decision: 'review' }))
    })
  });

  const unauthenticated = await call(handler, 'GET', '/api/v3/admin/emergency/status', { principal: null });
  assert.equal(unauthenticated.statusCode, 401);

  const status = await call(handler, 'GET', '/api/v3/admin/emergency/status');
  assert.equal(status.statusCode, 200);
  assert.equal(status.json.mode, 'normal');

  const heartbeat = await call(handler, 'POST', '/api/v3/admin/emergency/heartbeat', {
    body: { deviceId: admin.deviceId, platform: 'windows', host: '127.0.0.1', port: 4174, priority: 10 }
  });
  assert.equal(heartbeat.statusCode, 200);
  assert.equal(heartbeat.json.authenticatedUserId, admin.userId);
  assert.equal(heartbeat.json.approved, true);

  const operationId = '24000000-0000-4000-8000-000000000003';
  const planned = await call(handler, 'POST', '/api/v3/admin/emergency/reconcile', {
    body: { localOperations: [{ operationId }], knownServerOperationIds: [], serverEntityVersions: {} }
  });
  assert.equal(planned.statusCode, 200);
  assert.deepEqual(planned.json.proposals, [{ operationId, decision: 'review' }]);

  const unsupported = await call(handler, 'DELETE', '/api/v3/admin/emergency/status');
  assert.equal(unsupported.statusCode, 404);
});

test('emergency reconciliation integration requires management permission and does not trust caller role/approval', () => {
  const integrations = createV3ApiIntegrations({
    query: async () => ({ rows: [] }),
    transaction: async (callback) => callback({
      query: async () => ({ rows: [] })
    })
  });
  assert.throws(
    () => integrations.planEmergencyReconciliation({
      userId: admin.userId, role: 'admin', permissionCodes: []
    }, { localOperations: [], knownServerOperationIds: [], serverEntityVersions: {} }),
    (error) => error.code === 'FORBIDDEN'
  );
  const result = integrations.registerEmergencyHeartbeat({
    userId: admin.userId,
    deviceId: admin.deviceId,
    role: 'rep',
    deviceApproved: false
  }, { deviceId: 'caller-forged-device', platform: 'windows', role: 'admin', host: '127.0.0.1', port: 4174 });
  const trustedPeer = result.peers.find((peer) => peer.deviceId === admin.deviceId);
  assert.equal(trustedPeer.approved, false);
  assert.notEqual(trustedPeer.deviceId, 'caller-forged-device');
  assert.notEqual(trustedPeer.role, 'admin');
});
