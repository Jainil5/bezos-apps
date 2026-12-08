import { createDatabase, resolveDbPath } from "../src/server/db/connection";
import { appliedMigrations, runMigrations } from "../src/server/db/migrate";

/**
 * Applies pending migrations to the local database.
 * Usage: npm run db:migrate
 */
const dbPath = resolveDbPath();
const db = createDatabase(dbPath);

try {
  const before = appliedMigrations(db);
  const applied = runMigrations(db);
  console.log(`Database: ${dbPath}`);
  console.log(`Migrations already applied: ${before.length}`);
  if (applied.length === 0) {
    console.log("Nothing to apply — the schema is up to date.");
  } else {
    for (const version of applied) console.log(`Applied ${version}`);
    console.log(`Applied ${applied.length} migration(s).`);
  }
} finally {
  db.close();
}
