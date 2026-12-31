// Registration, login, email verification, password reset.
import { Router } from "express"
import type { Request } from "express"
import { one, run, tx } from "../db.ts"
import type { Row, SessionUser } from "../types.ts"
import {
    hashPassword, verifyPassword, passwordProblem, createSession, destroySession, destroyUserSessions, setSessionCookie,
    SESSION_COOKIE, sha256, randomToken, bad, HttpError, logActivity,
} from "../lib/auth.ts"
import { sendMail, notifyStaff } from "../lib/notify.ts"
import { APP_URLS } from "../lib/apps.ts"

const r = Router()
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Simple in-memory rate limit for login and token endpoints.
const hits = new Map<string, number[]>()
function limit(key: string, max: number, windowMs: number) {
    const now = Date.now()
    const h = (hits.get(key) || []).filter((t) => now - t < windowMs)
    h.push(now)
    hits.set(key, h)
    if (h.length > max) throw new HttpError(429, "Too many attempts. Please wait a few minutes and try again.")
}

async function issueToken(userId: number, type: string, hours: number) {
    const token = randomToken()
    await run("UPDATE auth_tokens SET used_at = datetime('now') WHERE user_id = ? AND type = ? AND used_at IS NULL", userId, type)
    await run(
        "INSERT INTO auth_tokens (user_id, type, token_hash, expires_at) VALUES (?, ?, ?, ?)",
        userId, type, sha256(token), new Date(Date.now() + hours * 36e5).toISOString()
    )
    return token
}
async function consumeToken(token: unknown, type: string): Promise<number> {
    const row = await one("SELECT * FROM auth_tokens WHERE token_hash = ? AND type = ?", sha256(String(token || "")), type)
    if (!row || row.used_at || row.expires_at < new Date().toISOString()) throw bad("This link is invalid or has expired.")
    await run("UPDATE auth_tokens SET used_at = datetime('now') WHERE id = ?", row.id)
    return row.user_id
}
const isStaffUser = async (id: number) => !!(await one("SELECT r.is_staff FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?", id))?.is_staff

/** logActivity() only reads req.user.id and req.ip, so a minimal stand-in works before a session exists. */
const actor = (id: number, ip: string | undefined) => ({ user: { id }, ip }) as unknown as Request

export async function sendVerification(user: Row) {
    const token = await issueToken(user.id, "verify_email", 48)
    await sendMail(user.email, "Verify your email for the Ananta Buyer Portal",
        `Hello ${user.name},\n\nPlease confirm your email address:\n${APP_URLS.portal}/verify-email?token=${token}\n\nThis link expires in 48 hours.`)
}
export async function sendPasswordReset(user: Row, reason
 = "You asked to reset your password.") {
    const token = await issueToken(user.id, "reset_password", 2)
    await sendMail(user.email, "Reset your Ananta Buyer Portal password",
        `Hello ${user.name},\n\n${reason}\nSet a new password here:\n${await isStaffUser(user.id) ? APP_URLS.admin : APP_URLS.portal}/reset-password?token=${token}\n\nThis link expires in 2 hours. If you did not request this, ignore this email.`)
}

export function publicUser(u: SessionUser | null) {
    if (!u) return null
    return {
        id: u.id, email: u.email, name: u.name, role: u.role, role_name: u.role_name, status: u.status,
        is_staff: u.is_staff, permissions: u.permissions, email_verified: !!u.email_verified_at,
        buyer: u.buyer ? {
            id: u.buyer.id, company_name: u.buyer.company_name, contact_name: u.buyer.contact_name, designation: u.buyer.designation,
            phone: u.buyer.phone, country: u.buyer.country, city: u.buyer.city, address: u.buyer.address, website: u.buyer.website,
            rejection_reason: u.buyer.rejection_reason,
        } : null,
    }
}

r.get("/me", (req, res) => res.json({ user: publicUser(req.user) }))

r.post("/register", async (req, res) => {
    limit(`reg:${req.ip}`, 10, 36e5)
    const b: Row = req.body || {}
    const email = String(b.email || "").trim().toLowerCase()
    const need = { email, password: b.password, company_name: b.company_name, contact_name: b.contact_name, country: b.country }
    const missing = Object.entries(need).filter(([, v]) => !String(v || "").trim()).map(([k]) => k)
    if (missing.length) throw bad("Please fill in all required fields.", { fields: missing })
    if (!EMAIL_RE.test(email)) throw bad("Enter a valid email address.")
    const pwErr = passwordProblem(b.password)
    if (pwErr) throw bad(pwErr)
    if (await one("SELECT 1 FROM users WHERE email = ?", email)) throw new HttpError(409, "An account with that email already exists.")
    const user = await tx(async () => {
        const roleId = (await one("SELECT id FROM roles WHERE key = 'buyer'"))!.id
        const uid = (await run(
            "INSERT INTO users (email, password_hash, name, role_id, status) VALUES (?, ?, ?, ?, 'pending')",
            email, hashPassword(b.password), String(b.contact_name).trim(), roleId
        )).lastInsertRowid
        await run(
            `INSERT INTO buyers (user_id, company_name, contact_name, designation, phone, country, city, address, website)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            uid, String(b.company_name).trim(), String(b.contact_name).trim(), b.designation || null, b.phone || null,
            String(b.country).trim(), b.city || null, b.address || null, b.website || null
        )
        return (await one("SELECT * FROM users WHERE id = ?", uid))!
    })
    await sendVerification(user)
    await notifyStaff(["buyers.manage"], "buyer_registered", `New buyer registration: ${b.company_name}`, `${user.name} (${email}) is waiting for approval.`, "/admin/buyers?status=pending")
    await logActivity(actor(user.id, req.ip), "buyer.register", "buyer", user.id, `${b.company_name} registered`)
    res.status(201).json({ ok: true, message: "Registration received. Check your email to verify your address. An administrator will review your account." })
})

r.post("/login", async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase()
    limit(`login:${req.ip}:${email}`, 8, 15 * 6e4)
    const u = await one("SELECT u.*, r.key AS role, r.is_staff FROM users u JOIN roles r ON r.id = u.role_id WHERE u.email = ?", email)
    if (!u || !verifyPassword(String(req.body?.password || ""), u.password_hash)) throw new HttpError(401, "Email or password is incorrect.")
    if (u.status === "suspended") throw new HttpError(403, "This account is suspended. Please contact Ananta.")
    if (u.status === "rejected") throw new HttpError(403, "This registration was not approved. Please contact Ananta.")
    if (u.status === "pending") {
        if (!u.email_verified_at) throw new HttpError(403, "Please verify your email address. Check your inbox for the link.", { code: "unverified" })
        throw new HttpError(403, "Your account is waiting for approval. We will email you once it is approved.", { code: "pending" })
    }
    if (!u.email_verified_at && u.role === "buyer") throw new HttpError(403, "Please verify your email address. Check your inbox for the link.", { code: "unverified" })
    // Each port signs in its own kind of account: staff on the admin panel, buyers on the portal.
    if (req.app_kind === "admin" && !u.is_staff)
        throw new HttpError(403, `This is the Ananta staff admin panel. Buyers sign in at ${APP_URLS.portal}/login`, { code: "wrong_app", url: `${APP_URLS.portal}/login` })
    if ((req.app_kind === "portal" || req.app_kind === "site") && u.is_staff)
        throw new HttpError(403, `Staff accounts sign in to the admin panel at ${APP_URLS.admin}/login`, { code: "wrong_app", url: `${APP_URLS.admin}/login` })
    const { token, expires } = await createSession(u.id, req)
    await run("UPDATE users SET last_login_at = datetime('now') WHERE id = ?", u.id)
    setSessionCookie(res, token, expires, req.sessionCookie)
    if (u.is_staff) await logActivity(actor(u.id, req.ip), "auth.login", "user", u.id, `${u.email} signed in`)
    res.json({ ok: true })
})

r.post("/logout", async (req, res) => {
    await destroySession(req.sessionToken)
    res.clearCookie(req.sessionCookie || SESSION_COOKIE, { path: "/" })
    res.json({ ok: true })
})

r.post("/verify-email", async (req, res) => {
    limit(`verify:${req.ip}`, 20, 36e5)
    const userId = await consumeToken(req.body?.token, "verify_email")
    await run("UPDATE users SET email_verified_at = COALESCE(email_verified_at, datetime('now')), updated_at = datetime('now') WHERE id = ?", userId)
    const u = await one("SELECT status FROM users WHERE id = ?", userId)
    res.json({ ok: true, status: u!.status })

})

r.post("/resend-verification", async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase()
    limit(`resend:${req.ip}:${email}`, 3, 36e5)
    const u = await one("SELECT * FROM users WHERE email = ? AND email_verified_at IS NULL", email)
    if (u) await sendVerification(u)
    res.json({ ok: true, message: "If that account needs verification, a new link has been sent." })
})

r.post("/forgot-password", async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase()
    limit(`forgot:${req.ip}:${email}`, 5, 36e5)
    const u = await one("SELECT * FROM users WHERE email = ? AND status != 'rejected'", email)
    if (u) await sendPasswordReset(u)
    res.json({ ok: true, message: "If an account exists for that email, a reset link has been sent." })
})

r.post("/reset-password", async (req, res) => {
    limit(`reset:${req.ip}`, 10, 36e5)
    const pwErr = passwordProblem(req.body?.password)
    if (pwErr) throw bad(pwErr)
    const userId = await consumeToken(req.body?.token, "reset_password")
    await run("UPDATE users SET password_hash = ?, email_verified_at = COALESCE(email_verified_at, datetime('now')), updated_at = datetime('now') WHERE id = ?", hashPassword(req.body.password), userId)
    await destroyUserSessions(userId)
    res.json({ ok: true, message: "Password updated. You can sign in now." })
})

export default r
