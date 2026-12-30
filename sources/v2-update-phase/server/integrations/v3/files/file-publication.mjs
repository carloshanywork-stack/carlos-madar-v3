import { createHash } from 'node:crypto';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = code => Object.assign(new Error(code), { code });

// All writes are local drafts. Publication has no owner connection in Update Phase.
export function createPhaseFileOperations({ reader, drafts }) {
  async function preparedFor(userId, operationId) {
    if (!uuid.test(operationId)) throw fail('INVALID_OPERATION');
    const entry = await drafts.event(operationId, 'prepared');
    if (!entry || entry.userId !== userId) throw fail('FORBIDDEN');
    reader.describe(userId, entry.reference);
    return entry;
  }
  async function prepare(userId, operationId, reference, bytes) {
    if (!uuid.test(operationId) || !Number.isSafeInteger(userId) || !Buffer.isBuffer(bytes)
        || !bytes.length || bytes.length > 64 * 1024 * 1024) throw fail('INVALID_OPERATION');
    if (await drafts.event(operationId, 'decision')) throw fail('OPERATION_FINISHED');
    const original = await reader.read(userId, reference);
    const entry = { operationId, userId, reference: original.reference, fileId: original.fileId,
      expectedRevision: original.revision, originalSha256: original.sha256,
      draftSha256: digest(bytes), byteSize: bytes.length };
    // Reserve the operation before writing its bytes. A retry can complete an
    // interrupted write using the same content, and conflicting retries cannot replace it.
    await drafts.append(operationId, 'prepared', entry);
    await drafts.putBlob(operationId, bytes);
    if (await drafts.event(operationId, 'decision')) {
      await drafts.removeBlob(operationId, entry.draftSha256);
      throw fail('OPERATION_FINISHED');
    }
    return Object.freeze(entry);
  }
  async function readDraft(userId, operationId) {
    const entry = await preparedFor(userId, operationId);
    if (await drafts.event(operationId, 'decision')) throw fail('OPERATION_FINISHED');
    const bytes = await drafts.getBlob(operationId, entry.draftSha256);
    if (bytes.length !== entry.byteSize) throw fail('DRAFT_INTEGRITY_FAILED');
    return bytes;
  }
  async function discard(userId, operationId) {
    const entry = await preparedFor(userId, operationId);
    await drafts.append(operationId, 'decision', { action: 'discard' });
    await drafts.removeBlob(operationId, entry.draftSha256);
    await drafts.append(operationId, 'discarded', { operationId });
    return { state: 'discarded' };
  }
  async function recover(userId, operationId) {
    const entry = await preparedFor(userId, operationId);
    const decision = await drafts.event(operationId, 'decision');
    if (decision?.action === 'discard') return discard(userId, operationId);
    if (decision) return { state: 'needs_review' };
    try { await drafts.getBlob(operationId, entry.draftSha256); }
    catch { return { state: 'needs_review' }; }
    return { state: 'prepared' };
  }
  async function publish() { throw fail('PUBLICATION_DISABLED'); }
  return Object.freeze({ prepare, readDraft, discard, recover, publish });
}
