import { allowOnlyKeys, HttpError, optionalText, positiveId, requireObject } from '../http.js';

export function migrateVisitPhotoDecisions(database) {
  const version = '20261229-visit-photo-decisions';
  if (database.prepare('SELECT 1 FROM schema_migrations WHERE version = ?').get(version)) return;
  database.exec(`CREATE TABLE IF NOT EXISTS rep_visit_photo_decisions (
    id INTEGER PRIMARY KEY,
    photo_id INTEGER NOT NULL REFERENCES rep_visit_photos(id),
    decision TEXT NOT NULL CHECK (decision IN ('approve','reshoot')),
    note TEXT,
    actor_id INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_rep_photo_decision_latest ON rep_visit_photo_decisions(photo_id, id DESC);`);
  database.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(version);
}

export function decideVisitPhoto(database, visitIdInput, photoIdInput, input, actorId) {
  const visitId = positiveId(visitIdInput, 'visitId');
  const photoId = positiveId(photoIdInput, 'photoId');
  const actor = positiveId(actorId, 'actorId');
  const body = requireObject(input);
  allowOnlyKeys(body, ['action', 'note']);
  if (!['approve', 'reshoot'].includes(body.action)) throw new HttpError(400, 'Invalid photo decision.');
  const note = optionalText(body.note, 'note', { maxLength: 1000 });
  if (body.action === 'reshoot' && !note) throw new HttpError(400, 'A reshoot reason is required.');
  return database.transaction(() => {
    const photo = database.prepare(`SELECT p.id FROM rep_visit_photos p
      JOIN rep_visits v ON v.id = p.visit_id JOIN rep_visit_reviews r ON r.visit_id = v.id
      WHERE p.id = ? AND v.id = ? AND v.status = 'completed' AND r.status = 'pending'`).get(photoId, visitId);
    if (!photo) throw new HttpError(409, 'Photo is not part of a pending visit.');
    const previous = database.prepare('SELECT decision, note FROM rep_visit_photo_decisions WHERE photo_id = ? ORDER BY id DESC LIMIT 1').get(photoId);
    if (previous?.decision === body.action && (previous.note ?? null) === (note ?? null)) return { duplicate: true, previous };
    database.prepare('INSERT INTO rep_visit_photo_decisions (photo_id, decision, note, actor_id) VALUES (?, ?, ?, ?)').run(photoId, body.action, note, actor);
    return { duplicate: false, previous, decision: body.action, note };
  }).immediate();
}

export function assertNoRejectedVisitPhotos(database, visitId) {
  const blocked = database.prepare(`SELECT 1 FROM rep_visit_photos p
    JOIN rep_visit_photo_decisions d ON d.id = (
      SELECT id FROM rep_visit_photo_decisions WHERE photo_id = p.id ORDER BY id DESC LIMIT 1
    ) WHERE p.visit_id = ? AND d.decision = 'reshoot' LIMIT 1`).get(visitId);
  if (blocked) throw new HttpError(409, 'Resolve the rejected photo before approving this visit.');
}
