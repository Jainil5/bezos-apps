import fs from "node:fs";
import path from "node:path";
import type { Db } from "./connection";

export interface MigrationFile {
  version: string;
  sql: string;
}

/**
 * The migrations directory is written out literally at every filesystem call so
 * the bundler can see that only this folder is read at runtime.
 */
export function listMigrationFiles(): MigrationFile[] {
  if (!fs.existsSync(path.join(process.cwd(), "src", "server", "db", "migrations"))) {
    return [];
  }
  return fs
    .readdirSync(path.join(process.cwd(), "src", "server", "db", "migrations"))
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => ({
      version: file,
      sql: fs.readFileSync(
        path.join(process.cwd(), "src", "server", "db", "migrations", file),
        "utf8",
      ),
    }));
}

export function appliedMigrations(db: Db): string[] {
  db.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version TEXT PRIMARY KEY,
       applied_at TEXT NOT NULL
     )`,
  );
  const rows = db
    .prepare("SELECT version FROM schema_migrations ORDER BY version")
    .all() as { version: string }[];
  return rows.map((row) => row.version);
}

/** Applies every migration that has not been applied yet, in filename order. */
export function runMigrations(db: Db): string[] {
  const applied = new Set(appliedMigrations(db));
  const pending = listMigrationFiles().filter((m) => !applied.has(m.version));
  const insert = db.prepare(
    "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)",
  );
  for (const migration of pending) {
    const apply = db.transaction(() => {
      db.exec(migration.sql);
      insert.run(migration.version, new Date().toISOString());
    });
    apply();
  }
  return pending.map((m) => m.version);
}
