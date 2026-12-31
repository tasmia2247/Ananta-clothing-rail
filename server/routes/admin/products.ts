// Product management: CRUD, duplicate, images, colours (with per-colour images), fabrics, sizes.
import { Router } from "express"
import fs from "node:fs"
import path from "node:path"
import { one, all, run, tx } from "../../db.ts"
import { requirePerm, notFound, bad, logActivity } from "../../lib/auth.ts"
import { upload, storeUpload, removeUpload, absPath, saveBuffer } from "../../lib/files.ts"
import { searchProducts, getProductDetail } from "../../services/catalog.ts"
import { bool, str, num, required, nonNegInt } from "./util.ts"
import { setProductSizeSet } from "./library.ts"
import type { Row, SqlValue } from "../../types.ts"

const r = Router()
const manage = requirePerm("products.manage")
const read = requirePerm("products.manage", "orders.view", "engagement.view", "fabrics.manage", "colours.manage", "sizes.manage", "dashboard.view")
const VIEW_TYPES = ["front", "back", "side", "detail", "fabric", "other"]
const GENDERS = ["men", "women", "kids", "unisex"]
const STATUSES = ["available", "new_development", "sampling", "discontinued"]
export const GARMENT_KINDS = ["tee", "polo", "shirt", "sweatshirt", "hoodie", "jacket", "denim_jacket", "jeans", "wide_jeans", "chino", "cargo", "jogger", "shorts", "denim_shorts", "other"]

const usedByOrders = async (p: string | null) => !!await one("SELECT 1 FROM order_item_colours WHERE image_path = ? UNION ALL SELECT 1 FROM order_items WHERE image_path = ? LIMIT 1", p, p)
const dropImage = async (p: string | null) => removeUpload(p, await usedByOrders(p))
const getProduct = async (id: unknown) => {
    const p = await one("SELECT * FROM products WHERE id = ?", Number(id))
    if (!p) throw notFound("Product not found.")
    return p
}
const touch = async (id: number) => await run("UPDATE products SET updated_at = datetime('now') WHERE id = ?", id)
const view = (v: string) => (VIEW_TYPES.includes(v) ? v : "other")

r.get("/", read, async (req, res) => res.json(await searchProducts({ page_size: 50, ...req.query }, { publicOnly: false })))

r.get("/meta", read, (_req, res) => res.json({ garment_kinds: GARMENT_KINDS, genders: GENDERS, statuses: STATUSES, view_types: VIEW_TYPES }))

/** Suggest the next free style number for a category, e.g. AN-DNM-007. */
r.get("/next-style", read, async (req, res) => {
    const c = await one("SELECT code FROM categories WHERE id = ?", Number(req.query.category_id))
    if (!c) throw bad("Choose a category first.")
    const prefix = `AN-${c.code}-`
    const rows = await all("SELECT style_number FROM products WHERE style_number LIKE ?", `${prefix}%`)
    const max = rows.reduce((m, x) => Math.max(m, Number(x.style_number.slice(prefix.length)) || 0), 0)
    res.json({ style_number: `${prefix}${String(max + 1).padStart(3, "0")}` })
})

r.get("/:id(\\d+)", read, async (req, res) => {
    const p: Row | null = await getProductDetail(Number(req.params.id), { publicOnly: false })

    if (!p) throw notFound("Product not found.")
    p.order_count = (await one("SELECT COUNT(DISTINCT order_id) AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = ? AND o.status != 'draft'", p.id))!.n
    p.wishlist_count = (await one("SELECT COUNT(*) AS n FROM buyer_wishlists WHERE product_id = ?", p.id))!.n
    res.json({ product: p })
})

async function validateCore(b: Row, partial = false) {
    const need = ["style_number", "name", "category_id"]
    if (!partial) required(b, need)
    else for (const k of need) if (b[k] !== undefined && !String(b[k]).trim()) throw bad(`${k.replace("_", " ")} is required.`)
    if (b.style_number !== undefined && !/^[A-Za-z0-9][A-Za-z0-9-_/.]{2,39}$/.test(String(b.style_number).trim())) throw bad("Style number must be 3–40 letters, digits or - _ / .")
    if (b.gender !== undefined && !GENDERS.includes(b.gender)) throw bad("Invalid gender.")
    if (b.status !== undefined && !STATUSES.includes(b.status)) throw bad("Invalid status.")
    if (b.garment_kind !== undefined && !GARMENT_KINDS.includes(b.garment_kind)) throw bad("Invalid garment type.")
    if (b.category_id !== undefined && !await one("SELECT 1 FROM categories WHERE id = ?", Number(b.category_id))) throw bad("Category not found.")
    if (b.subcategory_id) {
        const s = await one("SELECT category_id FROM subcategories WHERE id = ?", Number(b.subcategory_id))
        if (!s) throw bad("Subcategory not found.")
        if (b.category_id !== undefined && s.category_id !== Number(b.category_id)) throw bad("The subcategory does not belong to the selected category.")
    }
    if (b.specifications !== undefined) {
        if (!Array.isArray(b.specifications)) throw bad("Specifications must be a list.")
        b.specifications = b.specifications.filter((s: Row | null) => s && String(s.label || "").trim()).map((s: Row) => ({ label: String(s.label).trim(), value: String(s.value ?? "").trim() }))
    }
}

r.post("/", manage, async (req, res) => {
    const b: Row = req.body || {}
    await validateCore(b)
    const cat = (await one("SELECT * FROM categories WHERE id = ?", Number(b.category_id)))!
    const sizeSetId = num(b.size_set_id) ?? cat.default_size_set_id
    const sizeSet = sizeSetId ? await one("SELECT * FROM size_sets WHERE id = ?", sizeSetId) : null
    const id = await tx(async () => {
        const id = (await run(
            `INSERT INTO products (style_number, name, category_id, subcategory_id, gender, garment_kind, description, specifications, status, is_active,
                is_featured, is_new_arrival, moq, moq_per_colour, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            String(b.style_number).trim().toUpperCase(), String(b.name).trim(), cat.id, num(b.subcategory_id), b.gender || "unisex", b.garment_kind || "other",
            str(b.description), JSON.stringify(b.specifications || []), b.status || "available", b.is_active === undefined ? 1 : bool(b.is_active),
            bool(b.is_featured), bool(b.is_new_arrival), nonNegInt(b.moq ?? sizeSet?.default_moq ?? 0, "MOQ"), nonNegInt(b.moq_per_colour ?? 0, "Per-colour MOQ"), req.user!.id
        )).lastInsertRowid
        if (sizeSetId) await setProductSizeSet(id, sizeSetId)
        ;for (const [i, fid] of ((b.fabric_ids || []).map(Number)).entries()) { await run("INSERT OR IGNORE INTO product_fabrics (product_id, fabric_id, is_default, display_order) VALUES (?, ?, ?, ?)", id, fid, i === 0 ? 1 : 0, i) }
        const style = String(b.style_number).trim().toUpperCase()
        ;for (const [i, cid] of ((b.colour_ids || []).map(Number)).entries()) {
            const c = await one("SELECT code FROM colours WHERE id = ?", cid)
            if (c) await run("INSERT OR IGNORE INTO product_colours (product_id, colour_id, sku, display_order) VALUES (?, ?, ?, ?)", id, cid, `${style}-${c.code}`, i)
        }
        return id
    })
    await logActivity(req, "product.create", "product", id, `Created ${b.style_number} ${b.name}`)
    res.status(201).json({ id })
})

r.put("/:id(\\d+)", manage, async (req, res) => {
    const p = await getProduct(req.params.id)
    const b: Row = { ...req.body }
    if (b.category_id === undefined && b.subcategory_id) b.category_id = p.category_id
    await validateCore(b, true)
    const conv: Record<string, (v: unknown) => SqlValue> = {
        style_number: (v) => String(v).trim().toUpperCase(), name: (v) => String(v).trim(), category_id: Number, subcategory_id: num, gender: String, garment_kind: String,
        description: str, specifications: (v) => JSON.stringify(v), status: String, is_active: bool, is_featured: bool, is_new_arrival: bool,
        moq: (v) => nonNegInt(v, "MOQ"), moq_per_colour: (v) => nonNegInt(v, "Per-colour MOQ"),
    }
    // Changing category without choosing a subcategory clears the old one.
    if (b.category_id !== undefined && Number(b.category_id) !== p.category_id && b.subcategory_id === undefined) b.subcategory_id = null
    await tx(async () => {
        const sets: string[] = []
        const args: SqlValue[] = []
        for (const [k, fn] of Object.entries(conv))
            if (b[k] !== undefined) {
                sets.push(`${k} = ?`)
                args.push(b[k] === null ? null : fn(b[k]))
            }
        if (sets.length) await run(`UPDATE products SET ${sets.join(", ")}, updated_at = datetime('now') WHERE id = ?`, ...args, p.id)
        if (b.size_set_id !== undefined) await setProductSizeSet(p.id, num(b.size_set_id))
    })
    await logActivity(req, "product.update", "product", p.id, `Updated ${b.style_number || p.style_number}`, b)
    res.json({ ok: true })
})

r.put("/:id(\\d+)/active", manage, async (req, res) => {
    const p = await getProduct(req.params.id)
    await run("UPDATE products SET is_active = ?, updated_at = datetime('now') WHERE id = ?", bool(req.body?.is_active), p.id)
    await logActivity(req, bool(req.body?.is_active) ? "product.activate" : "product.deactivate", "product", p.id, `${bool(req.body?.is_active) ? "Activated" : "Deactivated"} ${p.style_number}`)
    res.json({ ok: true })
})

r.delete("/:id(\\d+)", manage, async (req, res) => {
    const p = await getProduct(req.params.id)
    const paths = [
        ...await all("SELECT path FROM product_images WHERE product_id = ?", p.id),
        ...await all("SELECT i.path FROM product_colour_images i JOIN product_colours pc ON pc.id = i.product_colour_id WHERE pc.product_id = ?", p.id),
    ].map((x) => x.path)
    // Order lines keep their snapshot (style, colour, fabric, sizes); only the soft product link is cleared.
    // Drafts that contain the style show a warning asking the buyer to remove it before submitting.
    await run("DELETE FROM products WHERE id = ?", p.id)
    for (const path of paths) await dropImage(path)
    await logActivity(req, "product.delete", "product", p.id, `Deleted ${p.style_number} ${p.name}`)
    res.json({ ok: true })
})

function copyUpload(publicPath: string | null, folder: string) {
    const src = absPath(publicPath)
    if (!src || !fs.existsSync(src)) return null
    return saveBuffer(folder, fs.readFileSync(src), path.extname(src).slice(1) || "png")
}

r.post("/:id(\\d+)/duplicate", manage, async (req, res) => {
    const p = await getProduct(req.params.id)
    const style = String(req.body?.style_number || "").trim().toUpperCase()
    if (!style) throw bad("Enter a style number for the copy.")
    if (await one("SELECT 1 FROM products WHERE style_number = ?", style)) throw bad("That style number is already used.")
    const folder = `products/${style.toLowerCase()}`
    const id = await tx(async () => {
        const id = (await run(
            `INSERT INTO products (style_number, name, category_id, subcategory_id, gender, garment_kind, description, specifications, status, is_active,
                is_featured, is_new_arrival, size_set_id, moq, moq_per_colour, created_by)
             SELECT CAST(? AS text), CAST(? AS text), category_id, subcategory_id, gender, garment_kind, description, specifications, 'new_development', 0, 0, 0, size_set_id, moq, moq_per_colour, CAST(? AS integer)
             FROM products WHERE id = ?`,
            style, req.body?.name ? String(req.body.name).trim() : `${p.name} (copy)`, req.user!.id, p.id
        )).lastInsertRowid
        await run("INSERT INTO product_sizes (product_id, size_id, is_available) SELECT CAST(? AS integer), size_id, is_available FROM product_sizes WHERE product_id = ?", id, p.id)
        const fabricMap: Record<number, number> = {}
        for (const f of await all("SELECT * FROM product_fabrics WHERE product_id = ?", p.id))
            fabricMap[f.id] = (await run("INSERT INTO product_fabrics (product_id, fabric_id, is_default, display_order) VALUES (?, ?, ?, ?)", id, f.fabric_id, f.is_default, f.display_order)).lastInsertRowid
        for (const im of await all("SELECT * FROM product_images WHERE product_id = ?", p.id)) {
            const np = copyUpload(im.path, folder)
            if (np) await run("INSERT INTO product_images (product_id, path, view_type, display_order) VALUES (?, ?, ?, ?)", id, np, im.view_type, im.display_order)
        }
        for (const pc of await all("SELECT pc.*, c.code FROM product_colours pc JOIN colours c ON c.id = pc.colour_id WHERE product_id = ?", p.id)) {
            const npc = (await run("INSERT INTO product_colours (product_id, colour_id, sku, is_available, display_order) VALUES (?, ?, ?, ?, ?)", id, pc.colour_id, `${style}-${pc.code}`, pc.is_available, pc.display_order)).lastInsertRowid
            for (const im of await all("SELECT * FROM product_colour_images WHERE product_colour_id = ?", pc.id)) {
                const np = copyUpload(im.path, folder)
                if (np) await run("INSERT INTO product_colour_images (product_colour_id, path, view_type, display_order) VALUES (?, ?, ?, ?)", npc, np, im.view_type, im.display_order)
            }
            for (const f of await all("SELECT * FROM product_colour_fabrics WHERE product_colour_id = ?", pc.id))
                if (fabricMap[f.product_fabric_id]) await run("INSERT INTO product_colour_fabrics VALUES (?, ?)", npc, fabricMap[f.product_fabric_id])
            await run("INSERT INTO product_colour_sizes (product_colour_id, size_id) SELECT CAST(? AS integer), size_id FROM product_colour_sizes WHERE product_colour_id = ?", npc, pc.id)
        }
        return id
    })
    await logActivity(req, "product.duplicate", "product", id, `Duplicated ${p.style_number} as ${style}`)
    res.status(201).json({ id })
})

// ---------- general product images ----------
r.post("/:id(\\d+)/images", manage, upload.array("images", 20), async (req, res) => {
    const p = await getProduct(req.params.id)
    const files = req.files as Express.Multer.File[] | undefined
    if (!files?.length) throw bad("Choose at least one image.")
    const viewTypes: string[] = [].concat(req.body.view_types || req.body.view_type || [])
    let max = (await one("SELECT COALESCE(MAX(display_order),-1) AS m FROM product_images WHERE product_id = ?", p.id))!.m
    const stored = files.map((f) => storeUpload(f, `products/${p.style_number.toLowerCase()}`))
    for (const [i, sp] of (stored).entries()) { await run("INSERT INTO product_images (product_id, path, view_type, display_order) VALUES (?, ?, ?, ?)", p.id, sp, view(viewTypes[i] || viewTypes[0]), ++max) }
    await touch(p.id)
    await logActivity(req, "product.images.add", "product", p.id, `Added ${stored.length} image(s) to ${p.style_number}`)
    res.status(201).json({ paths: stored })
})
r.put("/images/:imgId(\\d+)", manage, async (req, res) => {
    const im = await one("SELECT * FROM product_images WHERE id = ?", Number(req.params.imgId))
    if (!im) throw notFound("Image not found.")
    if (req.body?.view_type) await run("UPDATE product_images SET view_type = ? WHERE id = ?", view(req.body.view_type), im.id)
    res.json({ ok: true })
})
r.delete("/images/:imgId(\\d+)", manage, async (req, res) => {
    const im = await one("SELECT * FROM product_images WHERE id = ?", Number(req.params.imgId))
    if (!im) throw notFound("Image not found.")
    await run("DELETE FROM product_images WHERE id = ?", im.id)
    await dropImage(im.path)
    await touch(im.product_id)
    await logActivity(req, "product.images.delete", "product", im.product_id, "Deleted a product image")
    res.json({ ok: true })
})
r.put("/:id(\\d+)/images/order", manage, async (req, res) => {
    const p = await getProduct(req.params.id)
    await tx(async () => { for (const [i, id] of (req.body?.ids || []).entries()) { await run("UPDATE product_images SET display_order = ? WHERE id = ? AND product_id = ?", i, Number(id), p.id) } })
    res.json({ ok: true })
})

// ---------- colours ----------
const getPC = async (productId: unknown, pcId: unknown) => {
    const pc = await one("SELECT pc.*, c.code, c.name FROM product_colours pc JOIN colours c ON c.id = pc.colour_id WHERE pc.id = ? AND pc.product_id = ?", Number(pcId), Number(productId))
    if (!pc) throw notFound("Colour not found on this product.")
    return pc
}
r.post("/:id(\\d+)/colours", manage, async (req, res) => {
    const p = await getProduct(req.params.id)
    const c = await one("SELECT * FROM colours WHERE id = ?", Number(req.body?.colour_id))
    if (!c) throw bad("Choose a colour from the Colour Master.")
    if (await one("SELECT 1 FROM product_colours WHERE product_id = ? AND colour_id = ?", p.id, c.id)) throw bad(`${c.name} is already on this product.`)
    const max = (await one("SELECT COALESCE(MAX(display_order),-1) AS m FROM product_colours WHERE product_id = ?", p.id))!.m
    const id = (await run(
        "INSERT INTO product_colours (product_id, colour_id, sku, is_available, display_order) VALUES (?, ?, ?, ?, ?)",
        p.id, c.id, str(req.body?.sku) || `${p.style_number}-${c.code}`, req.body?.is_available === undefined ? 1 : bool(req.body.is_available), max + 1
    )).lastInsertRowid
    await touch(p.id)
    await logActivity(req, "product.colour.add", "product", p.id, `Added colour ${c.name} to ${p.style_number}`)
    res.status(201).json({ id })
})
/** Update a product colour: sku, availability and optional fabric/size restrictions (empty = no restriction). */
r.put("/:id(\\d+)/colours/:pcId(\\d+)", manage, async (req, res) => {
    const pc = await getPC(req.params.id, req.params.pcId)
    const b = req.body || {}
    await tx(async () => {
        if (b.sku !== undefined) await run("UPDATE product_colours SET sku = ? WHERE id = ?", str(b.sku), pc.id)
        if (b.is_available !== undefined) await run("UPDATE product_colours SET is_available = ? WHERE id = ?", bool(b.is_available), pc.id)
        if (Array.isArray(b.fabric_ids)) {
            await run("DELETE FROM product_colour_fabrics WHERE product_colour_id = ?", pc.id)
            for (const fid of b.fabric_ids.map(Number))
                if (await one("SELECT 1 FROM product_fabrics WHERE id = ? AND product_id = ?", fid, pc.product_id)) await run("INSERT INTO product_colour_fabrics VALUES (?, ?)", pc.id, fid)
        }
        if (Array.isArray(b.size_ids)) {
            await run("DELETE FROM product_colour_sizes WHERE product_colour_id = ?", pc.id)
            for (const sid of b.size_ids.map(Number))
                if (await one("SELECT 1 FROM product_sizes WHERE size_id = ? AND product_id = ?", sid, pc.product_id)) await run("INSERT INTO product_colour_sizes VALUES (?, ?)", pc.id, sid)
        }
    })
    await touch(pc.product_id)
    await logActivity(req, "product.colour.update", "product", pc.product_id, `Updated colour ${pc.name}`, b)
    res.json({ ok: true })
})
r.delete("/:id(\\d+)/colours/:pcId(\\d+)", manage, async (req, res) => {
    const pc = await getPC(req.params.id, req.params.pcId)
    const imgs = await all("SELECT path FROM product_colour_images WHERE product_colour_id = ?", pc.id)
    await run("DELETE FROM product_colours WHERE id = ?", pc.id)
    for (const i of imgs) { await dropImage(i.path) }
    await touch(pc.product_id)
    await logActivity(req, "product.colour.delete", "product", pc.product_id, `Removed colour ${pc.name}`)
    res.json({ ok: true })
})
r.put("/:id(\\d+)/colours-order", manage, async (req, res) => {
    const p = await getProduct(req.params.id)
    await tx(async () => { for (const [i, id] of (req.body?.ids || []).entries()) { await run("UPDATE product_colours SET display_order = ? WHERE id = ? AND product_id = ?", i, Number(id), p.id) } })
    await touch(p.id)
    res.json({ ok: true })
})
r.post("/:id(\\d+)/colours/:pcId(\\d+)/images", manage, upload.array("images", 20), async (req, res) => {
    const pc = await getPC(req.params.id, req.params.pcId)
    const files = req.files as Express.Multer.File[] | undefined
    if (!files?.length) throw bad("Choose at least one image.")
    const viewTypes: string[] = [].concat(req.body.view_types || req.body.view_type || [])
    const style = (await one("SELECT style_number FROM products WHERE id = ?", pc.product_id))!.style_number
    let max = (await one("SELECT COALESCE(MAX(display_order),-1) AS m FROM product_colour_images WHERE product_colour_id = ?", pc.id))!.m
    const stored = files.map((f) => storeUpload(f, `products/${style.toLowerCase()}`))
    for (const [i, sp] of (stored).entries()) { await run("INSERT INTO product_colour_images (product_colour_id, path, view_type, display_order) VALUES (?, ?, ?, ?)", pc.id, sp, view(viewTypes[i] || viewTypes[0] || "front"), ++max) }
    await touch(pc.product_id)
    await logActivity(req, "product.colour.images.add", "product", pc.product_id, `Added ${stored.length} image(s) for ${pc.name}`)
    res.status(201).json({ paths: stored })
})
r.put("/colour-images/:imgId(\\d+)", manage, async (req, res) => {
    const im = await one("SELECT * FROM product_colour_images WHERE id = ?", Number(req.params.imgId))
    if (!im) throw notFound("Image not found.")
    if (req.body?.view_type) await run("UPDATE product_colour_images SET view_type = ? WHERE id = ?", view(req.body.view_type), im.id)
    res.json({ ok: true })
})
r.delete("/colour-images/:imgId(\\d+)", manage, async (req, res) => {
    const im = await one("SELECT i.*, pc.product_id FROM product_colour_images i JOIN product_colours pc ON pc.id = i.product_colour_id WHERE i.id = ?", Number(req.params.imgId))
    if (!im) throw notFound("Image not found.")
    await run("DELETE FROM product_colour_images WHERE id = ?", im.id)
    await dropImage(im.path)
    await touch(im.product_id)
    await logActivity(req, "product.colour.images.delete", "product", im.product_id, "Deleted a colour image")
    res.json({ ok: true })
})
r.put("/:id(\\d+)/colours/:pcId(\\d+)/images/order", manage, async (req, res) => {
    const pc = await getPC(req.params.id, req.params.pcId)
    await tx(async () => { for (const [i, id] of (req.body?.ids || []).entries()) { await run("UPDATE product_colour_images SET display_order = ? WHERE id = ? AND product_colour_id = ?", i, Number(id), pc.id) } })
    res.json({ ok: true })
})

// ---------- fabrics ----------
/** Replace the product's fabric list. body: { fabric_ids: [master ids in order], default_fabric_id } */
r.put("/:id(\\d+)/fabrics", manage, async (req, res) => {
    const p = await getProduct(req.params.id)
    const ids = [...new Set<number>((req.body?.fabric_ids || []).map(Number).filter(Boolean))]

    for (const fid of ids) if (!await one("SELECT 1 FROM fabrics WHERE id = ?", fid)) throw bad("Unknown fabric selected.")
    const def = Number(req.body?.default_fabric_id) || ids[0]
    await tx(async () => {
        const existing = await all("SELECT * FROM product_fabrics WHERE product_id = ?", p.id)
        for (const e of existing) if (!ids.includes(e.fabric_id)) await run("DELETE FROM product_fabrics WHERE id = ?", e.id)
        for (const [i, fid] of (ids).entries()) {
            if (existing.some((e) => e.fabric_id === fid)) await run("UPDATE product_fabrics SET display_order = ?, is_default = ? WHERE product_id = ? AND fabric_id = ?", i, fid === def ? 1 : 0, p.id, fid)
            else await run("INSERT INTO product_fabrics (product_id, fabric_id, is_default, display_order) VALUES (?, ?, ?, ?)", p.id, fid, fid === def ? 1 : 0, i)
        }
    })
    await touch(p.id)
    await logActivity(req, "product.fabrics", "product", p.id, `Updated fabrics for ${p.style_number}`, { fabric_ids: ids })
    res.json({ ok: true })
})

// ---------- sizes ----------
/** body: { size_set_id, available_size_ids: [...] } */
r.put("/:id(\\d+)/sizes", manage, async (req, res) => {
    const p = await getProduct(req.params.id)
    const setId = num(req.body?.size_set_id)
    if (setId && !await one("SELECT 1 FROM size_sets WHERE id = ?", setId)) throw bad("Size set not found.")
    await tx(async () => {
        await setProductSizeSet(p.id, setId)
        if (Array.isArray(req.body?.available_size_ids)) {
            const avail = req.body.available_size_ids.map(Number)
            for (const ps of await all("SELECT * FROM product_sizes WHERE product_id = ?", p.id)) await run("UPDATE product_sizes SET is_available = ? WHERE id = ?", avail.includes(ps.size_id) ? 1 : 0, ps.id)
        }
        if (req.body?.moq !== undefined) await run("UPDATE products SET moq = ? WHERE id = ?", nonNegInt(req.body.moq, "MOQ"), p.id)
        if (req.body?.moq_per_colour !== undefined) await run("UPDATE products SET moq_per_colour = ? WHERE id = ?", nonNegInt(req.body.moq_per_colour, "Per-colour MOQ"), p.id)
    })
    await touch(p.id)
    await logActivity(req, "product.sizes", "product", p.id, `Updated sizes for ${p.style_number}`, req.body)
    res.json({ ok: true })
})

export default r
