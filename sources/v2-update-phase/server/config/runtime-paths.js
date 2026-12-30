import { getUpdateContext } from '../update-runtime/context.mjs';
const paths = getUpdateContext()?.paths ?? await import('./paths.js');
export const { projectRoot, storageMountPath, dataDirectory, thumbnailCacheDirectory, storageRoot,
  databasePath, backupRoot, offlineMapPath, offlineMapDirectory, schemaPath, clientDistPath,
  repApkPath, repTransitionApkPath, managerApkPath, desktopWindowsDir, desktopDistDir } = paths;
