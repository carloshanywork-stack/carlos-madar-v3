export const maintenanceCreationMigration = '20261229-maintenance-creation-requests';

export function migrateMaintenanceCreation(database) {
  if (database.prepare('SELECT 1 FROM schema_migrations WHERE version = ?').get(maintenanceCreationMigration)) return;
  database.exec(`
    CREATE TABLE IF NOT EXISTS maintenance_creation_requests (
      request_id TEXT PRIMARY KEY,
      order_id INTEGER NOT NULL REFERENCES maintenance_orders(id),
      fingerprint TEXT NOT NULL,
      actor_id INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS maintenance_order_scopes (
      order_id INTEGER PRIMARY KEY REFERENCES maintenance_orders(id),
      service_month TEXT NOT NULL
    );
  `);
  database.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(maintenanceCreationMigration);
}
