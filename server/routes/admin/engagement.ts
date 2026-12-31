// Buyer engagement: wishlist overview, collection boards and shared links (authorised staff only).
import { Router } from "express"
import { one, all, run } from "../../db.ts"
import { requirePerm, notFound, logActivity } from "../../lib/auth.ts"
import { toCards } from "../../services/catalog.ts"

const r = Router()
const view = requirePerm("engagement.view", "engagement.manage")
const manage = requirePerm("engagement.manage")

r.get("/engagement/wishlists", view, async (req, res) => {
    const top = await all(
        `SELECT p.id, p.style_number, p.name, c.name AS category_name, COUNT(*) AS saves, MAX(w.created_at) AS last_saved
         FROM buyer_wishlists w JOIN products p ON p.id = w.product_id JOIN categories c ON c.id = p.category_id
         GROUP BY p.id, c.id ORDER BY saves DESC, last_saved DESC LIMIT 50`
    )
    const byBuyer = await all(
        `SELECT b.id, b.company_name, b.country, COUNT(w.id) AS saves, MAX(w.created_at) AS last_saved
         FROM buyers b JOIN buyer_wishlists w ON w.buyer_id = b.id GROUP BY b.id ORDER BY saves DESC`
    )
    let buyerItems = null
    if (req.query.buyer_id) {
        buyerItems = await all(
            `SELECT p.id, p.style_number, p.name, w.created_at FROM buyer_wishlists w JOIN products p ON p.id = w.product_id WHERE w.buyer_id = ? ORDER BY w.created_at DESC`,
            Number(req.query.buyer_id)
        )
    }
    res.json({ top_products: top, by_buyer: byBuyer, buyer_items: buyerItems })
})

r.get("/engagement/collections", view, async (req, res) => {
    const like = req.query.q ? `%${req.query.q}%` : null
    const items = (await all(
        `SELECT c.id, c.name, c.description, c.allow_sharing, c.created_at, c.updated_at, b.id AS buyer_id, b.company_name,
            (SELECT COUNT(*) FROM buyer_collection_items i WHERE i.collection_id = c.id) AS item_count,
            (SELECT COUNT(*) FROM shared_collection_links l WHERE l.collection_id = c.id AND l.revoked_at IS NULL) AS active_links
         FROM buyer_collections c JOIN buyers b ON b.id = c.buyer_id
         ${like ? "WHERE c.name LIKE ? OR b.company_name LIKE ?" : ""} ORDER BY c.updated_at DESC`,
        ...(like ? [like, like] : [])
    )).map((x) => ({ ...x, allow_sharing: !!x.allow_sharing }))
    res.json({ items })
})
r.get("/engagement/collections/:id(\\d+)", view, async (req, res) => {
    const c = await one("SELECT c.*, b.company_name FROM buyer_collections c JOIN buyers b ON b.id = c.buyer_id WHERE c.id = ?", Number(req.params.id))
    if (!c) throw notFound("Collection not found.")
    const rows = await all(
        `SELECT p.*, cat.name AS category_name, cat.slug AS category_slug, s.name AS subcategory_name, s.slug AS subcategory_slug
         FROM buyer_collection_items i JOIN products p ON p.id = i.product_id JOIN categories cat ON cat.id = p.category_id LEFT JOIN subcategories s ON s.id = p.subcategory_id
         WHERE i.collection_id = ? ORDER BY i.display_order`,
        c.id
    )
    const links = await all("SELECT * FROM shared_collection_links WHERE collection_id = ? ORDER BY id DESC", c.id)
    await logActivity(req, "engagement.collection.view", "collection", c.id, `Viewed collection "${c.name}" of ${c.company_name}`)
    res.json({ collection: { ...c, allow_sharing: !!c.allow_sharing }, items: await toCards(rows), links })
})

r.get("/engagement/shared-links", view, async (_req, res) => {
    const items = (await all(
        `SELECT l.id, l.token, l.expires_at, l.revoked_at, l.view_count, l.last_viewed_at, l.created_at, c.id AS collection_id, c.name AS collection_name, b.company_name
         FROM shared_collection_links l JOIN buyer_collections c ON c.id = l.collection_id JOIN buyers b ON b.id = c.buyer_id ORDER BY l.id DESC`
    )).map((l) => ({ ...l, token: l.token.slice(0, 6) + "…", state: l.revoked_at ? "revoked" : l.expires_at && l.expires_at < new Date().toISOString() ? "expired" : "active" }))
    res.json({ items })
})
r.delete("/engagement/shared-links/:id(\\d+)", manage, async (req, res) => {
    const l = await one("SELECT * FROM shared_collection_links WHERE id = ?", Number(req.params.id))
    if (!l) throw notFound("Link not found.")
    await run("UPDATE shared_collection_links SET revoked_at = COALESCE(revoked_at, datetime('now')) WHERE id = ?", l.id)
    await logActivity(req, "engagement.link.revoke", "collection", l.collection_id, "Revoked a shared collection link")
    res.json({ ok: true })
})

export default r
