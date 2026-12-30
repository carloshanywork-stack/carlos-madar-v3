import { migrateUpdateAuth } from './auth.mjs';
import { migrateUpdateOperations } from './operations.mjs';
import { migrateAppReleases } from './app-releases.mjs';
import { migrateClientMerges } from './clients-merge.mjs';
import { migrateSalesCredits } from './sales-credits.mjs';
import { migrateRevaluation } from './revaluation.mjs';
import { migrateQualityPhotos } from './quality-photos.mjs';
import { migrateFinishedReturns } from './finished-returns.mjs';

export function migrateUpdate14(db) {
  db.transaction(()=>{
    db.exec('CREATE TABLE IF NOT EXISTS update_runtime_schema (version INTEGER PRIMARY KEY)');
    migrateUpdateAuth(db);migrateUpdateOperations(db);migrateAppReleases(db);
    migrateClientMerges(db);migrateSalesCredits(db);migrateRevaluation(db);migrateQualityPhotos(db);migrateFinishedReturns(db);
    db.prepare('INSERT OR IGNORE INTO update_runtime_schema VALUES(14)').run();
    if(db.pragma('foreign_key_check').length) throw Error('Foreign key check failed.');
  }).immediate();
}
