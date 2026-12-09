import fs from "node:fs";
import { createCaDatabase, resolveCaDbPath, runCaMigrations } from "../src/server/ca/connection";

/**
 * Deletes the CA Assist database and recreates an empty, migrated one.
 * The suite database (invoicing, CRM, reviews) is left alone.
 * This destroys all local ledger data, so it requires an explicit --yes flag.
 * Usage: npm run db:reset:ca -- --yes
 */
if (!process.argv.includes("--yes")) {
  console.error("Refusing to delete the CA ledger without confirmation.");
  console.error("Run: npm run db:reset:ca -- --yes");
  process.exit(1);
}

const dbPath = resolveCaDbPath();
for (const suffix of ["", "-wal", "-shm"]) {
  const file = `${dbPath}${suffix}`;
  if (fs.existsSync(file)) {
    fs.rmSync(file);
    console.log(`Removed ${file}`);
  }
}

const db = createCaDatabase(dbPath);
try {
  const applied = runCaMigrations(db);
  console.log(`Created a fresh CA database at ${dbPath} with ${applied.length} migration(s).`);
  console.log("Load the demo ledger with: npm run seed:ca");
} finally {
  db.close();
}
