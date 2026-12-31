import { useState, type ReactNode } from "react"
import { Link, NavLink, Outlet } from "react-router-dom"
import { useAuth } from "../lib/auth.tsx"
import { Icon, useAsync } from "../components/ui.tsx"
import { api } from "../lib/api.ts"
import { APP, AppLink, hrefFor, isLocal } from "../lib/apps.tsx"
import type { Rec } from "../types.ts"

export function SiteFooter() {
    const { data } = useAsync(() => api.get("/public/home"), [])
    const footer = data?.sections?.footer?.[0]
    const contact = data?.sections?.contact?.[0]
    return (
        <footer className="site-footer">
            <div className="container grid grid-4">
                <div>
                    <div className="brand" style={{ color: "#fff" }}>
                        <b>{footer?.title || data?.company?.name || "Ananta"}</b>
                    </div>
                    <p className="mt-2">{footer?.body}</p>
                </div>
                <div>
                    <h4>Collections</h4>
                    <div className="stack" style={{ "--gap": "6px" }}>
                        {(data?.categories || []).map((c: Rec) => (
                            <Link key={c.id} to={`/portal/catalog/${c.slug}`}>
                                {c.name}
                            </Link>
                        ))}
                    </div>
                </div>
                <div>
                    <h4>Company</h4>
                    <div className="stack" style={{ "--gap": "6px" }}>
                        <Link to="/about">About us</Link>
                        <Link to="/sustainability">Sustainability</Link>
                        <Link to="/contact">Contact</Link>
                    </div>
                </div>
                <div>
                    <h4>{contact?.title || "Contact"}</h4>
                    <p style={{ whiteSpace: "pre-line" }}>{contact?.body}</p>
                </div>
            </div>
            <div className="container mt-8 tiny" style={{ opacity: 0.6 }}>
                © {new Date().getFullYear()} {data?.company?.name || "Ananta Companies"}. Buyer portal.
            </div>
        </footer>
    )
}

/** Website menu link: a NavLink on the website, a plain link from the portal or admin port. */
function SiteNav({ to, end, children }: { to: string; end?: boolean; children?: ReactNode }) {
    if (isLocal(to)) return <NavLink to={to} end={end}>{children}</NavLink>
    return <a href={hrefFor(to, "site")}>{children}</a>
}

export default function PublicLayout() {
    const { user } = useAuth()
    const [open, setOpen] = useState(false)
    const portalLink = user ? (user.is_staff ? "/admin" : "/portal") : null
    return (
        <>
            <header className="site-header">
                <div className="container inner">
                    <AppLink to="/" app="site" className="brand">
                        <b>Ananta</b>
                        <span>{APP === "admin" ? "Admin" : "Buyer Portal"}</span>
                    </AppLink>
                    <nav className={`nav primary grow ${open ? "open" : ""}`} onClick={() => setOpen(false)}>
                        <SiteNav to="/" end>
                            Home
                        </SiteNav>
                        <SiteNav to="/collections">Collections</SiteNav>
                        <SiteNav to="/about">About</SiteNav>
                        <SiteNav to="/sustainability">Sustainability</SiteNav>
                        <SiteNav to="/contact">Contact</SiteNav>
                    </nav>
                    <div className="row" style={{ marginLeft: "auto" }}>
                        {portalLink ? (
                            <AppLink className="btn btn-sm" to={portalLink}>
                                {user?.is_staff ? "Admin panel" : "My portal"}
                            </AppLink>
                        ) : (
                            <>
                                <AppLink className="btn btn-ghost btn-sm" to="/login">
                                    {APP === "admin" ? "Staff sign in" : "Sign in"}
                                </AppLink>
                                {APP !== "admin" && (
                                    <AppLink className="btn btn-sm hide-sm" to="/register">
                                        Request access
                                    </AppLink>
                                )}
                            </>
                        )}
                        <button className="btn btn-ghost btn-icon mobile-toggle" onClick={() => setOpen((o) => !o)} aria-label="Menu" aria-expanded={open}>
                            <Icon name="menu" />
                        </button>
                    </div>
                </div>
            </header>
            <main>
                <Outlet />
            </main>
            <SiteFooter />
        </>
    )
}
