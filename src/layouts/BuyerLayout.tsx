import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent } from "react"
import { AppLink } from "../lib/apps.tsx"
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom"
import { useAuth } from "../lib/auth.tsx"
import { api } from "../lib/api.ts"
import { Icon } from "../components/ui.tsx"
import NotificationsBell from "../components/NotificationsBell.tsx"
import { SiteFooter } from "./PublicLayout.tsx"
import type { Rec } from "../types.ts"

// Cart summary shared across buyer pages (header badge). Call refreshCart() after cart changes.
export interface CartContext {
    cart: Rec | null
    refreshCart: () => void
}
const CartCtx = createContext<CartContext>({ cart: null, refreshCart: () => {} })
export const useCart = () => useContext(CartCtx)

export default function BuyerLayout() {
    const { user, logout } = useAuth()
    const nav = useNavigate()
    const [cart, setCart] = useState<Rec | null>(null)
    const [cats, setCats] = useState<Rec[]>([])
    const [q, setQ] = useState("")
    const [menu, setMenu] = useState<"cat" | "user" | null>(null)
    const [open, setOpen] = useState(false)
    const ref = useRef<HTMLElement>(null)
    const refreshCart = useCallback(() => api.get("/buyer/cart").then((d) => setCart(d.order)).catch(() => {}), [])
    useEffect(() => {
        refreshCart()
        api.get("/public/categories").then((d) => setCats(d.categories)).catch(() => {})
    }, [refreshCart])
    useEffect(() => {
        const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setMenu(null)
        document.addEventListener("mousedown", close)
        return () => document.removeEventListener("mousedown", close)
    }, [])
    const search = (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        nav(`/portal/catalog?q=${encodeURIComponent(q.trim())}`)
    }
    return (
        <CartCtx.Provider value={{ cart, refreshCart }}>
            <header className="site-header" ref={ref}>
                <div className="container inner">
                    <Link to="/portal" className="brand">
                        <b>Ananta</b>
                        <span className="hide-sm">Buyer Portal</span>
                    </Link>
                    <nav className={`nav primary ${open ? "open" : ""}`} onClick={() => setOpen(false)}>
                        <NavLink to="/portal" end>
                            Dashboard
                        </NavLink>
                        <div className="menu-wrap">
                            <button className="navlink" onClick={(e) => (e.stopPropagation(), setMenu(menu === "cat" ? null : "cat"))} aria-expanded={menu === "cat"}>
                                Catalog <Icon name="chevronDown" size={13} />
                            </button>
                            {menu === "cat" && (
                                <div className="menu" style={{ left: 0, right: "auto" }} onClick={() => setMenu(null)}>
                                    <Link to="/portal/catalog">All styles</Link>
                                    {cats.map((c) => (
                                        <Link key={c.id} to={`/portal/catalog/${c.slug}`}>
                                            {c.name} <span className="tiny muted" style={{ marginLeft: "auto" }}>{c.product_count}</span>
                                        </Link>
                                    ))}
                                </div>
                            )}
                        </div>
                        <NavLink to="/portal/wishlist">Wishlist</NavLink>
                        <NavLink to="/portal/collections">Collections</NavLink>
                        <NavLink to="/portal/orders">Orders</NavLink>
                    </nav>
                    <form onSubmit={search} className="search-input grow hide-sm" style={{ maxWidth: 320, marginLeft: "auto" }} role="search">
                        <Icon name="search" size={16} />
                        <input className="input input-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Style no., name, fabric, colour…" aria-label="Quick style search" />
                    </form>
                    <div className="row" style={{ "--gap": "4px" }}>
                        <Link to="/portal/cart" className="btn btn-ghost btn-icon" style={{ position: "relative" }} aria-label={`Order cart, ${cart?.total_styles || 0} styles`}>
                            <Icon name="cart" />
                            {cart?.total_styles > 0 && (
                                <span className="count-badge" style={{ position: "absolute", top: -2, right: -2, background: "var(--navy)" }}>
                                    {cart!.total_styles}
                                </span>
                            )}
                        </Link>
                        <NotificationsBell />
                        <div className="menu-wrap">
                            <button className="btn btn-ghost btn-icon" onClick={() => setMenu(menu === "user" ? null : "user")} aria-label="Account menu" aria-expanded={menu === "user"}>
                                <Icon name="user" />
                            </button>
                            {menu === "user" && (
                                <div className="menu" onClick={() => setMenu(null)}>
                                    <div style={{ padding: "8px 10px" }}>
                                        <div className="strong small">{user?.name}</div>
                                        <div className="tiny muted">{user?.buyer?.company_name}</div>
                                    </div>
                                    <hr className="divider" style={{ margin: "4px 0" }} />
                                    <Link to="/portal/account">
                                        <Icon name="user" size={16} /> Account & company
                                    </Link>
                                    <Link to="/portal/orders?status=draft">
                                        <Icon name="file" size={16} /> Saved drafts
                                    </Link>
                                    <AppLink to="/" app="site">
                                        <Icon name="home" size={16} /> Public website
                                    </AppLink>
                                    <button onClick={() => logout().then(() => nav("/login"))}>
                                        <Icon name="logout" size={16} /> Sign out
                                    </button>
                                </div>
                            )}
                        </div>
                        <button className="btn btn-ghost btn-icon mobile-toggle" onClick={() => setOpen((o) => !o)} aria-label="Menu" aria-expanded={open}>
                            <Icon name="menu" />
                        </button>
                    </div>
                </div>
            </header>
            <main className="container" style={{ paddingTop: 28, paddingBottom: 20, minHeight: "70vh" }}>
                <Outlet />
            </main>
            <SiteFooter />
        </CartCtx.Provider>
    )
}
