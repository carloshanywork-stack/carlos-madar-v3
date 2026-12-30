export const maintenanceCycleMigration = '20261229-maintenance-cycle-directory';

export function migrateMaintenanceCycles(db) {
  if (db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?').get(maintenanceCycleMigration)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS maintenance_directory_branches (
      id TEXT PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id), label TEXT NOT NULL,
      source_ref TEXT NOT NULL, verified_by INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(id,client_id)
    );
    CREATE TABLE IF NOT EXISTS maintenance_directory_areas (
      id TEXT PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id), label TEXT NOT NULL,
      legacy_area TEXT NOT NULL, source_ref TEXT NOT NULL, verified_by INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(id,client_id)
    );
    CREATE TABLE IF NOT EXISTS maintenance_directory_sites (
      id TEXT PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id), area_id TEXT NOT NULL,
      branch_id TEXT, label TEXT NOT NULL, source_ref TEXT NOT NULL, verified_by INTEGER NOT NULL REFERENCES users(id),
      legacy_cib_site_id INTEGER REFERENCES cib_public_sites(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(id,client_id),
      FOREIGN KEY(area_id,client_id) REFERENCES maintenance_directory_areas(id,client_id),
      FOREIGN KEY(branch_id,client_id) REFERENCES maintenance_directory_branches(id,client_id)
    );
    CREATE TABLE IF NOT EXISTS maintenance_machine_eligibility_reviews (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT, review_id TEXT NOT NULL UNIQUE,
      client_id INTEGER NOT NULL REFERENCES clients(id), machine_id INTEGER NOT NULL REFERENCES machines(id),
      site_id TEXT, kind TEXT NOT NULL CHECK(kind IN ('month','unbounded','unknown')),
      effective_month TEXT, source_type TEXT NOT NULL CHECK(source_type IN ('owner_review','verified_import')),
      source_ref TEXT NOT NULL, reviewed_by INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(site_id,client_id) REFERENCES maintenance_directory_sites(id,client_id),
      CHECK((kind='month' AND site_id IS NOT NULL AND effective_month IS NOT NULL)
        OR (kind='unbounded' AND site_id IS NOT NULL AND effective_month IS NULL)
        OR (kind='unknown' AND effective_month IS NULL))
    );
    CREATE INDEX IF NOT EXISTS idx_maintenance_eligibility_latest
      ON maintenance_machine_eligibility_reviews(client_id,machine_id,sequence DESC);
    CREATE TABLE IF NOT EXISTS maintenance_cycles (
      id TEXT PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id), month TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','closed')),
      version INTEGER NOT NULL DEFAULT 1, created_by INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(client_id,month)
    );
    CREATE TABLE IF NOT EXISTS maintenance_cycle_publications (
      cycle_id TEXT NOT NULL REFERENCES maintenance_cycles(id), area_id TEXT NOT NULL REFERENCES maintenance_directory_areas(id),
      order_id INTEGER NOT NULL UNIQUE REFERENCES maintenance_orders(id), branch_id TEXT REFERENCES maintenance_directory_branches(id),
      site_id TEXT REFERENCES maintenance_directory_sites(id), planned_date TEXT, version INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY(cycle_id,area_id)
    );
    CREATE TABLE IF NOT EXISTS maintenance_cycle_commands (
      request_id TEXT PRIMARY KEY, actor_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL,
      fingerprint TEXT NOT NULL, result_id TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  db.prepare('INSERT INTO schema_migrations(version) VALUES (?)').run(maintenanceCycleMigration);
}
