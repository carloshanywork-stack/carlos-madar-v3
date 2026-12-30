import { constants } from 'node:fs';
import { mkdir, open, realpath } from 'node:fs/promises';
import { join } from 'node:path';

function unsafe() { return Object.assign(new Error('UNSAFE_FILE_PATH'), { code: 'UNSAFE_FILE_PATH' }); }
export function validPart(part) {
  return typeof part === 'string' && part.length > 0 && part !== '.' && part !== '..'
    && !part.includes('/') && !part.includes('\\') && !part.includes('\0');
}

// Linux directory descriptors keep traversal anchored even if a path is renamed.
// Every component is opened without following symbolic links.
export async function withSafeDirectory(root, parts, create, callback) {
  if (process.platform !== 'linux' || !parts.every(validPart) || await realpath(root) !== root) throw unsafe();
  const flags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;
  let dir;
  try {
    dir = await open(root, flags);
    for (const part of parts) {
      const path = join('/proc/self/fd', String(dir.fd), part);
      if (create) {
        try { await mkdir(path, { mode: 0o700 }); await dir.sync(); }
        catch (error) { if (error.code !== 'EEXIST') throw error; }
      }
      let child;
      try { child = await open(path, flags); }
      catch (error) {
        if (error.code === 'ELOOP' || error.code === 'ENOTDIR') throw unsafe();
        throw error;
      }
      await dir.close(); dir = child;
    }
    return await callback(join('/proc/self/fd', String(dir.fd)), dir);
  } finally { if (dir) await dir.close(); }
}
