/* Turn an existing account into the admin (the Princess).
   Usage:  npm run make-admin -- <username>
   Stop the server first, run this, then start the server again. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "./lib/db.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
try { process.loadEnvFile(path.join(ROOT, ".env")); } catch { /* no .env */ }
const name = process.argv[2];
if (!name) { console.log("Usage: npm run make-admin -- <username>"); process.exit(1); }
const db = openDb(path.join(path.resolve(process.env.DATA_DIR || path.join(ROOT, "data")), "palace.db"));
const u = db.prepare("SELECT id, username, role FROM users WHERE username = ?").get(name);
if (!u) {
  console.log(`No account with the username "${name}". Existing usernames:`);
  db.prepare("SELECT username, role FROM users WHERE username IS NOT NULL").all().forEach(r => console.log(`  ${r.username} (${r.role})`));
  process.exit(1);
}
db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(u.id);
console.log(`👑 "${u.username}" is now the admin. Start the server and click the gold Admin button.`);
