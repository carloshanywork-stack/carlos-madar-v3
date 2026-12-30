import { readdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const moduleDir = dirname(fileURLToPath(import.meta.url));
export const SQL_MIGRATIONS_DIR = resolve(moduleDir, '../../db/migrations');
const MIGRATION_FILE_RE = /^\d{3}-[a-z0-9-]+\.sql$/;

async function executeSqlScript(client, sql) {
  if (typeof client.exec === 'function') return client.exec(sql);
  return client.query(sql);
}

export function migrationVersionForFile(fileName) {
  if (typeof fileName !== 'string' || !MIGRATION_FILE_RE.test(fileName)) {
    throw new TypeError('SQL migration file name must match NNN-name.sql');
  }
  return fileName.replace(/\.sql$/, '');
}

export async function listSqlMigrations(migrationsDir = SQL_MIGRATIONS_DIR) {
  const entries = await readdir(migrationsDir);
  return entries.filter((name) => MIGRATION_FILE_RE.test(name)).sort();
}

/**
 * Applies additive versioned SQL migrations from db/migrations exactly once each,
 * recording every applied file in schema_migrations. Safe to call on an already
 * migrated database and on a fresh design-schema bootstrap.
 */
export async function applyPendingSqlMigrations(client, { migrationsDir = SQL_MIGRATIONS_DIR, files = null } = {}) {
  if (!client || typeof client.query !== 'function') {
    throw new TypeError('migration client must provide query()');
  }
  const names = files ? [...files].sort() : await listSqlMigrations(migrationsDir);
  await client.query('BEGIN');
  try {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('madar-v3-sql-migrations'))");
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        description TEXT
      )
    `);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }

  const newlyApplied = [];
  for (const fileName of names) {
    const version = migrationVersionForFile(fileName);
    await client.query('BEGIN');
    try {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('madar-v3-sql-migrations'))");
      const existing = await client.query('SELECT 1 FROM schema_migrations WHERE version=$1', [version]);
      if (existing.rows.length === 0) {
        const sql = await readFile(resolve(migrationsDir, fileName), 'utf8');
        await executeSqlScript(client, sql);
        await client.query(
          'INSERT INTO schema_migrations (version, description) VALUES ($1, $2) ON CONFLICT (version) DO NOTHING',
          [version, fileName]
        );
        newlyApplied.push(fileName);
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    }
  }
  return Object.freeze({ applied: Object.freeze(newlyApplied), checked: Object.freeze([...names]) });
}
