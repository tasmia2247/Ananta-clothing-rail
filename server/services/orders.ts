// Order cart, configuration validation, submission (transactional, with snapshots) and detail loading.
import { one, all, run, tx } from "../db.ts"
import { bad, notFound, HttpError } from "../lib/auth.ts"
import { getProductDetail } from "./catalog.ts"
import type { Row } from "../types.ts"

/** Quantities for one colour/fabric line, keyed by size id. Blank entries are skipped. */
export type SizeQuantities = Record<string, number | string | null | undefined>
/** One colour (and fabric) line of a style configuration, as sent by the buyer. */
export interface LineConfig {
    product_colour_id?: number | string | null
    product_fabric_id?: number | string | null
    sizes?: SizeQuantities | null
}
/** A style configuration: the product plus its colour/fabric/size lines. */
export interface StyleConfig {
    product_id: number | string
    remarks?: string | null
    lines?: LineConfig[] | null
}
export type ResolvedConfig = Awaited<ReturnType<typeof resolveConfig>>
export type ResolvedProduct = ResolvedConfig["product"]
export type ResolvedLine = ResolvedConfig["lines"][number]

export const ORDER_STATUSES = ["draft", "submitted", "under_review", "approved", "rejected", "modification_required", "confirmed", "in_production", "completed", "cancelled"]
export const STATUS_LABELS: Record<string, string> = {
    draft: "Draft",
    submitted: "Submitted",
    under_review: "Under Review",
    approved: "Approved",
    rejected: "Rejected",
    modification_required: "Modification Required",
    confirmed: "Confirmed",
    in_production: "In Production",
    completed: "Completed",
    cancelled: "Cancelled",
}
/** Orders a buyer may still edit: their cart and drafts, or a submitted order sent back for modification. */
export const isEditable = (o: Row): boolean => o.status === "draft" || o.status === "modification_required"

export async function getCart(buyerId: number): Promise<Row> {
    let cart = await one("SELECT * FROM orders WHERE buyer_id = ? AND is_cart = 1", buyerId)
    if (!cart) {
        const { lastInsertRowid } = await run("INSERT INTO orders (buyer_id, is_cart, status) VALUES (?, 1, 'draft')", buyerId)
        cart = await one("SELECT * FROM orders WHERE id = ?", lastInsertRowid)
    }
    return cart!
}

export async function buyerOrder(buyerId: number, orderId: number): Promise<Row> {
    const o = await one("SELECT * FROM orders WHERE id = ? AND buyer_id = ?", orderId, buyerId)
    if (!o) throw notFound("Order not found.")
    return o
}

const isWhole = (n: number): boolean => Number.isInteger(n) && n >= 0

/**
 * Validates a style configuration against the live product.
 * config = { product_id, remarks, lines: [{ product_colour_id, product_fabric_id, sizes: { [size_id]: qty } }] }
 * Returns { product, lines: [...resolved] }. Empty lines are allowed for drafts (style saved, not configured yet).
 */
export async function resolveConfig(config: StyleConfig, { requireLines = false }: { requireLines?: boolean } = {}) {
    const product = await getProductDetail(config.product_id, { publicOnly: true })
    if (!product) throw bad("This style is no longer available.")
    if (product.status === "discontinued") throw bad(`${product.style_number} is discontinued and cannot be ordered.`)
    const lines = Array.isArray(config.lines) ? config.lines : []
    if (requireLines && !lines.length) throw bad(`${product.style_number}: add at least one colour with quantities.`)
    const seen = new Set<string>()
    const resolved = lines.map((line, idx) => {
        const label = `${product.style_number}, line ${idx + 1}`
        const colour = product.colours.find((c) => c.id === Number(line.product_colour_id))
        if (!colour) throw bad(`${label}: choose an available colour.`)
        const allowedFabrics = colour.fabric_ids.length ? product.fabrics.filter((f) => colour.fabric_ids.includes(f.id)) : product.fabrics
        let fabric = null
        if (product.fabrics.length) {
            fabric = allowedFabrics.find((f) => f.id === Number(line.product_fabric_id))
            if (!fabric) throw bad(`${label}: choose a fabric available in ${colour.name}.`)
        }
        const key = `${colour.id}:${fabric?.id ?? 0}`
        if (seen.has(key)) throw bad(`${label}: ${colour.name}${fabric ? " / " + fabric.name : ""} is already in this style. Edit that line instead.`)
        seen.add(key)
        const allowedSizes = colour.size_ids.length ? product.sizes.filter((s) => colour.size_ids.includes(s.id)) : product.sizes
        const sizes: { size: (typeof allowedSizes)[number]; qty: number }[] = []
        const input: SizeQuantities = line.sizes || {}
        for (const [sizeId, rawQty] of Object.entries(input)) {
            if (rawQty === "" || rawQty == null) continue
            const qty = Number(rawQty)
            if (!isWhole(qty)) throw bad(`${label}: quantities must be whole numbers of zero or more.`)
            if (qty === 0) continue
            const size = allowedSizes.find((s) => s.id === Number(sizeId))
            if (!size) throw bad(`${label}: size is not available in ${colour.name}.`)
            sizes.push({ size, qty })
        }
        sizes.sort((a, b) => a.size.display_order - b.size.display_order)
        const total = sizes.reduce((n, s) => n + s.qty, 0)
        if (total <= 0) throw bad(`${label}: enter a quantity for at least one size.`)
        return { colour, fabric, sizes, total }
    })
    return { product, lines: resolved }
}

export function moqProblems(product: ResolvedProduct, lines: ResolvedLine[]): string[] {
    const problems: string[] = []
    const total = lines.reduce((n, l) => n + l.total, 0)
    if (product.moq && total < product.moq) problems.push(`${product.style_number}: total ${total} pcs is below the minimum order of ${product.moq} pcs.`)
    if (product.moq_per_colour)
        for (const l of lines)
            if (l.total < product.moq_per_colour)
                problems.push(`${product.style_number} ${l.colour.name}: ${l.total} pcs is below the per-colour minimum of ${product.moq_per_colour} pcs.`)
    return problems
}

const fabricWeight = (f: Row | null | undefined): string | null => (f && f.weight_value ? `${f.weight_value} ${f.weight_unit || ""}`.trim() : null)

async function writeLines(itemId: number, lines: ResolvedLine[]): Promise<void> {
    await run("DELETE FROM order_item_colours WHERE order_item_id = ?", itemId)
    for (const [i, l] of (lines).entries()) {
        const front = l.colour.images.find((im) => im.view_type === "front") || l.colour.images[0]
        const { lastInsertRowid: lineId } = await run(
            `INSERT INTO order_item_colours (order_item_id, product_colour_id, colour_id, colour_name, colour_code, hex, sku, image_path, total_quantity, display_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            itemId, l.colour.id, l.colour.colour_id, l.colour.name, l.colour.code, l.colour.hex, l.colour.sku || null, front?.path || null, l.total, i
        )
        if (l.fabric)
            await run(
                `INSERT INTO order_item_fabrics (order_item_colour_id, fabric_id, fabric_name, fabric_code, composition, fabric_type, weight, stretch_type)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                lineId, l.fabric.fabric_id, l.fabric.name, l.fabric.code, l.fabric.composition, l.fabric.fabric_type, fabricWeight(l.fabric), l.fabric.stretch_type
            )
        for (const s of l.sizes)
            await run(
                "INSERT INTO order_item_size_breakdowns (order_item_colour_id, size_id, size_label, size_order, quantity) VALUES (?, ?, ?, ?, ?)",
                lineId, s.size.id, s.size.label, s.size.display_order, s.qty
            )
    }
}

async function snapshotItem(itemId: number, product: ResolvedProduct, lines: ResolvedLine[], extra: { remarks?: string | null } = {}): Promise<void> {
    await run(
        `UPDATE order_items SET product_id = ?, style_number = ?, product_name = ?, category_name = ?, subcategory_name = ?, image_path = ?,
            moq = ?, moq_per_colour = ?, total_quantity = ?${"remarks" in extra ? ", remarks = ?" : ""} WHERE id = ?`,
        product.id, product.style_number, product.name, product.category.name, product.subcategory?.name || null,
        lines[0]?.colour.images.find((i) => i.view_type === "front")?.path || product.main_image,
        product.moq, product.moq_per_colour, lines.reduce((n, l) => n + l.total, 0),
        ...("remarks" in extra ? [extra.remarks || null] : []), itemId
    )
    await writeLines(itemId, lines)
}

export async function recalcOrder(orderId: number): Promise<void> {
    const t = (await one<{ q: number; n: number }>(
        "SELECT COALESCE(SUM(total_quantity),0) AS q, COUNT(*) AS n FROM order_items WHERE order_id = ?",
        orderId
    ))!
    await run("UPDATE orders SET total_quantity = ?, total_styles = ?, updated_at = datetime('now') WHERE id = ?", t.q, t.n, orderId)
}

export async function addItem(order: Row, config: StyleConfig): Promise<number> {
    if (!isEditable(order)) throw bad("This order can no longer be edited.")
    return await tx(async () => {
        const { product, lines } = await resolveConfig(config)
        const existing = await one("SELECT id FROM order_items WHERE order_id = ? AND product_id = ?", order.id, product.id)
        if (existing) throw new HttpError(409, `${product.style_number} is already in this order. Edit it instead.`, { item_id: existing.id })
        const maxOrder = (await one<{ m: number }>("SELECT COALESCE(MAX(display_order), -1) AS m FROM order_items WHERE order_id = ?", order.id))!.m
        const { lastInsertRowid } = await run(
            "INSERT INTO order_items (order_id, product_id, style_number, product_name, display_order) VALUES (?, ?, ?, ?, ?)",
            order.id, product.id, product.style_number, product.name, maxOrder + 1
        )
        await snapshotItem(lastInsertRowid, product, lines, { remarks: config.remarks })
        await recalcOrder(order.id)
        return lastInsertRowid
    })
}

export async function updateItem(order: Row, itemId: number, config: StyleConfig): Promise<number> {
    if (!isEditable(order)) throw bad("This order can no longer be edited.")
    const item = await one("SELECT * FROM order_items WHERE id = ? AND order_id = ?", itemId, order.id)
    if (!item) throw notFound("Order line not found.")
    if (!item.product_id) throw bad("This style has been removed from the catalog. Remove it from the order.")
    return await tx(async () => {
        const { product, lines } = await resolveConfig({ ...config, product_id: item.product_id })
        await snapshotItem(item.id, product, lines, { remarks: config.remarks })
        await recalcOrder(order.id)
        return item.id
    })
}

export async function removeItem(order: Row, itemId: number): Promise<void> {
    if (!isEditable(order)) throw bad("This order can no longer be edited.")
    const r = await run("DELETE FROM order_items WHERE id = ? AND order_id = ?", itemId, order.id)
    if (!r.changes) throw notFound("Order line not found.")
    await recalcOrder(order.id)
}

/** Rebuilds the editable configuration for an item from its stored lines. */
export async function itemConfig(itemId: number): Promise<LineConfig[]> {
    const item = await one("SELECT product_id FROM order_items WHERE id = ?", itemId)
    const lines = await all("SELECT * FROM order_item_colours WHERE order_item_id = ? ORDER BY display_order, id", itemId)
    return await Promise.all(lines.map(async (l) => {
        const f = await one("SELECT fabric_id FROM order_item_fabrics WHERE order_item_colour_id = ?", l.id)
        const pf = f?.fabric_id && item?.product_id ? await one("SELECT id FROM product_fabrics WHERE product_id = ? AND fabric_id = ?", item.product_id, f.fabric_id) : null
        const sizes: Record<string, number> = {}
        for (const s of await all("SELECT size_id, quantity FROM order_item_size_breakdowns WHERE order_item_colour_id = ?", l.id)) if (s.size_id) sizes[s.size_id] = s.quantity
        return { product_colour_id: l.product_colour_id, product_fabric_id: pf?.id ?? null, sizes }
    }))
}

export function nextOrderNumber(id: number): string {
    return `PO-${new Date().getFullYear()}-${String(id).padStart(5, "0")}`
}

/**
 * Submits (or resubmits) an order in one transaction: re-validates every line against the live catalog,
 * checks MOQ, re-snapshots product/colour/fabric/size data and records status history.
 */
export async function submitOrder(order: Row, { buyerRemarks, userId }: { buyerRemarks?: string | null; userId: number }) {
    if (!isEditable(order)) throw bad("Only draft orders or orders awaiting modification can be submitted.")
    return await tx(async () => {
        const items = await all("SELECT * FROM order_items WHERE order_id = ? ORDER BY display_order, id", order.id)
        if (!items.length) throw bad("Add at least one style before submitting.")
        const problems: string[] = []
        const resolvedItems: ({ item: Row } & ResolvedConfig)[] = []
        for (const item of items) {
            if (!item.product_id) {
                problems.push(`${item.style_number} is no longer in the catalog. Remove it to continue.`)
                continue
            }
            try {
                const r = await resolveConfig({ product_id: item.product_id, lines: await itemConfig(item.id) }, { requireLines: true })
                problems.push(...moqProblems(r.product, r.lines))
                resolvedItems.push({ item, ...r })
            } catch (e) {
                problems.push((e as Error).message)
            }
        }
        if (problems.length) throw new HttpError(422, "Please fix the following before submitting.", { problems })
        for (const r of resolvedItems) await snapshotItem(r.item.id, r.product, r.lines)
        await recalcOrder(order.id)
        const wasResubmission = order.status === "modification_required"
        const number = order.order_number || nextOrderNumber(order.id)
        await run(
            `UPDATE orders SET status = 'submitted', is_cart = 0, order_number = ?, buyer_remarks = COALESCE(?, buyer_remarks),
                submitted_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
            number, buyerRemarks ?? null, order.id
        )
        await run(
            "INSERT INTO order_status_history (order_id, from_status, to_status, note, changed_by) VALUES (?, ?, 'submitted', ?, ?)",
            order.id, order.status, wasResubmission ? "Resubmitted by buyer after modification" : "Submitted by buyer", userId
        )
        return { order_number: number, resubmitted: wasResubmission }
    })
}

/** Complete order detail. Everything shown comes from the order's own snapshot rows. */
export async function getOrderDetail(orderId: number, { internal = false }: { internal?: boolean } = {}): Promise<Row | null> {
    const order = await one(
        `SELECT o.*, b.company_name, b.contact_name, b.country, b.phone, b.address, b.city, u.email AS buyer_email, b.user_id AS buyer_user_id
         FROM orders o JOIN buyers b ON b.id = o.buyer_id JOIN users u ON u.id = b.user_id WHERE o.id = ?`,
        orderId
    )
    if (!order) return null
    const items = await all("SELECT * FROM order_items WHERE order_id = ? ORDER BY display_order, id", orderId)
    for (const it of items) {
        it.lines = await all("SELECT * FROM order_item_colours WHERE order_item_id = ? ORDER BY display_order, id", it.id)
        for (const l of it.lines) {
            l.fabric = await one("SELECT * FROM order_item_fabrics WHERE order_item_colour_id = ?", l.id) || null
            l.sizes = await all("SELECT size_id, size_label, size_order, quantity FROM order_item_size_breakdowns WHERE order_item_colour_id = ? ORDER BY size_order, id", l.id)
        }
        if (isEditable(order)) it.config = await itemConfig(it.id)
        it.product_exists = !!(it.product_id && await one("SELECT 1 FROM products WHERE id = ?", it.product_id))
    }
    order.items = items
    order.history = await all(
        "SELECT h.*, u.name AS changed_by_name FROM order_status_history h LEFT JOIN users u ON u.id = h.changed_by WHERE order_id = ? ORDER BY h.id",
        orderId
    )
    order.notes = (await all(
        `SELECT n.id, n.visibility, n.body, n.created_at, u.name AS author_name, r.is_staff AS author_is_staff
         FROM order_notes n LEFT JOIN users u ON u.id = n.author_id LEFT JOIN roles r ON r.id = u.role_id
         WHERE n.order_id = ? ${internal ? "" : "AND n.visibility = 'buyer'"} ORDER BY n.id`,
        orderId
    )).map((n) => ({ ...n, author_is_staff: !!n.author_is_staff }))
    order.status_label = STATUS_LABELS[order.status]
    return order
}
