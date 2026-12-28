import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createQuoteDraftRecovery } from '../../apps/web/assets/quote-draft-recovery.mjs';

test('local draft recovery preserves the exact unacknowledged request and isolates users', () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key)
  };
  const create = (user, key = 'new-quote') => createQuoteDraftRecovery(storage, user, key, randomUUID, () => '2026-12-27T10:00:00.000Z');
  const first = create('user-a');
  first.edit({ products: [{ description: 'first' }] }, null);
  const pending = first.begin();
  first.edit({ products: [{ description: 'second' }] }, null);
  const reopened = create('user-a');
  assert.deepEqual(reopened.begin(), pending);
  assert.equal(create('user-b').read(), null);
  assert.equal(create('user-a', 'quote:other').read(), null);
  assert.equal(reopened.acknowledge('wrong-operation', 1), false);
  assert.equal(reopened.acknowledge(pending.operationId, 1), true);
  const next = reopened.begin();
  assert.notEqual(next.operationId, pending.operationId);
  assert.equal(next.expectedVersion, 1);
  assert.equal(next.payload.products[0].description, 'second');
  assert.equal(reopened.acknowledge(next.operationId, 2), false);
  assert.equal(create('user-a').read(), null);
  first.edit({ products: [{ description: 'local conflict' }] }, 2);
  const conflicted = first.begin();
  assert.equal(first.rebase(4), true);
  const rebased = first.begin();
  assert.notEqual(rebased.operationId, conflicted.operationId);
  assert.equal(rebased.expectedVersion, 4);
  assert.equal(rebased.payload.products[0].description, 'local conflict');
});
