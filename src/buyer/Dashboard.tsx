import { useState, type ReactNode } from "react"
import { Link, useNavigate } from "react-router-dom"
import ProductRail from "../components/ProductRail.tsx"
import { api, errorText } from "../lib/api.ts"
import { useAuth } from "../lib/auth.tsx"
import { fmtDate, ORDER_STATUS } from "../lib/format.ts"
import { Alert, Icon, Img, Loading, SearchBox, StatusBadge, useAsync } from "../components/ui.tsx"
import ProductCard from "../components/ProductCard.tsx"
import { toRailItems } from "../public/site.tsx"
import { useWishlist } from "./common.tsx"
import type { Rec } from "../types.ts"
import "./buyer.css"

interface StripProps {
    title: ReactNode
    items?: Rec[]
    link?: string
    onToggleSave: (p: Rec) => void
    empty?: ReactNode
}
function Strip({ title, items, link, onToggleSave, empty }: StripProps) {
    if (!items?.length && !empty) return null
    return (
        <section className="mt-8">
            <div className="row between mb-4">
                <h2>{title}</h2>
                {link && (
                    <Link to={link} className="small link">
                        View all <Icon name="chevronRight" size={12} />
                    </Link>
                )}
            </div>
            {items?.length ? (
                <div className="b-strip">
                    {items.map((p: Rec) => (
                        <ProductCard key={p.id} p={p} onToggleSave={onToggleSave} showFabrics={false} />
                    ))}
                </div>
            ) : (
                <p className="small muted">{empty}</p>
            )}
        </section>
    )
}

export default function Dashboard() {
    const { user } = useAuth()
    const nav = useNavigate()
    const [q, setQ] = useState("")
    const { data, error, loading, setData } = useAsync(() => api.get("/buyer/dashboard"), [])
    const home = useAsync(() => api.get("/public/home"), [])
    const cats = useAsync(() => api.get("/public/categories").then((d) => d.categories), [])
    const savedIds = new Set(data?.saved.map((p: Rec) => p.id) || [])
    const mark = (list: Rec[] | undefined) => list?.map((p) => ({ ...p, saved: savedIds.has(p.id) }))
    const toggleSave = useWishlist((p, saved) =>
        setData((d: Rec) => ({ ...d, saved: saved ? [{ ...p, saved: true }, ...d.saved] : d.saved.filter((x: Rec) => x.id !== p.id) }))
    )

    if (loading && !data) return <Loading />
    if (error) return <Alert tone="error">{errorText(error)}</Alert>
    const rail = toRailItems(home.data?.featured || [], { linkBase: "/portal/styles" })
    const counts: Record<string, number> = data.status_counts || {}
    const openOrders = ["submitted", "under_review", "approved", "confirmed", "in_production"].reduce((n, s) => n + (counts[s] || 0), 0)
    const actionNeeded = counts.modification_required || 0

    return (
        <div>
            <section className="b-hero">
                <div>
                    <div className="eyebrow mb-2">Buyer portal</div>
                    <h1>Welcome back, {user?.name?.split(" ")[0]}</h1>
                    <p className="muted mt-2">{user?.buyer?.company_name} · browse current styles, build collections and place orders with Ananta.</p>
                    <SearchBox
                        value={q}
                        onChange={setQ}
                        placeholder="Quick search: style no., name, fabric or colour"
                        onSubmit={(v) => nav(`/portal/catalog?q=${encodeURIComponent(v.trim())}`)}
                        style={{ marginTop: 18, maxWidth: 480 }}
                    />
                </div>
                <div className="grid grid-2" style={{ "--gap": "10px" }}>
                    <Link to="/portal/cart" className="stat" style={{ textDecoration: "none", color: "inherit" }}>
                        <div className="eyebrow">Order cart</div>
                        <div className="v">{data.cart.total_styles}</div>
                        <div className="tiny muted">{data.cart.total_quantity.toLocaleString()} pcs</div>
                    </Link>
                    <Link to="/portal/orders" className="stat" style={{ textDecoration: "none", color: "inherit" }}>
                        <div className="eyebrow">Open orders</div>
                        <div className="v">{openOrders}</div>
                        <div className="tiny muted">{counts.draft || 0} drafts saved</div>
                    </Link>
                    <Link to="/portal/orders?status=modification_required" className="stat" style={{ textDecoration: "none", color: "inherit", borderColor: actionNeeded ? "var(--warning)" : undefined }}>
                        <div className="eyebrow">Needs your action</div>
                        <div className="v" style={{ color: actionNeeded ? "var(--warning)" : undefined }}>
                            {actionNeeded}
                        </div>
                        <div className="tiny muted">modification requested</div>
                    </Link>
                    <Link to="/portal/wishlist" className="stat" style={{ textDecoration: "none", color: "inherit" }}>
                        <div className="eyebrow">Saved styles</div>
                        <div className="v">{data.saved.length}</div>
                        <div className="tiny muted">{data.collections.length} collection boards</div>
                    </Link>
                </div>
            </section>

            {rail.length > 0 && (
                <section className="mt-8 b-rail">
                    <ProductRail
                        autoplay
                        interval={3200}
                        theme="light"
                        hanger="wood"
                        eyebrow={`Featured · ${rail.length} styles on the rail`}
                        heading="This season's featured styles."
                        caption="Brush along the rail, slide a hanger, lift a piece to see the back."
                        buttonText="Open the catalog"
                        buttonLink="/portal/catalog?sort=newest"
                        items={rail}
                        labels={{ back: "Back", close: "Close", front: "Front", show: "Show" }}
                        style={{ width: "100%", height: "100%" }}
                    />
                </section>
            )}

            <section className="mt-8">
                <div className="row between mb-4">
                    <h2>Product categories</h2>
                    <Link to="/portal/catalog" className="small link">
                        All styles <Icon name="chevronRight" size={12} />
                    </Link>
                </div>
                <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", "--gap": "14px" }}>
                    {(cats.data || []).map((c: Rec) => (
                        <Link key={c.id} to={`/portal/catalog/${c.slug}`} className="b-cat-tile">
                            {c.image_path && <img src={c.image_path} alt="" loading="lazy" />}
                            <span className="b-cat-label">
                                <strong>{c.name}</strong>
                                <span className="tiny muted" style={{ display: "block" }}>
                                    {c.product_count} styles · {c.subcategories.length} subcategories
                                </span>
                            </span>
                        </Link>
                    ))}
                </div>
            </section>

            {data.latest_collections?.length > 0 && (
                <section className="mt-8">
                    <h2 className="mb-4">Latest collections</h2>
                    <div className="grid grid-3">
                        {data.latest_collections.map((c: Rec) => (
                            <Link key={c.id} to={c.link?.startsWith("/") ? (c.link.startsWith("/portal") ? c.link : `/portal${c.link}`) : "/portal/catalog"} className="card card-pad beige" style={{ textDecoration: "none", color: "inherit" }}>
                                {c.image_path && <Img src={c.image_path} alt="" style={{ width: "100%", height: 140, objectFit: "cover", borderRadius: 8, marginBottom: 12 }} />}
                                <div className="eyebrow">{c.subtitle}</div>
                                <h3 className="mt-1">{c.title}</h3>
                                {c.body && <p className="small muted mt-2">{c.body}</p>}
                                {c.link_text && <span className="small link mt-2" style={{ display: "inline-block" }}>{c.link_text} →</span>}
                            </Link>
                        ))}
                    </div>
                </section>
            )}

            <Strip title="New arrivals" items={mark(data.new_arrivals)} link="/portal/catalog?sort=newest" onToggleSave={toggleSave} />
            <Strip title="Recently added" items={mark(data.recently_added)} link="/portal/catalog?sort=newest" onToggleSave={toggleSave} />
            <Strip title="Popular with buyers" items={mark(data.popular)} link="/portal/catalog?sort=popular" onToggleSave={toggleSave} />
            <Strip title="Your saved styles" items={data.saved.map((p: Rec) => ({ ...p, saved: true }))} link="/portal/wishlist" onToggleSave={toggleSave} empty="Tap the heart on any style to save it here." />

            <div className="grid grid-2 mt-8">
                <section className="panel">
                    <div className="panel-title">
                        <h3>Recent orders</h3>
                        <Link to="/portal/orders" className="small link">
                            All orders
                        </Link>
                    </div>
                    {data.recent_orders.length === 0 ? (
                        <p className="small muted">No orders yet. Add styles to your cart from the catalog.</p>
                    ) : (
                        <div className="stack" style={{ "--gap": "0" }}>
                            {data.recent_orders.map((o: Rec) => (
                                <Link key={o.id} to={`/portal/orders/${o.id}`} className="row between" style={{ padding: "10px 0", borderBottom: "1px solid var(--grey-100)", textDecoration: "none", color: "inherit" }}>
                                    <div style={{ minWidth: 0 }}>
                                        <div className="strong small">{o.order_number || o.title || "Draft"}</div>
                                        <div className="tiny muted">
                                            {o.total_styles} styles · {o.total_quantity.toLocaleString()} pcs · {fmtDate(o.submitted_at || o.updated_at)}
                                        </div>
                                    </div>
                                    <StatusBadge status={o.status} />
                                </Link>
                            ))}
                        </div>
                    )}
                    {Object.keys(counts).length > 0 && (
                        <div className="row-wrap mt-4" style={{ "--gap": "6px" }}>
                            {Object.entries(counts).map(([s, n]) => (
                                <Link key={s} to={`/portal/orders?status=${s}`} className="chip">
                                    {ORDER_STATUS[s]?.label || s} <strong>{n}</strong>
                                </Link>
                            ))}
                        </div>
                    )}
                </section>
                <section className="panel">
                    <div className="panel-title">
                        <h3>Your collection boards</h3>
                        <Link to="/portal/collections" className="small link">
                            Manage
                        </Link>
                    </div>
                    {data.collections.length === 0 ? (
                        <p className="small muted">Group styles into boards for a season or a customer, then share or order them together.</p>
                    ) : (
                        <div className="grid grid-2" style={{ "--gap": "12px" }}>
                            {data.collections.map((c: Rec) => (
                                <Link key={c.id} to={`/portal/collections/${c.id}`} className="b-board">
                                    <div className="b-board-cover">
                                        {c.cover_image_path || c.auto_cover ? <img src={c.cover_image_path || c.auto_cover} alt="" className={c.cover_image_path ? "" : "contain"} /> : <Icon name="grid" />}
                                    </div>
                                    <div style={{ padding: "8px 10px" }}>
                                        <div className="small strong truncate">{c.name}</div>
                                        <div className="tiny muted">{c.item_count} styles</div>
                                    </div>
                                </Link>
                            ))}
                        </div>
                    )}
                </section>
            </div>
        </div>
    )
}
