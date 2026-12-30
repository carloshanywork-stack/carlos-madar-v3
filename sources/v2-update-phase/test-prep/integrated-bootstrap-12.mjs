import { mkdtempSync, mkdirSync, chmodSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { installUpdateContext } from '../server/update-runtime/context.mjs';

const work=fileURLToPath(new URL('../../',import.meta.url));
export function createSandbox() {
  process.umask(0o077);
  const base=join(work,'update-phase-evidence','12','sandbox');
  mkdirSync(base,{recursive:true,mode:0o700});
  const root=mkdtempSync(join(base,'run-'));
  const storageRoot=join(root,'storage'), dataDirectory=join(root,'data'), databasePath=join(root,'test.sqlite');
  mkdirSync(storageRoot,{mode:0o700}); mkdirSync(dataDirectory,{mode:0o700});
  const db=new Database(databasePath);
  chmodSync(databasePath,0o600);
  db.pragma('foreign_keys=ON');
  installUpdateContext({db,storageRoot,dataDirectory,databasePath,mode:'test'});
  return {db,root,storageRoot,databasePath,close() {
    db.close();rmSync(root,{recursive:true,force:true,maxRetries:3});
  }};
}
export async function loadApp(db, options) {
  const {initializeDatabase}=await import('../server/database/init.js');
  initializeDatabase({database:db,initialAdminPassword:''});
  const {migrateUpdateAuth}=await import('../server/update-runtime/auth.mjs');
  migrateUpdateAuth(db);
  const {migrateUpdateOperations}=await import('../server/update-runtime/operations.mjs');
  migrateUpdateOperations(db);
  const {migrateAppReleases}=await import('../server/update-runtime/app-releases.mjs');
  migrateAppReleases(db);
  const {createUpdateApp}=await import('../server/update-runtime/app.mjs');
  const {mountBusiness}=await import('../server/update-runtime/business.mjs');
  return createUpdateApp(db,{...options,mountBusiness:(app,auth)=>mountBusiness(app,auth,db)});
}
