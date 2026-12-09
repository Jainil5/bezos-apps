import { createCaDatabase, resolveCaDbPath, runCaMigrations } from "../src/server/ca/connection";
import { resolveDbPath } from "../src/server/db/connection";

/**
 * Applies pending CA Assist migrations to the CA database (a separate SQLite file).
 * Usage: npm run db:migrate:ca
 */
const dbPath = resolveCaDbPath();
const db = createCaDatabase(dbPath);

try {
  const applied = runCaMigrations(db);
  console.log(`Suite database:   ${resolveDbPath()}`);
  console.log(`CA Assist ledger: ${dbPath}`);
  if (applied.length === 0) {
    console.log("Nothing to apply — the CA schema is up to date.");
  } else {
    for (const version of applied) console.log(`Applied ${version}`);
    console.log(`Applied ${applied.length} CA migration(s).`);
  }
  const tables = (
    db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as {
      name: string;
    }[]
  ).map((row) => row.name);
  console.log(`Tables: ${tables.join(", ")}`);
} finally {
  db.close();
}
