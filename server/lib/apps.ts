// The website, buyer portal and admin panel run on their own ports (or hosts). Each request is tagged
// with the app it came through: by the production listener for that port, or by the dev proxy header.
import type { Request } from "express"
import type { AppKind } from "../types.ts"

export const APP_PORTS: Record<AppKind, number> = {
    site: Number(process.env.SITE_PORT || 5173),
    portal: Number(process.env.PORTAL_PORT || 5174),
    admin: Number(process.env.ADMIN_PORT || 5175),
}
export const APP_URLS: Record<AppKind, string> = {
    site: (process.env.SITE_URL || `http://localhost:${APP_PORTS.site}`).replace(/\/$/, ""),
    portal: (process.env.PORTAL_URL || `http://localhost:${APP_PORTS.portal}`).replace(/\/$/, ""),
    admin: (process.env.ADMIN_URL || `http://localhost:${APP_PORTS.admin}`).replace(/\/$/, ""),
}
const KNOWN = new Set<string>(["site", "portal", "admin"])

/** "site" | "portal" | "admin", or null for direct API calls (tests, scripts). */
export function appOf(req: Request): AppKind | null {
    if (req.appKind) return req.appKind
    const h = String(req.get?.("X-Ananta-App") || "").toLowerCase()
    return KNOWN.has(h) ? (h as AppKind) : null
}

// Cookies are shared by every port of one host, so the admin panel uses its own cookie name.
// The website and the buyer portal share the buyer session (the website header shows "My portal").
export const cookieNameFor = (app: AppKind | null): string => (app === "admin" ? "ananta_admin_sid" : "ananta_sid")
