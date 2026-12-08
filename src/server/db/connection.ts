import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { runMigrations } from "./migrate";

let appDb: Database.Database | null = null;
let testDb: Database.Database | null = null;

export type Db = Database.Database;

export function resolveDataDir(): string {
  return process.env.BEZOS_DATA_DIR
    ? path.resolve(process.env.BEZOS_DATA_DIR)
    : path.join(process.cwd(), "local", "data");
}

export function resolveFilesDir(): string {
  return process.env.BEZOS_FILES_DIR
    ? path.resolve(process.env.BEZOS_FILES_DIR)
    : path.join(process.cwd(), "local", "files");
}

export function resolveDbPath(): string {
  if (process.env.BEZOS_DB_PATH) return path.resolve(process.env.BEZOS_DB_PATH);
  return path.join(resolveDataDir(), "bezos.sqlite");
}

/** Opens a SQLite database with the pragmas the suite relies on. */
export function createDatabase(filePath: string): Db {
  if (filePath !== ":memory:") {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }
  const db = new Database(filePath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  return db;
}

/** Opens a migrated in-memory database. Used by tests. */
export function createTestDatabase(): Db {
  const db = createDatabase(":memory:");
  runMigrations(db);
  return db;
}

/**
 * Process-wide database handle. UI code never calls this directly; it goes
 * through services and repositories.
 */
export function getDb(): Db {
  if (testDb) return testDb;
  if (!appDb) {
    appDb = createDatabase(resolveDbPath());
    runMigrations(appDb);
  }
  return appDb;
}

export function setTestDatabase(db: Db | null): void {
  testDb = db;
}

/** Runs `fn` inside a single SQLite transaction. */
export function transaction<T>(fn: () => T, db: Db = getDb()): T {
  return db.transaction(fn)();
}
