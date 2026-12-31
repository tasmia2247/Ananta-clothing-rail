// Product catalog for signed-in buyers (approved, verified) and staff.
import { Router } from "express"
import { one, all, run } from "../db.ts"
import { requireAuth, HttpError, notFound } from "../lib/auth.ts"
import { searchProducts, getProductDetail, categoriesTree } from "../services/catalog.ts"
import type { Row } from "../types.ts"

const r = Router()
r.use(requireAuth, (req, _res, next) => {
    if (req.user!.is_staff) return next()
    if (req.user!.role === "buyer" && req.user!.buyer && req.user!.email_verified_at) return next()
    next(new HttpError(403, "Catalog access requires an approved buyer account."))
})

/** Filter options. With ?category=slug, options are limited to what exists in that category. */
r.get("/filters", async (req, res) => {
    const cat = req.query.category ? await one("SELECT id FROM categories WHERE slug = ? OR id = ?", String(req.query.category), Number(req.query.category) || -1) : null
    const scope = cat ? "AND p.category_id = ?" : ""
    const args = cat ? [cat.id] : []
    const colours = await all(
        `SELECT c.id, c.name, c.hex, c.code, cf.id AS family_id, cf.name AS family, COUNT(DISTINCT p.id) AS product_count
         FROM colours c JOIN product_colours pc ON pc.colour_id = c.id AND pc.is_available = 1
         JOIN products p ON p.id = pc.product_id AND p.is_active = 1 ${scope}
         LEFT JOIN colour_families cf ON cf.id = c.colour_family_id
         WHERE c.is_active = 1 GROUP BY c.id, cf.id ORDER BY cf.display_order, c.name`,
        ...args
    )
    const fabrics = await all(
        `SELECT f.id, f.name, f.code, f.composition, f.fabric_type, COUNT(DISTINCT p.id) AS product_count
         FROM fabrics f JOIN product_fabrics pf ON pf.fabric_id = f.id JOIN products p ON p.id = pf.product_id AND p.is_active = 1 ${scope}
         WHERE f.is_active = 1 GROUP BY f.id ORDER BY f.fabric_type, f.name`,
        ...args
    )
    const genders = await all(`SELECT p.gender, COUNT(*) AS product_count FROM products p WHERE p.is_active = 1 ${scope} GROUP BY p.gender`, ...args)
    res.json({ categories: await categoriesTree(), colours, fabrics, genders, fabric_types: [...new Set(fabrics.map((f) => f.fabric_type))] })
})

r.get("/categories/:slug", async (req, res) => {
    const c = (await categoriesTree()).find((x) => x.slug === req.params.slug)
    if (!c) throw notFound("Category not found.")
    res.json({ category: c })
})

r.get("/products", async (req, res) => {
    const result = await searchProducts(req.query, { publicOnly: true })
    if (req.user!.buyer) {
        const saved = new Set((await all("SELECT product_id FROM buyer_wishlists WHERE buyer_id = ?", req.user!.buyer.id)).map((x) => x.product_id))
        for (const p of result.items as Row[]) p.saved = saved.has(p.id)
    }
    res.json(result)
})

r.get("/products/:idOrStyle", async (req, res) => {
    const p: Row | null = await getProductDetail(req.params.idOrStyle, { publicOnly: true })

    if (!p) throw notFound("Style not found.")
    if (!req.user!.is_staff) await run("UPDATE products SET view_count = view_count + 1 WHERE id = ?", p.id)
    if (req.user!.buyer) {
        p.saved = !!await one("SELECT 1 FROM buyer_wishlists WHERE buyer_id = ? AND product_id = ?", req.user!.buyer.id, p.id)
        p.collections = (await all(
            `SELECT c.id, c.name, EXISTS (SELECT 1 FROM buyer_collection_items i WHERE i.collection_id = c.id AND i.product_id = ?) AS has_product
             FROM buyer_collections c WHERE c.buyer_id = ? ORDER BY c.name`,
            p.id, req.user!.buyer.id
        )).map((c) => ({ ...c, has_product: !!c.has_product }))
        const cart = await one("SELECT id FROM orders WHERE buyer_id = ? AND is_cart = 1", req.user!.buyer.id)
        p.in_cart_item_id = cart ? (await one("SELECT id FROM order_items WHERE order_id = ? AND product_id = ?", cart.id, p.id))?.id ?? null : null
    }
    // Related styles from the same subcategory (or category).
    p.related = (await searchProducts({ category: p.category.id, subcategory: p.subcategory?.id, page_size: 5 })).items.filter((x) => x.id !== p.id).slice(0, 4)
    res.json({ product: p })
})

export default r
