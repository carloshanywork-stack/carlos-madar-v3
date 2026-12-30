import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, realpathSync, statSync, lstatSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertMountedStorage } from '../config/storage-layout.js';
import { installUpdateContext } from './context.mjs';
import { UPDATE_PACKAGES } from './app-releases.mjs';

const work=fileURLToPath(new URL('../../../',import.meta.url));
const privateDir=resolve(work,'..','private');
const databasePath=join(privateDir,'update-phase-14.sqlite');
const dataDirectory=join(privateDir,'update-phase-14');
const keyPath=join(privateDir,'update-phase-14-native.key');
const storage='/mnt/madar-storage/Storage 4 Update';
const storageRoot=join(storage,'update-phase-14');
const mount='/mnt/madar-storage';
const origin=process.env.MADAR_UPDATE_WEB_ORIGIN;
const port=Number(process.env.MADAR_UPDATE_PORT);
function independentOrigin(value) {
  try {
    const u=new URL(value);
    return u.origin===value && u.protocol==='https:' && !u.hostname.endsWith('.ts.net') &&
      !u.hostname.endsWith('.invalid') && u.hostname!=='localhost' && !/^[\d.]+$/.test(u.hostname);
  } catch { return false; }
}
if (!independentOrigin(origin)) throw new Error('Independent approved HTTPS web origin required.');
if (!origin || new URL(origin).origin!==origin || new URL(origin).protocol!=='https:' ||
    !Number.isInteger(port) || port<1024 || port>65535) throw new Error('Explicit HTTPS origin and loopback port required.');
for (const path of [databasePath,keyPath]) {
  const stat=statSync(path);
  if (realpathSync(path)!==path || !stat.isFile() || (stat.mode & 0o077)) throw new Error('Unsafe private file.');
}
const nativeSigningKey=readFileSync(keyPath);
if (nativeSigningKey.length<32) throw new Error('Independent native signing key required.');
assertMountedStorage({mountPath:mount,mountInfo:readFileSync('/proc/self/mountinfo','utf8'),
  mountRealPath:realpathSync(mount),mountDevice:statSync(mount).dev,rootDevice:statSync('/').dev});
for (const path of [storage,storageRoot,dataDirectory]) {
  if (realpathSync(path)!==path || !lstatSync(path).isDirectory()) throw new Error('Unsafe update directory.');
}
if (statSync(storageRoot).dev!==statSync(mount).dev) throw new Error('Update storage is on an unexpected device.');
const manifest=JSON.parse(readFileSync(join(privateDir,'update-phase-14-storage-manifest.json'),'utf8'));
if (manifest.root!==storage) throw new Error('Unexpected manifest root.');
for (const [relative,expected] of Object.entries(manifest.files)) {
  if (!relative || relative.startsWith('/') || relative.split('/').some(p=>!p || p==='.' || p==='..' || /[\\\\\0:]/.test(p)) ||
      !/^[a-f0-9]{64}$/.test(expected)) throw new Error('Invalid manifest entry.');
  const path=join(storage,relative);
  if (realpathSync(path)!==path || !lstatSync(path).isFile()) throw new Error('Unsafe manifest file.');
  const hash=createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  if (hash.digest('hex')!==expected) throw new Error('Manifest integrity failure.');
}
const db=new Database(databasePath,{fileMustExist:true,timeout:0});
try {
  db.pragma('foreign_keys=ON');
  if (!db.prepare('SELECT 1 FROM update_runtime_schema WHERE version=14').get()) throw new Error('Update schema not prepared.');
  db.pragma('locking_mode=EXCLUSIVE');
  db.exec('BEGIN EXCLUSIVE; COMMIT');
  installUpdateContext({db,storageRoot,dataDirectory,databasePath,mode:'service'});
  const {createUpdateManifestReader}=await import('../integrations/v3/files/approved-original-reader.mjs');
  const originals=createUpdateManifestReader(storage,manifest.files);
  const {recoverRepVisitUploads}=await import('../modules/rep/service.js');
  await recoverRepVisitUploads(db);
  const {createUpdateApp}=await import('./app.mjs');
  const {mountBusiness}=await import('./business.mjs');
  let releaseConfig;
  const policyPath=join(privateDir,'update-phase-14-release-policy.json');
  if (process.env.MADAR_UPDATE_NATIVE_ORIGIN && independentOrigin(process.env.MADAR_UPDATE_NATIVE_ORIGIN)) {
    const st=statSync(policyPath);
    if (realpathSync(policyPath)!==policyPath || !st.isFile() || (st.mode & 0o077)) throw new Error('Unsafe release policy.');
    const policy=JSON.parse(readFileSync(policyPath,'utf8'));
    if (policy.rep?.origin!==process.env.MADAR_UPDATE_NATIVE_ORIGIN || policy.admin?.origin!==origin)
      throw new Error('Release origins do not match approved service origins.');
    releaseConfig={root:join(dataDirectory,'app-releases'),policy,packages:UPDATE_PACKAGES,
      tools:{aapt:process.env.MADAR_UPDATE_AAPT,apksigner:process.env.MADAR_UPDATE_APKSIGNER}};
  }
  const app=createUpdateApp(db,{origin,nativeSigningKey,releaseConfig,mountBusiness:(app,auth)=>mountBusiness(app,auth,db,originals)});
  const server=app.listen(port,'127.0.0.1');
  server.on('error',error=>{db.close();console.error(error.message);process.exitCode=1;});
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>server.close(()=>{db.close();process.exit(0);}));
} catch(error) {db.close();throw error;}
