import { createHash, randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';

const VALID_STATES = new Set(['queued', 'downloading', 'completed', 'failed', 'cancelled']);

export class QueuedDownloadManager {
  #items = new Map();

  enqueue({ downloadId = randomUUID(), fileId, entityType, entityId, expectedSha256, totalBytes }) {
    if (!fileId || !entityType || !entityId) {
      throw new DomainError('INVALID_QUEUED_DOWNLOAD', 400, 'بيانات تنزيل الملف المعلق غير مكتملة.');
    }
    if (!Number.isSafeInteger(totalBytes) || totalBytes < 0) {
      throw new DomainError('INVALID_QUEUED_DOWNLOAD', 400, 'حجم الملف المتوقع غير صالح.');
    }
    if (this.#items.has(downloadId)) {
      return this.#items.get(downloadId);
    }
    const entry = {
      downloadId,
      fileId,
      entityType,
      entityId,
      expectedSha256: expectedSha256 || null,
      totalBytes,
      receivedBytes: 0,
      chunks: [],
      state: 'queued',
      errorCode: null,
      createdAt: new Date().toISOString(),
      completedAt: null
    };
    this.#items.set(downloadId, entry);
    return { ...entry, chunks: undefined };
  }

  get(downloadId) {
    const entry = this.#items.get(downloadId);
    if (!entry) return null;
    return { ...entry, chunks: undefined };
  }

  list(stateFilter) {
    const out = [];
    for (const entry of this.#items.values()) {
      if (!stateFilter || entry.state === stateFilter) {
        out.push({ ...entry, chunks: undefined });
      }
    }
    return out;
  }

  appendChunk(downloadId, offset, chunkBytes) {
    const entry = this.#items.get(downloadId);
    if (!entry) throw new DomainError('DOWNLOAD_NOT_FOUND', 404, 'طلب التنزيل المعلق غير موجود.');
    if (entry.state === 'completed' || entry.state === 'cancelled') {
      throw new DomainError('DOWNLOAD_ALREADY_FINALIZED', 409, 'تم إنهاء طلب التنزيل مسبقاً.');
    }
    const buf = Buffer.isBuffer(chunkBytes) ? chunkBytes : Buffer.from(chunkBytes);
    if (offset !== entry.receivedBytes) {
      throw new DomainError('DOWNLOAD_OFFSET_MISMATCH', 409, 'موضع استئناف التنزيل غير مطابق للبايتات المستلمة.');
    }
    if (entry.receivedBytes + buf.length > entry.totalBytes) {
      throw new DomainError('DOWNLOAD_SIZE_EXCEEDED', 400, 'حجم الأجزاء تجاوز الحجم المتوقع للملف.');
    }
    entry.state = 'downloading';
    entry.chunks.push(buf);
    entry.receivedBytes += buf.length;
    return { downloadId, receivedBytes: entry.receivedBytes, totalBytes: entry.totalBytes, state: entry.state };
  }

  complete(downloadId) {
    const entry = this.#items.get(downloadId);
    if (!entry) throw new DomainError('DOWNLOAD_NOT_FOUND', 404, 'طلب التنزيل المعلق غير موجود.');
    if (entry.receivedBytes !== entry.totalBytes) {
      entry.state = 'failed';
      entry.errorCode = 'DOWNLOAD_INCOMPLETE';
      throw new DomainError('DOWNLOAD_INCOMPLETE', 409, 'الملف لم يكتمل تنزيله بعد.');
    }
    const full = Buffer.concat(entry.chunks);
    const actualSha256 = createHash('sha256').update(full).digest('hex');
    if (entry.expectedSha256 && actualSha256 !== entry.expectedSha256.toLowerCase()) {
      entry.state = 'failed';
      entry.errorCode = 'DOWNLOAD_HASH_MISMATCH';
      throw new DomainError('DOWNLOAD_HASH_MISMATCH', 422, 'بصمة الملف المنزّل غير مطابقة للمصدر.');
    }
    entry.state = 'completed';
    entry.completedAt = new Date().toISOString();
    return { downloadId, state: entry.state, sha256: actualSha256, bytes: full };
  }

  markFailed(downloadId, errorCode = 'NETWORK_ERROR') {
    const entry = this.#items.get(downloadId);
    if (!entry) throw new DomainError('DOWNLOAD_NOT_FOUND', 404, 'طلب التنزيل المعلق غير موجود.');
    if (!VALID_STATES.has(entry.state)) return null;
    entry.state = 'failed';
    entry.errorCode = String(errorCode);
    return this.get(downloadId);
  }
}
