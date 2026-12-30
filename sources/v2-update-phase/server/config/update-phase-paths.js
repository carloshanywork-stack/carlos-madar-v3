import { fileURLToPath } from 'node:url';
import { resolve, join, relative, isAbsolute, sep } from 'node:path';

export const phaseRoot = fileURLToPath(new URL('../../../../', import.meta.url));
export const phasePrivate = join(phaseRoot, 'private');
export const phaseWork = join(phaseRoot, 'work');
// UPDATE-PHASE-03 has no connected storage or database.
export function assertUpdatePhaseTestRuntime() {
  throw new Error('Update Phase runtime is disabled.');
}
export function resolvePhaseStorage() { throw new Error('STORAGE_NOT_CONNECTED'); }
export function readPhaseDatabaseBytes() { throw new Error('DATABASE_NOT_CONNECTED'); }

export function assertWithin(root, path) {
  const rel = relative(resolve(root), resolve(path));
  if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw new Error('Path outside approved root.');
  return rel;
}

export function deserializePhaseDatabase() { throw new Error('DATABASE_NOT_CONNECTED'); }
