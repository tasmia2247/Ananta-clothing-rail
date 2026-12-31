// Signed-in user's own profile, password and notifications (buyers and staff).
import { Router } from "express"
import { one, all, run } from "../db.ts"
import type { Row } from "../types.ts"
import { requireAuth, verifyPassword, hashPassword, passwordProblem, bad, destroyUserSessions, createSession, setSessionCookie } from "../lib/auth.ts"

const r = Router()
r.use(requireAuth)

r.put("/profile", async (req, res) => {
    const b: Row = req.body || {}
    if (b.name !== undefined && !String(b.name).trim()) throw bad("Name is required.")
    if (b.name) await run("UPDATE users SET name = ?, updated_at = datetime('now') WHERE id = ?", String(b.name).trim(), req.user!.id)
    if (req.user!.buyer) {
        const fields = ["company_name", "contact_name", "designation", "phone", "country", "city", "address", "website"]
        for (const f of ["company_name", "contact_name", "country"]) if (b[f] !== undefined && !String(b[f]).trim()) throw bad("Company, contact name and country are required.")
        const sets = fields.filter((f) => b[f] !== undefined)
        if (sets.length)
            await run(
                `UPDATE buyers SET ${sets.map((f) => `${f} = ?`).join(", ")}, updated_at = datetime('now') WHERE id = ?`,
                ...sets.map((f) => (b[f] === "" ? null : String(b[f]).trim())), req.user!.buyer.id
            )
        if (b.contact_name) await run("UPDATE users SET name = ? WHERE id = ?", String(b.contact_name).trim(), req.user!.id)
    }
    res.json({ ok: true })
})

r.post("/password", async (req, res) => {
    const { current_password, new_password }: Row = req.body || {}
    const u = await one("SELECT password_hash FROM users WHERE id = ?", req.user!.id)
    if (!verifyPassword(String(current_password || ""), u!.password_hash)) throw bad("Current password is incorrect.")
    const err = passwordProblem(new_password)
    if (err) throw bad(err)
    await run("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?", hashPassword(new_password), req.user!.id)
    await destroyUserSessions(req.user!.id)
    const { token, expires } = await createSession(req.user!.id, req)
    setSessionCookie(res, token, expires, req.sessionCookie)
    res.json({ ok: true, message: "Password changed. Other sessions have been signed out." })
})

r.get("/notifications", async (req, res) => {
    const items = await all("SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50", req.user!.id)
    const unread = (await one("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL", req.user!.id))!.n
    res.json({ items, unread })
})
r.post("/notifications/read", async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : null
    if (ids?.length)
        await run(`UPDATE notifications SET read_at = datetime('now') WHERE user_id = ? AND id IN (${ids.map(() => "?").join(",")})`, req.user!.id, ...ids)
    else await run("UPDATE notifications SET read_at = datetime('now') WHERE user_id = ? AND read_at IS NULL", req.user!.id)
    res.json({ ok: true })
})

export default r
