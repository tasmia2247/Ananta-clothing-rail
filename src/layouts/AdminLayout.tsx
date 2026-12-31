import { useState } from "react"
import { hrefFor } from "../lib/apps.tsx"
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom"
import { useAuth } from "../lib/auth.tsx"
import { Icon } from "../components/ui.tsx"
import NotificationsBell from "../components/NotificationsBell.tsx"

// Sidebar: each entry is shown only if the user has one of its permissions.
export interface AdminNavItem {
    to: string
    label: string
    icon: string
    perm?: string | string[]
    end?: boolean
}
export interface AdminNavGroup {
    group: string | null
    items: AdminNavItem[]
}

export const ADMIN_NAV: AdminNavGroup[] = [
    { group: null, items: [{ to: "/admin", label: "Dashboard", icon: "grid", perm: "dashboard.view", end: true }] },
    {
        group: "Catalog",
        items: [
            { to: "/admin/products", label: "Products", icon: "box", perm: "products.manage" },
            { to: "/admin/categories", label: "Categories", icon: "folder", perm: "categories.manage" },
        ],
    },
    {
        group: "Product configuration",
        items: [
            { to: "/admin/fabrics", label: "Fabric Master", icon: "layers", perm: "fabrics.manage" },
            { to: "/admin/colours", label: "Colour Master", icon: "palette", perm: "colours.manage" },
            { to: "/admin/fabric-assignment", label: "Fabric Assignment", icon: "link", perm: ["fabrics.manage", "products.manage"] },
            { to: "/admin/colour-assignment", label: "Colour Assignment", icon: "link", perm: ["colours.manage", "products.manage"] },
            { to: "/admin/size-sets", label: "Size Sets", icon: "ruler", perm: "sizes.manage" },
        ],
    },
    {
        group: "Buyers & orders",
        items: [
            { to: "/admin/orders", label: "Orders", icon: "clipboard", perm: ["orders.view", "orders.manage"] },
            { to: "/admin/buyers", label: "Buyers", icon: "users", perm: ["buyers.view", "buyers.manage"] },
        ],
    },
    {
        group: "Buyer engagement",
        items: [
            { to: "/admin/engagement/wishlists", label: "Wishlist Overview", icon: "heart", perm: "engagement.view" },
            { to: "/admin/engagement/collections", label: "Buyer Collections", icon: "grid", perm: "engagement.view" },
            { to: "/admin/engagement/shared-links", label: "Shared Collections", icon: "link", perm: "engagement.view" },
        ],
    },
    {
        group: "Documents",
        items: [
            { to: "/admin/documents/templates", label: "Style Sheet Templates", icon: "file", perm: "documents.manage" },
            { to: "/admin/documents/history", label: "Generated PDFs", icon: "download", perm: ["documents.history", "documents.manage"] },
        ],
    },
    {
        group: "Website",
        items: [{ to: "/admin/content", label: "Homepage & Content", icon: "home", perm: "content.manage" }],
    },
    {
        group: "Administration",
        items: [
            { to: "/admin/users", label: "Staff Users", icon: "user", perm: "users.manage" },
            { to: "/admin/roles", label: "Roles & Permissions", icon: "shield", perm: "roles.manage" },
            { to: "/admin/activity", label: "Activity Log", icon: "activity", perm: "activity.view" },
            { to: "/admin/settings", label: "Settings", icon: "settings", perm: "settings.manage" },
        ],
    },
]

export default function AdminLayout() {
    const { user, can, logout } = useAuth()
    const [open, setOpen] = useState(false)
    const nav = useNavigate()
    const allowed = (perm: string | string[] | undefined) => !perm || ([] as string[]).concat(perm).some(can)
    return (
        <div className="admin">
            <aside className={`admin-side ${open ? "open" : ""}`} onClick={() => setOpen(false)}>
                <Link to="/admin" className="brand">
                    <b>Ananta</b>
                    <span>Admin</span>
                </Link>
                {ADMIN_NAV.map((g) => {
                    const items = g.items.filter((i) => allowed(i.perm))
                    if (!items.length) return null
                    return (
                        <div key={g.group || "main"}>
                            {g.group && <h6>{g.group}</h6>}
                            {items.map((i) => (
                                <NavLink key={i.to} to={i.to} end={i.end}>
                                    <Icon name={i.icon} size={16} /> {i.label}
                                </NavLink>
                            ))}
                        </div>
                    )
                })}
            </aside>
            <div style={{ minWidth: 0 }}>
                <div className="admin-top">
                    <div className="row">
                        <button className="btn btn-ghost btn-icon admin-menu-btn" onClick={() => setOpen((o) => !o)} aria-label="Menu">
                            <Icon name="menu" />
                        </button>
                        <span className="small muted hide-sm">
                            Signed in as <strong style={{ color: "var(--ink)" }}>{user?.name}</strong> · {user?.role_name}
                        </span>
                    </div>
                    <div className="row" style={{ "--gap": "6px" }}>
                        <a href={hrefFor("/", "site")} className="btn btn-ghost btn-sm hide-sm" target="_blank" rel="noopener">
                            View website
                        </a>
                        <NotificationsBell />
                        <Link to="/admin/account" className="btn btn-ghost btn-icon" aria-label="My account">
                            <Icon name="user" />
                        </Link>
                        <button className="btn btn-ghost btn-icon" aria-label="Sign out" onClick={() => logout().then(() => nav("/login"))}>
                            <Icon name="logout" />
                        </button>
                    </div>
                </div>
                <main className="admin-main">
                    <Outlet />
                </main>
            </div>
        </div>
    )
}
