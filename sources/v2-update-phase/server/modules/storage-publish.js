import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { link, open, unlink } from 'node:fs/promises';

// The temporary file is created exclusively in the destination directory. Publishing
// uses a hard link so an existing destination can never be replaced by a race.
export async function publishExclusive(directory, destination, write, io = { open, link, unlink }, makeId = randomUUID) {
  const temporary = join(directory, `.incoming-${makeId()}`);
  const handle = await io.open(temporary, 'wx+', 0o600);
  try {
    try {
      await write(handle);
      await handle.sync();
    } finally { await handle.close(); }
    await io.link(temporary, destination);
    const parent = await io.open(directory, 'r');
    try { await parent.sync(); } finally { await parent.close(); }
  } finally {
    await io.unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

