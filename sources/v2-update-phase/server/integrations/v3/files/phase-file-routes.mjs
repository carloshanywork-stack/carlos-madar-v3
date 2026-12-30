// Mount only on a future isolated host with its own authenticated session.
// This module never connects to V2 or starts a listener.
export function mountPhaseFileRoutes(router, requireAuthenticated, reader, operations) {
  if (typeof requireAuthenticated !== 'function') throw new Error('AUTHENTICATION_REQUIRED');
  const base = '/update-phase/files';
  const user = req => {
    const id = req.user?.id;
    if (!Number.isSafeInteger(id) || id < 1) throw Object.assign(new Error('UNAUTHENTICATED'), { code: 'UNAUTHENTICATED' });
    return id;
  };
  const reference = req => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) throw Object.assign(new Error('INVALID_REFERENCE'), { code: 'INVALID_REFERENCE' });
    return { kind: 'visit_photo', id };
  };
  const route = fn => async (req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    try { await fn(req, res); } catch (error) {
      const statuses = { UNAUTHENTICATED: 401, FORBIDDEN: 403, REFERENCE_NOT_FOUND: 404,
        FILE_UNAVAILABLE_IN_UPDATE_PHASE: 404, PUBLICATION_DISABLED: 403, INVALID_REFERENCE: 400 };
      if (statuses[error.code]) return res.status(statuses[error.code]).json({ error: error.code });
      next(error);
    }
  };
  router.use(base, requireAuthenticated);
  router.get(base + '/card/:id/photos', route(async (req, res) => {
    res.json({ photos: reader.listCardPhotos(user(req), Number(req.params.id)) });
  }));
  router.get(base + '/visit_photo/:id', route(async (req, res) => {
    res.json(reader.describe(user(req), reference(req)));
  }));
  const sendContent = getReference => route(async (req, res) => {
    const { bytes } = await reader.read(user(req), getReference(req));
    const type = bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'image/jpeg'
      : bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? 'image/png'
      : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp'
      : 'application/octet-stream';
    res.type(type).send(bytes);
  });
  router.get(base + '/visit_photo/:id/content', sendContent(reference));
  router.get(base + '/card/:id/photos/:phase/:pathHash/content', sendContent(req => ({
    kind: 'card_photo', id: Number(req.params.id), phase: req.params.phase, pathHash: req.params.pathHash
  })));
  // Draft methods are exposed to the isolated host only. Its authentication and
  // CSRF protections must run before these routes.
  router.post(base + '/drafts', route(async (req, res) => {
    if (!Buffer.isBuffer(req.body?.bytes)) return res.status(400).json({ error: 'BINARY_DRAFT_REQUIRED' });
    res.status(201).json(await operations.prepare(user(req), req.body.operationId, req.body.reference, req.body.bytes));
  }));
  router.delete(base + '/drafts/:id', route(async (req, res) => {
    res.json(await operations.discard(user(req), req.params.id));
  }));
}
