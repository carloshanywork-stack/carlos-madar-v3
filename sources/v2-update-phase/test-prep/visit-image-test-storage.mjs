import { createHash } from 'node:crypto';
import { mkdir, open, link, lstat, readFile, unlink } from 'node:fs/promises';
import { dirname, join, resolve, relative, isAbsolute, sep } from 'node:path';

let root;
export function configureTestStorage(directory) {
  if (root) throw new Error('TEST_STORAGE_ALREADY_CONFIGURED');
  root = resolve(directory);
}
function location(path) {
  if (!root || typeof path !== 'string') throw new Error('TEST_STORAGE_REQUIRED');
  const full = isAbsolute(path) ? resolve(path) : resolve(root, path);
  const rel = relative(root, full);
  if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw new Error('OUTSIDE_TEST_STORAGE');
  return full;
}
async function regular(path) {
  const stat = await lstat(location(path));
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('NOT_REGULAR');
  return stat;
}
export async function writeStorageFile(path, bytes) {
  const full = location(path);
  await mkdir(dirname(full), { recursive: true, mode: 0o700 });
  const handle = await open(full, 'wx', 0o600);
  try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
}
export async function publishStorageFileRetained(stage, destination) {
  await regular(stage);
  const full = location(destination);
  await mkdir(dirname(full), { recursive: true, mode: 0o700 });
  await link(location(stage), full);
}
export async function storageFilesShareIdentity(a, b) {
  try {
    const [x, y] = await Promise.all([regular(a), regular(b)]);
    return x.dev === y.dev && x.ino === y.ino;
  } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}
export async function verifyStorageFile(path, sha256, size) {
  const full = location(path);
  const stat = await regular(full);
  if (size != null && stat.size !== size) throw new Error('SIZE_MISMATCH');
  if (sha256) {
    const actual = createHash('sha256').update(await readFile(full)).digest('hex');
    if (actual !== sha256) throw new Error('HASH_MISMATCH');
  }
  return full;
}
export async function removeStorageFile(path) {
  await regular(path);
  await unlink(location(path));
}
export async function removeProvenPublication(stage, destination) {
  if (!await storageFilesShareIdentity(stage, destination)) throw new Error('IDENTITY_MISMATCH');
  await removeStorageFile(destination);
}
