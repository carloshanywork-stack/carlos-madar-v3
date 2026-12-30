export function migrateRepVisitUploadJournal(db) {
  const version='20261229-rep-visit-upload-journal';
  if (db.prepare('SELECT 1 FROM schema_migrations WHERE version=?').get(version)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS rep_visit_upload_attempts (
      id TEXT PRIMARY KEY, visit_id INTEGER NOT NULL REFERENCES rep_visits(id),
      staging_root TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('receiving','committed','rolled_back','review')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, cleaned_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_rep_upload_attempt_visit ON rep_visit_upload_attempts(visit_id);
    CREATE TABLE IF NOT EXISTS rep_visit_upload_files (
      attempt_id TEXT NOT NULL REFERENCES rep_visit_upload_attempts(id), phase TEXT NOT NULL CHECK(phase IN ('before','after')),
      ordinal INTEGER NOT NULL, staged_path TEXT NOT NULL, stored_path TEXT NOT NULL,
      sha256 TEXT NOT NULL, byte_size INTEGER NOT NULL CHECK(byte_size>0),
      state TEXT NOT NULL CHECK(state IN ('planned','staged','published')),
      PRIMARY KEY(attempt_id,phase,ordinal), UNIQUE(staged_path)
    );
  `);
  db.prepare('INSERT INTO schema_migrations(version) VALUES(?)').run(version);
}
