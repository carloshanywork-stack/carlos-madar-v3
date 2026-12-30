import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { getUpdateContext } from '../../../update-runtime/context.mjs';
import { assertWithin, phaseWork } from '../../../config/update-phase-paths.js';
import { validPart, withSafeDirectory } from './safe-phase-fs.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = code => Object.assign(new Error(code), { code });
function safeKey(key) {
  return typeof key === 'string' && key.length > 0 && key.split('/').every(validPart);
}

// Only the copy manifest authorizes reads. No V2 connection or fallback exists.
export function createPhaseOriginalReader() {
  return Object.freeze({
    availability(key) {
      if (!safeKey(key)) throw fail('UNSAFE_FILE_PATH');
      return 'unavailable_in_update_phase';
    },
    async read() { throw fail('FILE_UNAVAILABLE_IN_UPDATE_PHASE'); }
  });
}

function createManifestReader(root, files) {
  function availability(key) {
    if (!safeKey(key)) throw fail('UNSAFE_FILE_PATH');
    return Object.hasOwn(files, key) && /^[a-f0-9]{64}$/.test(files[key])
      ? 'available' : 'unavailable_in_update_phase';
  }
  async function read(key) {
    if (availability(key) !== 'available') throw fail('FILE_UNAVAILABLE_IN_UPDATE_PHASE');
    const parts = key.split('/'), name = parts.pop();
    try {
      return await withSafeDirectory(root, parts, false, async dir => {
        let file;
        try { file = await open(join(dir, name), constants.O_RDONLY | constants.O_NOFOLLOW); }
        catch (error) { if (error.code === 'ELOOP') throw fail('UNSAFE_FILE_PATH'); throw error; }
        try {
          const stat = await file.stat();
          if (!stat.isFile() || stat.size > 256 * 1024 * 1024) throw fail('INVALID_FILE');
          const bytes = await file.readFile();
          if (bytes.length !== stat.size || digest(bytes) !== files[key]) throw fail('FILE_INTEGRITY_FAILED');
          return bytes;
        } finally { await file.close(); }
      });
    } catch (error) {
      if (error.code === 'ENOENT') throw fail('FILE_UNAVAILABLE_IN_UPDATE_PHASE');
      throw error;
    }
  }
  return Object.freeze({ availability, read });
}

export function createSyntheticOriginalReader(root, files) {
  const rel = assertWithin(phaseWork, root);
  if (!rel.startsWith('madar-v2/test-prep/.scratch-')) throw fail('INVALID_TEST_ROOT');
  return createManifestReader(root, files);
}

export function createUpdateManifestReader(root,files) {
  if (getUpdateContext()?.mode!=='service' || root!=='/mnt/madar-storage/Storage 4 Update')
    throw fail('INVALID_UPDATE_ROOT');
  return createManifestReader(root,files);
}
