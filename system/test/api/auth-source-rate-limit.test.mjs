import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createApiHandler } from '../../apps/api/server.mjs';
import { DomainError } from '../../src/core/api-errors.mjs';

async function callApi(handler, remoteAddress, headers = {}) {
  const request = Readable.from([Buffer.from(JSON.stringify({
    login: 'synthetic.user',
    password: 'wrong-password',
    appCode: 'windows',
    platform: 'windows',
    installationId: 'synthetic-installation'
  }))]);
  request.method = 'POST';
  request.url = '/api/v3/auth/sessions';
  request.headers = { 'content-type': 'application/json', ...headers };
  request.socket = { remoteAddress };
  const response = {
    writeHead(statusCode, responseHeaders) { this.statusCode = statusCode; this.headers = responseHeaders; },
    end(value) { this.body = value; }
  };
  await handler(request, response);
  return { statusCode: response.statusCode, body: JSON.parse(response.body) };
}

test('login source rate limit uses the socket peer, ignores forwarded headers, and leaves other sources independent', async () => {
  let integrationCalls = 0;
  const handler = createApiHandler({}, {
    async createSession() {
      integrationCalls += 1;
      throw new DomainError('LOGIN_REJECTED', 401, 'Invalid synthetic credentials.');
    }
  });

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const response = await callApi(handler, '127.0.0.1', { 'x-forwarded-for': `198.51.100.${attempt + 1}` });
    assert.equal(response.statusCode, 401);
    assert.equal(response.body.error.code, 'LOGIN_REJECTED');
  }
  const limited = await callApi(handler, '127.0.0.1', { 'x-forwarded-for': '203.0.113.99' });
  assert.equal(limited.statusCode, 429);
  assert.equal(limited.body.error.code, 'LOGIN_RATE_LIMITED');
  assert.equal(integrationCalls, 20);

  const independentSource = await callApi(handler, '127.0.0.2');
  assert.equal(independentSource.statusCode, 401);
  assert.equal(integrationCalls, 21);
});
