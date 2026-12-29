import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyReceivedOutcome,
  applyPendingReceipts,
  claimOperation,
  enqueueOperation,
  listReadyOperations,
  recordNetworkFailure,
  recordServerReceipt,
  recoverExpiredSending,
  syncReadyOperations
} from '../../src/sync/local-queue.mjs';
import { DomainError } from '../../src/core/api-errors.mjs';

const session = Object.freeze({
  userId: '60000000-0000-4000-8000-000000000001',
  deviceId: '60000000-0000-4000-8000-000000000002'
});

function operation(operationId, overrides = {}) {
  return {
    command: 'maintenance.visit.note',
    envelope: {
      operationId,
      entityType: 'visit',
      entityId: '60000000-0000-4000-8000-000000000003',
      baseVersion: 1,
      schemaVersion: 1,
      occurredAt: '2026-12-13T10:00:00.000Z'
    },
    payload: { note: 'synthetic visit update' },
    ...overrides
  };
}

class MemoryQueueRepository {
  state = { operations: new Map(), mutations: [], drafts: [] };

  async transaction(callback) {
    const snapshot = structuredClone(this.state);
    const tx = {
      getOperation: async (id) => this.state.operations.get(id) ?? null,
      insertOperation: async (record) => {
        if (this.state.operations.has(record.operationId)) throw new Error('duplicate operation');
        this.state.operations.set(record.operationId, record);
      },
      updateOperation: async (record) => this.state.operations.set(record.operationId, record),
      listOperations: async () => [...this.state.operations.values()],
      applyMutation: async (mutation) => {
        if (mutation?.fail === true) throw new Error('synthetic local storage failure');
        this.state.mutations.push(mutation);
      },
      saveDraft: async (draft) => this.state.drafts.push(draft)
    };
    try {
      return await callback(tx);
    } catch (error) {
      this.state = snapshot;
      throw error;
    }
  }

  async listOperations() {
    return [...this.state.operations.values()];
  }
}

test('all queue recovery paths require the owner session and reject other devices', async () => {
  const repository = new MemoryQueueRepository();
  const id = '60000000-0000-4000-8000-000000000009';
  const other = { ...session, deviceId: '60000000-0000-4000-8000-000000000099' };
  await enqueueOperation(repository, session, operation(id), { now: 1000 });
  const receipt = { operationId: id, entityType: 'visit', entityId: '60000000-0000-4000-8000-000000000003', status: 'applied', entityVersion: 2 };
  for (const call of [
    () => listReadyOperations(repository), () => claimOperation(repository, id),
    () => recoverExpiredSending(repository), () => applyPendingReceipts(repository),
    () => applyReceivedOutcome(repository, id), () => recordServerReceipt(repository, id, receipt),
    () => recordNetworkFailure(repository, id, 'NETWORK_ERROR'),
    () => syncReadyOperations(repository, { connectivity: 'offline', transport: async () => null })
  ]) await assert.rejects(call, error => error.code === 'QUEUE_SESSION_REQUIRED');
  assert.deepEqual(await listReadyOperations(repository, { now: 1000, session: other }), []);
  await claimOperation(repository, id, { now: 1000, session });
  assert.equal(await recordNetworkFailure(repository, id, 'NETWORK_ERROR', { session: other }), null);
  await assert.rejects(recordServerReceipt(repository, id, receipt, { session: other }), error => error.code === 'QUEUE_OPERATION_NOT_FOUND');
  await recordServerReceipt(repository, id, receipt, { session });
  assert.deepEqual(await applyPendingReceipts(repository, { session: other }), []);
  assert.equal(repository.state.operations.get(id).status, 'received');
  assert.equal((await applyPendingReceipts(repository, { session }))[0].status, 'applied');
});

test('local queue writes a safe mutation and its operation atomically and idempotently', async () => {
  const repository = new MemoryQueueRepository();
  const first = operation('60000000-0000-4000-8000-000000000010');
  const queued = await enqueueOperation(repository, session, first, {
    connectivity: 'offline', now: 1000, mutation: { kind: 'visit-note', note: 'synthetic visit update' }
  });
  assert.equal(queued.status, 'queued');
  assert.equal(repository.state.mutations.length, 1);
  assert.equal(repository.state.operations.size, 1);

  const duplicate = await enqueueOperation(repository, session, first, {
    connectivity: 'offline', now: 2000, mutation: { kind: 'must-not-run' }
  });
  assert.equal(duplicate.status, 'duplicate');
  assert.equal(repository.state.mutations.length, 1);

  const changed = operation(first.envelope.operationId, { payload: { note: 'changed content' } });
  await assert.rejects(enqueueOperation(repository, session, changed, {
    connectivity: 'offline', now: 3000, mutation: { kind: 'must-not-run' }
  }), (error) => error instanceof DomainError && error.code === 'OPERATION_ID_REUSED');
  assert.equal(repository.state.mutations.length, 1);

  await assert.rejects(enqueueOperation(repository, session, operation('60000000-0000-4000-8000-000000000011'), {
    connectivity: 'offline', now: 4000, mutation: { fail: true }
  }), /synthetic local storage failure/);
  assert.equal(repository.state.operations.size, 1);
  assert.equal(repository.state.mutations.length, 1);
});

test('dependent operations wait for applied receipts; receipts remain stored after server acknowledgement', async () => {
  const repository = new MemoryQueueRepository();
  const parentId = '60000000-0000-4000-8000-000000000020';
  const childId = '60000000-0000-4000-8000-000000000021';
  await enqueueOperation(repository, session, operation(parentId), { now: 1000 });
  await enqueueOperation(repository, session, operation(childId, { dependencies: [parentId] }), { now: 1001 });
  assert.deepEqual((await listReadyOperations(repository, { now: 2000, session })).map((item) => item.operationId), [parentId]);

  await claimOperation(repository, parentId, { now: 2000, session });
  const received = await recordServerReceipt(repository, parentId, {
    operationId: parentId,
    entityType: 'visit',
    entityId: '60000000-0000-4000-8000-000000000003',
    status: 'applied',
    entityVersion: 2
  }, { now: 2100, session });
  assert.equal(received.status, 'received');
  const applied = await applyReceivedOutcome(repository, parentId, { session });
  assert.equal(applied.status, 'applied');
  assert.ok(repository.state.operations.has(parentId));
  assert.equal((await listReadyOperations(repository, { now: 2200, session }))[0].operationId, childId);
});

test('network retry uses backoff without changing the operation id and expired send leases recover', async () => {
  const repository = new MemoryQueueRepository();
  const id = '60000000-0000-4000-8000-000000000030';
  const original = await enqueueOperation(repository, session, operation(id), { now: 1000 });
  const fingerprint = original.operation.payloadFingerprint;
  await claimOperation(repository, id, { now: 1000, leaseMs: 1000, session });
  const retried = await recordNetworkFailure(repository, id, 'NETWORK_ERROR', { now: 1000, baseDelayMs: 500, maxDelayMs: 5000, session });
  assert.equal(retried.status, 'queued');
  assert.equal(retried.nextAttemptAt, 1500);
  assert.equal(retried.operationId, id);
  assert.equal(retried.payloadFingerprint, fingerprint);
  assert.equal((await listReadyOperations(repository, { now: 1499, session })).length, 0);
  assert.equal((await listReadyOperations(repository, { now: 1500, session }))[0].operationId, id);

  const secondClaim = await claimOperation(repository, id, { now: 1500, leaseMs: 1000, session });
  assert.equal(secondClaim.attempts, 2);
  assert.deepEqual(await recoverExpiredSending(repository, { now: 2500, session }), [id]);
  const recovered = await repository.state.operations.get(id);
  assert.equal(recovered.status, 'queued');
  assert.equal(recovered.lastErrorCode, 'SENDER_LEASE_EXPIRED');
});

test('financial operations offline remain unnumbered drafts and authority fields never enter the queue', async () => {
  const repository = new MemoryQueueRepository();
  const draftOnly = await enqueueOperation(repository, session, {
    risk: 'safe',
    command: 'invoice.issue',
    payload: { amountPiasters: 100000 }
  }, {
    connectivity: 'offline',
    now: 1000,
    draftMutation: () => ({ kind: 'invoice-draft', invoiceNumber: null, amountPiasters: 100000 })
  });
  assert.equal(draftOnly.status, 'draft_only');
  assert.equal(repository.state.operations.size, 0);
  assert.equal(repository.state.drafts[0].draft.invoiceNumber, null);
  assert.equal(repository.state.drafts[0].actorId, session.userId);
  assert.equal(repository.state.drafts[0].deviceId, session.deviceId);

  const paymentDraft = await enqueueOperation(repository, session, {
    risk: 'safe',
    command: 'sales.payment.collect',
    payload: { amountPiasters: 1000 }
  }, {
    connectivity: 'offline',
    now: 1001,
    draftMutation: () => ({ kind: 'payment-draft', amountPiasters: 1000 })
  });
  assert.equal(paymentDraft.status, 'draft_only');
  assert.equal(repository.state.operations.size, 0);

  await assert.rejects(enqueueOperation(repository, session, {
    risk: 'safe',
    command: 'invoice.issue',
    payload: { amountPiasters: 100000 }
  }, {
    connectivity: 'offline',
    now: 1001,
    draftMutation: () => ({ kind: 'invoice-draft', invoiceNumber: null, document_number: 'INV-2030-001', amountPiasters: 100000 })
  }), (error) => error instanceof DomainError && error.code === 'OFFLINE_NUMBER_RESERVATION_FORBIDDEN');
  assert.equal(repository.state.drafts.length, 2);

  const onlineId = '60000000-0000-4000-8000-000000000041';
  const online = await enqueueOperation(repository, session, {
    ...operation(onlineId),
    risk: 'safe',
    command: 'invoice.issue'
  }, { connectivity: 'online', now: 1002 });
  assert.equal(online.operation.risk, 'financial_sensitive');
  assert.equal(repository.state.operations.size, 1);

  await assert.rejects(enqueueOperation(repository, session, operation('60000000-0000-4000-8000-000000000040', {
    payload: { nested: { role: 'admin' } }
    }), { now: 1003 }), (error) => error instanceof DomainError && error.code === 'CLIENT_AUTHORITY_FIELD');
  assert.equal(repository.state.operations.size, 1);
  assert.equal(repository.state.drafts.length, 2);
});

test('server receipts must match an in-flight operation and use a known result state', async () => {
  const repository = new MemoryQueueRepository();
  const id = '60000000-0000-4000-8000-000000000050';
  await enqueueOperation(repository, session, operation(id), { now: 1000 });
  await assert.rejects(recordServerReceipt(repository, id, { operationId: id, status: 'unknown' }, { session }),
    (error) => error instanceof DomainError && error.code === 'SERVER_RECEIPT_INVALID');
  await assert.rejects(recordServerReceipt(repository, id, {
    operationId: id,
    entityType: 'visit',
    entityId: '60000000-0000-4000-8000-000000000003',
    status: 'applied',
    entityVersion: 2,
    privateValue: 'must-not-be-stored'
  }, { session }), (error) => error instanceof DomainError && error.code === 'SERVER_RECEIPT_INVALID');
  await assert.rejects(recordServerReceipt(repository, id, {
    operationId: id,
    entityType: 'visit',
    entityId: '60000000-0000-4000-8000-000000000003',
    status: 'applied',
    entityVersion: 2,
    approvalId: id
  }, { session }), (error) => error instanceof DomainError && error.code === 'SERVER_RECEIPT_INVALID');
  await claimOperation(repository, id, { now: 1000, session });
  await assert.rejects(recordServerReceipt(repository, id, { operationId: '60000000-0000-4000-8000-000000000051', status: 'applied' }, { session }),
    (error) => error instanceof DomainError && error.code === 'SERVER_RECEIPT_INVALID');
  assert.equal((await repository.state.operations.get(id)).status, 'sending');

  const response = {
    operationId: id,
    entityType: 'visit',
    entityId: '60000000-0000-4000-8000-000000000003',
    status: 'applied',
    entityVersion: 2
  };
  const received = await recordServerReceipt(repository, id, response, { now: 1100, session });
  assert.equal(received.status, 'received');
  assert.equal((await recordServerReceipt(repository, id, response, { now: 1200, session })).duplicate, true);
  await applyReceivedOutcome(repository, id, { session });
  assert.equal((await recordServerReceipt(repository, id, response, { now: 1300, session })).duplicate, true);
  await assert.rejects(recordServerReceipt(repository, id, { ...response, entityVersion: 3 }, { session }),
    (error) => error instanceof DomainError && error.code === 'SERVER_RECEIPT_REPLAY_MISMATCH');
  assert.equal((await repository.state.operations.get(id)).receipt.entityVersion, 2);
});

test('sync worker times out safely, preserves the operation id, and applies a later receipt', async () => {
  const repository = new MemoryQueueRepository();
  const id = '60000000-0000-4000-8000-000000000060';
  await enqueueOperation(repository, session, operation(id), { now: 1000 });
  let timedOut = false;
  const first = await syncReadyOperations(repository, {
    connectivity: 'online', session,
    now: 1100,
    timeoutMs: 10,
    baseDelayMs: 200,
    maxDelayMs: 1000,
    transport: async (_operation, { signal }) => {
      signal.addEventListener('abort', () => { timedOut = true; }, { once: true });
      return new Promise(() => {});
    }
  });
  assert.deepEqual(first, [{ operationId: id, status: 'queued', errorCode: 'NETWORK_TIMEOUT' }]);
  assert.equal(timedOut, true);
  const pending = await repository.state.operations.get(id);
  assert.equal(pending.status, 'queued');
  assert.equal(pending.nextAttemptAt, 1300);

  let sends = 0;
  const early = await syncReadyOperations(repository, {
    connectivity: 'online', session, now: 1299, timeoutMs: 50,
    transport: async () => { sends += 1; throw new Error('must not send early'); }
  });
  assert.deepEqual(early, []);
  assert.equal(sends, 0);

  const resumed = await syncReadyOperations(repository, {
    connectivity: 'online', session, now: 1300, timeoutMs: 50,
    transport: async (claimed) => {
      sends += 1;
      assert.equal(claimed.operationId, id);
      return {
        operationId: id,
        entityType: 'visit',
        entityId: '60000000-0000-4000-8000-000000000003',
        status: 'applied',
        entityVersion: 2
      };
    }
  });
  assert.deepEqual(resumed, [{ operationId: id, status: 'applied' }]);
  assert.equal(sends, 1);
  assert.equal((await repository.state.operations.get(id)).operationId, id);
});

test('sync worker applies a saved receipt on the next local pass without resending it', async () => {
  const repository = new MemoryQueueRepository();
  const id = '60000000-0000-4000-8000-000000000061';
  await enqueueOperation(repository, session, operation(id), { now: 1000 });
  await claimOperation(repository, id, { now: 1000, session });
  await recordServerReceipt(repository, id, {
    operationId: id,
    entityType: 'visit',
    entityId: '60000000-0000-4000-8000-000000000003',
    status: 'applied',
    entityVersion: 2
  }, { now: 1100, session });

  let sends = 0;
  const recovered = await syncReadyOperations(repository, {
    connectivity: 'offline', session,
    now: 1200,
    transport: async () => { sends += 1; throw new Error('must not send'); }
  });
  assert.deepEqual(recovered, [{ operationId: id, status: 'applied' }]);
  assert.equal(sends, 0);
  assert.equal((await applyPendingReceipts(repository, { session })).length, 0);
});
