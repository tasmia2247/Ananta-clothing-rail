// Copies everything from the old SQLite database (data/ananta.db) into PostgreSQL.
// Run once after scripts/setup-postgres.ps1:  npm run db:import
// Refuses to run if the PostgreSQL tables already hold data, so it never overwrites anything.
import fs from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { DATA_DIR, ready, all, tx, run, closeDb } from "../db.ts"
import type { SqlValue } from "../types.ts"

const file = process.argv[2] || path.join(DATA_DIR, "ananta.db")
if (!fs.existsSync(file)) {
    console.error(`No SQLite database at ${file}. Nothing to import.`)
    process.exit(1)
}
await ready
const lite = new DatabaseSync(file, { readOnly: true })

// Tables in creation order (parents before children), as PostgreSQL has them.
const tables = (
    await all(
        `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE c.relkind = 'r' AND n.nspname = current_schema() ORDER BY c.oid`
    )
).map((t): string => t.name)

const nonEmpty: string[] = []
for (const t of tables) if ((await all(`SELECT 1 FROM ${t} LIMIT 1`)).length) nonEmpty.push(t)
// Roles and permissions are created on every server start; replace those, refuse anything else.
const blocking = nonEmpty.filter((t) => !["roles", "permissions", "role_permissions", "settings"].includes(t))
if (blocking.length) {
    console.error(`PostgreSQL already has data in: ${blocking.join(", ")}. Run npm run db:reset first if you want to replace it.`)
    lite.close()
    await closeDb()
    process.exit(1)
}

const liteTables = new Set(lite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name))
const counts: Record<string, number> = {}
await tx(async () => {
    for (const t of [...tables].reverse()) if (nonEmpty.includes(t)) await run(`DELETE FROM ${t}`)
    for (const t of tables) {
        if (!liteTables.has(t)) continue
        const pgCols = new Set((await all("SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ?", t)).map((c) => c.column_name))
        const cols = lite.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name as string).filter((c) => pgCols.has(c))
        const rows = lite.prepare(`SELECT ${cols.join(", ")} FROM ${t}`).all()
        const BATCH = Math.max(1, Math.floor(30000 / cols.length))
        for (let i = 0; i < rows.length; i += BATCH) {
            const chunk = rows.slice(i, i + BATCH)
            const values = chunk.map(() => `(${cols.map(() => "?").join(", ")})`).join(", ")
            await run(`INSERT INTO ${t} (${cols.join(", ")}) VALUES ${values} RETURNING 1`, ...chunk.flatMap((r) => cols.map((c) => r[c] as SqlValue)))
        }
        counts[t] = rows.length
        // Identity columns continue after the highest imported id.
        if (pgCols.has("id"))
            await all(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), COALESCE((SELECT MAX(id) FROM ${t}), 1), (SELECT COUNT(*) > 0 FROM ${t}))`)
    }
})
lite.close()
await closeDb()
const total = Object.values(counts).reduce((a, b) => a + b, 0)
console.log(`Imported ${total} rows from ${Object.keys(counts).length} tables:`)
for (const [t, n] of Object.entries(counts)) if (n) console.log(`  ${t.padEnd(30)} ${n}`)
console.log(`\nThe SQLite file was left as it is (${file}); delete it once you are happy with PostgreSQL.`)
