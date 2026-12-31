// Fabric Master, Colour Master (with families/categories), assignments to products, and size sets.
import { Router } from "express"
import { one, all, run, tx } from "../../db.ts"
import { requirePerm, notFound, bad, logActivity } from "../../lib/auth.ts"
import { upload, storeUpload, removeUpload } from "../../lib/files.ts"
import { bool, str, num, required, updateSet, HEX_RE, nonNegInt } from "./util.ts"
import type { Row, SqlValue } from "../../types.ts"

const r = Router()
const readCatalog = requirePerm("fabrics.manage", "colours.manage", "products.manage", "sizes.manage")
const fabricsPerm = requirePerm("fabrics.manage")
const coloursPerm = requirePerm("colours.manage")
const sizesPerm = requirePerm("sizes.manage")
const assignFabric = requirePerm("fabrics.manage", "products.manage")
const assignColour = requirePerm("colours.manage", "products.manage")

const productsUsing = async (table: string, col: string, id: number) =>
    await all(
        `SELECT p.id, p.style_number, p.name, p.is_active, c.name AS category_name FROM ${table} x JOIN products p ON p.id = x.product_id
         JOIN categories c ON c.id = p.category_id WHERE x.${col} = ? ORDER BY p.style_number`,
        id
    )

// ================= Fabric Master =================
r.get("/fabric-categories", readCatalog, async (_req, res) =>
    res.json({ items: await all("SELECT fc.*, (SELECT COUNT(*) FROM fabrics f WHERE f.fabric_category_id = fc.id) AS fabric_count FROM fabric_categories fc ORDER BY display_order, name") })
)
r.post("/fabric-categories", fabricsPerm, async (req, res) => {
    required(req.body || {}, ["name"])
    const id = (await run("INSERT INTO fabric_categories (name, display_order) VALUES (?, (SELECT COALESCE(MAX(display_order),-1)+1 FROM fabric_categories))", String(req.body.name).trim())).lastInsertRowid
    await logActivity(req, "fabric_category.create", "fabric_category", id, `Created fabric category ${req.body.name}`)
    res.status(201).json({ id })
})
r.put("/fabric-categories/:id", fabricsPerm, async (req, res) => {
    required(req.body || {}, ["name"])
    await run("UPDATE fabric_categories SET name = ? WHERE id = ?", String(req.body.name).trim(), Number(req.params.id))
    res.json({ ok: true })
})
r.delete("/fabric-categories/:id", fabricsPerm, async (req, res) => {
    await run("DELETE FROM fabric_categories WHERE id = ?", Number(req.params.id))
    await logActivity(req, "fabric_category.delete", "fabric_category", Number(req.params.id), "Deleted fabric category")
    res.json({ ok: true })
})

r.get("/fabrics", readCatalog, async (req, res) => {
    const where = []
    const args = []
    if (req.query.q) {
        where.push("(f.name LIKE ? OR f.code LIKE ? OR f.composition LIKE ?)")
        args.push(`%${req.query.q}%`, `%${req.query.q}%`, `%${req.query.q}%`)
    }
    if (req.query.type) {
        where.push("f.fabric_type = ?")
        args.push(String(req.query.type))
    }
    if (req.query.category) {
        where.push("f.fabric_category_id = ?")
        args.push(Number(req.query.category))
    }
    if (req.query.active === "1" || req.query.active === "0") {
        where.push("f.is_active = ?")
        args.push(Number(req.query.active))
    }
    const items = (await all(
        `SELECT f.*, fc.name AS fabric_category, (SELECT COUNT(*) FROM product_fabrics pf WHERE pf.fabric_id = f.id) AS product_count
         FROM fabrics f LEFT JOIN fabric_categories fc ON fc.id = f.fabric_category_id
         ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY f.fabric_type, f.code`,
        ...args
    )).map((f) => ({ ...f, is_active: !!f.is_active }))
    res.json({ items })
})
r.get("/fabrics/:id", readCatalog, async (req, res) => {
    const f = await one("SELECT f.*, fc.name AS fabric_category FROM fabrics f LEFT JOIN fabric_categories fc ON fc.id = f.fabric_category_id WHERE f.id = ?", Number(req.params.id))
    if (!f) throw notFound("Fabric not found.")
    res.json({ fabric: { ...f, is_active: !!f.is_active }, products: await productsUsing("product_fabrics", "fabric_id", f.id) })
})
const fabricConv: Record<string, (v: unknown) => SqlValue> = {
    code: (v) => String(v).trim().toUpperCase(), name: (v) => String(v).trim(), fabric_category_id: num, fabric_type: (v) => String(v).trim().toLowerCase(),
    material_type: str, composition: (v) => String(v).trim(), weight_value: num, weight_unit: (v) => (v ? String(v).toLowerCase() : null),
    stretch_type: str, sustainability: str, description: str, is_active: bool,
}
function checkFabric(b: Row) {
    if (b.weight_unit && !["gsm", "oz"].includes(String(b.weight_unit).toLowerCase())) throw bad("Weight unit must be GSM or oz.")
    if (b.weight_value !== undefined && b.weight_value !== "" && b.weight_value !== null && !(Number(b.weight_value) > 0)) throw bad("Weight must be a positive number.")
}
r.post("/fabrics", fabricsPerm, async (req, res) => {
    const b: Row = req.body || {}
    required(b, ["code", "name", "composition", "fabric_type"])
    checkFabric(b)
    const fields = Object.keys(fabricConv).filter((k) => b[k] !== undefined)
    const id = (await run(`INSERT INTO fabrics (${fields.join(", ")}) VALUES (${fields.map(() => "?").join(", ")})`, ...fields.map((k) => fabricConv[k](b[k])))).lastInsertRowid
    await logActivity(req, "fabric.create", "fabric", id, `Created fabric ${b.code} ${b.name}`)
    res.status(201).json({ id })
})
r.put("/fabrics/:id", fabricsPerm, async (req, res) => {
    const f = await one("SELECT * FROM fabrics WHERE id = ?", Number(req.params.id))
    if (!f) throw notFound("Fabric not found.")
    for (const k of ["code", "name", "composition", "fabric_type"]) if (req.body[k] !== undefined && !String(req.body[k]).trim()) throw bad(`${k} is required.`)
    checkFabric(req.body)
    const { sets, args } = updateSet(req.body, fabricConv)
    if (sets.length) await run(`UPDATE fabrics SET ${sets.join(", ")}, updated_at = datetime('now') WHERE id = ?`, ...args, f.id)
    await logActivity(req, "fabric.update", "fabric", f.id, `Updated fabric ${f.code}`, req.body)
    res.json({ ok: true })
})
r.delete("/fabrics/:id", fabricsPerm, async (req, res) => {
    const f = await one("SELECT * FROM fabrics WHERE id = ?", Number(req.params.id))
    if (!f) throw notFound("Fabric not found.")
    const n = (await one("SELECT COUNT(*) AS n FROM product_fabrics WHERE fabric_id = ?", f.id))!.n
    if (n) throw bad(`${f.code} is assigned to ${n} product${n === 1 ? "" : "s"}. Remove it from those products first, or deactivate it.`)
    await run("DELETE FROM fabrics WHERE id = ?", f.id)
    removeUpload(f.swatch_path)
    await logActivity(req, "fabric.delete", "fabric", f.id, `Deleted fabric ${f.code}`)
    res.json({ ok: true })
})
r.post("/fabrics/:id/swatch", fabricsPerm, upload.single("image"), async (req, res) => {
    const f = await one("SELECT * FROM fabrics WHERE id = ?", Number(req.params.id))
    if (!f) throw notFound("Fabric not found.")
    const p = storeUpload(req.file, "swatches/fabrics")
    await run("UPDATE fabrics SET swatch_path = ?, updated_at = datetime('now') WHERE id = ?", p, f.id)
    removeUpload(f.swatch_path)
    res.json({ swatch_path: p })
})
r.delete("/fabrics/:id/swatch", fabricsPerm, async (req, res) => {
    const f = await one("SELECT * FROM fabrics WHERE id = ?", Number(req.params.id))
    if (!f) throw notFound("Fabric not found.")
    await run("UPDATE fabrics SET swatch_path = NULL WHERE id = ?", f.id)
    removeUpload(f.swatch_path)
    res.json({ ok: true })
})
/** Assign one master fabric to many products. */
r.post("/fabrics/:id/assign", assignFabric, async (req, res) => {
    const f = await one("SELECT * FROM fabrics WHERE id = ?", Number(req.params.id))
    if (!f) throw notFound("Fabric not found.")
    const ids = (req.body?.product_ids || []).map(Number).filter(Boolean)
    let added = 0
    await tx(async () => {
        for (const pid of ids) {
            if (!await one("SELECT 1 FROM products WHERE id = ?", pid)) continue
            const max = (await one("SELECT COALESCE(MAX(display_order),-1) AS m FROM product_fabrics WHERE product_id = ?", pid))!.m
            added += (await run("INSERT OR IGNORE INTO product_fabrics (product_id, fabric_id, display_order) VALUES (?, ?, ?)", pid, f.id, max + 1)).changes
            await run("UPDATE products SET updated_at = datetime('now') WHERE id = ?", pid)
        }
    })
    await logActivity(req, "fabric.assign", "fabric", f.id, `Assigned ${f.code} to ${added} product(s)`, { product_ids: ids })
    res.json({ added })
})
r.delete("/fabrics/:id/assign/:productId", assignFabric, async (req, res) => {
    const f = await one("SELECT code FROM fabrics WHERE id = ?", Number(req.params.id))
    await run("DELETE FROM product_fabrics WHERE fabric_id = ? AND product_id = ?", Number(req.params.id), Number(req.params.productId))
    await logActivity(req, "fabric.unassign", "product", Number(req.params.productId), `Removed fabric ${f?.code} from product`)
    res.json({ ok: true })
})

// ================= Colour Master =================
r.get("/colour-families", readCatalog, async (_req, res) =>
    res.json({ items: await all("SELECT cf.*, (SELECT COUNT(*) FROM colours c WHERE c.colour_family_id = cf.id) AS colour_count FROM colour_families cf ORDER BY display_order, name") })
)
r.post("/colour-families", coloursPerm, async (req, res) => {
    required(req.body || {}, ["name"])
    const id = (await run("INSERT INTO colour_families (name, display_order) VALUES (?, (SELECT COALESCE(MAX(display_order),-1)+1 FROM colour_families))", String(req.body.name).trim())).lastInsertRowid
    await logActivity(req, "colour_family.create", "colour_family", id, `Created colour family ${req.body.name}`)
    res.status(201).json({ id })
})
r.put("/colour-families/:id", coloursPerm, async (req, res) => {
    required(req.body || {}, ["name"])
    await run("UPDATE colour_families SET name = ? WHERE id = ?", String(req.body.name).trim(), Number(req.params.id))
    res.json({ ok: true })
})
r.delete("/colour-families/:id", coloursPerm, async (req, res) => {
    await run("DELETE FROM colour_families WHERE id = ?", Number(req.params.id))
    await logActivity(req, "colour_family.delete", "colour_family", Number(req.params.id), "Deleted colour family")
    res.json({ ok: true })
})

r.get("/colours", readCatalog, async (req, res) => {
    const where = []
    const args = []
    if (req.query.q) {
        where.push("(c.name LIKE ? OR c.code LIKE ? OR c.hex LIKE ?)")
        args.push(`%${req.query.q}%`, `%${req.query.q}%`, `%${req.query.q}%`)
    }
    if (req.query.family) {
        where.push("c.colour_family_id = ?")
        args.push(Number(req.query.family))
    }
    if (req.query.active === "1" || req.query.active === "0") {
        where.push("c.is_active = ?")
        args.push(Number(req.query.active))
    }
    const items = (await all(
        `SELECT c.*, cf.name AS family, (SELECT COUNT(*) FROM product_colours pc WHERE pc.colour_id = c.id) AS product_count
         FROM colours c LEFT JOIN colour_families cf ON cf.id = c.colour_family_id ${where.length ? "WHERE " + where.join(" AND ") : ""}
         ORDER BY cf.display_order, c.name`,
        ...args
    )).map((c) => ({ ...c, is_active: !!c.is_active }))
    res.json({ items })
})
r.get("/colours/:id", readCatalog, async (req, res) => {
    const c = await one("SELECT c.*, cf.name AS family FROM colours c LEFT JOIN colour_families cf ON cf.id = c.colour_family_id WHERE c.id = ?", Number(req.params.id))
    if (!c) throw notFound("Colour not found.")
    const products = await all(
        `SELECT p.id, p.style_number, p.name, p.is_active, cat.name AS category_name, pc.id AS product_colour_id, pc.is_available,
            (SELECT COUNT(*) FROM product_colour_images i WHERE i.product_colour_id = pc.id) AS image_count
         FROM product_colours pc JOIN products p ON p.id = pc.product_id JOIN categories cat ON cat.id = p.category_id
         WHERE pc.colour_id = ? ORDER BY p.style_number`,
        c.id
    )
    res.json({ colour: { ...c, is_active: !!c.is_active }, products })
})
const colourConv: Record<string, (v: unknown) => SqlValue> = { code: (v) => String(v).trim().toUpperCase(), name: (v) => String(v).trim(), hex: (v) => String(v).trim().toUpperCase(), colour_family_id: num, is_active: bool }
r.post("/colours", coloursPerm, async (req, res) => {
    const b: Row = req.body || {}
    required(b, ["code", "name", "hex"])
    if (!HEX_RE.test(String(b.hex).trim())) throw bad("HEX must look like #1F2F4D.")
    const fields = Object.keys(colourConv).filter((k) => b[k] !== undefined)
    const id = (await run(`INSERT INTO colours (${fields.join(", ")}) VALUES (${fields.map(() => "?").join(", ")})`, ...fields.map((k) => colourConv[k](b[k])))).lastInsertRowid
    await logActivity(req, "colour.create", "colour", id, `Created colour ${b.code} ${b.name}`)
    res.status(201).json({ id })
})
r.put("/colours/:id", coloursPerm, async (req, res) => {
    const c = await one("SELECT * FROM colours WHERE id = ?", Number(req.params.id))
    if (!c) throw notFound("Colour not found.")
    if (req.body.hex !== undefined && !HEX_RE.test(String(req.body.hex).trim())) throw bad("HEX must look like #1F2F4D.")
    for (const k of ["code", "name"]) if (req.body[k] !== undefined && !String(req.body[k]).trim()) throw bad(`${k} is required.`)
    const { sets, args } = updateSet(req.body, colourConv)
    if (sets.length) await run(`UPDATE colours SET ${sets.join(", ")}, updated_at = datetime('now') WHERE id = ?`, ...args, c.id)
    await logActivity(req, "colour.update", "colour", c.id, `Updated colour ${c.code}`, req.body)
    res.json({ ok: true })
})
r.delete("/colours/:id", coloursPerm, async (req, res) => {
    const c = await one("SELECT * FROM colours WHERE id = ?", Number(req.params.id))
    if (!c) throw notFound("Colour not found.")
    const n = (await one("SELECT COUNT(*) AS n FROM product_colours WHERE colour_id = ?", c.id))!.n
    if (n) throw bad(`${c.name} is assigned to ${n} product${n === 1 ? "" : "s"}. Remove it from those products first, or deactivate it.`)
    await run("DELETE FROM colours WHERE id = ?", c.id)
    removeUpload(c.swatch_path)
    await logActivity(req, "colour.delete", "colour", c.id, `Deleted colour ${c.code}`)
    res.json({ ok: true })
})
r.post("/colours/:id/swatch", coloursPerm, upload.single("image"), async (req, res) => {
    const c = await one("SELECT * FROM colours WHERE id = ?", Number(req.params.id))
    if (!c) throw notFound("Colour not found.")
    const p = storeUpload(req.file, "swatches/colours")
    await run("UPDATE colours SET swatch_path = ?, updated_at = datetime('now') WHERE id = ?", p, c.id)
    removeUpload(c.swatch_path)
    res.json({ swatch_path: p })
})
r.delete("/colours/:id/swatch", coloursPerm, async (req, res) => {
    const c = await one("SELECT * FROM colours WHERE id = ?", Number(req.params.id))
    if (!c) throw notFound("Colour not found.")
    await run("UPDATE colours SET swatch_path = NULL WHERE id = ?", c.id)
    removeUpload(c.swatch_path)
    res.json({ ok: true })
})
/** Assign one master colour to many products (each product then needs its own colour images). */
r.post("/colours/:id/assign", assignColour, async (req, res) => {
    const c = await one("SELECT * FROM colours WHERE id = ?", Number(req.params.id))
    if (!c) throw notFound("Colour not found.")
    const ids = (req.body?.product_ids || []).map(Number).filter(Boolean)
    let added = 0
    await tx(async () => {
        for (const pid of ids) {
            const p = await one("SELECT style_number FROM products WHERE id = ?", pid)
            if (!p) continue
            const max = (await one("SELECT COALESCE(MAX(display_order),-1) AS m FROM product_colours WHERE product_id = ?", pid))!.m
            added += (await run("INSERT OR IGNORE INTO product_colours (product_id, colour_id, sku, display_order) VALUES (?, ?, ?, ?)", pid, c.id, `${p.style_number}-${c.code}`, max + 1)).changes
            await run("UPDATE products SET updated_at = datetime('now') WHERE id = ?", pid)
        }
    })
    await logActivity(req, "colour.assign", "colour", c.id, `Assigned ${c.name} to ${added} product(s)`, { product_ids: ids })
    res.json({ added })
})
r.delete("/colours/:id/assign/:productId", assignColour, async (req, res) => {
    const pc = await one("SELECT id FROM product_colours WHERE colour_id = ? AND product_id = ?", Number(req.params.id), Number(req.params.productId))
    if (!pc) throw notFound("That colour is not assigned to this product.")
    const imgs = await all("SELECT path FROM product_colour_images WHERE product_colour_id = ?", pc.id)
    await run("DELETE FROM product_colours WHERE id = ?", pc.id)
    for (const i of imgs) { removeUpload(i.path, !!await one("SELECT 1 FROM order_item_colours WHERE image_path = ? UNION SELECT 1 FROM order_items WHERE image_path = ?", i.path, i.path)) }
    await logActivity(req, "colour.unassign", "product", Number(req.params.productId), "Removed colour from product")
    res.json({ ok: true })
})

// ================= Size sets =================
r.get("/size-sets", readCatalog, async (_req, res) => {
    const sets = await all("SELECT s.*, (SELECT COUNT(*) FROM products p WHERE p.size_set_id = s.id) AS product_count FROM size_sets s ORDER BY s.name")
    const sizes = await all("SELECT * FROM sizes ORDER BY display_order, id")
    res.json({ items: sets.map((s) => ({ ...s, is_active: !!s.is_active, sizes: sizes.filter((z) => z.size_set_id === s.id) })) })
})
r.post("/size-sets", sizesPerm, async (req, res) => {
    const b: Row = req.body || {}
    required(b, ["name"])
    const labels: string[] = (b.sizes || []).map((s: unknown) => String(s).trim()).filter(Boolean)
    if (new Set(labels).size !== labels.length) throw bad("Size labels must be unique within a set.")
    const id = await tx(async () => {
        const id = (await run("INSERT INTO size_sets (name, description, default_moq, is_active) VALUES (?, ?, ?, ?)", String(b.name).trim(), str(b.description), nonNegInt(b.default_moq ?? 0, "MOQ"), b.is_active === undefined ? 1 : bool(b.is_active))).lastInsertRowid
        for (const [i, l] of (labels).entries()) { await run("INSERT INTO sizes (size_set_id, label, display_order) VALUES (?, ?, ?)", id, l, i) }
        return id
    })
    await logActivity(req, "size_set.create", "size_set", id, `Created size set ${b.name}`)
    res.status(201).json({ id })
})
/**
 * Update a size set. body.sizes = [{ id?, label }] in display order. Sizes left out are removed
 * (historical orders keep their size labels as snapshots).
 */
r.put("/size-sets/:id", sizesPerm, async (req, res) => {
    const s = await one("SELECT * FROM size_sets WHERE id = ?", Number(req.params.id))
    if (!s) throw notFound("Size set not found.")
    const b: Row = req.body || {}
    await tx(async () => {
        const { sets, args } = updateSet(b, { name: (v) => String(v).trim(), description: str, default_moq: (v) => nonNegInt(v, "MOQ"), is_active: bool })
        if (sets.length) await run(`UPDATE size_sets SET ${sets.join(", ")} WHERE id = ?`, ...args, s.id)
        if (Array.isArray(b.sizes)) {
            const labels: string[] = b.sizes.map((z: Row) => String(z.label || "").trim())
            if (labels.some((l) => !l)) throw bad("Size labels cannot be empty.")
            if (new Set(labels).size !== labels.length) throw bad("Size labels must be unique within a set.")
            const keep: number[] = b.sizes.filter((z: Row) => z.id).map((z: Row) => Number(z.id))
            const existing = (await all("SELECT id FROM sizes WHERE size_set_id = ?", s.id)).map((z) => z.id)
            for (const id of existing) if (!keep.includes(id)) await run("DELETE FROM sizes WHERE id = ?", id)
            // Temporarily rename to avoid UNIQUE clashes while reordering/relabelling.
            for (const id of keep) await run("UPDATE sizes SET label = '__tmp_' || id WHERE id = ? AND size_set_id = ?", id, s.id)
            for (const [i, z] of (b.sizes).entries()) {
                if (z.id) await run("UPDATE sizes SET label = ?, display_order = ? WHERE id = ? AND size_set_id = ?", labels[i], i, Number(z.id), s.id)
                else {
                    const newId = (await run("INSERT INTO sizes (size_set_id, label, display_order) VALUES (?, ?, ?)", s.id, labels[i], i)).lastInsertRowid
                    // New sizes become available on every product already using this set.
                    for (const p of await all("SELECT id FROM products WHERE size_set_id = ?", s.id)) await run("INSERT OR IGNORE INTO product_sizes (product_id, size_id) VALUES (?, ?)", p.id, newId)
                }
            }
        }
    })
    await logActivity(req, "size_set.update", "size_set", s.id, `Updated size set ${b.name || s.name}`, b)
    res.json({ ok: true })
})
r.delete("/size-sets/:id", sizesPerm, async (req, res) => {
    const s = await one("SELECT * FROM size_sets WHERE id = ?", Number(req.params.id))
    if (!s) throw notFound("Size set not found.")
    const n = (await one("SELECT COUNT(*) AS n FROM products WHERE size_set_id = ?", s.id))!.n
    if (n) throw bad(`${n} product${n === 1 ? " uses" : "s use"} this size set. Assign another set to them first.`)
    await run("DELETE FROM size_sets WHERE id = ?", s.id)
    await logActivity(req, "size_set.delete", "size_set", s.id, `Deleted size set ${s.name}`)
    res.json({ ok: true })
})
/** Assign a size set to many products (all its sizes become available on them). */
r.post("/size-sets/:id/assign", requirePerm("sizes.manage", "products.manage"), async (req, res) => {
    const s = await one("SELECT * FROM size_sets WHERE id = ?", Number(req.params.id))
    if (!s) throw notFound("Size set not found.")
    const ids = (req.body?.product_ids || []).map(Number).filter(Boolean)
    await tx(async () => {
        for (const pid of ids) await setProductSizeSet(pid, s.id, req.body?.apply_moq ? s.default_moq : null)
    })
    await logActivity(req, "size_set.assign", "size_set", s.id, `Assigned ${s.name} to ${ids.length} product(s)`, { product_ids: ids })
    res.json({ ok: true })
})

export async function setProductSizeSet(productId: number, sizeSetId: number | null, moq: number | null = null) {

    const p = await one("SELECT size_set_id FROM products WHERE id = ?", productId)
    if (!p) return
    if (p.size_set_id !== sizeSetId) {
        await run("DELETE FROM product_sizes WHERE product_id = ?", productId)
        await run("DELETE FROM product_colour_sizes WHERE product_colour_id IN (SELECT id FROM product_colours WHERE product_id = ?)", productId)
        for (const z of await all("SELECT id FROM sizes WHERE size_set_id = ?", sizeSetId ?? -1)) await run("INSERT INTO product_sizes (product_id, size_id) VALUES (?, ?)", productId, z.id)
    }
    await run(`UPDATE products SET size_set_id = ?${moq != null ? ", moq = ?" : ""}, updated_at = datetime('now') WHERE id = ?`, sizeSetId, ...(moq != null ? [moq] : []), productId)
}

export default r
