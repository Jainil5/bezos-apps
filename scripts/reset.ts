import fs from "node:fs";
import { createDatabase, resolveDbPath } from "../src/server/db/connection";
import { runMigrations } from "../src/server/db/migrate";

/**
 * Deletes the local database and recreates an empty, migrated one.
 * This destroys all local data, so it requires an explicit --yes flag.
 * Usage: npm run db:reset -- --yes
 */
if (!process.argv.includes("--yes")) {
  console.error("Refusing to delete local data without confirmation.");
  console.error("Run: npm run db:reset -- --yes");
  process.exit(1);
}

const dbPath = resolveDbPath();
for (const suffix of ["", "-wal", "-shm"]) {
  const file = `${dbPath}${suffix}`;
  if (fs.existsSync(file)) {
    fs.rmSync(file);
    console.log(`Removed ${file}`);
  }
}

const db = createDatabase(dbPath);
try {
  const applied = runMigrations(db);
  console.log(`Created a fresh database at ${dbPath} with ${applied.length} migration(s).`);
  console.log("Start the app and complete first-run setup, or run: npm run seed:demo");
} finally {
  db.close();
}
