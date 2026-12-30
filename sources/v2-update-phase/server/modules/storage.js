import { createHash } from 'node:crypto';
import { publishExclusive } from './storage-publish.js';
import { constants } from 'node:fs';
import { link, lstat, mkdir, open, readdir, realpath, rename, rm, stat, unlink } from 'node:fs/promises';
import { extname, isAbsolute, join, relative, sep } from 'node:path';
import { storageRoot } from '../config/runtime-paths.js';
import { HttpError } from './http.js';

function parseRelativePath(value) {
  if (typeof value !== 'string' || !value || value.includes('\\') || value.includes('\0') || isAbsolute(value)) {
    throw new HttpError(400, 'Invalid storage path.');
  }
  const segments = value.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..' || segment.includes(':'))) {
    throw new HttpError(400, 'Invalid storage path.');
  }
  return segments;
}

export async function getStorageRoot() {
  await mkdir(storageRoot, { recursive: true });
  const metadata = await lstat(storageRoot);
  // The configured root may itself be a symlink (e.g. a transparent bridge to a
  // dedicated data drive). Resolve it once here; every path *inside* the root is
  // still checked segment by segment and may not contain symbolic links.
  if (!metadata.isSymbolicLink() && !metadata.isDirectory()) {
    throw new HttpError(500, 'Configured storage root must be a directory.');
  }
  const resolved = await realpath(storageRoot);
  const resolvedMetadata = await stat(resolved);
  if (!resolvedMetadata.isDirectory()) {
    throw new HttpError(500, 'Configured storage root must resolve to a directory.');
  }
  return resolved;
}

async function ensureDirectorySegments(root, segments) {
  let current = root;
  for (const segment of segments) {
    current = join(current, segment);
    try {
      await mkdir(current);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const metadata = await lstat(current);
    if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
      throw new HttpError(400, 'Storage path contains a non-directory or symbolic link.');
    }
  }
  return current;
}

function assertInsideRoot(root, absolutePath) {
  const relativePath = relative(root, absolutePath);
  if (!relativePath || relativePath === '..' || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath)) {
    throw new HttpError(400, 'Storage path escapes the configured storage root.');
  }
}

async function verifyStoredHandle(handle, expectedHash, expectedSize) {
  const hash = createHash('sha256');
  const buffer = Buffer.allocUnsafe(64 * 1024);
  let position = 0;
  while (position < expectedSize) {
    const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, expectedSize - position), position);
    if (!bytesRead) throw new Error('Stored file ended before verification completed.');
    hash.update(buffer.subarray(0, bytesRead));
    position += bytesRead;
  }
  if ((await handle.stat()).size !== expectedSize || hash.digest('hex') !== expectedHash) {
    throw new Error('Stored file failed integrity verification.');
  }
}

export async function writeStorageFile(relativePath, contents) {
  const segments = parseRelativePath(relativePath);
  const root = await getStorageRoot();
  const directory = await ensureDirectorySegments(root, segments.slice(0, -1));
  const absolutePath = join(directory, segments.at(-1));
  assertInsideRoot(root, absolutePath);
  const bytes = Buffer.isBuffer(contents) ? contents : Buffer.from(contents);
  const expectedHash = createHash('sha256').update(bytes).digest('hex');
  await publishExclusive(directory, absolutePath, async handle => {
    await handle.writeFile(bytes);
    await verifyStoredHandle(handle, expectedHash, bytes.length);
  });
  return { absolutePath, storedPath: segments.join('/') };
}

export async function copyStorageFile(sourceAbsolutePath, relativePath) {
  const segments = parseRelativePath(relativePath);
  const root = await getStorageRoot();
  const directory = await ensureDirectorySegments(root, segments.slice(0, -1));
  const absolutePath = join(directory, segments.at(-1));
  assertInsideRoot(root, absolutePath);
  const source = await open(sourceAbsolutePath, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const metadata = await source.stat();
    if (!metadata.isFile()) throw new HttpError(400, 'Trip photo source must be a regular file.');
    await publishExclusive(directory, absolutePath, async target => {
      let written = 0;
      const hash = createHash('sha256');
      const buffer = Buffer.allocUnsafe(64 * 1024);
      while (true) {
        const { bytesRead } = await source.read(buffer, 0, buffer.length, null);
        if (!bytesRead) break;
        hash.update(buffer.subarray(0, bytesRead));
        let offset = 0;
        while (offset < bytesRead) {
          const { bytesWritten } = await target.write(buffer, offset, bytesRead - offset, null);
          if (!bytesWritten) throw new Error('Storage write did not progress.');
          offset += bytesWritten;
        }
        written += bytesRead;
      }
      const final = await source.stat();
      if (written !== metadata.size || final.size !== metadata.size || final.mtimeMs !== metadata.mtimeMs) {
        throw new HttpError(409, 'Source changed during copy.');
      }
      await verifyStoredHandle(target, hash.digest('hex'), written);
    });
  } finally { await source.close(); }
  return { absolutePath, storedPath: segments.join('/') };
}

export async function ensureStorageDirectory(...pathSegments) {
  const relativePath = pathSegments.join('/');
  const segments = parseRelativePath(relativePath);
  const root = await getStorageRoot();
  return ensureDirectorySegments(root, segments);
}

export async function moveStorageDirectory(sourceRelativePath, destinationRelativePath) {
  const sourceSegments = parseRelativePath(sourceRelativePath);
  const destinationSegments = parseRelativePath(destinationRelativePath);
  const root = await getStorageRoot();
  let source = root;
  for (const segment of sourceSegments) {
    source = join(source, segment);
    const metadata = await lstat(source);
    if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
      throw new HttpError(400, 'Staged storage folder is not a safe directory.');
    }
  }
  source = await realpath(source);
  assertInsideRoot(root, source);

  const destination = join(await ensureDirectorySegments(root, destinationSegments.slice(0, -1)), destinationSegments.at(-1));
  assertInsideRoot(root, destination);
  try {
    await lstat(destination);
    throw new HttpError(409, 'The destination storage folder already exists.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await rename(source, destination);
  return { sourcePath: sourceRelativePath, destinationPath: destinationSegments.join('/') };
}

/** Atomically publish one staged file under the configured storage root. */
export async function moveStorageFile(sourceRelativePath, destinationRelativePath) {
  const sourceSegments = parseRelativePath(sourceRelativePath);
  const destinationSegments = parseRelativePath(destinationRelativePath);
  const root = await getStorageRoot();
  let source = root;
  for (const [index, segment] of sourceSegments.entries()) {
    source = join(source, segment);
    const metadata = await lstat(source);
    if (metadata.isSymbolicLink() || (index < sourceSegments.length - 1 && !metadata.isDirectory())
        || (index === sourceSegments.length - 1 && !metadata.isFile())) {
      throw new HttpError(400, 'Staged storage file is not a safe regular file.');
    }
  }
  source = await realpath(source);
  assertInsideRoot(root, source);

  const destinationDirectory = await ensureDirectorySegments(root, destinationSegments.slice(0, -1));
  const destination = join(destinationDirectory, destinationSegments.at(-1));
  assertInsideRoot(root, destination);
  try {
    await lstat(destination);
    throw new HttpError(409, 'The destination storage file already exists.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await link(source, destination);
  await unlink(source);
  return { sourcePath: sourceRelativePath, destinationPath: destinationSegments.join('/') };
}

export async function removeStorageDirectory(relativePath) {
  const segments = parseRelativePath(relativePath);
  const root = await getStorageRoot();
  let current = root;
  for (const segment of segments) {
    current = join(current, segment);
    let metadata;
    try {
      metadata = await lstat(current);
    } catch (error) {
      if (error.code === 'ENOENT') return false;
      throw error;
    }
    if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
      throw new HttpError(403, 'Cannot remove a storage folder containing a symbolic-link path.');
    }
  }
  current = await realpath(current);
  assertInsideRoot(root, current);
  await rm(current, { recursive: true, force: false });
  return true;
}

export async function listStorageFiles(relativePath, { maxFiles = 10000, onProgress } = {}) {
  const segments = parseRelativePath(relativePath);
  const root = await getStorageRoot();
  let start = root;
  for (const segment of segments) {
    start = join(start, segment);
    let metadata;
    try {
      metadata = await lstat(start);
    } catch (error) {
      if (error.code === 'ENOENT') throw new HttpError(404, 'Storage folder was not found.');
      throw error;
    }
    if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
      throw new HttpError(403, 'Storage folder contains an invalid or symbolic-link path.');
    }
  }
  assertInsideRoot(root, await realpath(start));

  const files = [];
  async function walk(directory, relativeSegments) {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.incoming-')) continue;
      const absolute = join(directory, entry.name);
      const metadata = await lstat(absolute);
      if (metadata.isSymbolicLink()) throw new HttpError(403, 'Symbolic links are not allowed in storage folders.');
      const nextSegments = [...relativeSegments, entry.name];
      if (metadata.isDirectory()) {
        await walk(absolute, nextSegments);
      } else if (metadata.isFile()) {
        files.push(nextSegments.join('/'));
        if (files.length > maxFiles) throw new HttpError(413, 'Storage folder contains too many files to import.');
        onProgress?.({ processedFiles: files.length, stage: `جارٍ استكشاف محتويات المجلد (${files.length} ملف)...` });
      }
    }
  }
  await walk(start, segments);
  return files;
}

export async function listStorageDirectories(relativePath, { photoExtensions = ['.jpg', '.jpeg', '.png'] } = {}) {
  const segments = parseRelativePath(relativePath);
  const allowedPhotoExtensions = new Set(photoExtensions.map((extension) => extension.toLowerCase()));
  const root = await getStorageRoot();
  let current = root;

  for (const segment of segments) {
    current = join(current, segment);
    let metadata;
    try {
      metadata = await lstat(current);
    } catch (error) {
      if (error.code === 'ENOENT') throw new HttpError(404, 'Storage folder was not found.');
      throw error;
    }
    if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
      throw new HttpError(403, 'Storage folder contains an invalid or symbolic-link path.');
    }
  }

  const resolvedCurrent = await realpath(current);
  assertInsideRoot(root, resolvedCurrent);
  current = resolvedCurrent;

  async function inspectVisibleChildren(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    let hasSubfolders = false;
    let photoCount = 0;
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const absolute = join(directory, entry.name);
      const metadata = await lstat(absolute);
      if (metadata.isSymbolicLink()) continue;
      if (metadata.isDirectory()) {
        hasSubfolders = true;
      } else if (metadata.isFile() && allowedPhotoExtensions.has(extname(entry.name).toLowerCase())) {
        photoCount += 1;
      }
    }
    return { hasSubfolders, photoCount };
  }

  const entries = await readdir(current, { withFileTypes: true });
  const directories = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const absolute = join(current, entry.name);
    const metadata = await lstat(absolute);
    if (metadata.isSymbolicLink() || !metadata.isDirectory()) continue;
    const resolved = await realpath(absolute);
    assertInsideRoot(root, resolved);
    const details = await inspectVisibleChildren(resolved);
    directories.push({ name: entry.name, ...details });
  }
  return directories.sort((left, right) => left.name.localeCompare(right.name, 'ar'));
}

async function resolveStorageStep(current, segment, index, segments, isDirectoryExpected) {
  let target = join(current, segment);
  let metadata;
  try {
    metadata = await lstat(target);
  } catch (error) {
    if (error.code === 'ENOENT') {
      // Month-folder aliasing ONLY at year/month level under Areas/ (index 2: Areas/<YYYY>/<MMM>)
      const isMonthLevel = index === 2 && segments[0] === 'Areas';
      if (isMonthLevel) {
        try {
          const entries = await readdir(current);
          const matched = entries.filter((e) => e.toLowerCase() === segment.toLowerCase());
          if (matched.length > 1) {
            throw new HttpError(409, `Month folder conflict: multiple aliases (${matched.join(', ')}) exist under Areas/${segments[1]}`);
          }
          if (matched.length === 1) {
            target = join(current, matched[0]);
            metadata = await lstat(target);
          } else {
            throw new HttpError(404, isDirectoryExpected ? 'Storage folder was not found.' : 'Stored file was not found.');
          }
        } catch (dirErr) {
          if (dirErr instanceof HttpError) throw dirErr;
          throw new HttpError(404, isDirectoryExpected ? 'Storage folder was not found.' : 'Stored file was not found.');
        }
      } else {
        throw new HttpError(404, isDirectoryExpected ? 'Storage folder was not found.' : 'Stored file was not found.');
      }
    } else {
      throw error;
    }
  }
  return { target, metadata };
}

export async function resolveStorageDirectory(relativePath) {
  const segments = parseRelativePath(relativePath);
  const root = await getStorageRoot();
  let current = root;
  for (const [index, segment] of segments.entries()) {
    const { target, metadata } = await resolveStorageStep(current, segment, index, segments, true);
    if (metadata.isSymbolicLink()) throw new HttpError(403, 'Symbolic links are not allowed in storage paths.');
    if (!metadata.isDirectory()) throw new HttpError(404, 'Storage folder was not found.');
    current = target;
  }
  const resolved = await realpath(current);
  assertInsideRoot(root, resolved);
  return resolved;
}

export async function resolveStorageFile(relativePath) {
  const segments = parseRelativePath(relativePath);
  const root = await getStorageRoot();
  let current = root;
  for (const [index, segment] of segments.entries()) {
    const isTargetFile = index === segments.length - 1;
    const { target, metadata } = await resolveStorageStep(current, segment, index, segments, !isTargetFile);
    if (metadata.isSymbolicLink()) throw new HttpError(403, 'Symbolic links are not allowed in storage paths.');
    if (index < segments.length - 1 && !metadata.isDirectory()) {
      throw new HttpError(404, 'Stored file path is invalid.');
    }
    if (index === segments.length - 1 && !metadata.isFile()) {
      throw new HttpError(404, 'Stored file was not found.');
    }
    current = target;
  }
  const resolved = await realpath(current);
  assertInsideRoot(root, resolved);
  return resolved;
}

export async function removeStorageFile(absolutePath) {
  try {
    await unlink(absolutePath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

export function storageDirectory(...segments) {
  return segments.join('/');
}

// Keep the staged inode until the database commits. A recovery pass can then
// prove ownership of a published file without trusting its filename.
export async function publishStorageFileRetained(sourcePath, destinationPath) {
  const source=await resolveStorageFile(sourcePath);
  const segments=parseRelativePath(destinationPath);
  const root=await getStorageRoot();
  const directory=await ensureDirectorySegments(root,segments.slice(0,-1));
  const destination=join(directory,segments.at(-1));
  assertInsideRoot(root,destination);
  await link(source,destination); // EEXIST never replaces the destination
  const parent=await open(directory,'r');
  try {await parent.sync();} finally {await parent.close();}
}

export async function storageFilesShareIdentity(sourcePath, destinationPath) {
  try {
    const source=await resolveStorageFile(sourcePath);
    const destination=await resolveStorageFile(destinationPath);
    const [a,b]=await Promise.all([stat(source),stat(destination)]);
    return a.dev===b.dev && a.ino===b.ino;
  } catch(error) {
    if(error.code==='ENOENT' || error.status===404) return false;
    throw error;
  }
}

export async function verifyStorageFile(relativePath, expectedHash=null, expectedSize=null) {
  const absolute=await resolveStorageFile(relativePath);
  const file=await open(absolute,constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const metadata=await file.stat();
    if(!metadata.isFile() || metadata.size<1 || (expectedSize!==null && metadata.size!==expectedSize))
      throw new HttpError(409,'Stored visit photo is missing or has an invalid size.');
    if(expectedHash!==null) await verifyStoredHandle(file,expectedHash,metadata.size);
    return absolute;
  } finally {await file.close();}
}

export async function removeProvenPublication(stagedPath, storedPath) {
  if(!await storageFilesShareIdentity(stagedPath,storedPath)) return false;
  const destination=await resolveStorageFile(storedPath);
  await unlink(destination);
  return true;
}
