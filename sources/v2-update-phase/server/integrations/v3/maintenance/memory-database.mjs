import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { migrateMaintenanceCreation } from '../../../database/maintenance-creation-migration.js';
import { migrateMaintenanceCycles } from '../../../database/maintenance-cycle-migration.js';
import { migrateVisitPhotoDecisions } from '../../../modules/supervisor/visit-photo-decisions.js';

const memoryDatabases = new WeakSet();
export function assertMemoryDatabase(db) {
  if (!memoryDatabases.has(db)) throw new Error('MEMORY_DATABASE_REQUIRED');
}

// The only database opened here is SQLite :memory:. No environment or path input.
export function createMemoryDatabase() {
  const native = new DatabaseSync(':memory:');
  let depth = 0;
  const db = {
    get inTransaction() { return depth > 0; },
    prepare(sql) { return native.prepare(sql); },
    exec(sql) { return native.exec(sql); },
    close() { memoryDatabases.delete(db); native.close(); },
    transaction(fn) {
      const execute = (...args) => {
        const level = depth++, savepoint = 'phase_' + level;
        try {
          native.exec(level ? 'SAVEPOINT ' + savepoint : 'BEGIN IMMEDIATE');
          try {
            const result = fn(...args);
            if (result?.then) throw new Error('ASYNC_TRANSACTION_NOT_SUPPORTED');
            native.exec(level ? 'RELEASE ' + savepoint : 'COMMIT');
            return result;
          } catch (error) {
            native.exec(level ? 'ROLLBACK TO ' + savepoint + '; RELEASE ' + savepoint : 'ROLLBACK');
            throw error;
          }
        } finally { depth--; }
      };
      execute.immediate = execute;
      return execute;
    }
  };
  memoryDatabases.add(db);
  try {
    db.exec('PRAGMA foreign_keys=ON');
    db.exec(readFileSync(new URL('../../../database/schema.sql', import.meta.url), 'utf8'));
    db.exec(`
      CREATE TABLE maintenance_order_reps(order_id INTEGER NOT NULL REFERENCES maintenance_orders(id),
        user_id INTEGER NOT NULL REFERENCES users(id),assigned_by INTEGER REFERENCES users(id),
        assigned_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(order_id,user_id));
      ALTER TABLE maintenance_orders ADD COLUMN area TEXT;
      ALTER TABLE maintenance_cards ADD COLUMN reason_id INTEGER;
      CREATE TABLE machine_correction_requests(id INTEGER PRIMARY KEY,machine_id INTEGER,status TEXT,request_type TEXT);
      CREATE TABLE operations_event_outbox(publication_key TEXT PRIMARY KEY,event_type TEXT,payload_json TEXT,occurred_at TEXT);
      CREATE TABLE rep_visit_photos(id INTEGER PRIMARY KEY,visit_id INTEGER NOT NULL REFERENCES rep_visits(id) ON DELETE CASCADE,
        phase TEXT NOT NULL CHECK(phase IN ('before','after')),ordinal INTEGER NOT NULL CHECK(ordinal>=0),
        stored_path TEXT NOT NULL UNIQUE,captured_at TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(visit_id,phase,ordinal));
      CREATE TABLE phase_photo_blobs(stored_path TEXT PRIMARY KEY,bytes BLOB NOT NULL,sha256 TEXT NOT NULL);
      CREATE TABLE maintenance_card_photo_reviews(card_id INTEGER PRIMARY KEY REFERENCES maintenance_cards(id),status TEXT NOT NULL);
      CREATE TABLE rep_machine_work_leases(card_id INTEGER PRIMARY KEY REFERENCES maintenance_cards(id),
        rep_user_id INTEGER NOT NULL REFERENCES users(id),expires_at_ms INTEGER NOT NULL,visit_uuid TEXT);
      CREATE TABLE phase_visit_contracts(visit_id INTEGER PRIMARY KEY REFERENCES rep_visits(id),
        scope_json TEXT,time_evidence_json TEXT NOT NULL);
      CREATE TABLE phase_visit_photo_manifest(visit_id INTEGER NOT NULL REFERENCES rep_visits(id),
        phase TEXT NOT NULL,ordinal INTEGER NOT NULL,stored_path TEXT NOT NULL UNIQUE,sha256 TEXT NOT NULL,
        byte_size INTEGER NOT NULL,captured_at TEXT NOT NULL,PRIMARY KEY(visit_id,phase,ordinal));
      ALTER TABLE rep_visit_reviews ADD COLUMN review_source TEXT;
      ALTER TABLE rep_visit_reviews ADD COLUMN reason_codes_json TEXT NOT NULL DEFAULT '[]';
      CREATE TABLE maintenance_reason_categories(id INTEGER PRIMARY KEY,name TEXT NOT NULL);
      CREATE TABLE maintenance_action_types(id INTEGER PRIMARY KEY,code TEXT NOT NULL,name TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE maintenance_reasons(id INTEGER PRIMARY KEY,name TEXT NOT NULL,category TEXT NOT NULL,
        action_meaning TEXT NOT NULL,is_countable INTEGER NOT NULL DEFAULT 0,unit TEXT,active INTEGER NOT NULL DEFAULT 1,
        category_group_id INTEGER REFERENCES maintenance_reason_categories(id));
      CREATE TABLE rep_visit_lines(id INTEGER PRIMARY KEY,visit_id INTEGER NOT NULL REFERENCES rep_visits(id),
        reason_id INTEGER NOT NULL REFERENCES maintenance_reasons(id),reason_label_snapshot TEXT NOT NULL,
        category_snapshot TEXT NOT NULL,action_meaning_snapshot TEXT NOT NULL,quantity INTEGER NOT NULL CHECK(quantity>0),
        unit_snapshot TEXT NOT NULL,quantity_provenance TEXT NOT NULL,UNIQUE(visit_id,reason_id));
      CREATE TABLE maintenance_card_lines(id INTEGER PRIMARY KEY,card_id INTEGER NOT NULL REFERENCES maintenance_cards(id),
        reason_id INTEGER NOT NULL REFERENCES maintenance_reasons(id),reason_label_snapshot TEXT NOT NULL,
        category_snapshot TEXT NOT NULL,action_meaning_snapshot TEXT NOT NULL,quantity INTEGER NOT NULL CHECK(quantity>0),
        unit_snapshot TEXT NOT NULL,quantity_provenance TEXT NOT NULL,created_by INTEGER,updated_by INTEGER,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(card_id,reason_id));
      CREATE TABLE rep_visit_inspection_details(id INTEGER PRIMARY KEY,visit_id INTEGER NOT NULL REFERENCES rep_visits(id),
        reason_id INTEGER NOT NULL REFERENCES maintenance_reasons(id),reason_label_snapshot TEXT NOT NULL,
        category_snapshot TEXT NOT NULL,category_group_id INTEGER,action_type_id INTEGER,action_snapshot TEXT NOT NULL,
        part_snapshot TEXT,note TEXT,UNIQUE(visit_id,reason_id));
      CREATE TABLE maintenance_card_inspection_details(id INTEGER PRIMARY KEY,card_id INTEGER NOT NULL REFERENCES maintenance_cards(id),
        reason_id INTEGER NOT NULL REFERENCES maintenance_reasons(id),reason_label_snapshot TEXT NOT NULL,
        category_snapshot TEXT NOT NULL,category_group_id INTEGER,action_type_id INTEGER,action_snapshot TEXT NOT NULL,
        part_snapshot TEXT,note TEXT,created_by INTEGER,updated_by INTEGER,UNIQUE(card_id,reason_id));
    `);
    db.transaction(() => {
      migrateMaintenanceCreation(db);
      migrateMaintenanceCycles(db);
      migrateVisitPhotoDecisions(db);
    }).immediate();
    return db;
  } catch (error) { db.close(); throw error; }
}
