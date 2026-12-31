// Buyer account management: list, create, edit, approve/reject, suspend/activate, password reset.
import { Router } from "express"
import { one, all, run, tx } from "../../db.ts"
import { requirePerm, notFound, bad, logActivity, hashPassword, randomToken, destroyUserSessions } from "../../lib/auth.ts"
import { sendMail, notify } from "../../lib/notify.ts"
import { APP_URLS } from "../../lib/apps.ts"
import { sendPasswordReset, sendVerification } from "../auth.ts"
import { STATUS_LABELS } from "../../services/orders.ts"
import { required, str } from "./util.ts"
import type { Row } from "../../types.ts"

const r = Router()
const view = requirePerm("buyers.view", "buyers.manage")
const manage = requirePerm("buyers.manage")
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const SELECT = `SELECT b.*, u.email, u.status, u.email_verified_at, u.last_login_at, u.id AS user_id,
    (SELECT COUNT(*) FROM orders o WHERE o.buyer_id = b.id AND o.status != 'draft') AS order_count,
    (SELECT MAX(submitted_at) FROM orders o WHERE o.buyer_id = b.id) AS last_order_at
    FROM buyers b JOIN users u ON u.id = b.user_id`

r.get("/", view, async (req, res) => {
    const where = []
    const args = []
    if (req.query.status) {
        where.push("u.status = ?")
        args.push(String(req.query.status))
    }
    if (req.query.country) {
        where.push("b.country = ?")
        args.push(String(req.query.country))
    }
    if (req.query.q) {
        const like = `%${req.query.q}%`
        where.push("(b.company_name LIKE ? OR b.contact_name LIKE ? OR u.email LIKE ? OR b.phone LIKE ?)")
        args.push(like, like, like, like)
    }
    const items = await all(`${SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY CASE u.status WHEN 'pending' THEN 0 ELSE 1 END, b.created_at DESC`, ...args)
    const counts = Object.fromEntries((await all("SELECT u.status, COUNT(*) AS n FROM buyers b JOIN users u ON u.id = b.user_id GROUP BY u.status")).map((x) => [x.status, x.n]))
    const countries = (await all("SELECT DISTINCT country FROM buyers WHERE country IS NOT NULL ORDER BY country")).map((x) => x.country)
    res.json({ items, counts, countries })
})

r.get("/:id(\\d+)", view, async (req, res) => {
    const b = await one(`${SELECT} WHERE b.id = ?`, Number(req.params.id))
    if (!b) throw notFound("Buyer not found.")
    const orders = (await all(
        "SELECT id, order_number, status, total_quantity, total_styles, submitted_at, updated_at FROM orders WHERE buyer_id = ? AND is_cart = 0 AND status != 'draft' ORDER BY submitted_at DESC",
        b.id
    )).map((o) => ({ ...o, status_label: STATUS_LABELS[o.status] }))
    const activity = await all("SELECT * FROM activity_logs WHERE entity_type = 'buyer' AND entity_id = ? ORDER BY id DESC LIMIT 30", b.id)
    const stats = {
        wishlist: (await one("SELECT COUNT(*) AS n FROM buyer_wishlists WHERE buyer_id = ?", b.id))!.n,
        collections: (await one("SELECT COUNT(*) AS n FROM buyer_collections WHERE buyer_id = ?", b.id))!.n,
        pieces: (await one("SELECT COALESCE(SUM(total_quantity),0) AS n FROM orders WHERE buyer_id = ? AND status NOT IN ('draft','cancelled','rejected')", b.id))!.n,
    }
    res.json({ buyer: b, orders, activity, stats })
})

const FIELDS = ["company_name", "contact_name", "designation", "phone", "country", "city", "address", "website", "notes"]

r.post("/", manage, async (req, res) => {
    const b: Row = req.body || {}
    required(b, ["email", "company_name", "contact_name", "country"])
    const email = String(b.email).trim().toLowerCase()
    if (!EMAIL_RE.test(email)) throw bad("Enter a valid email address.")
    if (await one("SELECT 1 FROM users WHERE email = ?", email)) throw bad("An account with that email already exists.")
    const id = await tx(async () => {
        const uid = (await run(
            "INSERT INTO users (email, password_hash, name, role_id, status, email_verified_at) VALUES (?, ?, ?, (SELECT id FROM roles WHERE key = 'buyer'), 'active', datetime('now'))",
            email, hashPassword(randomToken(18)), String(b.contact_name).trim()
        )).lastInsertRowid
        return (await run(
            `INSERT INTO buyers (user_id, ${FIELDS.join(", ")}, approved_by, approved_at) VALUES (?, ${FIELDS.map(() => "?").join(", ")}, ?, datetime('now'))`,
            uid, ...FIELDS.map((f) => str(b[f])), req.user!.id
        )).lastInsertRowid
    })
    // Account is created by staff: the buyer chooses their own password from the emailed link.
    const user = await one("SELECT u.* FROM users u JOIN buyers b ON b.user_id = u.id WHERE b.id = ?", id)
    await sendPasswordReset(user!, "An Ananta Buyer Portal account has been created for you.")
    await logActivity(req, "buyer.create", "buyer", id, `Created buyer ${b.company_name}`)
    res.status(201).json({ id })
})

r.put("/:id(\\d+)", manage, async (req, res) => {
    const buyer = await one("SELECT * FROM buyers WHERE id = ?", Number(req.params.id))
    if (!buyer) throw notFound("Buyer not found.")
    const b: Row = req.body || {}
    for (const f of ["company_name", "contact_name", "country"]) if (b[f] !== undefined && !String(b[f]).trim()) throw bad("Company, contact name and country are required.")
    const sets = FIELDS.filter((f) => b[f] !== undefined)
    await tx(async () => {
        if (sets.length) await run(`UPDATE buyers SET ${sets.map((f) => `${f} = ?`).join(", ")}, updated_at = datetime('now') WHERE id = ?`, ...sets.map((f) => str(b[f])), buyer.id)
        if (b.contact_name) await run("UPDATE users SET name = ? WHERE id = ?", String(b.contact_name).trim(), buyer.user_id)
        if (b.email) {
            const email = String(b.email).trim().toLowerCase()
            if (!EMAIL_RE.test(email)) throw bad("Enter a valid email address.")
            await run("UPDATE users SET email = ?, updated_at = datetime('now') WHERE id = ?", email, buyer.user_id)
        }
    })
    await logActivity(req, "buyer.update", "buyer", buyer.id, `Updated buyer ${b.company_name || buyer.company_name}`, b)
    res.json({ ok: true })
})

/** Status actions: approve, reject, suspend, activate. */
r.post("/:id(\\d+)/status", manage, async (req, res) => {
    const buyer = await one("SELECT b.*, u.email, u.status, u.name FROM buyers b JOIN users u ON u.id = b.user_id WHERE b.id = ?", Number(req.params.id))
    if (!buyer) throw notFound("Buyer not found.")
    const action = String(req.body?.action || "")
    const reason = str(req.body?.reason)
    const map: Record<string, string> = { approve: "active", activate: "active", reject: "rejected", suspend: "suspended" }
    const next = map[action]
    if (!next) throw bad("Unknown action.")
    if (action === "approve" && buyer.status !== "pending") throw bad("Only pending registrations can be approved.")
    await tx(async () => {
        await run("UPDATE users SET status = ?, updated_at = datetime('now') WHERE id = ?", next, buyer.user_id)
        if (action === "approve") await run("UPDATE buyers SET approved_by = ?, approved_at = datetime('now'), rejection_reason = NULL WHERE id = ?", req.user!.id, buyer.id)
        if (action === "approve" && !(await one("SELECT email_verified_at FROM users WHERE id = ?", buyer.user_id))!.email_verified_at) {
            // Approval by staff also confirms the address they reviewed.
            await run("UPDATE users SET email_verified_at = datetime('now') WHERE id = ?", buyer.user_id)
        }
        if (action === "reject") await run("UPDATE buyers SET rejection_reason = ? WHERE id = ?", reason, buyer.id)
    })
    if (next !== "active") await destroyUserSessions(buyer.user_id)
    const messages: Record<string, [subject: string, body: string]> = {

        approve: ["Your buyer account is approved", `Hello ${buyer.name},\n\nYour Ananta Buyer Portal account for ${buyer.company_name} is approved. Sign in here:\n${APP_URLS.portal}/login`],
        activate: ["Your buyer account is active again", `Hello ${buyer.name},\n\nYour Ananta Buyer Portal account has been reactivated:\n${APP_URLS.portal}/login`],
        reject: ["Your buyer registration", `Hello ${buyer.name},\n\nWe could not approve the registration for ${buyer.company_name} at this time.${reason ? `\n\nReason: ${reason}` : ""}\n\nPlease contact us if you have questions.`],
        suspend: ["Your buyer account is suspended", `Hello ${buyer.name},\n\nYour Ananta Buyer Portal account has been suspended.${reason ? `\n\nReason: ${reason}` : ""}\n\nPlease contact us for details.`],
    }
    await sendMail(buyer.email, ...messages[action])
    if (next === "active") await notify(buyer.user_id, "account", messages[action][0], null, "/portal")
    await logActivity(req, `buyer.${action}`, "buyer", buyer.id, `${action[0].toUpperCase() + action.slice(1)}d ${buyer.company_name}`, { reason })
    res.json({ ok: true, status: next })
})

r.post("/:id(\\d+)/reset-password", manage, async (req, res) => {
    const u = await one("SELECT u.* FROM users u JOIN buyers b ON b.user_id = u.id WHERE b.id = ?", Number(req.params.id))
    if (!u) throw notFound("Buyer not found.")
    await sendPasswordReset(u, "An administrator started a password reset for your account.")
    await destroyUserSessions(u.id)
    await logActivity(req, "buyer.reset_password", "buyer", Number(req.params.id), `Sent password reset to ${u.email}`)
    res.json({ ok: true, message: `A password reset link was emailed to ${u.email}.` })
})

r.post("/:id(\\d+)/resend-verification", manage, async (req, res) => {
    const u = await one("SELECT u.* FROM users u JOIN buyers b ON b.user_id = u.id WHERE b.id = ?", Number(req.params.id))
    if (!u) throw notFound("Buyer not found.")
    if (u.email_verified_at) throw bad("Email is already verified.")
    await sendVerification(u)
    res.json({ ok: true })
})

r.delete("/:id(\\d+)", manage, async (req, res) => {
    const b = await one("SELECT * FROM buyers WHERE id = ?", Number(req.params.id))
    if (!b) throw notFound("Buyer not found.")
    const n = (await one("SELECT COUNT(*) AS n FROM orders WHERE buyer_id = ? AND status != 'draft'", b.id))!.n
    if (n) throw bad(`This buyer has ${n} order${n === 1 ? "" : "s"}. Suspend the account instead so order history is kept.`)
    await tx(async () => {
        await run("DELETE FROM orders WHERE buyer_id = ?", b.id)
        await run("DELETE FROM users WHERE id = ?", b.user_id)
    })
    await logActivity(req, "buyer.delete", "buyer", b.id, `Deleted buyer ${b.company_name}`)
    res.json({ ok: true })
})

export default r
