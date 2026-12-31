// Buyer-only API: dashboard, wishlist, collection boards, cart, drafts and orders.
// Every query is scoped to req.user!.buyer.id so buyers can only reach their own records.
import { Router } from "express"
import type { Request, Response } from "express"
import { one, all, run, tx, getSetting } from "../db.ts"
import type { Row } from "../types.ts"
import { requireBuyer, bad, notFound, randomToken, HttpError } from "../lib/auth.ts"
import { upload, storeUpload, removeUpload } from "../lib/files.ts"
import { notifyStaff, sendMail } from "../lib/notify.ts"
import { APP_URLS } from "../lib/apps.ts"
import { searchProducts, toCards } from "../services/catalog.ts"
import {
    getCart, buyerOrder, addItem, updateItem, removeItem, submitOrder, getOrderDetail, isEditable, recalcOrder, STATUS_LABELS, resolveConfig, moqProblems, itemConfig,
} from "../services/orders.ts"

const r = Router()
r.use(requireBuyer)
const B = (req: Request): number => req.user!.buyer!.id

// ---------- dashboard ----------
r.get("/dashboard", async (req, res) => {
    const bid = B(req)
    const latest = async (params: Row) => (await searchProducts({ page_size: 8, ...params })).items
    const savedIds = (await all("SELECT product_id FROM buyer_wishlists WHERE buyer_id = ? ORDER BY id DESC LIMIT 8", bid)).map((x) => x.product_id)
    const statusCounts = Object.fromEntries((await all("SELECT status, COUNT(*) AS n FROM orders WHERE buyer_id = ? AND is_cart = 0 GROUP BY status", bid)).map((x) => [x.status, x.n]))
    res.json({
        recently_added: await latest({ sort: "newest" }),
        popular: await latest({ sort: "popular" }),
        new_arrivals: await latest({ new_arrival: "1" }),
        featured: await latest({ featured: "1" }),
        saved: savedIds.length ? (await searchProducts({ ids: savedIds.join(","), page_size: 8 })).items : [],
        collections: await Promise.all((await all(
            `SELECT c.*, (SELECT COUNT(*) FROM buyer_collection_items i WHERE i.collection_id = c.id) AS item_count FROM buyer_collections c
             WHERE c.buyer_id = ? ORDER BY c.updated_at DESC LIMIT 4`,
            bid
        )).map(withCollectionCover)),
        latest_collections: await all("SELECT id, title, subtitle, body, image_path, link, link_text FROM website_contents WHERE section = 'new_collections' AND is_active = 1 ORDER BY display_order"),
        recent_orders: (await all(
            "SELECT id, order_number, status, total_quantity, total_styles, submitted_at, updated_at, title FROM orders WHERE buyer_id = ? AND is_cart = 0 ORDER BY COALESCE(submitted_at, updated_at) DESC LIMIT 5",
            bid
        )).map((o) => ({ ...o, status_label: STATUS_LABELS[o.status] })),
        status_counts: statusCounts,
        cart: await (async () => {
            const c = await one("SELECT id, total_quantity, total_styles FROM orders WHERE buyer_id = ? AND is_cart = 1", bid)
            return c || { total_quantity: 0, total_styles: 0 }
        })(),
    })
})

// ---------- wishlist ----------
r.get("/wishlist", async (req, res) => {
    const ids = (await all("SELECT product_id FROM buyer_wishlists WHERE buyer_id = ? ORDER BY id DESC", B(req))).map((x) => x.product_id)
    if (!ids.length) return res.json({ items: [], total: 0 })
    const result = await searchProducts({ ids: ids.join(","), q: req.query.q, sort: req.query.sort || "newest", page_size: 100 })
    result.items.forEach((p: Row) => (p.saved = true))
    res.json(result)
})
r.post("/wishlist", async (req, res) => {
    const pid = Number(req.body?.product_id)
    if (!await one("SELECT 1 FROM products WHERE id = ? AND is_active = 1", pid)) throw notFound("Style not found.")
    await run("INSERT OR IGNORE INTO buyer_wishlists (buyer_id, product_id) VALUES (?, ?)", B(req), pid)
    res.json({ ok: true })
})
r.delete("/wishlist/:productId", async (req, res) => {
    await run("DELETE FROM buyer_wishlists WHERE buyer_id = ? AND product_id = ?", B(req), Number(req.params.productId))
    res.json({ ok: true })
})

// ---------- collection boards ----------
async function withCollectionCover(c: Row) {
    if (!c.cover_image_path) {
        const first = await one(
            `SELECT p.id FROM buyer_collection_items i JOIN products p ON p.id = i.product_id WHERE i.collection_id = ? ORDER BY i.display_order, i.id LIMIT 1`,
            c.id
        )
        c.auto_cover = first ? (await toCards([(await one("SELECT p.*, c.name AS category_name, c.slug AS category_slug FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?", first.id))!]))[0].main_image : null
    }
    c.allow_sharing = !!c.allow_sharing
    return c
}
const ownCollection = async (req: Request, id: unknown = req.params.id) => {
    const c = await one("SELECT * FROM buyer_collections WHERE id = ? AND buyer_id = ?", Number(id), B(req))
    if (!c) throw notFound("Collection not found.")
    return c
}

r.get("/collections", async (req, res) => {
    const rows = await all(
        `SELECT c.*, (SELECT COUNT(*) FROM buyer_collection_items i WHERE i.collection_id = c.id) AS item_count FROM buyer_collections c
         WHERE c.buyer_id = ? ORDER BY c.updated_at DESC`,
        B(req)
    )
    res.json({ collections: await Promise.all(rows.map(withCollectionCover)) })
})
r.post("/collections", async (req, res) => {
    const name = String(req.body?.name || "").trim()
    if (!name) throw bad("Collection name is required.")
    const id = (await run("INSERT INTO buyer_collections (buyer_id, name, description) VALUES (?, ?, ?)", B(req), name, req.body?.description || null)).lastInsertRowid
    if (req.body?.product_id) await run("INSERT OR IGNORE INTO buyer_collection_items (collection_id, product_id) VALUES (?, ?)", id, Number(req.body.product_id))
    res.status(201).json({ id })
})
r.get("/collections/:id", async (req, res) => {
    const c = await withCollectionCover(await ownCollection(req))
    const rows = await all(
        `SELECT p.*, i.note AS collection_note, i.display_order AS collection_order, c.name AS category_name, c.slug AS category_slug, s.name AS subcategory_name, s.slug AS subcategory_slug
         FROM buyer_collection_items i JOIN products p ON p.id = i.product_id JOIN categories c ON c.id = p.category_id LEFT JOIN subcategories s ON s.id = p.subcategory_id
         WHERE i.collection_id = ? ORDER BY i.display_order, i.id`,
        c.id
    )
    const cards: Row[] = await toCards(rows)
    cards.forEach((card, i) => {
        card.note = rows[i].collection_note
        card.unavailable = !rows[i].is_active
    })
    const links = await all("SELECT id, token, expires_at, revoked_at, view_count, last_viewed_at, created_at FROM shared_collection_links WHERE collection_id = ? ORDER BY id DESC", c.id)
    res.json({ collection: c, items: cards, links })
})
r.put("/collections/:id", async (req, res) => {
    const c = await ownCollection(req)
    const name = req.body?.name !== undefined ? String(req.body.name).trim() : c.name
    if (!name) throw bad("Collection name is required.")
    await run(
        "UPDATE buyer_collections SET name = ?, description = ?, allow_sharing = ?, updated_at = datetime('now') WHERE id = ?",
        name, req.body?.description !== undefined ? req.body.description || null : c.description,
        req.body?.allow_sharing !== undefined ? (req.body.allow_sharing ? 1 : 0) : c.allow_sharing, c.id
    )
    res.json({ ok: true })
})
r.delete("/collections/:id", async (req, res) => {
    const c = await ownCollection(req)
    await run("DELETE FROM buyer_collections WHERE id = ?", c.id)
    removeUpload(c.cover_image_path)
    res.json({ ok: true })
})
r.post("/collections/:id/cover", upload.single("image"), async (req, res) => {
    const c = await ownCollection(req)
    const p = storeUpload(req.file, `collections/${B(req)}`)
    await run("UPDATE buyer_collections SET cover_image_path = ?, updated_at = datetime('now') WHERE id = ?", p, c.id)
    removeUpload(c.cover_image_path)
    res.json({ cover_image_path: p })
})
r.delete("/collections/:id/cover", async (req, res) => {
    const c = await ownCollection(req)
    await run("UPDATE buyer_collections SET cover_image_path = NULL WHERE id = ?", c.id)
    removeUpload(c.cover_image_path)
    res.json({ ok: true })
})
r.post("/collections/:id/items", async (req, res) => {
    const c = await ownCollection(req)
    const ids = (Array.isArray(req.body?.product_ids) ? req.body.product_ids : [req.body?.product_id]).map(Number).filter(Boolean)
    let max = (await one("SELECT COALESCE(MAX(display_order), -1) AS m FROM buyer_collection_items WHERE collection_id = ?", c.id))!.m
    await tx(async () => {
        for (const pid of ids) {
            if (!await one("SELECT 1 FROM products WHERE id = ? AND is_active = 1", pid)) continue
            await run("INSERT OR IGNORE INTO buyer_collection_items (collection_id, product_id, display_order) VALUES (?, ?, ?)", c.id, pid, ++max)
        }
        await run("UPDATE buyer_collections SET updated_at = datetime('now') WHERE id = ?", c.id)
    })
    res.json({ ok: true })
})
r.delete("/collections/:id/items/:productId", async (req, res) => {
    const c = await ownCollection(req)
    await run("DELETE FROM buyer_collection_items WHERE collection_id = ? AND product_id = ?", c.id, Number(req.params.productId))
    await run("UPDATE buyer_collections SET updated_at = datetime('now') WHERE id = ?", c.id)
    res.json({ ok: true })
})
r.put("/collections/:id/order", async (req, res) => {
    const c = await ownCollection(req)
    const ids = (req.body?.product_ids || []).map(Number)
    await tx(async () => { for (const [i, pid] of (ids).entries()) { await run("UPDATE buyer_collection_items SET display_order = ? WHERE collection_id = ? AND product_id = ?", i, c.id, pid) } })
    res.json({ ok: true })
})
r.put("/collections/:id/items/:productId", async (req, res) => {
    const c = await ownCollection(req)
    await run("UPDATE buyer_collection_items SET note = ? WHERE collection_id = ? AND product_id = ?", req.body?.note || null, c.id, Number(req.params.productId))
    res.json({ ok: true })
})
r.post("/collections/:id/links", async (req, res) => {
    const c = await ownCollection(req)
    if (!c.allow_sharing) throw bad("Turn on sharing for this collection first.")
    const days = Number(req.body?.expires_in_days) || 0
    const expires = days > 0 ? new Date(Date.now() + days * 864e5).toISOString() : null
    const token = randomToken(24)
    const id = (await run("INSERT INTO shared_collection_links (collection_id, token, expires_at, created_by) VALUES (?, ?, ?, ?)", c.id, token, expires, req.user!.id)).lastInsertRowid
    res.status(201).json({ id, token, url: `${APP_URLS.site}/shared/${token}`, expires_at: expires })
})
r.delete("/collections/:id/links/:linkId", async (req, res) => {
    const c = await ownCollection(req)
    await run("UPDATE shared_collection_links SET revoked_at = datetime('now') WHERE id = ? AND collection_id = ?", Number(req.params.linkId), c.id)
    res.json({ ok: true })
})

// ---------- cart & orders ----------
const sendOrder = async (res: Response, id: number) => res.json({ order: await decorateForBuyer((await getOrderDetail(id))!) })

async function decorateForBuyer(o: Row) {
    o.cancellable = (await getSetting<string[]>("buyer_cancellable_statuses", []) || []).includes(o.status)
    o.editable = isEditable(o)
    // MOQ warnings for editable orders, so the cart can show them before submission.
    if (o.editable)
        for (const it of o.items) {
            it.warnings = []
            if (!it.product_id || !it.product_exists) {
                it.warnings.push("This style is no longer in the catalog.")
                continue
            }
            if (!it.lines.length) {
                it.warnings.push("Choose colours, fabric and size quantities for this style.")
                continue
            }
            try {
                const r = await resolveConfig({ product_id: it.product_id, lines: it.config })
                it.warnings.push(...moqProblems(r.product, r.lines))
            } catch (e) {
                it.warnings.push((e as Error).message)
            }
        }
    delete o.buyer_user_id
    return o
}

r.get("/cart", async (req, res) => await sendOrder(res, (await getCart(B(req))).id))

/** Add one or many styles (unconfigured) to the cart — used from wishlist and collections. */
r.post("/cart/add-products", async (req, res) => {
    const cart = await getCart(B(req))
    const ids = (req.body?.product_ids || []).map(Number).filter(Boolean)
    let added = 0
    const skipped: number[] = []
    for (const pid of ids) {
        if (await one("SELECT 1 FROM order_items WHERE order_id = ? AND product_id = ?", cart.id, pid)) {
            skipped.push(pid)
            continue
        }
        try {
            await addItem(cart, { product_id: pid, lines: [] })
            added++
        } catch {
            skipped.push(pid)
        }
    }
    res.json({ added, skipped: skipped.length, cart_id: cart.id })
})

r.post("/cart/save-draft", async (req, res) => {
    const cart = await getCart(B(req))
    if (!await one("SELECT 1 FROM order_items WHERE order_id = ?", cart.id)) throw bad("The cart is empty.")
    const title = String(req.body?.title || "").trim() || `Draft ${new Date().toISOString().slice(0, 10)}`
    await run("UPDATE orders SET is_cart = 0, title = ?, updated_at = datetime('now') WHERE id = ?", title, cart.id)
    res.json({ ok: true, draft_id: cart.id })
})

r.get("/orders", async (req, res) => {
    const where = ["buyer_id = ?", "is_cart = 0"]
    const args: (string | number)[] = [B(req)]

    if (req.query.status) {
        where.push("status = ?")
        args.push(String(req.query.status))
    }
    if (req.query.q) {
        where.push("(order_number LIKE ? OR title LIKE ? OR EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = orders.id AND i.style_number LIKE ?))")
        const like = `%${req.query.q}%`
        args.push(like, like, like)
    }
    const orders = (await all(
        `SELECT id, order_number, title, status, total_quantity, total_styles, submitted_at, created_at, updated_at FROM orders
         WHERE ${where.join(" AND ")} ORDER BY COALESCE(submitted_at, updated_at) DESC`,
        ...args
    )).map((o) => ({ ...o, status_label: STATUS_LABELS[o.status] }))
    res.json({ orders })
})

r.get("/orders/:id", async (req, res) => await sendOrder(res, (await buyerOrder(B(req), Number(req.params.id))).id))

r.delete("/orders/:id", async (req, res) => {
    const o = await buyerOrder(B(req), Number(req.params.id))
    if (o.status !== "draft") throw bad("Only drafts can be deleted. Submitted orders can be cancelled.")
    const refs = await all("SELECT reference_image_path FROM order_items WHERE order_id = ? AND reference_image_path IS NOT NULL", o.id)
    await run("DELETE FROM orders WHERE id = ?", o.id)
    refs.forEach((x) => removeUpload(x.reference_image_path))
    res.json({ ok: true })
})

/** Move a saved draft back into the cart (merging styles not already there). */
r.post("/orders/:id/restore", async (req, res) => {
    const draft = await buyerOrder(B(req), Number(req.params.id))
    if (draft.status !== "draft" || draft.is_cart) throw bad("Only saved drafts can be restored.")
    const cart = await one("SELECT * FROM orders WHERE buyer_id = ? AND is_cart = 1", B(req))
    await tx(async () => {
        if (!cart || !await one("SELECT 1 FROM order_items WHERE order_id = ?", cart.id)) {
            if (cart) await run("DELETE FROM orders WHERE id = ?", cart.id)
            await run("UPDATE orders SET is_cart = 1, updated_at = datetime('now') WHERE id = ?", draft.id)
        } else {
            for (const it of await all("SELECT * FROM order_items WHERE order_id = ?", draft.id)) {
                if (it.product_id && await one("SELECT 1 FROM order_items WHERE order_id = ? AND product_id = ?", cart.id, it.product_id)) continue
                await run("UPDATE order_items SET order_id = ? WHERE id = ?", cart.id, it.id)
            }
            await run("DELETE FROM orders WHERE id = ?", draft.id)
            await recalcOrder(cart.id)
        }
    })
    res.json({ ok: true })
})

r.post("/orders/:id/items", async (req, res) => {
    const o = await buyerOrder(B(req), Number(req.params.id))
    const itemId = await addItem(o, req.body || {})
    res.status(201).json({ item_id: itemId })
})
r.put("/orders/:id/items/:itemId", async (req, res) => {
    const o = await buyerOrder(B(req), Number(req.params.id))
    await updateItem(o, Number(req.params.itemId), req.body || {})
    res.json({ ok: true })
})
r.delete("/orders/:id/items/:itemId", async (req, res) => {
    const o = await buyerOrder(B(req), Number(req.params.id))
    const it = await one("SELECT reference_image_path FROM order_items WHERE id = ? AND order_id = ?", Number(req.params.itemId), o.id)
    await removeItem(o, Number(req.params.itemId))
    if (it?.reference_image_path) removeUpload(it.reference_image_path)
    res.json({ ok: true })
})
r.get("/orders/:id/items/:itemId/config", async (req, res) => {
    const o = await buyerOrder(B(req), Number(req.params.id))
    const it = await one("SELECT * FROM order_items WHERE id = ? AND order_id = ?", Number(req.params.itemId), o.id)
    if (!it) throw notFound("Order line not found.")
    res.json({ item_id: it.id, product_id: it.product_id, remarks: it.remarks, reference_image_path: it.reference_image_path, lines: await itemConfig(it.id), editable: isEditable(o) })
})
r.post("/orders/:id/items/:itemId/reference", upload.single("image"), async (req, res) => {
    const o = await buyerOrder(B(req), Number(req.params.id))
    if (!isEditable(o)) throw bad("This order can no longer be edited.")
    const it = await one("SELECT * FROM order_items WHERE id = ? AND order_id = ?", Number(req.params.itemId), o.id)
    if (!it) throw notFound("Order line not found.")
    const p = storeUpload(req.file, `references/${B(req)}`)
    await run("UPDATE order_items SET reference_image_path = ? WHERE id = ?", p, it.id)
    removeUpload(it.reference_image_path)
    res.json({ reference_image_path: p })
})
r.delete("/orders/:id/items/:itemId/reference", async (req, res) => {
    const o = await buyerOrder(B(req), Number(req.params.id))
    if (!isEditable(o)) throw bad("This order can no longer be edited.")
    const it = await one("SELECT * FROM order_items WHERE id = ? AND order_id = ?", Number(req.params.itemId), o.id)
    if (!it) throw notFound("Order line not found.")
    await run("UPDATE order_items SET reference_image_path = NULL WHERE id = ?", it.id)
    removeUpload(it.reference_image_path)
    res.json({ ok: true })
})

r.post("/orders/:id/submit", async (req, res) => {
    const o = await buyerOrder(B(req), Number(req.params.id))
    const result = await submitOrder(o, { buyerRemarks: req.body?.buyer_remarks?.trim?.() || null, userId: req.user!.id })
    const company = req.user!.buyer!.company_name
    await notifyStaff(
        ["orders.manage"], "order_submitted",
        `${result.resubmitted ? "Order resubmitted" : "New order"} ${result.order_number} from ${company}`,
        null, `/admin/orders/${o.id}`
    )
    await sendMail(req.user!.email, `Order ${result.order_number} received`,
        `Hello ${req.user!.name},\n\nWe have received order ${result.order_number}. You can follow its status here:\n${APP_URLS.portal}/portal/orders/${o.id}\n\nAnanta Buyer Portal`)
    res.json({ ok: true, order_id: o.id, order_number: result.order_number })
})

r.post("/orders/:id/cancel", async (req, res) => {
    const o = await buyerOrder(B(req), Number(req.params.id))
    const allowed = await getSetting<string[]>("buyer_cancellable_statuses", []) || []

    if (!allowed.includes(o.status)) throw new HttpError(403, `Orders that are ${STATUS_LABELS[o.status]} cannot be cancelled online. Please contact Ananta.`)
    const reason = String(req.body?.reason || "").trim() || null
    await tx(async () => {
        await run("UPDATE orders SET status = 'cancelled', cancelled_at = datetime('now'), cancel_reason = ?, updated_at = datetime('now') WHERE id = ?", reason, o.id)
        await run("INSERT INTO order_status_history (order_id, from_status, to_status, note, changed_by) VALUES (?, ?, 'cancelled', ?, ?)", o.id, o.status, reason ? `Cancelled by buyer: ${reason}` : "Cancelled by buyer", req.user!.id)
    })
    await notifyStaff(["orders.manage"], "order_cancelled", `Order ${o.order_number} cancelled by ${req.user!.buyer!.company_name}`, reason, `/admin/orders/${o.id}`)
    res.json({ ok: true })
})

r.post("/orders/:id/remarks", async (req, res) => {
    const o = await buyerOrder(B(req), Number(req.params.id))
    if (o.status === "draft") throw bad("Add remarks to a draft in the order form instead.")
    const body = String(req.body?.body || "").trim()
    if (!body) throw bad("Remark cannot be empty.")
    await run("INSERT INTO order_notes (order_id, author_id, visibility, body) VALUES (?, ?, 'buyer', ?)", o.id, req.user!.id, body.slice(0, 4000))
    await notifyStaff(["orders.manage"], "order_remark", `New remark on ${o.order_number} from ${req.user!.buyer!.company_name}`, body.slice(0, 140), `/admin/orders/${o.id}`)
    res.json({ ok: true })
})

r.put("/orders/:id/remarks", async (req, res) => {
    // Order-level remarks while still editable.
    const o = await buyerOrder(B(req), Number(req.params.id))
    if (!isEditable(o)) throw bad("This order can no longer be edited.")
    await run("UPDATE orders SET buyer_remarks = ?, title = COALESCE(?, title), updated_at = datetime('now') WHERE id = ?", req.body?.buyer_remarks || null, req.body?.title || null, o.id)
    res.json({ ok: true })
})

export default r
