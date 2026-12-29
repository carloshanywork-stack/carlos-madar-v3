import { createHash } from 'node:crypto';

// Disposable adapters for in-process file API tests. No encryption or disk I/O.
export function createMemoryFileStores(state = { chunks: new Map(), blobs: new Map() }) {
  const { chunks, blobs } = state;
  const key = (id, offset) => id + '/' + offset;
  return {
    state,
    staging: {
      async putChunk(id, offset, input) {
        const bytes = Buffer.from(input);
        const previous = chunks.get(key(id, offset));
        if (previous && !previous.equals(bytes)) throw new Error('Conflicting staged bytes');
        chunks.set(key(id, offset), bytes);
      },
      async getChunk(id, offset) { return chunks.get(key(id, offset)) ?? null; },
      async readAll(id, size) {
        const segments = [...chunks].filter(([k]) => k.startsWith(id + '/'))
          .map(([k, bytes]) => [Number(k.split('/')[1]), bytes]).sort((a, b) => a[0] - b[0]);
        let position = 0;
        for (const [offset, bytes] of segments) {
          if (offset !== position) throw new Error('Gap in staged bytes');
          position += bytes.length;
        }
        if (position !== size) throw new Error('Incomplete staged bytes');
        return Buffer.concat(segments.map(([, bytes]) => bytes));
      },
      async remove(id) {
        for (const k of chunks.keys()) if (k.startsWith(id + '/')) chunks.delete(k);
      }
    },
    files: {
      async put(input) {
        const bytes = Buffer.from(input);
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        const relativeKey = sha256.slice(0, 2) + '/' + sha256 + '.m3f';
        blobs.set(relativeKey, bytes);
        return { sha256, byteSize: bytes.length, relativeKey };
      },
      async get(relativeKey) { return blobs.has(relativeKey) ? Buffer.from(blobs.get(relativeKey)) : null; }
    }
  };
}
