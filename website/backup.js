/* Make a safe copy of the database and settings.
   Usage:  npm run backup
   Works while the server is running. Copies go to <DATA_DIR>/backups/ (the 14 newest are kept).
   Then download that folder somewhere else (your computer, a cloud drive): a backup that
   lives on the same server as the site is lost together with it. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
try { process.loadEnvFile(path.join(ROOT, ".env")); } catch { /* no .env */ }
const DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, "data"));
const OUT = path.join(DATA, "backups");
fs.mkdirSync(OUT, { recursive: true });

const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
const dbFile = path.join(OUT, `palace-${stamp}.db`);
const db = new DatabaseSync(path.join(DATA, "palace.db"));
db.exec(`VACUUM INTO '${dbFile.replace(/'/g, "''")}'`);   // consistent copy, even while the site is running
db.close();
if (fs.existsSync(path.join(DATA, "config.json"))) fs.copyFileSync(path.join(DATA, "config.json"), path.join(OUT, `config-${stamp}.json`));

// keep the 14 newest of each kind
for (const prefix of ["palace-", "config-"]) {
  fs.readdirSync(OUT).filter(f => f.startsWith(prefix)).sort().reverse().slice(14)
    .forEach(f => fs.unlinkSync(path.join(OUT, f)));
}
console.log(`💾 Backup saved: ${dbFile}`);
console.log("   Uploaded media are in", path.join(DATA, "uploads"), "(copy that folder too).");
