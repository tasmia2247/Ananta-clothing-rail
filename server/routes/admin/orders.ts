// Order management: filtering, detail, status workflow, notes, CSV export.
import { Router } from "express"
import type { Request } from "express"
import { one, all, run, tx } from "../../db.ts"
import { requirePerm, notFound, bad, logActivity } from "../../lib/auth.ts"
import { notify, sendMail } from "../../lib/notify.ts"
import { APP_URLS } from "../../lib/apps.ts"
import { getOrderDetail, STATUS_LABELS, ORDER_STATUSES } from "../../services/orders.ts"

const r = Router()
const view = requirePerm("orders.view", "orders.manage")
const manage = requirePerm("orders.manage")

function filters(q: Request["query"]) {
    const where = ["o.status != 'draft'"]
    const args: (string | number)[] = []
    if (q.status) {
        where.push(`o.status IN (${String(q.status).split(",").map(() => "?").join(",")})`)
        args.push(...String(q.status).split(","))
    }
    if (q.buyer_id) {
        where.push("o.buyer_id = ?")
        args.push(Number(q.buyer_id))
    }
    if (q.order_number) {
        where.push("o.order_number LIKE ?")
        args.push(`%${q.order_number}%`)
    }
    if (q.style) {
        where.push("EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND i.style_number LIKE ?)")
        args.push(`%${q.style}%`)
    }
    if (q.category) {
        where.push("EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND i.category_name = ?)")
        args.push(String(q.category))
    }
    if (q.date_from) {
        where.push("o.submitted_at >= ?")
        args.push(String(q.date_from))
    }
    if (q.date_to) {
        where.push("o.submitted_at < (CAST(? AS date) + 1)::text")
        args.push(String(q.date_to))
    }
    if (q.q) {
        const like = `%${q.q}%`
        where.push("(o.order_number LIKE ? OR b.company_name LIKE ? OR EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND (i.style_number LIKE ? OR i.product_name LIKE ?)))")
        args.push(like, like, like, like)
    }
    return { where: `WHERE ${where.join(" AND ")}`, args }
}

r.get("/", view, async (req, res) => {
    const { where, args } = filters(req.query)
    const pageSize = Math.min(100, Number(req.query.page_size) || 25)
    const page = Math.max(1, Number(req.query.page) || 1)
    const total = (await one(`SELECT COUNT(*) AS n FROM orders o JOIN buyers b ON b.id = o.buyer_id ${where}`, ...args))!.n
    const items = (await all(
        `SELECT o.id, o.order_number, o.status, o.total_quantity, o.total_styles, o.submitted_at, o.updated_at, b.id AS buyer_id, b.company_name, b.country,
            (SELECT string_agg(style_number, ', ' ORDER BY i.id) FROM order_items i WHERE i.order_id = o.id) AS styles
         FROM orders o JOIN buyers b ON b.id = o.buyer_id ${where} ORDER BY o.submitted_at DESC LIMIT ? OFFSET ?`,
        ...args, pageSize, (page - 1) * pageSize
    )).map((o) => ({ ...o, status_label: STATUS_LABELS[o.status] }))
    const counts = Object.fromEntries((await all("SELECT status, COUNT(*) AS n FROM orders WHERE status != 'draft' GROUP BY status")).map((x) => [x.status, x.n]))
    res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / pageSize)), counts, statuses: ORDER_STATUSES.filter((s) => s !== "draft").map((s) => ({ key: s, label: STATUS_LABELS[s] })) })
})

r.get("/export", requirePerm("orders.export"), async (req, res) => {
    const { where, args } = filters(req.query)
    const rows = await all(
        `SELECT o.order_number, o.status, o.submitted_at, b.company_name, b.country, i.style_number, i.product_name, i.category_name, i.subcategory_name,
            c.colour_name, c.colour_code, f.fabric_name, f.composition, f.weight, s.size_label, s.quantity, i.remarks, o.buyer_remarks
         FROM orders o JOIN buyers b ON b.id = o.buyer_id JOIN order_items i ON i.order_id = o.id JOIN order_item_colours c ON c.order_item_id = i.id
         LEFT JOIN order_item_fabrics f ON f.order_item_colour_id = c.id JOIN order_item_size_breakdowns s ON s.order_item_colour_id = c.id
         ${where} ORDER BY o.submitted_at, i.display_order, c.display_order, s.size_order`,
        ...args
    )
    const head = ["Order", "Status", "Submitted", "Buyer", "Country", "Style", "Product", "Category", "Subcategory", "Colour", "Colour code", "Fabric", "Composition", "Weight", "Size", "Quantity", "Style remarks", "Order remarks"]
    const esc = (v: unknown) => {

        const s = v == null ? "" : String(v)
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
    }
    const csv = [head, ...rows.map((r) => [r.order_number, STATUS_LABELS[r.status], r.submitted_at, r.company_name, r.country, r.style_number, r.product_name, r.category_name, r.subcategory_name, r.colour_name, r.colour_code, r.fabric_name, r.composition, r.weight, r.size_label, r.quantity, r.remarks, r.buyer_remarks])]
        .map((row) => row.map(esc).join(","))
        .join("\r\n")
    await logActivity(req, "orders.export", "order", null, `Exported ${rows.length} order lines`, req.query)
    res.setHeader("Content-Type", "text/csv; charset=utf-8")
    res.setHeader("Content-Disposition", `attachment; filename="orders-${new Date().toISOString().slice(0, 10)}.csv"`)
    res.send("\uFEFF" + csv)
})

r.get("/:id(\\d+)", view, async (req, res) => {
    const o = await getOrderDetail(Number(req.params.id), { internal: true })
    if (!o || o.status === "draft") throw notFound("Order not found.")
    res.json({ order: o })
})

r.post("/:id(\\d+)/status", manage, async (req, res) => {
    const o = await one("SELECT o.*, b.user_id, b.company_name, u.email, u.name FROM orders o JOIN buyers b ON b.id = o.buyer_id JOIN users u ON u.id = b.user_id WHERE o.id = ?", Number(req.params.id))
    if (!o || o.status === "draft") throw notFound("Order not found.")
    const status = String(req.body?.status || "")
    if (!ORDER_STATUSES.includes(status) || status === "draft") throw bad("Choose a valid status.")
    if (status === o.status) throw bad("The order already has that status.")
    const note = String(req.body?.note || "").trim() || null
    const buyerVisible = req.body?.buyer_visible !== false
    if (status === "modification_required" && !note) throw bad("Tell the buyer what needs to change.")
    await tx(async () => {
        await run(`UPDATE orders SET status = ?, updated_at = datetime('now')${status === "cancelled" ? ", cancelled_at = datetime('now')" : ""} WHERE id = ?`, status, o.id)
        await run("INSERT INTO order_status_history (order_id, from_status, to_status, note, changed_by) VALUES (?, ?, ?, ?, ?)", o.id, o.status, status, buyerVisible ? note : null, req.user!.id)
        if (note) await run("INSERT INTO order_notes (order_id, author_id, visibility, body) VALUES (?, ?, ?, ?)", o.id, req.user!.id, buyerVisible ? "buyer" : "internal", note)
    })
    const label = STATUS_LABELS[status]
    await notify(o.user_id, "order_status", `Order ${o.order_number} is now ${label}`, buyerVisible ? note : null, `/portal/orders/${o.id}`)
    await sendMail(o.email, `Order ${o.order_number}: ${label}`,
        `Hello ${o.name},\n\nThe status of order ${o.order_number} changed to ${label}.${buyerVisible && note ? `\n\nMessage from Ananta:\n${note}` : ""}\n\nView the order:\n${APP_URLS.portal}/portal/orders/${o.id}`)
    await logActivity(req, "order.status", "order", o.id, `${o.order_number}: ${STATUS_LABELS[o.status]} → ${label}`, { note })
    res.json({ ok: true })
})

r.post("/:id(\\d+)/notes", manage, async (req, res) => {
    const o = await one("SELECT o.*, b.user_id FROM orders o JOIN buyers b ON b.id = o.buyer_id WHERE o.id = ?", Number(req.params.id))
    if (!o || o.status === "draft") throw notFound("Order not found.")
    const body = String(req.body?.body || "").trim()
    if (!body) throw bad("Note cannot be empty.")
    const visibility = req.body?.visibility === "buyer" ? "buyer" : "internal"
    await run("INSERT INTO order_notes (order_id, author_id, visibility, body) VALUES (?, ?, ?, ?)", o.id, req.user!.id, visibility, body.slice(0, 4000))
    if (visibility === "buyer") await notify(o.user_id, "order_remark", `New message on order ${o.order_number}`, body.slice(0, 140), `/portal/orders/${o.id}`)
    await logActivity(req, "order.note", "order", o.id, `${visibility === "buyer" ? "Buyer-visible remark" : "Internal note"} on ${o.order_number}`)
    res.json({ ok: true })
})

export default r
