// Public website data (no sign-in): homepage content, category overview, shared collection links.
import { Router } from "express"
import { one, all, run, getSetting } from "../db.ts"
import { categoriesTree, searchProducts, toCards } from "../services/catalog.ts"
import { notFound } from "../lib/auth.ts"
import type { Row } from "../types.ts"

const r = Router()

r.get("/home", async (_req, res) => {
    const sliders = await all("SELECT id, title, subtitle, image_path, button_text, button_link FROM homepage_sliders WHERE is_active = 1 ORDER BY display_order, id")
    const contents = await all("SELECT id, section, title, subtitle, body, image_path, link, link_text FROM website_contents WHERE is_active = 1 ORDER BY display_order, id")
    const sections: Record<string, Row[]> = {}
    for (const c of contents) (sections[c.section] ||= []).push(c)
    const categories = (await categoriesTree()).map(({ id, name, slug, description, image_path, is_featured, product_count, subcategories }) => ({
        id, name, slug, description, image_path, is_featured, product_count, subcategories: subcategories.map(({ id, name, slug }: Row) => ({ id, name, slug })),

    }))
    // Styles for the clothing rail: featured first, then the newest additions, so a newly added style
    // shows up without having to be featured. Public sees images and names only (no commercial data).
    const RAIL_MAX = 16
    const picked = (await searchProducts({ featured: "1", page_size: RAIL_MAX, sort: "newest" })).items.filter((p) => p.main_image)
    if (picked.length < RAIL_MAX) {
        const have = new Set(picked.map((p) => p.id))
        for (const p of (await searchProducts({ page_size: 48, sort: "newest" })).items) {
            if (picked.length >= RAIL_MAX) break
            if (!have.has(p.id) && p.main_image) picked.push(p)
        }
    }
    const featured = picked.map((p): Row => ({
        id: p.id, style_number: p.style_number, name: p.name, garment_kind: p.garment_kind, category: p.category.name, main_image: p.main_image,
        colours: p.colours.slice(0, 1).map((c) => ({ name: c.name, hex: c.hex, image: c.image })),
        details: (p.fabrics || []).slice(0, 3).map((f) => f.name),
    }))
    // Back and side images of each featured style's first colour, so the rail can flip and hang the piece.
    for (const f of featured) {
        for (const view of ["back", "side"]) {
            const img = await one(
                `SELECT pci.path FROM product_colours pc JOIN product_colour_images pci ON pci.product_colour_id = pc.id
                 WHERE pc.product_id = ? AND pc.is_available = 1 AND pci.view_type = ? ORDER BY pc.display_order, pci.display_order LIMIT 1`,
                f.id, view
            )
            f[`${view}_image`] = img?.path || null
        }
    }
    // Headline figures for the homepage (catalogue size, not commercial data).
    const stats = {
        styles: (await one("SELECT COUNT(*) AS n FROM products WHERE is_active = 1"))!.n,
        categories: categories.length,
        fabrics: (await one("SELECT COUNT(*) AS n FROM fabrics WHERE is_active = 1"))!.n,
        colourways: (await one("SELECT COUNT(*) AS n FROM product_colours pc JOIN products p ON p.id = pc.product_id WHERE p.is_active = 1 AND pc.is_available = 1"))!.n,

    }
    res.json({ sliders, sections, categories, featured, stats, company: await getSetting("company", {}) })
})

r.get("/categories", async (_req, res) => res.json({ categories: await categoriesTree() }))

/** Read-only view of a buyer collection through a secure share link. */
r.get("/shared/:token", async (req, res) => {
    const link = await one(
        `SELECT l.*, c.name, c.description, c.cover_image_path, c.allow_sharing, b.company_name
         FROM shared_collection_links l JOIN buyer_collections c ON c.id = l.collection_id JOIN buyers b ON b.id = c.buyer_id
         WHERE l.token = ?`,
        String(req.params.token)
    )
    if (!link || link.revoked_at || !link.allow_sharing || (link.expires_at && link.expires_at < new Date().toISOString()))
        throw notFound("This shared collection link is invalid, expired or no longer shared.")
    await run("UPDATE shared_collection_links SET view_count = view_count + 1, last_viewed_at = datetime('now') WHERE id = ?", link.id)
    const rows = await all(
        `SELECT p.*, c.name AS category_name, c.slug AS category_slug, s.name AS subcategory_name, s.slug AS subcategory_slug
         FROM buyer_collection_items i JOIN products p ON p.id = i.product_id JOIN categories c ON c.id = p.category_id
         LEFT JOIN subcategories s ON s.id = p.subcategory_id
         WHERE i.collection_id = ? AND p.is_active = 1 ORDER BY i.display_order, i.id`,
        link.collection_id
    )
    const items = (await toCards(rows)).map((p) => ({
        id: p.id, style_number: p.style_number, name: p.name, category: p.category, subcategory: p.subcategory, main_image: p.main_image,
        colours: p.colours.filter((c) => c.is_available), fabrics: p.fabrics,
    }))
    res.json({ collection: { name: link.name, description: link.description, cover_image_path: link.cover_image_path, shared_by: link.company_name }, items })
})

export default r
