// Deletes ALL portal data: every table in the PostgreSQL database, uploaded and generated images,
// and data/demo-accounts.txt. The next server start creates empty tables and seeds the demo data again.
// Run with: npm run db:reset -- --yes
import fs from "node:fs"
import path from "node:path"
import { ready, all, run, closeDb, DATA_DIR, UPLOAD_DIR } from "../db.ts"

if (!process.argv.includes("--yes")) {
    console.error("This deletes every order, product, buyer and upload. Run again with --yes to confirm:  npm run db:reset -- --yes")
    process.exit(1)
}
await ready
const tables = (await all("SELECT tablename FROM pg_tables WHERE schemaname = current_schema()")).map((t) => t.tablename)
if (tables.length) await run(`DROP TABLE IF EXISTS ${tables.join(", ")} CASCADE`)
await closeDb()
fs.rmSync(UPLOAD_DIR, { recursive: true, force: true })
fs.rmSync(path.join(DATA_DIR, "demo-accounts.txt"), { force: true })
fs.rmSync(path.join(DATA_DIR, "generated-images.json"), { force: true })
console.log(`Dropped ${tables.length} tables and removed uploads. Start the server to seed fresh demo data.`)
