import { writeFile } from 'node:fs/promises';
import { selectOfflineTests } from './r21-offline-manifest.mjs';
const selection = await selectOfflineTests();
await writeFile(new URL('../../.madar-development/completion/evidence/r21-offline-selection.json', import.meta.url), JSON.stringify(selection, null, 2) + '\n');
console.log(`Static selection: ${selection.selected.length} included, ${selection.scoped.length} scoped, ${selection.excluded.length} excluded, ${selection.reviewedModules} project modules reviewed.`);
