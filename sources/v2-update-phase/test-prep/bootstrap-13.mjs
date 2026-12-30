import { mkdtempSync, mkdirSync, chmodSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { installUpdateContext } from '../server/update-runtime/context.mjs';
import { migrateAppReleases } from '../server/update-runtime/app-releases.mjs';
import { migrateUpdateAuth } from '../server/update-runtime/auth.mjs';
import { migrateUpdateOperations } from '../server/update-runtime/operations.mjs';

const work=fileURLToPath(new URL('../../',import.meta.url));
export function sandbox13() {
  process.umask(0o077);
  const base=join(work,'update-phase-evidence','13','sandbox');
  mkdirSync(base,{recursive:true,mode:0o700});
  const root=mkdtempSync(join(base,'run-')), storageRoot=join(root,'storage'), dataDirectory=join(root,'data');
  mkdirSync(storageRoot,{mode:0o700});mkdirSync(dataDirectory,{mode:0o700});
  const databasePath=join(root,'test.sqlite'), db=new Database(databasePath);
  chmodSync(databasePath,0o600);db.pragma('foreign_keys=ON');
  installUpdateContext({db,storageRoot,dataDirectory,databasePath,mode:'test'});
  return {db,root,dataDirectory,close(){db.close();rmSync(root,{recursive:true,force:true,maxRetries:5});}};
}
export async function app13(db,options) {
  const {initializeDatabase}=await import('../server/database/init.js');
  initializeDatabase({database:db,initialAdminPassword:''});
  migrateUpdateAuth(db);migrateUpdateOperations(db);migrateAppReleases(db);
  const {createUpdateApp}=await import('../server/update-runtime/app.mjs');
  const {mountBusiness}=await import('../server/update-runtime/business.mjs');
  return createUpdateApp(db,{...options,mountBusiness:(app,auth)=>mountBusiness(app,auth,db)});
}
