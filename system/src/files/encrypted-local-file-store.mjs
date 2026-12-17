import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { link, mkdir, open, readFile, readdir, rename, rm, stat, lstat, unlink, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';
import { DomainError } from '../core/api-errors.mjs';
import { resolveV3Path, V3_ROOT } from '../safety/boundaries.mjs';

const MAGIC = Buffer.from('MADARV3F');
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const RELATIVE_KEY_RE = /^[0-9a-f]{2}\/[0-9a-f]{64}\.m3f$/;
const QUARANTINE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function assertKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new TypeError('local file store requires an injected 32-byte protected key');
  }
}

function makeRelativeKey(sha256) {
  return sha256.slice(0, 2) + '/' + sha256 + '.m3f';
}

function makeAad(sha256, byteSize) {
  return Buffer.from('madar-v3-file:v1:' + sha256 + ':' + byteSize, 'utf8');
}

function encryptedEnvelope(bytes, key, sha256) {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(makeAad(sha256, bytes.length));
  const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([MAGIC, nonce, cipher.getAuthTag(), ciphertext]);
}

function decryptedEnvelope(envelope, key, sha256, byteSize) {
  const headerBytes = MAGIC.length + NONCE_BYTES + TAG_BYTES;
  if (envelope.length < headerBytes || !envelope.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new DomainError('FILE_INTEGRITY_FAILED', 422, 'ملف V3 المحلي تالف أو مش معروف.');
  }
  const nonceStart = MAGIC.length;
  const tagStart = nonceStart + NONCE_BYTES;
  const dataStart = tagStart + TAG_BYTES;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, envelope.subarray(nonceStart, tagStart));
    decipher.setAAD(makeAad(sha256, byteSize));
    decipher.setAuthTag(envelope.subarray(tagStart, dataStart));
    return Buffer.concat([decipher.update(envelope.subarray(dataStart)), decipher.final()]);
  } catch {
    throw new DomainError('FILE_INTEGRITY_FAILED', 422, 'فشل التحقق من تشفير الملف المحلي.');
  }
}

export function createEncryptedLocalFileStore({ key, rootRelative = '.local-data/private-files' } = {}) {
  assertKey(key);
  const root = resolveV3Path(rootRelative);
  const rel = relative(V3_ROOT, root);
  if (rel === '..' || rel.startsWith('..' + sep)) throw new Error('local file store must remain inside madar-v3');
  const contentKey = Buffer.from(key);
  let closed = false;

  function pathFor(relativeKey) {
    if (typeof relativeKey !== 'string' || !RELATIVE_KEY_RE.test(relativeKey)) {
      throw new DomainError('FILE_KEY_INVALID', 400, 'مسار الملف المحلي غير صالح.');
    }
    const storedPath = resolveV3Path(rootRelative + '/' + relativeKey);
    const storedRelative = relative(root, storedPath);
    if (storedRelative.startsWith('..' + sep) || storedRelative === '..') {
      throw new DomainError('FILE_KEY_INVALID', 400, 'مسار الملف المحلي خارج المجلد المسموح.');
    }
    return storedPath;
  }

  async function get(relativeKey, { sha256, byteSize } = {}) {
    if (closed) throw new DomainError('FILE_STORE_CLOSED', 410, 'مخزن الملفات المحلي اتقفل.');
    if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)
        || !Number.isSafeInteger(byteSize) || byteSize < 0 || byteSize > MAX_FILE_BYTES) {
      throw new DomainError('FILE_METADATA_INVALID', 400, 'بيانات الملف غير صالحة.');
    }
    const expectedKey = makeRelativeKey(sha256);
    if (relativeKey !== expectedKey) throw new DomainError('FILE_KEY_INVALID', 400, 'مفتاح الملف لا يطابق بصمته.');
    const filePath = pathFor(relativeKey);
    const readKey = Buffer.from(contentKey);
    try {
      const envelope = await readFile(filePath);
      const bytes = decryptedEnvelope(envelope, readKey, sha256, byteSize);
      if (bytes.length !== byteSize || digest(bytes) !== sha256) {
        throw new DomainError('FILE_INTEGRITY_FAILED', 422, 'بصمة الملف المحلي لا تطابق السجل.');
      }
      return bytes;
    } catch (error) {
      if (error?.code === 'ENOENT') return null;
      throw error;
    } finally {
      readKey.fill(0);
    }
  }

  async function put(input) {
    if (closed) throw new DomainError('FILE_STORE_CLOSED', 410, 'مخزن الملفات المحلي اتقفل.');
    if (!Buffer.isBuffer(input) && !(input instanceof Uint8Array)) {
      throw new TypeError('local file store accepts bytes only');
    }
    if (input.byteLength > MAX_FILE_BYTES) throw new DomainError('FILE_TOO_LARGE', 413, 'حجم الملف أكبر من الحد المحلي.');
    const bytes = Buffer.from(input);
    const sha256 = digest(bytes);
    const relativeKey = makeRelativeKey(sha256);
    const envelope = encryptedEnvelope(bytes, contentKey, sha256);
    const filePath = pathFor(relativeKey);
    await mkdir(dirname(filePath), { recursive: true });
    await resolveV3Path(rootRelative + '/' + relativeKey);
    try {
      await stat(filePath);
      const existing = await get(relativeKey, { sha256, byteSize: bytes.length });
      if (!existing || !existing.equals(bytes)) throw new DomainError('FILE_INTEGRITY_FAILED', 422, 'مفتاح المحتوى موجود بمحتوى مختلف.');
      return Object.freeze({ sha256, byteSize: bytes.length, relativeKey, created: false });
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }

    const actualTemporaryPath = resolve(dirname(filePath), '.' + sha256 + '.' + randomBytes(12).toString('hex') + '.tmp');
    const tempRelative = relative(root, actualTemporaryPath).split(sep).join('/');
    const tempTarget = resolve(root, tempRelative.split('/').join(sep));
    const tempRel = relative(root, tempTarget);
    if (tempRel === '..' || tempRel.startsWith('..' + sep) || resolveV3Path(rootRelative + '/' + tempRelative) !== tempTarget) {
      throw new DomainError('FILE_KEY_INVALID', 400, 'مسار الملف المحلي غير صالح.');
    }
    const fileHandle = await open(actualTemporaryPath, 'wx', 0o600);
    try {
      await fileHandle.writeFile(envelope);
      await fileHandle.sync();
    } catch (error) {
      await fileHandle.close();
      await rm(actualTemporaryPath, { force: true });
      throw error;
    }
    await fileHandle.close();
    try {
      await rename(actualTemporaryPath, filePath);
    } catch (error) {
      await rm(actualTemporaryPath, { force: true });
      if (error?.code === 'EEXIST' || error?.code === 'EPERM') {
        const existing = await get(relativeKey, { sha256, byteSize: bytes.length });
        if (existing?.equals(bytes)) return Object.freeze({ sha256, byteSize: bytes.length, relativeKey, created: false });
      }
      throw error;
    }
    return Object.freeze({ sha256, byteSize: bytes.length, relativeKey, created: true });
  }

  async function listBlobs() {
    if (closed) throw new DomainError('FILE_STORE_CLOSED', 410, 'مخزن الملفات المحلي اتقفل.');
    const blobs = [];
    let prefixes;
    try {
      prefixes = await readdir(root, { withFileTypes: true });
    } catch (error) {
      if (error?.code === 'ENOENT') return Object.freeze(blobs);
      throw error;
    }
    for (const prefix of prefixes) {
      if (!prefix.isDirectory() || !/^[0-9a-f]{2}$/.test(prefix.name)) continue;
      const directory = resolveV3Path(rootRelative + '/' + prefix.name);
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const match = /^([0-9a-f]{64})\.m3f$/.exec(entry.name);
        if (!match || match[1].slice(0, 2) !== prefix.name || !entry.isFile()) continue;
        const relativeKey = prefix.name + '/' + entry.name;
        const filePath = pathFor(relativeKey);
        const info = await lstat(filePath);
        if (info.isSymbolicLink() || !info.isFile()) continue;
        blobs.push(Object.freeze({
          sha256: match[1],
          relativeKey,
          encryptedByteSize: info.size
        }));
      }
    }
    return Object.freeze(blobs);
  }

  async function quarantineBlob(relativeKey, quarantineId) {
    if (closed) throw new DomainError('FILE_STORE_CLOSED', 410, 'مخزن الملفات المحلي اتقفل.');
    if (typeof relativeKey !== 'string' || !RELATIVE_KEY_RE.test(relativeKey)
        || !QUARANTINE_ID_RE.test(quarantineId ?? '')) {
      throw new DomainError('FILE_KEY_INVALID', 400, 'بيانات حجر الملف غير صالحة.');
    }
    const source = pathFor(relativeKey);
    const sourceInfo = await lstat(source);
    if (sourceInfo.isSymbolicLink() || !sourceInfo.isFile()) {
      throw new DomainError('FILE_QUARANTINE_SOURCE_INVALID', 409, 'مصدر الملف لم يعد ملفًا عاديًا.');
    }
    const quarantineRelative = rootRelative + '/quarantine/' + quarantineId;
    const quarantineDirectory = resolveV3Path(quarantineRelative);
    await mkdir(quarantineDirectory, { recursive: true });
    const destination = resolveV3Path(quarantineRelative + '/' + relativeKey.slice(3));
    const manifest = resolveV3Path(quarantineRelative + '/manifest.json');
    try {
      await stat(manifest);
      throw new DomainError('FILE_QUARANTINE_ID_EXISTS', 409, 'معرّف الحجر مستخدم بالفعل.');
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
    try {
      await writeFile(manifest, JSON.stringify({
        version: 1,
        quarantineId,
        relativeKey,
        sha256: relativeKey.slice(3, -4),
        encryptedByteSize: sourceInfo.size,
        quarantinedAt: new Date().toISOString()
      }), { flag: 'wx', mode: 0o600 });
      await rename(source, destination);
    } catch (error) {
      await rm(manifest, { force: true }).catch(() => {});
      throw error;
    }
    return Object.freeze({ quarantineId, relativeKey, encryptedByteSize: sourceInfo.size });
  }

  async function listQuarantinedBlobs() {
    if (closed) throw new DomainError('FILE_STORE_CLOSED', 410, 'مخزن الملفات المحلي اتقفل.');
    const quarantineRoot = resolveV3Path(rootRelative + '/quarantine');
    let entries;
    try {
      entries = await readdir(quarantineRoot, { withFileTypes: true });
    } catch (error) {
      if (error?.code === 'ENOENT') return Object.freeze([]);
      throw error;
    }
    const results = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !QUARANTINE_ID_RE.test(entry.name)) continue;
      const manifestPath = resolveV3Path(rootRelative + '/quarantine/' + entry.name + '/manifest.json');
      try {
        const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
        if (manifest.version !== 1 || manifest.quarantineId !== entry.name
            || !RELATIVE_KEY_RE.test(manifest.relativeKey)
            || manifest.sha256 !== manifest.relativeKey.slice(3, -4)
            || !Number.isSafeInteger(manifest.encryptedByteSize)) continue;
        const blobPath = resolveV3Path(rootRelative + '/quarantine/' + entry.name + '/' + manifest.relativeKey.slice(3));
        const blobInfo = await lstat(blobPath);
        if (!blobInfo.isFile() || blobInfo.size !== manifest.encryptedByteSize) continue;
        results.push(Object.freeze(manifest));
      } catch (error) {
        if (error?.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
      }
    }
    return Object.freeze(results);
  }

  async function restoreQuarantinedBlob(quarantineId) {
    if (closed) throw new DomainError('FILE_STORE_CLOSED', 410, 'مخزن الملفات المحلي اتقفل.');
    if (!QUARANTINE_ID_RE.test(quarantineId ?? '')) {
      throw new DomainError('FILE_KEY_INVALID', 400, 'معرّف الحجر غير صالح.');
    }
    const quarantineRelative = rootRelative + '/quarantine/' + quarantineId;
    const manifestPath = resolveV3Path(quarantineRelative + '/manifest.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    if (manifest.version !== 1 || manifest.quarantineId !== quarantineId
        || !RELATIVE_KEY_RE.test(manifest.relativeKey)
        || manifest.sha256 !== manifest.relativeKey.slice(3, -4)) {
      throw new DomainError('FILE_QUARANTINE_MANIFEST_INVALID', 422, 'سجل الحجر غير صالح.');
    }
    const destination = pathFor(manifest.relativeKey);
    try {
      await lstat(destination);
      throw new DomainError('FILE_RESTORE_DESTINATION_EXISTS', 409, 'الملف الأصلي موجود؛ لم يتم استبداله.');
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
    const quarantinedPath = resolveV3Path(quarantineRelative + '/' + manifest.relativeKey.slice(3));
    const info = await lstat(quarantinedPath);
    if (!info.isFile() || info.size !== manifest.encryptedByteSize) {
      throw new DomainError('FILE_QUARANTINE_CONTENT_INVALID', 422, 'محتوى الحجر لا يطابق سجله.');
    }
    await mkdir(dirname(destination), { recursive: true });
    await link(quarantinedPath, destination);
    try {
      await unlink(quarantinedPath);
    } catch (error) {
      await unlink(destination).catch(() => {});
      throw error;
    }
    await rm(resolveV3Path(quarantineRelative), { recursive: true, force: false });
    return Object.freeze({ quarantineId, relativeKey: manifest.relativeKey, restored: true });
  }

  return Object.freeze({
    put,
    get,
    listBlobs,
    quarantineBlob,
    listQuarantinedBlobs,
    restoreQuarantinedBlob,
    root,
    close() {
      if (!closed) contentKey.fill(0);
      closed = true;
    }
  });
}
