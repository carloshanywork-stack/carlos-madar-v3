import { createHash } from 'node:crypto';

const namespace = Buffer.from('8e75843b6a54565d9d35b74fc8559178', 'hex');
export function stableId(value) {
  const bytes = createHash('sha1').update(namespace).update(String(value)).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 80;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.toString('hex');
  return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join('-');
}
const hash = value => createHash('sha256').update(value).digest('hex');
const fail = code => Object.assign(new Error(code), { code });
const positive = value => Number.isSafeInteger(value) && value > 0;
function paths(json) {
  try {
    const value = JSON.parse(json || '[]');
    return Array.isArray(value) ? value.filter(p => typeof p === 'string' && p.length > 0) : [];
  } catch { return []; }
}

// The caller supplies the authenticated V2 user ID, never a role from the client.
// Only this adapter can resolve a reference to a physical path.
export function createPhaseFileReader(db, originals, {allowSupervisor=false}={}) {
  function authorize(userId, row, kind) {
    if (!positive(userId)) throw fail('UNAUTHENTICATED');
    const user = db.prepare('SELECT id, role FROM users WHERE id=? AND active=1 AND deleted_at IS NULL').get(userId);
    if (!user) throw fail('UNAUTHENTICATED');
    if (user.role === 'admin') return;
    if (allowSupervisor && user.role === 'supervisor') return;
    if (user.role !== 'rep' || kind !== 'visit_photo' || row.rep_user_id !== userId
        || !db.prepare('SELECT 1 FROM maintenance_order_reps WHERE order_id=? AND user_id=?').get(row.order_id, userId)) {
      throw fail('FORBIDDEN');
    }
  }
  function resolve(userId, ref) {
    if (!ref || !positive(ref.id)) throw fail('INVALID_REFERENCE');
    let row, path, key;
    if (ref.kind === 'visit_photo') {
      row = db.prepare(`SELECT p.id,p.phase,p.stored_path,v.rep_user_id,v.order_id
        FROM rep_visit_photos p JOIN rep_visits v ON v.id=p.visit_id
        JOIN maintenance_cards c ON c.id=v.card_id
        JOIN maintenance_orders o ON o.id=v.order_id
        WHERE p.id=? AND v.status='completed' AND c.deleted_at IS NULL AND o.deleted_at IS NULL`).get(ref.id);
      if (!row) throw fail('REFERENCE_NOT_FOUND');
      path = row.stored_path; key = 'visit_photo:' + row.id;
    } else if (ref.kind === 'card_photo' && ['before','after'].includes(ref.phase)
        && typeof ref.pathHash === 'string' && /^[a-f0-9]{64}$/.test(ref.pathHash)) {
      row = db.prepare(`SELECT c.id,c.before_photos_json,c.after_photos_json,c.order_id
        FROM maintenance_cards c JOIN maintenance_orders o ON o.id=c.order_id
        WHERE c.id=? AND c.deleted_at IS NULL AND o.deleted_at IS NULL`).get(ref.id);
      if (!row) throw fail('REFERENCE_NOT_FOUND');
      path = paths(row[ref.phase + '_photos_json']).find(p => hash(p) === ref.pathHash);
      if (!path) throw fail('REFERENCE_NOT_FOUND');
      key = 'card_photo:' + row.id + ':' + ref.phase + ':' + ref.pathHash;
    } else throw fail('INVALID_REFERENCE');
    authorize(userId, row, ref.kind);
    if (typeof path !== 'string' || !path) throw fail('REFERENCE_NOT_FOUND');
    return { path, fileId: stableId(key), revision: hash(key + '\0' + path), ref: Object.freeze({ ...ref }) };
  }
  function describe(userId, ref) {
    const r = resolve(userId, ref);
    let availability;
    try { availability = originals.availability(r.path); }
    catch { availability = 'unavailable_in_update_phase'; }
    return Object.freeze({ fileId: r.fileId, revision: r.revision, reference: r.ref, availability });
  }
  async function read(userId, ref) {
    const r = resolve(userId, ref);
    const bytes = await originals.read(r.path);
    if (!Buffer.isBuffer(bytes) || !bytes.length) throw fail('ORIGINAL_UNAVAILABLE');
    // Recheck the assignment and reference after asynchronous I/O.
    if (resolve(userId, ref).revision !== r.revision) throw fail('REFERENCE_CHANGED');
    return Object.freeze({ ...describe(userId, ref), sha256: hash(bytes), byteSize: bytes.length, bytes });
  }
  function listCardPhotos(userId, id) {
    if (!positive(id)) throw fail('INVALID_REFERENCE');
    const row = db.prepare(`SELECT c.id,c.before_photos_json,c.after_photos_json
      FROM maintenance_cards c JOIN maintenance_orders o ON o.id=c.order_id
      WHERE c.id=? AND c.deleted_at IS NULL AND o.deleted_at IS NULL`).get(id);
    if (!row) throw fail('REFERENCE_NOT_FOUND');
    authorize(userId, row, 'card_photo');
    return ['before', 'after'].flatMap(phase => paths(row[phase + '_photos_json']).map((path, index) => {
      const reference = { kind: 'card_photo', id, phase, pathHash: hash(path) };
      let availability;
      try { availability = originals.availability(path); }
      catch { availability = 'unavailable_in_update_phase'; }
      return { ...describe(userId, reference), availability, position: index + 1 };
    }));
  }
  return Object.freeze({ describe, read, listCardPhotos });
}

export function openPhaseFileReader() { throw new Error('DATABASE_NOT_CONNECTED'); }
