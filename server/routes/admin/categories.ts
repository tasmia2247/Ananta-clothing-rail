// Category and subcategory management.
import { Router } from "express"
import { one, all, run, tx } from "../../db.ts"
import { requirePerm, notFound, bad, logActivity } from "../../lib/auth.ts"
import { upload, storeUpload, removeUpload } from "../../lib/files.ts"
import { categoriesTree } from "../../services/catalog.ts"
import { bool, str, num, slugify, required, updateSet } from "./util.ts"

const r = Router()
const manage = requirePerm("categories.manage")

r.get("/", requirePerm("categories.manage", "products.manage", "dashboard.view"), async (_req, res) => res.json({ categories: await categoriesTree({ publicOnly: false }) }))

r.post("/", manage, async (req, res) => {
    const b = req.body || {}
    required(b, ["name", "code"])
    const code = String(b.code).trim().toUpperCase()
    if (!/^[A-Z0-9]{2,6}$/.test(code)) throw bad("Code must be 2–6 letters or digits (used in style numbers, e.g. DNM).")
    const max = (await one("SELECT COALESCE(MAX(display_order), -1) AS m FROM categories"))!.m
    const id = (await run(
        "INSERT INTO categories (name, slug, code, description, default_size_set_id, display_order, is_active, is_featured) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        String(b.name).trim(), slugify(b.slug || b.name), code, str(b.description), num(b.default_size_set_id), max + 1, b.is_active === undefined ? 1 : bool(b.is_active), bool(b.is_featured)
    )).lastInsertRowid
    await logActivity(req, "category.create", "category", id, `Created category ${b.name}`)
    res.status(201).json({ id })
})

r.put("/:id(\\d+)", manage, async (req, res) => {
    const c = await one("SELECT * FROM categories WHERE id = ?", Number(req.params.id))
    if (!c) throw notFound("Category not found.")
    const b = { ...req.body }
    if (b.name !== undefined && !String(b.name).trim()) throw bad("Name is required.")
    if (b.code !== undefined) {
        b.code = String(b.code).trim().toUpperCase()
        if (!/^[A-Z0-9]{2,6}$/.test(b.code)) throw bad("Code must be 2–6 letters or digits.")
    }
    if (b.slug !== undefined) b.slug = slugify(b.slug || b.name || c.name)
    const { sets, args } = updateSet(b, {
        name: (v) => String(v).trim(), slug: String, code: String, description: str, default_size_set_id: num, is_active: bool, is_featured: bool, display_order: Number,
    })
    if (sets.length) await run(`UPDATE categories SET ${sets.join(", ")}, updated_at = datetime('now') WHERE id = ?`, ...args, c.id)
    await logActivity(req, "category.update", "category", c.id, `Updated category ${b.name || c.name}`, b)
    res.json({ ok: true })
})

r.delete("/:id(\\d+)", manage, async (req, res) => {
    const c = await one("SELECT * FROM categories WHERE id = ?", Number(req.params.id))
    if (!c) throw notFound("Category not found.")
    const n = (await one("SELECT COUNT(*) AS n FROM products WHERE category_id = ?", c.id))!.n
    if (n) throw bad(`This category still has ${n} product${n === 1 ? "" : "s"}. Move or delete them first, or deactivate the category.`)
    await run("DELETE FROM categories WHERE id = ?", c.id)
    removeUpload(c.image_path)
    await logActivity(req, "category.delete", "category", c.id, `Deleted category ${c.name}`)
    res.json({ ok: true })
})

r.post("/:id(\\d+)/image", manage, upload.single("image"), async (req, res) => {
    const c = await one("SELECT * FROM categories WHERE id = ?", Number(req.params.id))
    if (!c) throw notFound("Category not found.")
    const p = storeUpload(req.file, "categories")
    await run("UPDATE categories SET image_path = ?, updated_at = datetime('now') WHERE id = ?", p, c.id)
    removeUpload(c.image_path)
    await logActivity(req, "category.image", "category", c.id, `Updated image for ${c.name}`)
    res.json({ image_path: p })
})
r.delete("/:id(\\d+)/image", manage, async (req, res) => {
    const c = await one("SELECT * FROM categories WHERE id = ?", Number(req.params.id))
    if (!c) throw notFound("Category not found.")
    await run("UPDATE categories SET image_path = NULL WHERE id = ?", c.id)
    removeUpload(c.image_path)
    res.json({ ok: true })
})

/** Reorder categories: body { ids: [...] } in the new order. */
r.put("/order/categories", manage, async (req, res) => {
    await tx(async () => { for (const [i, id] of (req.body?.ids || []).entries()) { await run("UPDATE categories SET display_order = ? WHERE id = ?", i, Number(id)) } })
    await logActivity(req, "category.reorder", "category", null, "Reordered categories")
    res.json({ ok: true })
})

// ---------- subcategories ----------
r.post("/:id(\\d+)/subcategories", manage, async (req, res) => {
    const c = await one("SELECT * FROM categories WHERE id = ?", Number(req.params.id))
    if (!c) throw notFound("Category not found.")
    required(req.body || {}, ["name"])
    const max = (await one("SELECT COALESCE(MAX(display_order), -1) AS m FROM subcategories WHERE category_id = ?", c.id))!.m
    const id = (await run(
        "INSERT INTO subcategories (category_id, name, slug, display_order, is_active) VALUES (?, ?, ?, ?, ?)",
        c.id, String(req.body.name).trim(), slugify(req.body.slug || req.body.name), max + 1, req.body.is_active === undefined ? 1 : bool(req.body.is_active)
    )).lastInsertRowid
    await logActivity(req, "subcategory.create", "subcategory", id, `Added ${req.body.name} to ${c.name}`)
    res.status(201).json({ id })
})
r.put("/subcategories/:sid(\\d+)", manage, async (req, res) => {
    const s = await one("SELECT * FROM subcategories WHERE id = ?", Number(req.params.sid))
    if (!s) throw notFound("Subcategory not found.")
    const b = { ...req.body }
    if (b.name !== undefined && !String(b.name).trim()) throw bad("Name is required.")
    if (b.name !== undefined && b.slug === undefined) b.slug = b.name
    if (b.slug !== undefined) b.slug = slugify(b.slug)
    const { sets, args } = updateSet(b, { name: (v) => String(v).trim(), slug: String, is_active: bool, display_order: Number })
    if (sets.length) await run(`UPDATE subcategories SET ${sets.join(", ")} WHERE id = ?`, ...args, s.id)
    await logActivity(req, "subcategory.update", "subcategory", s.id, `Updated subcategory ${b.name || s.name}`, b)
    res.json({ ok: true })
})
r.delete("/subcategories/:sid(\\d+)", manage, async (req, res) => {
    const s = await one("SELECT * FROM subcategories WHERE id = ?", Number(req.params.sid))
    if (!s) throw notFound("Subcategory not found.")
    const n = (await one("SELECT COUNT(*) AS n FROM products WHERE subcategory_id = ?", s.id))!.n
    if (n) throw bad(`${n} product${n === 1 ? " uses" : "s use"} this subcategory. Reassign them first or deactivate it.`)
    await run("DELETE FROM subcategories WHERE id = ?", s.id)
    await logActivity(req, "subcategory.delete", "subcategory", s.id, `Deleted subcategory ${s.name}`)
    res.json({ ok: true })
})
r.put("/:id(\\d+)/subcategories/order", manage, async (req, res) => {
    await tx(async () => { for (const [i, id] of (req.body?.ids || []).entries()) { await run("UPDATE subcategories SET display_order = ? WHERE id = ? AND category_id = ?", i, Number(id), Number(req.params.id)) } })
    res.json({ ok: true })
})

export default r
