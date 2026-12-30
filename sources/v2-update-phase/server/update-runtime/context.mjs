import { realpathSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const work = fileURLToPath(new URL('../../../', import.meta.url));
let context;

// Install once before importing the business routers. Legacy startup remains guarded.
export function installUpdateContext({ db, storageRoot, dataDirectory, databasePath, mode }) {
  if (context || !db || !['test','service'].includes(mode)) throw new Error('Invalid update context.');
  const root = resolve(storageRoot), data = resolve(dataDirectory);
  const inside = (base, path) => path.startsWith(resolve(base) + sep);
  if (realpathSync(root) !== root || realpathSync(data) !== data ||
      !statSync(root).isDirectory() || !statSync(data).isDirectory()) throw new Error('Unsafe update directories.');
  if (mode === 'test' && !['12','13','14'].some(round =>
      inside(join(work,'update-phase-evidence',round,'sandbox'),root) &&
      inside(join(work,'update-phase-evidence',round,'sandbox'),data))) throw new Error('Test paths must be isolated.');
  if (mode === 'service' && (root !== '/mnt/madar-storage/Storage 4 Update/update-phase-14' ||
      data !== resolve(work,'..','private','update-phase-14') ||
      resolve(databasePath) !== resolve(work,'..','private','update-phase-14.sqlite')))
    throw new Error('Unexpected update service paths.');
  const projectRoot = resolve(work,'madar-v2');
  const env = Object.freeze({ projectRoot, nodeEnv: mode === 'test' ? 'test' : 'production',
    authCookieName:'__Host-madar_update', authCookieSecure:true, financeRequireSettlementOperationId:true,
    repAttendanceMaxOfflineAgeHours:24, offlineMapDirectory:join(data,'maps'),
    jwtSecret:'', githubRepository:'', githubToken:'',
    googleMapsApiKey:'', repSignerCertificateSha256:'' });
  const paths = Object.freeze({ projectRoot, storageRoot:root, dataDirectory:data, databasePath,
    storageMountPath:undefined, backupRoot:join(data,'backup-disabled'),
    thumbnailCacheDirectory:join(data,'cache','thumbs'), offlineMapPath:join(data,'maps','offline.mbtiles'),
    offlineMapDirectory:join(data,'maps'), schemaPath:join(projectRoot,'server','database','schema.sql'),
    clientDistPath:join(projectRoot,'web-v3'), repApkPath:join(data,'rep.apk'),
    repTransitionApkPath:join(data,'rep-transition.apk'), managerApkPath:join(data,'manager.apk'),
    desktopWindowsDir:join(data,'windows-disabled'), desktopDistDir:join(data,'desktop-disabled') });
  context = Object.freeze({ db, env, paths, mode });
}
export function getUpdateContext() { return context; }
