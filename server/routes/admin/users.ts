// Staff users, roles and permissions.
import { Router } from "express"
import type { Request } from "express"
import { one, all, run, tx } from "../../db.ts"
import { requirePerm, notFound, bad, logActivity, hashPassword, passwordProblem, randomToken, destroyUserSessions, HttpError } from "../../lib/auth.ts"
import { sendPasswordReset } from "../auth.ts"
import { required, slugify } from "./util.ts"
import type { Row } from "../../types.ts"

const r = Router()
const usersPerm = requirePerm("users.manage")
const rolesPerm = requirePerm("roles.manage")
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const isSuper = async (roleId: number) => (await one("SELECT key FROM roles WHERE id = ?", roleId))?.key === "super_admin"
async function guardTarget(req: Request, target: Row) {
    if (await isSuper(target.role_id) && req.user!.role !== "super_admin") throw new HttpError(403, "Only a Super Admin can change a Super Admin account.")
}

r.get("/users", usersPerm, async (req, res) => {
    const items = await all(
        `SELECT u.id, u.email, u.name, u.status, u.last_login_at, u.created_at, u.role_id, r.name AS role_name, r.key AS role
         FROM users u JOIN roles r ON r.id = u.role_id WHERE r.is_staff = 1 ${req.query.q ? "AND (u.name LIKE ? OR u.email LIKE ?)" : ""} ORDER BY r.id, u.name`,
        ...(req.query.q ? [`%${req.query.q}%`, `%${req.query.q}%`] : [])
    )
    res.json({ items })
})
r.post("/users", usersPerm, async (req, res) => {
    const b: Row = req.body || {}
    required(b, ["email", "name", "role_id"])
    const email = String(b.email).trim().toLowerCase()
    if (!EMAIL_RE.test(email)) throw bad("Enter a valid email address.")
    const role = await one("SELECT * FROM roles WHERE id = ?", Number(b.role_id))
    if (!role || !role.is_staff) throw bad("Choose a staff role.")
    if (role.key === "super_admin" && req.user!.role !== "super_admin") throw new HttpError(403, "Only a Super Admin can create Super Admins.")
    if (b.password) {
        const err = passwordProblem(b.password)
        if (err) throw bad(err)
    }
    const id = (await run(
        "INSERT INTO users (email, password_hash, name, role_id, status, email_verified_at) VALUES (?, ?, ?, ?, 'active', datetime('now'))",
        email, hashPassword(b.password || randomToken(18)), String(b.name).trim(), role.id
    )).lastInsertRowid
    if (!b.password) await sendPasswordReset((await one("SELECT * FROM users WHERE id = ?", id))!, "A staff account has been created for you on the Ananta Buyer Portal.")
    await logActivity(req, "user.create", "user", id, `Created staff user ${email} (${role.name})`)
    res.status(201).json({ id })
})
r.put("/users/:id(\\d+)", usersPerm, async (req, res) => {
    const u = await one("SELECT * FROM users WHERE id = ?", Number(req.params.id))
    if (!u) throw notFound("User not found.")
    await guardTarget(req, u)
    const b: Row = req.body || {}
    if (u.id === req.user!.id && ((b.role_id && Number(b.role_id) !== u.role_id) || (b.status && b.status !== "active"))) throw bad("You cannot change your own role or suspend yourself.")
    if (b.role_id) {
        const role = await one("SELECT * FROM roles WHERE id = ?", Number(b.role_id))
        if (!role || !role.is_staff) throw bad("Choose a staff role.")
        if (role.key === "super_admin" && req.user!.role !== "super_admin") throw new HttpError(403, "Only a Super Admin can grant Super Admin.")
    }
    if (b.status && !["active", "suspended"].includes(b.status)) throw bad("Status must be active or suspended.")
    if (b.email && !EMAIL_RE.test(String(b.email).trim())) throw bad("Enter a valid email address.")
    await tx(async () => {
        if (b.name) await run("UPDATE users SET name = ? WHERE id = ?", String(b.name).trim(), u.id)
        if (b.email) await run("UPDATE users SET email = ? WHERE id = ?", String(b.email).trim().toLowerCase(), u.id)
        if (b.role_id) await run("UPDATE users SET role_id = ? WHERE id = ?", Number(b.role_id), u.id)
        if (b.status) await run("UPDATE users SET status = ? WHERE id = ?", b.status, u.id)
        await run("UPDATE users SET updated_at = datetime('now') WHERE id = ?", u.id)
    })
    if (b.status === "suspended") await destroyUserSessions(u.id)
    await logActivity(req, "user.update", "user", u.id, `Updated staff user ${u.email}`, { ...b, password: undefined })
    res.json({ ok: true })
})
r.post("/users/:id(\\d+)/reset-password", usersPerm, async (req, res) => {
    const u = await one("SELECT * FROM users WHERE id = ?", Number(req.params.id))
    if (!u) throw notFound("User not found.")
    await guardTarget(req, u)
    await sendPasswordReset(u, "An administrator started a password reset for your account.")
    await logActivity(req, "user.reset_password", "user", u.id, `Sent password reset to ${u.email}`)
    res.json({ ok: true, message: `Reset link emailed to ${u.email}.` })
})
r.delete("/users/:id(\\d+)", usersPerm, async (req, res) => {
    const u = await one("SELECT u.*, r.is_staff FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?", Number(req.params.id))
    if (!u || !u.is_staff) throw notFound("User not found.")
    await guardTarget(req, u)
    if (u.id === req.user!.id) throw bad("You cannot delete your own account.")
    if (await isSuper(u.role_id) && (await one("SELECT COUNT(*) AS n FROM users u JOIN roles r ON r.id = u.role_id WHERE r.key = 'super_admin'"))!.n <= 1) throw bad("At least one Super Admin must remain.")
    await run("DELETE FROM users WHERE id = ?", u.id)
    await logActivity(req, "user.delete", "user", u.id, `Deleted staff user ${u.email}`)
    res.json({ ok: true })
})

// ---------- roles ----------
r.get("/roles", requirePerm("roles.manage", "users.manage"), async (_req, res) => {
    const roles = await all("SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id) AS user_count FROM roles r ORDER BY r.is_staff DESC, r.id")
    const rp = await all("SELECT rp.role_id, p.key FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id")
    const permissions = await all("SELECT key, name, group_name FROM permissions ORDER BY id")
    res.json({
        roles: roles.map((x) => ({ ...x, is_system: !!x.is_system, is_staff: !!x.is_staff, permissions: x.key === "super_admin" ? permissions.map((p) => p.key) : rp.filter((p) => p.role_id === x.id).map((p) => p.key) })),
        permissions,
    })
})
async function setPerms(roleId: number, keys: unknown[]) {

    await run("DELETE FROM role_permissions WHERE role_id = ?", roleId)
    for (const k of keys) await run("INSERT OR IGNORE INTO role_permissions (role_id, permission_id) SELECT CAST(? AS integer), id FROM permissions WHERE key = ?", roleId, String(k))
}
r.post("/roles", rolesPerm, async (req, res) => {
    required(req.body || {}, ["name"])
    const key = slugify(req.body.key || req.body.name).replace(/-/g, "_")
    const id = await tx(async () => {
        const id = (await run("INSERT INTO roles (key, name, description, is_system, is_staff) VALUES (?, ?, ?, 0, 1)", key, String(req.body.name).trim(), req.body.description || null)).lastInsertRowid
        await setPerms(id, req.body.permissions || [])
        return id
    })
    await logActivity(req, "role.create", "role", id, `Created role ${req.body.name}`, { permissions: req.body.permissions })
    res.status(201).json({ id })
})
r.put("/roles/:id(\\d+)", rolesPerm, async (req, res) => {
    const role = await one("SELECT * FROM roles WHERE id = ?", Number(req.params.id))
    if (!role) throw notFound("Role not found.")
    if (role.key === "super_admin" || role.key === "buyer") throw bad(`The ${role.name} role cannot be edited.`)
    await tx(async () => {
        if (req.body.name) await run("UPDATE roles SET name = ? WHERE id = ?", String(req.body.name).trim(), role.id)
        if (req.body.description !== undefined) await run("UPDATE roles SET description = ? WHERE id = ?", req.body.description || null, role.id)
        if (Array.isArray(req.body.permissions)) await setPerms(role.id, req.body.permissions)
    })
    await logActivity(req, "role.update", "role", role.id, `Updated role ${role.name}`, req.body)
    res.json({ ok: true })
})
r.delete("/roles/:id(\\d+)", rolesPerm, async (req, res) => {
    const role = await one("SELECT * FROM roles WHERE id = ?", Number(req.params.id))
    if (!role) throw notFound("Role not found.")
    if (role.is_system) throw bad("Built-in roles cannot be deleted.")
    if ((await one("SELECT COUNT(*) AS n FROM users WHERE role_id = ?", role.id))!.n) throw bad("Move users to another role before deleting this one.")
    await run("DELETE FROM roles WHERE id = ?", role.id)
    await logActivity(req, "role.delete", "role", role.id, `Deleted role ${role.name}`)
    res.json({ ok: true })
})

export default r
