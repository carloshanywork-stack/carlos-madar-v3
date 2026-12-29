// Keep only timestamps for the current signed-in user, never financial values.
export function createCommandSourceStatus() {
  let owner = null;
  const successes = new Map();
  return {
    clear() { owner = null; successes.clear(); },
    update(userId, sources = {}) {
      if (!userId || owner !== userId) { owner = userId || null; successes.clear(); }
      const result = {};
      for (const key of ['finance','workshop','maintenance','decisions']) {
        const source = sources[key];
        if (userId && source?.status === 'ok' && source.data != null && Number.isFinite(Date.parse(source.checkedAt)))
          successes.set(key, source.checkedAt);
        result[key] = { ...(source ?? {}), status: source?.status === 'ok' && source.data != null ? 'ok' : 'unavailable',
          lastSuccessAt: successes.get(key) ?? null };
      }
      return result;
    }
  };
}

export function formatCommandSourceTime(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'لم تنجح القراءة بعد';
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone:'Africa/Cairo', dateStyle:'short', timeStyle:'medium' }).format(new Date(value));
}
