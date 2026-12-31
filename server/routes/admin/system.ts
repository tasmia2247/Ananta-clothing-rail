// Activity logs, system settings and the email outbox.
import { Router } from "express"
import { one, all, getSetting, setSetting } from "../../db.ts"
import { requirePerm, bad, logActivity } from "../../lib/auth.ts"
import { ORDER_STATUSES, STATUS_LABELS } from "../../services/orders.ts"

const r = Router()

r.get("/activity", requirePerm("activity.view"), async (req, res) => {
    const where = []
    const args = []
    if (req.query.entity_type) {
        where.push("a.entity_type = ?")
        args.push(String(req.query.entity_type))
    }
    if (req.query.user_id) {
        where.push("a.user_id = ?")
        args.push(Number(req.query.user_id))
    }
    if (req.query.q) {
        where.push("(a.summary LIKE ? OR a.action LIKE ? OR u.email LIKE ?)")
        args.push(`%${req.query.q}%`, `%${req.query.q}%`, `%${req.query.q}%`)
    }
    const page = Math.max(1, Number(req.query.page) || 1)
    const w = where.length ? "WHERE " + where.join(" AND ") : ""
    const total = (await one(`SELECT COUNT(*) AS n FROM activity_logs a LEFT JOIN users u ON u.id = a.user_id ${w}`, ...args))!.n
    const items = await all(
        `SELECT a.*, u.name AS user_name, u.email AS user_email FROM activity_logs a LEFT JOIN users u ON u.id = a.user_id ${w} ORDER BY a.id DESC LIMIT 50 OFFSET ?`,
        ...args, (page - 1) * 50
    )
    const entity_types = (await all("SELECT DISTINCT entity_type FROM activity_logs WHERE entity_type IS NOT NULL ORDER BY entity_type")).map((x) => x.entity_type)
    res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / 50)), entity_types })
})

r.get("/settings", requirePerm("settings.manage"), async (_req, res) =>
    res.json({
        buyer_cancellable_statuses: await getSetting("buyer_cancellable_statuses", []),
        statuses: ORDER_STATUSES.filter((s) => s !== "draft").map((s) => ({ key: s, label: STATUS_LABELS[s] })),
        smtp_configured: !!process.env.SMTP_HOST,
    })
)
r.put("/settings", requirePerm("settings.manage"), async (req, res) => {
    const list = req.body?.buyer_cancellable_statuses
    if (list !== undefined) {
        if (!Array.isArray(list) || list.some((s) => !ORDER_STATUSES.includes(s) || s === "draft")) throw bad("Invalid status list.")
        await setSetting("buyer_cancellable_statuses", list)
    }
    await logActivity(req, "settings.update", null, null, "Updated system settings", req.body)
    res.json({ ok: true })
})

r.get("/outbox", requirePerm("settings.manage"), async (_req, res) => res.json({ items: await all("SELECT * FROM email_outbox ORDER BY id DESC LIMIT 100"), smtp_configured: !!process.env.SMTP_HOST }))

export default r
