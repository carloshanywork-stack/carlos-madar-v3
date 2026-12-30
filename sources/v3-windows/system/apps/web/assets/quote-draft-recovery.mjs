// A browser-local recovery copy for one signed-in user's quotation draft.
// An unacknowledged request is immutable so a retry uses the same operation ID.
export function createQuoteDraftRecovery(storage, userId, draftKey, makeId, now = () => new Date().toISOString()) {
  if (!userId || !draftKey) throw new Error('A user and draft key are required');
  const key = 'madar-v3-quote-draft:' + JSON.stringify([userId, draftKey]);
  const read = () => {
    const raw = storage.getItem(key);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return null; }
  };
  const write = (value) => { storage.setItem(key, JSON.stringify(value)); return value; };
  return Object.freeze({
    read,
    edit(payload, baseVersion) {
      const prior = read();
      return write({ payload, baseVersion, updatedAt: now(), pending: prior?.pending ?? null });
    },
    begin() {
      const draft = read();
      if (!draft) return null;
      if (!draft.pending) {
        draft.pending = { operationId: makeId(), entityId: makeId(), occurredAt: now(),
          payload: draft.payload, expectedVersion: draft.baseVersion };
        write(draft);
      }
      return draft.pending;
    },
    acknowledge(operationId, version) {
      const draft = read();
      if (!draft?.pending || draft.pending.operationId !== operationId) return false;
      if (JSON.stringify(draft.payload) === JSON.stringify(draft.pending.payload)) {
        storage.removeItem(key);
        return false;
      }
      draft.pending = null;
      draft.baseVersion = version;
      write(draft);
      return true;
    },
    rebase(version) {
      const draft = read();
      if (!draft) return false;
      draft.baseVersion = version;
      draft.pending = null;
      write(draft);
      return true;
    },
    clear() { storage.removeItem(key); }
  });
}
