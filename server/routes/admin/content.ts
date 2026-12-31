// Homepage and website content management: hero slider, content sections, company information.
import { Router } from "express"
import { one, all, run, tx, getSetting, setSetting } from "../../db.ts"
import { requirePerm, notFound, bad, logActivity } from "../../lib/auth.ts"
import { upload, storeUpload, removeUpload } from "../../lib/files.ts"
import { bool, str, required, updateSet } from "./util.ts"
import type { Row, SqlValue } from "../../types.ts"

const r = Router()
const manage = requirePerm("content.manage")
export const SECTIONS: Record<string, string> = {
    banner: "Homepage Banner",
    new_collections: "New Collections",
    about: "About Us",
    company_info: "Company Information",
    business_units: "Business Units",
    services: "Services",
    contact: "Contact Information",
    buyer_showcase: "Buyer Showcase",
    sustainability: "Sustainability",
    footer: "Footer Content",
}

// ---------- sliders ----------
r.get("/sliders", manage, async (_req, res) => res.json({ items: (await all("SELECT * FROM homepage_sliders ORDER BY display_order, id")).map((s) => ({ ...s, is_active: !!s.is_active })) }))
const sliderConv: Record<string, (v: unknown) => SqlValue> = { title: (v) => String(v).trim(), subtitle: str, button_text: str, button_link: str, is_active: bool }
r.post("/sliders", manage, async (req, res) => {
    required(req.body || {}, ["title"])
    const fields = Object.keys(sliderConv).filter((k) => req.body[k] !== undefined)
    const id = (await run(
        `INSERT INTO homepage_sliders (${fields.join(", ")}, display_order) VALUES (${fields.map(() => "?").join(", ")}, (SELECT COALESCE(MAX(display_order),-1)+1 FROM homepage_sliders))`,
        ...fields.map((k) => sliderConv[k](req.body[k]))
    )).lastInsertRowid
    await logActivity(req, "content.slider.create", "slider", id, `Created slide ${req.body.title}`)
    res.status(201).json({ id })
})
r.put("/sliders/:id(\\d+)", manage, async (req, res) => {
    const s = await one("SELECT * FROM homepage_sliders WHERE id = ?", Number(req.params.id))
    if (!s) throw notFound("Slide not found.")
    if (req.body.title !== undefined && !String(req.body.title).trim()) throw bad("Title is required.")
    const { sets, args } = updateSet(req.body, sliderConv)
    if (sets.length) await run(`UPDATE homepage_sliders SET ${sets.join(", ")} WHERE id = ?`, ...args, s.id)
    await logActivity(req, "content.slider.update", "slider", s.id, `Updated slide ${s.title}`)
    res.json({ ok: true })
})
r.delete("/sliders/:id(\\d+)", manage, async (req, res) => {
    const s = await one("SELECT * FROM homepage_sliders WHERE id = ?", Number(req.params.id))
    if (!s) throw notFound("Slide not found.")
    await run("DELETE FROM homepage_sliders WHERE id = ?", s.id)
    removeUpload(s.image_path, await isProductImage(s.image_path))
    await logActivity(req, "content.slider.delete", "slider", s.id, `Deleted slide ${s.title}`)
    res.json({ ok: true })
})
r.post("/sliders/:id(\\d+)/image", manage, upload.single("image"), async (req, res) => {
    const s = await one("SELECT * FROM homepage_sliders WHERE id = ?", Number(req.params.id))
    if (!s) throw notFound("Slide not found.")
    const p = storeUpload(req.file, "content")
    await run("UPDATE homepage_sliders SET image_path = ? WHERE id = ?", p, s.id)
    removeUpload(s.image_path, await isProductImage(s.image_path))
    res.json({ image_path: p })
})
r.put("/sliders-order", manage, async (req, res) => {
    await tx(async () => { for (const [i, id] of (req.body?.ids || []).entries()) { await run("UPDATE homepage_sliders SET display_order = ? WHERE id = ?", i, Number(id)) } })
    res.json({ ok: true })
})
// Seeded slides may point at product images; never delete those files from here.
const isProductImage = async (p: string | null) => !!p && !!await one("SELECT 1 FROM product_colour_images WHERE path = ? UNION ALL SELECT 1 FROM product_images WHERE path = ? LIMIT 1", p, p)

// ---------- content sections ----------
r.get("/contents", manage, async (req, res) => {
    const where = req.query.section ? "WHERE section = ?" : ""
    const items = (await all(`SELECT * FROM website_contents ${where} ORDER BY section, display_order, id`, ...(req.query.section ? [String(req.query.section)] : []))).map((c) => ({ ...c, is_active: !!c.is_active }))
    res.json({ items, sections: SECTIONS })
})
const contentConv: Record<string, (v: unknown) => SqlValue> = { title: str, subtitle: str, body: str, link: str, link_text: str, is_active: bool }
r.post("/contents", manage, async (req, res) => {
    const section = String(req.body?.section || "")
    if (!SECTIONS[section]) throw bad("Unknown section.")
    const fields = Object.keys(contentConv).filter((k) => req.body[k] !== undefined)
    const id = (await run(
        `INSERT INTO website_contents (section${fields.map((f) => ", " + f).join("")}, display_order) VALUES (?${fields.map(() => ", ?").join("")}, (SELECT COALESCE(MAX(display_order),-1)+1 FROM website_contents WHERE section = ?))`,
        section, ...fields.map((k) => contentConv[k](req.body[k])), section
    )).lastInsertRowid
    await logActivity(req, "content.create", "content", id, `Added ${SECTIONS[section]} entry`)
    res.status(201).json({ id })
})
r.put("/contents/:id(\\d+)", manage, async (req, res) => {
    const c = await one("SELECT * FROM website_contents WHERE id = ?", Number(req.params.id))
    if (!c) throw notFound("Content not found.")
    const { sets, args } = updateSet(req.body, contentConv)
    if (sets.length) await run(`UPDATE website_contents SET ${sets.join(", ")}, updated_at = datetime('now') WHERE id = ?`, ...args, c.id)
    await logActivity(req, "content.update", "content", c.id, `Updated ${SECTIONS[c.section] || c.section} entry`)
    res.json({ ok: true })
})
r.delete("/contents/:id(\\d+)", manage, async (req, res) => {
    const c = await one("SELECT * FROM website_contents WHERE id = ?", Number(req.params.id))
    if (!c) throw notFound("Content not found.")
    await run("DELETE FROM website_contents WHERE id = ?", c.id)
    removeUpload(c.image_path, await isProductImage(c.image_path))
    await logActivity(req, "content.delete", "content", c.id, `Deleted ${SECTIONS[c.section] || c.section} entry`)
    res.json({ ok: true })
})
r.post("/contents/:id(\\d+)/image", manage, upload.single("image"), async (req, res) => {
    const c = await one("SELECT * FROM website_contents WHERE id = ?", Number(req.params.id))
    if (!c) throw notFound("Content not found.")
    const p = storeUpload(req.file, "content")
    await run("UPDATE website_contents SET image_path = ?, updated_at = datetime('now') WHERE id = ?", p, c.id)
    removeUpload(c.image_path, await isProductImage(c.image_path))
    res.json({ image_path: p })
})
r.delete("/contents/:id(\\d+)/image", manage, async (req, res) => {
    const c = await one("SELECT * FROM website_contents WHERE id = ?", Number(req.params.id))
    if (!c) throw notFound("Content not found.")
    await run("UPDATE website_contents SET image_path = NULL WHERE id = ?", c.id)
    removeUpload(c.image_path, await isProductImage(c.image_path))
    res.json({ ok: true })
})
r.put("/contents-order", manage, async (req, res) => {
    await tx(async () => { for (const [i, id] of (req.body?.ids || []).entries()) { await run("UPDATE website_contents SET display_order = ? WHERE id = ?", i, Number(id)) } })
    res.json({ ok: true })
})

// ---------- featured categories / products (toggles live on the records) ----------
r.put("/featured", requirePerm("content.manage"), async (req, res) => {
    const { category_ids, product_ids } = req.body || {}
    await tx(async () => {
        if (Array.isArray(category_ids)) {
            await run("UPDATE categories SET is_featured = 0")
            for (const id of category_ids) await run("UPDATE categories SET is_featured = 1 WHERE id = ?", Number(id))
        }
        if (Array.isArray(product_ids)) {
            await run("UPDATE products SET is_featured = 0")
            for (const id of product_ids) await run("UPDATE products SET is_featured = 1 WHERE id = ?", Number(id))
        }
    })
    await logActivity(req, "content.featured", null, null, "Updated featured categories/products", req.body)
    res.json({ ok: true })
})

// ---------- company information ----------
r.get("/company", manage, async (_req, res) => res.json({ company: await getSetting("company", {}) }))
r.put("/company", manage, async (req, res) => {
    const allowed = ["name", "tagline", "email", "phone", "address", "website"]
    const current = (await getSetting<Row>("company", {}))!

    for (const k of allowed) if (req.body[k] !== undefined) current[k] = String(req.body[k] ?? "").trim()
    if (!current.name) throw bad("Company name is required.")
    await setSetting("company", current)
    await logActivity(req, "content.company", null, null, "Updated company information")
    res.json({ ok: true })
})

export default r
