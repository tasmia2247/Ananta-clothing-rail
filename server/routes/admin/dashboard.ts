import { Router } from "express"
import { one, all } from "../../db.ts"
import { requirePerm } from "../../lib/auth.ts"
import { STATUS_LABELS } from "../../services/orders.ts"
import { searchProducts } from "../../services/catalog.ts"
import type { SqlValue } from "../../types.ts"

const r = Router()

r.get("/dashboard", requirePerm("dashboard.view"), async (_req, res) => {
    const n = async (sql: string, ...a: SqlValue[]) =>
 (await one(sql, ...a))!.n
    const stats = {
        total_buyers: await n("SELECT COUNT(*) AS n FROM buyers"),
        active_buyers: await n("SELECT COUNT(*) AS n FROM buyers b JOIN users u ON u.id = b.user_id WHERE u.status = 'active'"),
        pending_buyers: await n("SELECT COUNT(*) AS n FROM buyers b JOIN users u ON u.id = b.user_id WHERE u.status = 'pending'"),
        total_products: await n("SELECT COUNT(*) AS n FROM products"),
        active_styles: await n("SELECT COUNT(*) AS n FROM products WHERE is_active = 1"),
        total_categories: await n("SELECT COUNT(*) AS n FROM categories"),
        total_orders: await n("SELECT COUNT(*) AS n FROM orders WHERE status != 'draft'"),
        pending_orders: await n("SELECT COUNT(*) AS n FROM orders WHERE status IN ('submitted','under_review')"),
        approved_orders: await n("SELECT COUNT(*) AS n FROM orders WHERE status IN ('approved','confirmed','in_production','completed')"),
        total_pieces: await n("SELECT COALESCE(SUM(total_quantity),0) AS n FROM orders WHERE status NOT IN ('draft','cancelled','rejected')"),
    }
    const byStatus = (await all("SELECT status, COUNT(*) AS n FROM orders WHERE status != 'draft' GROUP BY status")).map((x) => ({ ...x, label: STATUS_LABELS[x.status] }))
    // Orders and pieces per month for the last 6 months.
    const months = []
    const now = new Date()
    for (let i = 5; i >= 0; i--) {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
        months.push(d.toISOString().slice(0, 7))
    }
    const monthly = await Promise.all(months.map(async (m) => {
        const row = await one(
            "SELECT COUNT(*) AS orders, COALESCE(SUM(total_quantity),0) AS pieces FROM orders WHERE status != 'draft' AND substr(submitted_at,1,7) = ?",
            m
        )
        return { month: m, ...row }
    }))
    const byCategory = await all(
        `SELECT c.name, COALESCE(SUM(oi.total_quantity),0) AS pieces, COUNT(DISTINCT p.id) AS styles
         FROM categories c LEFT JOIN products p ON p.category_id = c.id
         LEFT JOIN order_items oi ON oi.product_id = p.id AND oi.order_id IN (SELECT id FROM orders WHERE status NOT IN ('draft','cancelled','rejected'))
         GROUP BY c.id ORDER BY c.display_order`
    )
    const recentOrders = (await all(
        `SELECT o.id, o.order_number, o.status, o.total_quantity, o.total_styles, o.submitted_at, b.company_name
         FROM orders o JOIN buyers b ON b.id = o.buyer_id WHERE o.status != 'draft' ORDER BY o.submitted_at DESC LIMIT 8`
    )).map((o) => ({ ...o, status_label: STATUS_LABELS[o.status] }))
    const recentProducts = (await searchProducts({ sort: "newest", page_size: 6 }, { publicOnly: false })).items
    const pendingBuyers = await all(
        `SELECT b.id, b.company_name, b.contact_name, b.country, u.email, u.email_verified_at, b.created_at FROM buyers b JOIN users u ON u.id = b.user_id
         WHERE u.status = 'pending' ORDER BY b.created_at DESC LIMIT 5`
    )
    res.json({ stats, by_status: byStatus, monthly, by_category: byCategory, recent_orders: recentOrders, recent_products: recentProducts, pending_buyers: pendingBuyers })
})

export default r
