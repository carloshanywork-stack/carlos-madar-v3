import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createApiHandler, parseTrustedProxyIps, resolveLoginSource } from '../../apps/api/server.mjs';
import { DomainError } from '../../src/core/api-errors.mjs';

async function callApi(handler, remoteAddress, headers = {}, overrides = {}) {
  const url = overrides.url || '/api/v3/auth/sessions';
  const payload = overrides.payload || {
    login: overrides.login || 'synthetic.user',
    password: 'wrong-password',
    appCode: 'windows',
    platform: 'windows',
    installationId: 'synthetic-installation'
  };
  const request = Readable.from([Buffer.from(JSON.stringify(payload))]);
  request.method = 'POST';
  request.url = url;
  request.headers = { 'content-type': 'application/json', ...headers };
  request.socket = { remoteAddress };
  const response = {
    writeHead(statusCode, responseHeaders) { this.statusCode = statusCode; this.headers = responseHeaders; },
    end(value) { this.body = value; }
  };
  await handler(request, response);
  return { statusCode: response.statusCode, body: JSON.parse(response.body) };
}

function createRejectingHandler(env = {}) {
  let integrationCalls = 0;
  const handler = createApiHandler(env, {
    async createSession() {
      integrationCalls += 1;
      throw new DomainError('LOGIN_REJECTED', 401, 'Invalid synthetic credentials.');
    }
  });
  return { handler, calls: () => integrationCalls };
}

test('login source rate limit uses the socket peer, ignores forwarded headers, and leaves other sources independent', async () => {
  const { handler, calls } = createRejectingHandler();

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const response = await callApi(handler, '127.0.0.1', { 'x-forwarded-for': `198.51.100.${attempt + 1}` });
    assert.equal(response.statusCode, 401);
    assert.equal(response.body.error.code, 'LOGIN_REJECTED');
  }
  const limited = await callApi(handler, '127.0.0.1', { 'x-forwarded-for': '203.0.113.99' });
  assert.equal(limited.statusCode, 429);
  assert.equal(limited.body.error.code, 'LOGIN_RATE_LIMITED');
  assert.equal(calls(), 20);

  const independentSource = await callApi(handler, '127.0.0.2', {}, { login: 'synthetic.other' });
  assert.equal(independentSource.statusCode, 401);
  assert.equal(calls(), 21);
});

test('trusted proxy IP parsing and rightmost-untrusted X-Forwarded-For resolution', () => {
  const trusted = parseTrustedProxyIps(' 127.0.0.1, ::ffff:10.0.0.1, invalid, 10.0.0.2 ');
  assert.deepEqual([...trusted].sort(), ['10.0.0.1', '10.0.0.2', '127.0.0.1']);
  assert.equal(parseTrustedProxyIps(undefined).size, 0);
  assert.equal(parseTrustedProxyIps('').size, 0);

  const trustedProxy = parseTrustedProxyIps('127.0.0.1,10.0.0.2');
  const request = (remoteAddress, xff) => ({
    socket: { remoteAddress },
    headers: xff === undefined ? {} : { 'x-forwarded-for': xff }
  });
  assert.equal(resolveLoginSource(request('127.0.0.1', '203.0.113.5, 10.0.0.2'), trustedProxy), '203.0.113.5');
  assert.equal(resolveLoginSource(request('::ffff:127.0.0.1', '203.0.113.5'), trustedProxy), '203.0.113.5');
  assert.equal(resolveLoginSource(request('127.0.0.1', 'garbage, also-bad'), trustedProxy), '127.0.0.1');
  // An invalid rightmost hop must fall back to the peer immediately instead of trusting earlier hops.
  assert.equal(resolveLoginSource(request('127.0.0.1', '203.0.113.5, garbage'), trustedProxy), '127.0.0.1');
  assert.equal(resolveLoginSource(request('127.0.0.1', '203.0.113.5, '), trustedProxy), '127.0.0.1');
  assert.equal(resolveLoginSource(request('127.0.0.1'), trustedProxy), '127.0.0.1');
  assert.equal(resolveLoginSource(request('198.51.100.77', '203.0.113.5'), trustedProxy), '198.51.100.77');
  assert.equal(resolveLoginSource(request('127.0.0.1', '203.0.113.5'), new Set()), '127.0.0.1');
});

test('trusted proxy gives each forwarded client its own source bucket without locking other users', async () => {
  const { handler, calls } = createRejectingHandler({ MADAR_TRUSTED_PROXY_IPS: '127.0.0.1' });

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const response = await callApi(handler, '127.0.0.1', { 'x-forwarded-for': '198.51.100.10' });
    assert.equal(response.statusCode, 401);
  }
  const limitedClient = await callApi(handler, '127.0.0.1', { 'x-forwarded-for': '198.51.100.10' });
  assert.equal(limitedClient.statusCode, 429);
  assert.equal(limitedClient.body.error.code, 'LOGIN_RATE_LIMITED');

  // Another user on the trusted proxy loopback source remains unaffected.
  const otherUser = await callApi(handler, '127.0.0.1', {}, { login: 'synthetic.second.user' });
  assert.equal(otherUser.statusCode, 401);
  assert.equal(otherUser.body.error.code, 'LOGIN_REJECTED');
  assert.equal(calls(), 21);

  // Another login from a different forwarded client is also unaffected.
  const otherClient = await callApi(handler, '127.0.0.1', { 'x-forwarded-for': '198.51.100.20' }, { login: 'synthetic.third.user' });
  assert.equal(otherClient.statusCode, 401);
  assert.equal(calls(), 22);
});

test('per-account bucket blocks the same login across different sources after 20 failures', async () => {
  const { handler, calls } = createRejectingHandler({ MADAR_TRUSTED_PROXY_IPS: '127.0.0.1' });

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const response = await callApi(handler, '127.0.0.1', { 'x-forwarded-for': `198.51.100.${attempt + 1}` });
    assert.equal(response.statusCode, 401);
  }
  const sameLoginOtherSource = await callApi(handler, '127.0.0.1', { 'x-forwarded-for': '203.0.113.200' });
  assert.equal(sameLoginOtherSource.statusCode, 429);
  assert.equal(sameLoginOtherSource.body.error.code, 'LOGIN_RATE_LIMITED');
  assert.equal(calls(), 20);
});

test('device approval code endpoint applies the same source rate limit', async () => {
  let approvalCalls = 0;
  const handler = createApiHandler({ MADAR_TRUSTED_PROXY_IPS: '127.0.0.1' }, {
    async approveDeviceByCode() {
      approvalCalls += 1;
      throw new DomainError('INVALID_DEVICE_APPROVAL_CODE', 403, 'Invalid synthetic device code.');
    }
  });
  const payload = {
    login: 'synthetic.user',
    password: 'wrong-password',
    appCode: 'web',
    platform: 'web',
    installationId: 'synthetic-installation',
    deviceId: 'synthetic-device',
    approvalCode: '0000'
  };
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const response = await callApi(
      handler,
      '127.0.0.1',
      { 'x-forwarded-for': '198.51.100.44' },
      { url: '/api/v3/auth/devices/approve-by-code', payload }
    );
    assert.equal(response.statusCode, 403);
  }
  const limited = await callApi(
    handler,
    '127.0.0.1',
    { 'x-forwarded-for': '198.51.100.44' },
    { url: '/api/v3/auth/devices/approve-by-code', payload }
  );
  assert.equal(limited.statusCode, 429);
  assert.equal(limited.body.error.code, 'LOGIN_RATE_LIMITED');
  assert.equal(approvalCalls, 20);
});
