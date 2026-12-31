// Password hashing, sessions, permission checks and request helpers.
import crypto from "node:crypto"
import type { Request, Response, NextFunction, RequestHandler } from "express"
import { one, all, run } from "../db.ts"
import type { Row, SessionUser } from "../types.ts"

export const SESSION_COOKIE = "ananta_sid"
import { appOf, cookieNameFor } from "./apps.ts"
const SESSION_DAYS = 14

// ---------- passwords (scrypt, built in) ----------
export function hashPassword(password: string): string {
    const salt = crypto.randomBytes(16)
    const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 })
    return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`
}
export function verifyPassword(password: string, stored: string): boolean {
    const [scheme, saltB64, hashB64] = String(stored).split("$")
    if (scheme !== "scrypt") return false
    const expected = Buffer.from(hashB64, "base64")
    const actual = crypto.scryptSync(password, Buffer.from(saltB64, "base64"), expected.length, { N: 16384, r: 8, p: 1 })
    return crypto.timingSafeEqual(expected, actual)
}
export function passwordProblem(pw: unknown): string | null {
    if (typeof pw !== "string" || pw.length < 8) return "Password must be at least 8 characters."
    if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return "Password must contain letters and numbers."
    return null
}

export const sha256 = (s: string): string => crypto.createHash("sha256").update(s).digest("hex")
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url")

// ---------- sessions ----------
export async function createSession(userId: number, req: Request): Promise<{ token: string; expires: string }> {
    const token = randomToken()
    const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString()
    await run(
        "INSERT INTO sessions (token_hash, user_id, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?)",
        sha256(token),
        userId,
        expires,
        req.ip || null,
        String(req.headers["user-agent"] || "").slice(0, 200)
    )
    return { token, expires }
}
export async function destroySession(token: string | undefined): Promise<void> {
    if (token) await run("DELETE FROM sessions WHERE token_hash = ?", sha256(token))
}
export async function destroyUserSessions(userId: number): Promise<void> {
    await run("DELETE FROM sessions WHERE user_id = ?", userId)
}
export function setSessionCookie(res: Response, token: string, expires: string, name: string = SESSION_COOKIE): void {
    res.cookie(name, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "false",
        expires: new Date(expires),
        path: "/",
    })
}

function parseCookies(header = ""): Record<string, string> {
    const out: Record<string, string> = {}
    for (const part of header.split(";")) {
        const i = part.indexOf("=")
        if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
    }
    return out
}

export async function permissionsForRole(roleId: number): Promise<string[]> {
    return (await all(
        "SELECT p.key FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?",
        roleId
    )).map((r) => r.key)
}

/** Loads req.user (with role, permissions and buyer record) from the session cookie. */
export async function loadUser(req: Request, _res: Response, next: NextFunction): Promise<void> {
    req.cookies = parseCookies(req.headers.cookie)
    req.app_kind = appOf(req)
    req.sessionCookie = cookieNameFor(req.app_kind)
    const token = req.cookies[req.sessionCookie]
    req.sessionToken = token
    req.user = null
    if (!token) return next()
    const row = await one<Row>(
        `SELECT u.id, u.email, u.name, u.status, u.email_verified_at, u.role_id, r.key AS role, r.name AS role_name, r.is_staff, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id JOIN roles r ON r.id = u.role_id
         WHERE s.token_hash = ?`,
        sha256(token)
    )
    if (!row || row.expires_at < new Date().toISOString()) {
        if (row) await destroySession(token)
        return next()
    }
    row.is_staff = !!row.is_staff
    // A session only counts on its own kind of app: staff on the admin panel, buyers on the website and portal.
    if ((req.app_kind === "admin" && !row.is_staff) || ((req.app_kind === "portal" || req.app_kind === "site") && row.is_staff)) return next()
    row.permissions = row.role === "super_admin" ? ["*"] : await permissionsForRole(row.role_id)
    if (row.role === "buyer") {
        row.buyer = await one("SELECT * FROM buyers WHERE user_id = ?", row.id) || null
    }
    req.user = row as SessionUser
    next()
}

export const can = (user: SessionUser | null | undefined, perm: string): boolean => !!user && (user.permissions.includes("*") || user.permissions.includes(perm))

// ---------- errors ----------
export class HttpError extends Error {
    status: number
    details?: unknown
    constructor(status: number, message: string, details?: unknown) {
        super(message)
        this.status = status
        this.details = details
    }
}
export const bad = (msg: string, details?: unknown) => new HttpError(400, msg, details)
export const notFound = (what = "Not found") => new HttpError(404, what)

// ---------- guards ----------
export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
    if (!req.user) return next(new HttpError(401, "Please sign in."))
    if (req.user.status !== "active") return next(new HttpError(403, "Your account is not active."))
    next()
}
export function requireStaff(req: Request, res: Response, next: NextFunction): void {
    requireAuth(req, res, (err?: unknown) => {
        if (err) return next(err)
        if (!req.user!.is_staff) return next(new HttpError(403, "Staff access only."))
        next()
    })
}
export const requirePerm = (...perms: string[]): RequestHandler => (req, res, next) =>
    requireStaff(req, res, (err?: unknown) => {
        if (err) return next(err)
        if (!perms.some((p) => can(req.user, p))) return next(new HttpError(403, "You do not have permission for this action."))
        next()
    })
export function requireBuyer(req: Request, res: Response, next: NextFunction): void {
    requireAuth(req, res, (err?: unknown) => {
        if (err) return next(err)
        if (req.user!.role !== "buyer" || !req.user!.buyer) return next(new HttpError(403, "Buyer account required."))
        if (!req.user!.email_verified_at) return next(new HttpError(403, "Please verify your email address first."))
        next()
    })
}

/** Records an admin or system action in the audit log. */
export async function logActivity(
    req: Request | null,
    action: string,
    entityType?: string | null,
    entityId?: number | null,
    summary?: string | null,
    details?: unknown
): Promise<void> {
    await run(
        "INSERT INTO activity_logs (user_id, action, entity_type, entity_id, summary, details, ip) VALUES (?, ?, ?, ?, ?, ?, ?)",
        req?.user?.id ?? null,
        action,
        entityType ?? null,
        entityId ?? null,
        summary ?? null,
        details ? JSON.stringify(details) : null,
        req?.ip ?? null
    )
}

// ---------- permissions catalogue ----------
export const PERMISSIONS: [key: string, name: string, group: string][] = [
    ["dashboard.view", "View admin dashboard", "General"],
    ["categories.manage", "Manage categories and subcategories", "Catalog"],
    ["products.manage", "Manage products and variants", "Catalog"],
    ["fabrics.manage", "Manage Fabric Master", "Product configuration"],
    ["colours.manage", "Manage Colour Master", "Product configuration"],
    ["sizes.manage", "Manage size sets", "Product configuration"],
    ["buyers.view", "View buyers", "Buyers"],
    ["buyers.manage", "Approve, edit and suspend buyers", "Buyers"],
    ["orders.view", "View orders", "Orders"],
    ["orders.manage", "Update order status and notes", "Orders"],
    ["orders.export", "Export orders", "Orders"],
    ["engagement.view", "View buyer wishlists and collections", "Buyer engagement"],
    ["engagement.manage", "Manage shared collection links", "Buyer engagement"],
    ["documents.manage", "Manage style sheet templates and PDF settings", "Documents"],
    ["documents.history", "View generated PDF history", "Documents"],
    ["content.manage", "Manage website content", "Website"],
    ["users.manage", "Manage staff users", "Administration"],
    ["roles.manage", "Manage roles and permissions", "Administration"],
    ["activity.view", "View activity logs", "Administration"],
    ["settings.manage", "Manage system settings", "Administration"],
]

export const ROLE_DEFAULTS: Record<string, { name: string; perms: "*" | string[]; description: string; is_staff?: 0 | 1 }> = {
    super_admin: { name: "Super Admin", perms: "*", description: "Full access. Cannot be restricted." },
    admin: {
        name: "Admin",
        perms: PERMISSIONS.map((p) => p[0]).filter((k) => k !== "roles.manage"),
        description: "Runs the portal day to day.",
    },
    product_manager: {
        name: "Product Manager",
        perms: ["dashboard.view", "categories.manage", "products.manage", "fabrics.manage", "colours.manage", "sizes.manage", "documents.manage", "documents.history"],
        description: "Maintains the catalog and product configuration.",
    },
    buyer_manager: {
        name: "Buyer Manager",
        perms: ["dashboard.view", "buyers.view", "buyers.manage", "orders.view", "engagement.view", "engagement.manage"],
        description: "Handles buyer accounts and relationships.",
    },
    order_manager: {
        name: "Order Manager",
        perms: ["dashboard.view", "orders.view", "orders.manage", "orders.export", "buyers.view", "documents.history"],
        description: "Reviews and processes buyer orders.",
    },
    buyer: { name: "Buyer", perms: [], description: "External buyer account.", is_staff: 0 },
}
