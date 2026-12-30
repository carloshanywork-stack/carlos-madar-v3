import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { createApiHandler } from '../../apps/api/server.mjs';
import {
  createV3ApiIntegrations,
  matchesDeviceApprovalCode,
  resolveDeviceApprovalCode
} from '../../apps/api/integrations.mjs';
import { hashPassword } from '../../src/auth/sessions.mjs';
import { DomainError } from '../../src/core/api-errors.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql',
  'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql',
  'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];

async function callApproval(handler, payload) {
  const request = Readable.from([Buffer.from(JSON.stringify(payload))]);
  request.method = 'POST';
  request.url = '/api/v3/auth/devices/approve-by-code';
  request.headers = { 'content-type': 'application/json' };
  request.socket = { remoteAddress: '127.0.0.1' };
  const response = {
    writeHead(statusCode, responseHeaders) { this.statusCode = statusCode; this.headers = responseHeaders; },
    end(value) { this.body = value; }
  };
  await handler(request, response);
  return { statusCode: response.statusCode, body: JSON.parse(response.body) };
}

test('device approval code resolves with local-test default only outside production', () => {
  assert.equal(resolveDeviceApprovalCode({}), '8563');
  assert.equal(resolveDeviceApprovalCode({ MADAR_V3_MODE: 'local-test' }), '8563');
  assert.equal(resolveDeviceApprovalCode({ MADAR_V3_MODE: 'local-test', MADAR_DEVICE_APPROVAL_CODE: ' 13579 ' }), '13579');
  assert.equal(resolveDeviceApprovalCode({ MADAR_V3_MODE: 'production', MADAR_DEVICE_APPROVAL_CODE: '654321' }), '654321');

  for (const env of [
    { MADAR_V3_MODE: 'production' },
    { MADAR_V3_MODE: 'production', MADAR_DEVICE_APPROVAL_CODE: '' },
    { MADAR_V3_MODE: 'production', MADAR_DEVICE_APPROVAL_CODE: '8563' },
    { MADAR_V3_MODE: 'production', MADAR_DEVICE_APPROVAL_CODE: '12345' },
    { MADAR_V3_MODE: 'staging', MADAR_DEVICE_APPROVAL_CODE: '12345' }
  ]) {
    assert.throws(
      () => resolveDeviceApprovalCode(env),
      (error) => error instanceof DomainError && error.code === 'AUTH_NOT_CONFIGURED' && error.status === 503
    );
  }
});

test('device approval code comparison is hash based and handles differing lengths', () => {
  assert.equal(matchesDeviceApprovalCode('654321', '654321'), true);
  assert.equal(matchesDeviceApprovalCode(' 654321 ', '654321'), true);
  assert.equal(matchesDeviceApprovalCode('654322', '654321'), false);
  assert.equal(matchesDeviceApprovalCode('1', '654321'), false);
  assert.equal(matchesDeviceApprovalCode('٦٥٤٣٢١', '654321'), false);
  assert.equal(matchesDeviceApprovalCode('anything', ''), false);
});

test('approve-by-code fails closed with 503 in production when the approval code is missing or weak', async () => {
  const forbiddenDb = {
    async query() { throw new Error('database must not be reached when approval code is not configured'); },
    async transaction() { throw new Error('database must not be reached when approval code is not configured'); }
  };
  const productionIntegrations = createV3ApiIntegrations(forbiddenDb, {
    env: { MADAR_V3_MODE: 'production' }
  });
  const handler = createApiHandler({}, {
    approveDeviceByCode: productionIntegrations.approveDeviceByCode
  });
  const payload = {
    login: 'synthetic.user',
    password: 'synthetic-password-123',
    appCode: 'web',
    platform: 'web',
    installationId: 'synthetic-installation',
    deviceId: 'synthetic-device',
    approvalCode: '654321'
  };
  const missing = await callApproval(handler, payload);
  assert.equal(missing.statusCode, 503);
  assert.equal(missing.body.error.code, 'AUTH_NOT_CONFIGURED');

  const weakIntegrations = createV3ApiIntegrations(forbiddenDb, {
    env: { MADAR_V3_MODE: 'production', MADAR_DEVICE_APPROVAL_CODE: '12345' }
  });
  const weakHandler = createApiHandler({}, { approveDeviceByCode: weakIntegrations.approveDeviceByCode });
  const weak = await callApproval(weakHandler, payload);
  assert.equal(weak.statusCode, 503);
  assert.equal(weak.body.error.code, 'AUTH_NOT_CONFIGURED');
});

test('approve-by-code rejects a wrong code with 403 in production and never queries the database', async () => {
  const forbiddenDb = {
    async query() { throw new Error('database must not be reached for a wrong approval code'); },
    async transaction() { throw new Error('database must not be reached for a wrong approval code'); }
  };
  const productionIntegrations = createV3ApiIntegrations(forbiddenDb, {
    env: { MADAR_V3_MODE: 'production', MADAR_DEVICE_APPROVAL_CODE: '654321' }
  });
  const handler = createApiHandler({}, {
    approveDeviceByCode: productionIntegrations.approveDeviceByCode
  });
  const wrong = await callApproval(handler, {
    login: 'synthetic.user',
    password: 'synthetic-password-123',
    appCode: 'web',
    platform: 'web',
    installationId: 'synthetic-installation',
    deviceId: 'synthetic-device',
    approvalCode: '12'
  });
  assert.equal(wrong.statusCode, 403);
  assert.equal(wrong.body.error.code, 'INVALID_DEVICE_APPROVAL_CODE');
});

async function seedAuthDb(db) {
  for (const file of schemaFiles) await db.exec(await readFile(resolve(root, 'db/design', file), 'utf8'));
  const departmentId = '40000000-0000-4000-8000-000000000001';
  const repEmployeeId = '40000000-0000-4000-8000-000000000002';
  const repUserId = '40000000-0000-4000-8000-000000000003';
  const repRoleId = '40000000-0000-4000-8000-000000000004';
  const pendingAndroidDeviceId = '40000000-0000-4000-8000-000000000005';
  const pendingWebDeviceId = '40000000-0000-4000-8000-000000000006';
  const repHash = await hashPassword('synthetic-rep-password-123');
  await db.query("INSERT INTO departments (id, code, name, created_at, updated_at) VALUES ($1, 'AUTH', 'Synthetic Auth', NOW(), NOW())", [departmentId]);
  await db.query(`
    INSERT INTO employees (id, department_id, employee_code, full_name, status, created_at, updated_at)
    VALUES ($1, $2, 'REP-AUTH', 'Synthetic Rep', 'active', NOW(), NOW())
  `, [repEmployeeId, departmentId]);
  await db.query(`
    INSERT INTO users (id, employee_id, login, login_key, password_hash, status, created_at, updated_at)
    VALUES ($1, $2, 'rep.one', 'rep.one', $3, 'active', NOW(), NOW())
  `, [repUserId, repEmployeeId, repHash]);
  await db.query("INSERT INTO roles (id, code, name) VALUES ($1, 'rep', 'مندوب')", [repRoleId]);
  await db.query(`
    INSERT INTO user_roles (user_id, role_id, app_code, valid_from)
    VALUES ($1, $2, 'rep-android', NOW() - INTERVAL '1 minute')
  `, [repUserId, repRoleId]);
  await db.query(`
    INSERT INTO app_access (user_id, app_code, enabled, changed_at) VALUES
      ($1, 'rep-android', TRUE, NOW()),
      ($1, 'web', TRUE, NOW())
  `, [repUserId]);
  await db.query(`
    INSERT INTO devices (id, owner_user_id, app_code, platform, installation_id, status, created_at) VALUES
      ($1, $3, 'rep-android', 'android', 'synthetic-rep-device', 'pending', NOW()),
      ($2, $3, 'web', 'web', 'synthetic-rep-web', 'pending', NOW())
  `, [pendingAndroidDeviceId, pendingWebDeviceId, repUserId]);
  return { repUserId, pendingAndroidDeviceId, pendingWebDeviceId };
}

test('approve-by-code approves an allowed pending device with the local-test default code', async () => {
  const db = new PGlite();
  try {
    const ids = await seedAuthDb(db);
    const integrations = createV3ApiIntegrations(db, { env: { MADAR_V3_MODE: 'local-test' } });
    const result = await integrations.approveDeviceByCode({
      login: 'rep.one',
      password: 'synthetic-rep-password-123',
      appCode: 'rep-android',
      platform: 'android',
      installationId: 'synthetic-rep-device',
      deviceId: ids.pendingAndroidDeviceId,
      approvalCode: '8563'
    });
    assert.equal(result.status, 'authenticated');
    assert.equal(typeof result.accessToken, 'string');
    const device = await db.query('SELECT status FROM devices WHERE id=$1', [ids.pendingAndroidDeviceId]);
    assert.equal(device.rows[0].status, 'approved');
  } finally {
    await db.close();
  }
});

test('approve-by-code refuses to approve a web device for a rep user even with the correct code', async () => {
  const db = new PGlite();
  try {
    const ids = await seedAuthDb(db);
    const integrations = createV3ApiIntegrations(db, { env: { MADAR_V3_MODE: 'local-test' } });
    await assert.rejects(integrations.approveDeviceByCode({
      login: 'rep.one',
      password: 'synthetic-rep-password-123',
      appCode: 'web',
      platform: 'web',
      installationId: 'synthetic-rep-web',
      deviceId: ids.pendingWebDeviceId,
      approvalCode: '8563'
    }), (error) => error instanceof DomainError && error.code === 'LOGIN_REJECTED' && error.status === 401);
    const device = await db.query('SELECT status FROM devices WHERE id=$1', [ids.pendingWebDeviceId]);
    assert.equal(device.rows[0].status, 'pending');
  } finally {
    await db.close();
  }
});
