import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, open, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { phaseWork, assertWithin } from '../../../config/update-phase-paths.js';
import { withSafeDirectory } from './safe-phase-fs.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const hashPattern = /^[a-f0-9]{64}$/;
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const eventNames = new Set(['prepared','decision','discarded']);

function createStore(root, prefix = []) {
  function operation(id) {
    if (!uuidPattern.test(id)) throw new Error('INVALID_OPERATION');
    return id.toLowerCase();
  }
  function blobName(hash) {
    if (!hashPattern.test(hash)) throw new Error('INVALID_DIGEST');
    return hash;
  }
  async function read(parts, name) {
    try {
      return await withSafeDirectory(root, [...prefix, ...parts], false, async dir => {
        const handle = await open(join(dir, name), constants.O_RDONLY | constants.O_NOFOLLOW);
        try {
          if (!(await handle.stat()).isFile()) throw new Error('UNSAFE_DRAFT_PATH');
          return await handle.readFile();
        } finally { await handle.close(); }
      });
    } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }
  async function put(parts, name, bytes) {
    await withSafeDirectory(root, [...prefix, ...parts], true, async (dir, directory) => {
      const temporary = join(dir, '.incoming-' + randomUUID());
      const handle = await open(temporary, 'wx', 0o600);
      try {
        try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
        try { await link(temporary, join(dir, name)); }
        catch (error) {
          if (error.code !== 'EEXIST') throw error;
          const existing = await read(parts, name);
          if (!existing?.equals(bytes)) throw new Error('DRAFT_CONFLICT');
        }
        await directory.sync();
      } finally { await unlink(temporary); }
    });
  }
  function eventName(id, event) {
    if (!eventNames.has(event)) throw new Error('INVALID_OPERATION');
    return operation(id) + '.' + event + '.json';
  }
  return Object.freeze({
    async putBlob(id, bytes) {
      if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 64 * 1024 * 1024) throw new Error('INVALID_DRAFT');
      const sha256 = digest(bytes);
      await put(['drafts', operation(id)], sha256, bytes);
      return { sha256, byteSize: bytes.length };
    },
    async getBlob(id, sha256) {
      const bytes = await read(['drafts', operation(id)], blobName(sha256));
      if (!bytes || digest(bytes) !== sha256) throw new Error('DRAFT_INTEGRITY_FAILED');
      return bytes;
    },
    async removeBlob(id, sha256) {
      const parts = ['drafts', operation(id)], name = blobName(sha256);
      const bytes = await read(parts, name);
      if (!bytes) return;
      if (digest(bytes) !== sha256) throw new Error('DRAFT_INTEGRITY_FAILED');
      await withSafeDirectory(root, [...prefix, ...parts], false, async (dir, directory) => {
        const path = join(dir, name);
        const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
        try {
          const held = await handle.stat(), current = await lstat(path);
          if (!held.isFile() || held.dev !== current.dev || held.ino !== current.ino
              || digest(await handle.readFile()) !== sha256) throw new Error('DRAFT_INTEGRITY_FAILED');
          await unlink(path);
          await directory.sync();
        } finally { await handle.close(); }
      });
    },
    async append(id, event, value) {
      await put(['journal'], eventName(id, event), Buffer.from(JSON.stringify(value)));
    },
    async event(id, event) {
      const bytes = await read(['journal'], eventName(id, event));
      return bytes ? JSON.parse(bytes.toString('utf8')) : null;
    }
  });
}

// Construction never writes. Only the isolated phase storage is accepted.
export function createPhaseDraftStore() { throw new Error('STORAGE_NOT_CONNECTED'); }

export function createSyntheticDraftStore(root) {
  const relative = assertWithin(phaseWork, root);
  if (!relative.startsWith('madar-v2/test-prep/.scratch-')) throw new Error('INVALID_TEST_ROOT');
  return createStore(root);
}
