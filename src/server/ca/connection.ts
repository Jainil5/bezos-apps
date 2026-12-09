import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import type { Db } from "@/server/db/connection";

export type { Db } from "@/server/db/connection";

/**
 * CA Assist runs on its own SQLite file. It is a separate product with its own
 * tenancy (firms, clients, accounts) and its own lifecycle, so nothing here
 * reads or writes the suite database. The only cross-reference is
 * firms.external_organization_id, used by the local build to reuse one sign-in.
 */

let caDb: Db | null = null;
let caTestDb: Db | null = null;

export const CA_MIGRATIONS_DIR = "migrations-ca";

export function resolveCaDbPath(): string {
  if (process.env.BEZOS_CA_DB_PATH) return path.resolve(process.env.BEZOS_CA_DB_PATH);
  const dataDir = process.env.BEZOS_DATA_DIR
    ? path.resolve(process.env.BEZOS_DATA_DIR)
    : path.join(process.cwd(), "local", "data");
  return path.join(dataDir, "ca-assist.sqlite");
}

export function listCaMigrationFiles(): { version: string; sql: string }[] {
  const dir = path.join(process.cwd(), "src", "server", "db", CA_MIGRATIONS_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => ({ version: file, sql: fs.readFileSync(path.join(dir, file), "utf8") }));
}

export function createCaDatabase(filePath: string): Db {
  if (filePath !== ":memory:") {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }
  const db = new Database(filePath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  return db;
}

export function createCaTestDatabase(): Db {
  const db = createCaDatabase(":memory:");
  runCaMigrations(db);
  return db;
}

/** Applies every pending CA migration in filename order. */
export function runCaMigrations(db: Db): string[] {
  db.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version TEXT PRIMARY KEY,
       applied_at TEXT NOT NULL
     )`,
  );
  const applied = new Set(
    (db.prepare("SELECT version FROM schema_migrations ORDER BY version").all() as {
      version: string;
    }[]).map((row) => row.version),
  );
  const insert = db.prepare(
    "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)",
  );
  const pending = listCaMigrationFiles().filter((migration) => !applied.has(migration.version));
  for (const migration of pending) {
    const apply = db.transaction(() => {
      db.exec(migration.sql);
      insert.run(migration.version, new Date().toISOString());
    });
    apply();
  }
  return pending.map((migration) => migration.version);
}

export function getCaDb(): Db {
  if (caTestDb) return caTestDb;
  if (!caDb) {
    caDb = createCaDatabase(resolveCaDbPath());
    runCaMigrations(caDb);
  }
  return caDb;
}

/** Test seam: point CA repositories at an in-memory database. */
export function setCaTestDatabase(db: Db | null): void {
  caTestDb = db;
}

export function caTransaction<T>(fn: () => T, db: Db = getCaDb()): T {
  const run = db.transaction(fn);
  return run();
}

export function closeCaDatabase(): void {
  if (caDb) {
    caDb.close();
    caDb = null;
  }
}
