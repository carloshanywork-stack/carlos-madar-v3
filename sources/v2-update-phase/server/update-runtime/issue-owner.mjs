import Database from 'better-sqlite3';
import { openSync, writeFileSync, fsyncSync, closeSync, unlinkSync, realpathSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { issueOwnerActivation } from './auth.mjs';

if (process.argv[2] !== '--issue') throw new Error('Explicit local issuance required.');
const work = fileURLToPath(new URL('../../../',import.meta.url));
const privateDir = join(work,'..','private');
const path = join(privateDir,'update-phase-14.sqlite');
const output = join(privateDir,'owner-activation-14.txt');
if (realpathSync(path) !== path || (statSync(path).mode & 0o077)) throw new Error('Unsafe database.');
const db = new Database(path,{fileMustExist:true});
let fd;
try {
  if (!db.prepare('SELECT 1 FROM update_runtime_schema WHERE version=14').get()) throw new Error('Update schema not prepared.');
  fd = openSync(output,'wx',0o600);
  const value = issueOwnerActivation(db);
  writeFileSync(fd,value+'\n'); fsyncSync(fd);
  console.log('Activation file created locally. Deliver it privately to the owner.');
} catch (error) {
  if (fd !== undefined) { closeSync(fd); fd=undefined; unlinkSync(output); }
  throw error;
} finally { if (fd !== undefined) closeSync(fd); db.close(); }
