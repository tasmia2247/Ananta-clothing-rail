// The frontend is built three times: the public website, the buyer portal and the admin panel, each on
// its own port (or host). VITE_APP says which one this bundle is; "all" serves every page from one place.
import type { AnchorHTMLAttributes, ReactNode } from "react"
import { Link } from "react-router-dom"
import type { AppKind } from "../types.ts"

export const APP: AppKind | "all" = (import.meta.env.VITE_APP as AppKind | undefined) || "all"

export const APP_URLS: Record<AppKind, string> = {
    site: import.meta.env.VITE_SITE_URL || "http://localhost:5173",
    portal: import.meta.env.VITE_PORTAL_URL || "http://localhost:5174",
    admin: import.meta.env.VITE_ADMIN_URL || "http://localhost:5175",
}

const PORTAL_AUTH = ["/register", "/verify-email"]
const SHARED_AUTH = ["/login", "/forgot-password", "/reset-password"]
const starts = (p: string, base: string) => p === base || p.startsWith(base + "/") || p.startsWith(base + "?")

/** Which app a path belongs to, seen from the current app. */
export function ownerOf(path: string): AppKind {
    const p = path || "/"
    if (starts(p, "/admin")) return "admin"
    if (starts(p, "/portal") || PORTAL_AUTH.some((b) => starts(p, b))) return "portal"
    // Sign-in pages live in both the portal (buyers) and the admin panel (staff).
    if (SHARED_AUTH.some((b) => starts(p, b))) return APP === "admin" ? "admin" : "portal"
    return "site"
}

/** True when the path is served by this bundle. */
export const isLocal = (path: string): boolean => APP === "all" || ownerOf(path) === APP

/** Link target for a path: relative inside this app, absolute when another app serves it. */
export function hrefFor(path: string, app: AppKind = ownerOf(path)): string {
    return APP === "all" || app === APP ? path : APP_URLS[app] + path
}

/** <Link> inside this app, plain <a> to another app's port. */
type AppLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { to: string; app?: AppKind; children?: ReactNode }
export function AppLink({ to, app, children, ...rest }: AppLinkProps) {
    const target = app || ownerOf(to)
    if (APP === "all" || target === APP) return <Link to={to} {...rest}>{children}</Link>
    return (
        <a href={APP_URLS[target] + to} {...rest}>
            {children}
        </a>
    )
}
