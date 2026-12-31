// Style sheet templates, PDF configuration and generated PDF history.
import { Router } from "express"
import { one, all, run, tx } from "../../db.ts"
import { requirePerm, notFound, bad, logActivity } from "../../lib/auth.ts"
import { upload, storeUpload, removeUpload } from "../../lib/files.ts"
import { STYLE_SHEET_FIELDS } from "../../seed.ts"
import { HEX_RE, required, str, updateSet } from "./util.ts"
import type { Row, SqlValue } from "../../types.ts"

const r = Router()
const manage = requirePerm("documents.manage")

async function withFields(t: Row) {
    const cfg = await all("SELECT field_key, is_visible, display_order FROM style_sheet_configurations WHERE template_id = ?", t.id)
    return {
        ...t,
        is_default: !!t.is_default,
        fields: STYLE_SHEET_FIELDS.map(([key, label], i) => {
            const c = cfg.find((x) => x.field_key === key)
            return { key, label, is_visible: c ? !!c.is_visible : true, display_order: c ? c.display_order : i }
        }).sort((a, b) => a.display_order - b.display_order),
    }
}

r.get("/documents/templates", manage, async (_req, res) => res.json({ items: await Promise.all((await all("SELECT * FROM style_sheet_templates ORDER BY is_default DESC, name")).map(withFields)), field_catalogue: STYLE_SHEET_FIELDS }))
r.get("/documents/templates/:id(\\d+)", manage, async (req, res) => {
    const t = await one("SELECT * FROM style_sheet_templates WHERE id = ?", Number(req.params.id))
    if (!t) throw notFound("Template not found.")
    res.json({ template: await withFields(t) })
})
const conv: Record<string, (v: unknown) => SqlValue> = { name: (v) => String(v).trim(), company_name: str, header_text: str, footer_text: str, accent_color: (v) => String(v).trim().toUpperCase(), page_size: (v) => (String(v).toUpperCase() === "LETTER" ? "LETTER" : "A4") }
async function saveFields(id: number, fields: unknown) {
    if (!Array.isArray(fields)) return
    await run("DELETE FROM style_sheet_configurations WHERE template_id = ?", id)
    for (const [i, f] of (fields).entries()) {
        if (STYLE_SHEET_FIELDS.some(([k]) => k === f.key)) await run("INSERT INTO style_sheet_configurations (template_id, field_key, is_visible, display_order) VALUES (?, ?, ?, ?)", id, f.key, f.is_visible ? 1 : 0, i)
    }
}
r.post("/documents/templates", manage, async (req, res) => {
    const b: Row = req.body || {}
    required(b, ["name"])
    if (b.accent_color && !HEX_RE.test(b.accent_color)) throw bad("Accent colour must be a HEX value like #1B2A41.")
    const id = await tx(async () => {
        const fields = Object.keys(conv).filter((k) => b[k] !== undefined)
        const id = (await run(`INSERT INTO style_sheet_templates (${fields.join(", ")}) VALUES (${fields.map(() => "?").join(", ")})`, ...fields.map((k) => conv[k](b[k])))).lastInsertRowid
        await saveFields(id, b.fields || STYLE_SHEET_FIELDS.map(([key]) => ({ key, is_visible: true })))
        if (!await one("SELECT 1 FROM style_sheet_templates WHERE is_default = 1")) await run("UPDATE style_sheet_templates SET is_default = 1 WHERE id = ?", id)
        return id
    })
    await logActivity(req, "document.template.create", "style_sheet_template", id, `Created template ${b.name}`)
    res.status(201).json({ id })
})
r.put("/documents/templates/:id(\\d+)", manage, async (req, res) => {
    const t = await one("SELECT * FROM style_sheet_templates WHERE id = ?", Number(req.params.id))
    if (!t) throw notFound("Template not found.")
    const b: Row = req.body || {}

    if (b.accent_color && !HEX_RE.test(b.accent_color)) throw bad("Accent colour must be a HEX value like #1B2A41.")
    if (b.name !== undefined && !String(b.name).trim()) throw bad("Name is required.")
    await tx(async () => {
        const { sets, args } = updateSet(b, conv)
        if (sets.length) await run(`UPDATE style_sheet_templates SET ${sets.join(", ")}, updated_at = datetime('now') WHERE id = ?`, ...args, t.id)
        await saveFields(t.id, b.fields)
        if (b.is_default) {
            await run("UPDATE style_sheet_templates SET is_default = 0")
            await run("UPDATE style_sheet_templates SET is_default = 1 WHERE id = ?", t.id)
        }
    })
    await logActivity(req, "document.template.update", "style_sheet_template", t.id, `Updated template ${t.name}`)
    res.json({ ok: true })
})
r.delete("/documents/templates/:id(\\d+)", manage, async (req, res) => {
    const t = await one("SELECT * FROM style_sheet_templates WHERE id = ?", Number(req.params.id))
    if (!t) throw notFound("Template not found.")
    if (t.is_default) throw bad("Make another template the default before deleting this one.")
    await run("DELETE FROM style_sheet_templates WHERE id = ?", t.id)
    removeUpload(t.logo_path)
    await logActivity(req, "document.template.delete", "style_sheet_template", t.id, `Deleted template ${t.name}`)
    res.json({ ok: true })
})
r.post("/documents/templates/:id(\\d+)/logo", manage, upload.single("image"), async (req, res) => {
    const t = await one("SELECT * FROM style_sheet_templates WHERE id = ?", Number(req.params.id))
    if (!t) throw notFound("Template not found.")
    const p = storeUpload(req.file, "branding")
    await run("UPDATE style_sheet_templates SET logo_path = ?, updated_at = datetime('now') WHERE id = ?", p, t.id)
    removeUpload(t.logo_path)
    await logActivity(req, "document.template.logo", "style_sheet_template", t.id, `Updated logo for ${t.name}`)
    res.json({ logo_path: p })
})
r.delete("/documents/templates/:id(\\d+)/logo", manage, async (req, res) => {
    const t = await one("SELECT * FROM style_sheet_templates WHERE id = ?", Number(req.params.id))
    if (!t) throw notFound("Template not found.")
    await run("UPDATE style_sheet_templates SET logo_path = NULL WHERE id = ?", t.id)
    removeUpload(t.logo_path)
    res.json({ ok: true })
})

r.get("/documents/history", requirePerm("documents.history", "documents.manage"), async (req, res) => {
    const where = []
    const args = []
    if (req.query.kind) {
        where.push("g.kind = ?")
        args.push(String(req.query.kind))
    }
    if (req.query.q) {
        where.push("(g.title LIKE ? OR u.email LIKE ? OR u.name LIKE ?)")
        args.push(`%${req.query.q}%`, `%${req.query.q}%`, `%${req.query.q}%`)
    }
    const page = Math.max(1, Number(req.query.page) || 1)
    const total = (await one(`SELECT COUNT(*) AS n FROM generated_style_sheets g LEFT JOIN users u ON u.id = g.user_id ${where.length ? "WHERE " + where.join(" AND ") : ""}`, ...args))!.n
    const items = (await all(
        `SELECT g.*, u.name AS user_name, u.email AS user_email, r.is_staff, b.company_name, t.name AS template_name
         FROM generated_style_sheets g LEFT JOIN users u ON u.id = g.user_id LEFT JOIN roles r ON r.id = u.role_id
         LEFT JOIN buyers b ON b.user_id = u.id LEFT JOIN style_sheet_templates t ON t.id = g.template_id
         ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY g.id DESC LIMIT 50 OFFSET ?`,
        ...args, (page - 1) * 50
    )).map((g) => ({ ...g, product_ids: JSON.parse(g.product_ids), options: JSON.parse(g.options), is_staff: !!g.is_staff }))
    res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / 50)) })
})

export default r
