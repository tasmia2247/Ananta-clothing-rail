import { useState } from "react"
import type { ReactNode } from "react"
import type { Rec } from "../../types.ts"
import { Link } from "react-router-dom"
import { api } from "../../lib/api.ts"
import { fmtDate, fmtNum } from "../../lib/format.ts"
import { Alert, Empty, Img, Loading, PageHead, StatusBadge, useAsync } from "../../components/ui.tsx"
import { useAuth } from "../../lib/auth.tsx"
import "./catalog.css"

// ---------- charts (single series, slot-1 blue, light surface) ----------
interface Datum {
    label: string
    value: number
    extra?: string
}
interface TipState {
    x: number
    y: number
    label: string
    value: string
    extra?: string
}

const compact = (n: number) => (n >= 10000 ? `${Math.round(n / 1000)}K` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K` : String(n))
function niceMax(v: number) {
    if (v <= 0) return 1
    const p = Math.pow(10, Math.floor(Math.log10(v)))
    const m = [1, 2, 2.5, 5, 10].find((x) => x * p >= v)
    return m! * p
}
/** Rounded-end bar path: 4px radius at the data end, square at the baseline. */
function hBarPath(x: number, y: number, w: number, h: number, r = 4) {
    if (w <= 0) return ""
    r = Math.min(r, w, h / 2)
    return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`
}
function vBarPath(x: number, y: number, w: number, h: number, r = 4) {
    if (h <= 0) return ""
    r = Math.min(r, h, w / 2)
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}

function ChartCard({ title, subtitle, table, children }: { title: string; subtitle?: string; table: ReactNode; children: ReactNode }) {
    const [showTable, setShowTable] = useState(false)
    return (
        <div className="panel viz-root">
            <div className="panel-title">
                <div>
                    <h3>{title}</h3>
                    {subtitle && <div className="small muted">{subtitle}</div>}
                </div>
                <button className="btn btn-ghost btn-sm" onClick={() => setShowTable((s) => !s)} aria-pressed={showTable}>
                    {showTable ? "Show chart" : "Show table"}
                </button>
            </div>
            {showTable ? table : children}
        </div>
    )
}

function Tip({ tip }: { tip: TipState | null }) {
    if (!tip) return null
    return (
        <div className="chart-tip" style={{ left: tip.x, top: tip.y }}>
            {tip.label}: <b>{tip.value}</b>
            {tip.extra && <div style={{ opacity: 0.8 }}>{tip.extra}</div>}
        </div>
    )
}

/** Horizontal bars. data: [{ label, value, extra? }] */
function HBarChart({ data, unit = "" }: { data: Datum[]; unit?: string }) {
    const [tip, setTip] = useState<TipState | null>(null)
    const labelW = 150
    const W = 560
    const row = 30
    const barH = 18
    const H = data.length * row + 8
    const max = niceMax(Math.max(...data.map((d) => d.value), 0))
    const plotW = W - labelW - 50
    if (!data.length) return <Empty>No data yet.</Empty>
    return (
        <div className="chart">
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={data.map((d) => `${d.label} ${d.value}`).join(", ")}>
                <line x1={labelW} x2={labelW} y1={0} y2={H - 4} stroke="var(--grid)" strokeWidth="1" />
                {data.map((d, i) => {
                    const y = i * row + (row - barH) / 2
                    const w = (d.value / max) * plotW
                    return (
                        <g
                            key={d.label}
                            onMouseMove={(e) => {
                                const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect()
                                setTip({ x: e.clientX - box.left, y: e.clientY - box.top, label: d.label, value: `${fmtNum(d.value)}${unit}`, extra: d.extra })
                            }}
                            onMouseLeave={() => setTip(null)}
                        >
                            <rect className="hit" x={0} y={i * row} width={W} height={row} />
                            <text className="tick" x={labelW - 10} y={y + barH / 2 + 4} textAnchor="end">
                                {d.label.length > 22 ? d.label.slice(0, 21) + "…" : d.label}
                            </text>
                            <path className="bar" d={hBarPath(labelW, y, Math.max(w, d.value ? 2 : 0), barH)} />
                            <text className="val" x={labelW + w + 6} y={y + barH / 2 + 4}>
                                {fmtNum(d.value)}
                            </text>
                        </g>
                    )
                })}
            </svg>
            <Tip tip={tip} />
        </div>
    )
}

/** Vertical columns over time. data: [{ label, value }] */
function ColumnChart({ data, unit = "" }: { data: Datum[]; unit?: string }) {
    const [tip, setTip] = useState<TipState | null>(null)
    const W = 420
    const H = 190
    const padL = 40
    const padB = 24
    const padT = 18
    const plotH = H - padB - padT
    const max = niceMax(Math.max(...data.map((d) => d.value), 0))
    const band = (W - padL) / data.length
    const bw = Math.min(24, band * 0.5)
    const ticks = [0, max / 2, max]
    return (
        <div className="chart">
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={data.map((d) => `${d.label} ${d.value}`).join(", ")}>
                {ticks.map((t) => {
                    const y = padT + plotH - (t / max) * plotH
                    return (
                        <g key={t}>
                            <line x1={padL} x2={W} y1={y} y2={y} stroke="var(--grid)" strokeWidth="1" />
                            <text className="tick" x={padL - 8} y={y + 4} textAnchor="end">
                                {compact(t)}
                            </text>
                        </g>
                    )
                })}
                {data.map((d, i) => {
                    const h = (d.value / max) * plotH
                    const x = padL + i * band + (band - bw) / 2
                    const y = padT + plotH - h
                    return (
                        <g
                            key={d.label}
                            onMouseMove={(e) => {
                                const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect()
                                setTip({ x: e.clientX - box.left, y: e.clientY - box.top, label: d.label, value: `${fmtNum(d.value)}${unit}` })
                            }}
                            onMouseLeave={() => setTip(null)}
                        >
                            <rect className="hit" x={padL + i * band} y={padT} width={band} height={plotH + padB} />
                            <path className="bar" d={vBarPath(x, y, bw, Math.max(h, d.value ? 2 : 0))} />
                            {i === data.length - 1 && d.value > 0 && (
                                <text className="val" x={x + bw / 2} y={y - 6} textAnchor="middle">
                                    {fmtNum(d.value)}
                                </text>
                            )}
                            <text className="tick" x={x + bw / 2} y={H - 6} textAnchor="middle">
                                {d.label}
                            </text>
                        </g>
                    )
                })}
            </svg>
            <Tip tip={tip} />
        </div>
    )
}

const DataTable = ({ cols, rows }: { cols: string[]; rows: (string | number)[][] }) => (
    <table className="viz-table">
        <thead>
            <tr>
                {cols.map((c, i) => (
                    <th key={c} className={i ? "n" : ""}>
                        {c}
                    </th>
                ))}
            </tr>
        </thead>
        <tbody>
            {rows.map((r, i) => (
                <tr key={i}>
                    {r.map((v, j) => (
                        <td key={j} className={j ? "n" : ""}>
                            {j ? fmtNum(v) : v}
                        </td>
                    ))}
                </tr>
            ))}
        </tbody>
    </table>
)

const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })

function Stat({ label, value, to }: { label: string; value: number; to?: string | null }) {
    const inner = (
        <>
            <div className="small muted">{label}</div>
            <div className="v">{fmtNum(value)}</div>
        </>
    )
    return to ? (
        <Link to={to} className="stat" style={{ textDecoration: "none", color: "inherit" }}>
            {inner}
        </Link>
    ) : (
        <div className="stat">{inner}</div>
    )
}

export default function Dashboard() {
    const { user, can } = useAuth()
    const { data, error, loading } = useAsync(() => api.get("/admin/dashboard"), [])
    if (loading && !data) return <Loading />
    if (error) return <Alert tone="error">{error.message}</Alert>
    const s = data.stats
    const statusData: Datum[] = data.by_status.map((x: Rec) => ({ label: x.label || x.status, value: x.n })).sort((a: Datum, b: Datum) => b.value - a.value)
    const monthlyOrders: Datum[] = data.monthly.map((m: Rec) => ({ label: monthLabel(m.month), value: m.orders }))
    const monthlyPieces: Datum[] = data.monthly.map((m: Rec) => ({ label: monthLabel(m.month), value: m.pieces }))
    const catData: Datum[] = data.by_category.map((c: Rec) => ({ label: c.name, value: c.pieces, extra: `${c.styles} style${c.styles === 1 ? "" : "s"}` }))
    return (
        <>
            <PageHead eyebrow="Overview" title={`Welcome back, ${user?.name?.split(" ")[0] || ""}`} subtitle="Catalog, buyers and orders at a glance." />
            <div className="grid grid-4">
                <Stat label="Active styles" value={s.active_styles} to={can("products.manage") ? "/admin/products" : null} />
                <Stat label="Total products" value={s.total_products} to={can("products.manage") ? "/admin/products" : null} />
                <Stat label="Categories" value={s.total_categories} to={can("categories.manage") ? "/admin/categories" : null} />
                <Stat label="Total orders" value={s.total_orders} to={can("orders.view") || can("orders.manage") ? "/admin/orders" : null} />
                <Stat label="Pending review" value={s.pending_orders} to={can("orders.view") || can("orders.manage") ? "/admin/orders?status=submitted" : null} />
                <Stat label="Approved & in progress" value={s.approved_orders} />
                <Stat label="Pieces on order" value={s.total_pieces} />
                <Stat label="Active buyers" value={s.active_buyers} to={can("buyers.view") || can("buyers.manage") ? "/admin/buyers" : null} />
            </div>
            {s.pending_buyers > 0 && (
                <div className="mt-4">
                    <Alert tone="warning">
                        {s.pending_buyers} buyer registration{s.pending_buyers === 1 ? " is" : "s are"} waiting for approval.{" "}
                        {(can("buyers.manage") || can("buyers.view")) && (
                            <Link to="/admin/buyers?status=pending" className="strong">
                                Review now
                            </Link>
                        )}
                    </Alert>
                </div>
            )}
            <div className="grid grid-2 mt-6">
                <ChartCard title="Orders per month" subtitle="Submitted orders, last 6 months" table={<DataTable cols={["Month", "Orders"]} rows={data.monthly.map((m: Rec) => [m.month, m.orders])} />}>
                    <ColumnChart data={monthlyOrders} />
                </ChartCard>
                <ChartCard title="Pieces per month" subtitle="Total quantity in submitted orders" table={<DataTable cols={["Month", "Pieces"]} rows={data.monthly.map((m: Rec) => [m.month, m.pieces])} />}>
                    <ColumnChart data={monthlyPieces} unit=" pcs" />
                </ChartCard>
                <ChartCard title="Orders by status" subtitle="All non-draft orders" table={<DataTable cols={["Status", "Orders"]} rows={statusData.map((d) => [d.label, d.value])} />}>
                    <HBarChart data={statusData} />
                </ChartCard>
                <ChartCard
                    title="Pieces ordered by category"
                    subtitle="Excludes drafts, cancelled and rejected orders"
                    table={<DataTable cols={["Category", "Pieces", "Styles"]} rows={data.by_category.map((c: Rec) => [c.name, c.pieces, c.styles])} />}
                >
                    <HBarChart data={catData} unit=" pcs" />
                </ChartCard>
            </div>
            <div className="grid grid-2 mt-6">
                <div className="panel">
                    <div className="panel-title">
                        <h3>Recent orders</h3>
                        {(can("orders.view") || can("orders.manage")) && (
                            <Link to="/admin/orders" className="link small">
                                All orders
                            </Link>
                        )}
                    </div>
                    {!data.recent_orders.length ? (
                        <Empty>No orders yet.</Empty>
                    ) : (
                        <table className="table">
                            <tbody>
                                {data.recent_orders.map((o: Rec) => (
                                    <tr key={o.id}>
                                        <td>
                                            {can("orders.view") || can("orders.manage") ? (
                                                <Link to={`/admin/orders/${o.id}`} className="strong" style={{ textDecoration: "none" }}>
                                                    {o.order_number}
                                                </Link>
                                            ) : (
                                                <span className="strong">{o.order_number}</span>
                                            )}
                                            <div className="tiny muted">{o.company_name}</div>
                                        </td>
                                        <td className="num small">
                                            {fmtNum(o.total_quantity)} pcs · {o.total_styles} style{o.total_styles === 1 ? "" : "s"}
                                        </td>
                                        <td>
                                            <StatusBadge status={o.status} />
                                        </td>
                                        <td className="small muted">{fmtDate(o.submitted_at)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
                <div className="stack" style={{ "--gap": "20px" }}>
                    <div className="panel">
                        <div className="panel-title">
                            <h3>Recently added styles</h3>
                            {can("products.manage") && (
                                <Link to="/admin/products/new" className="btn btn-sm">
                                    Add product
                                </Link>
                            )}
                        </div>
                        <div className="stack" style={{ "--gap": "8px" }}>
                            {data.recent_products.map((p: Rec) => (
                                <Link key={p.id} to={can("products.manage") ? `/admin/products/${p.id}` : "#"} className="row" style={{ textDecoration: "none", color: "inherit" }}>
                                    <Img src={p.main_image} className="mini-thumb" fallback="" />
                                    <div className="grow">
                                        <div className="style-no small">{p.style_number}</div>
                                        <div className="small truncate">{p.name}</div>
                                    </div>
                                    <span className="tiny muted">{p.category?.name}</span>
                                    <StatusBadge kind="product" status={p.status} />
                                </Link>
                            ))}
                        </div>
                    </div>
                    <div className="panel">
                        <div className="panel-title">
                            <h3>Pending buyer approvals</h3>
                        </div>
                        {!data.pending_buyers.length ? (
                            <p className="small muted">No buyers waiting.</p>
                        ) : (
                            <div className="stack" style={{ "--gap": "8px" }}>
                                {data.pending_buyers.map((b: Rec) => (
                                    <div key={b.id} className="row between">
                                        <div>
                                            {can("buyers.view") || can("buyers.manage") ? (
                                                <Link to={`/admin/buyers/${b.id}`} className="strong small" style={{ textDecoration: "none" }}>
                                                    {b.company_name}
                                                </Link>
                                            ) : (
                                                <span className="strong small">{b.company_name}</span>
                                            )}
                                            <div className="tiny muted">
                                                {b.contact_name} · {b.country || "—"} · {b.email}
                                            </div>
                                        </div>
                                        <span className={`badge ${b.email_verified_at ? "badge-info" : ""}`}>{b.email_verified_at ? "Email verified" : "Unverified"}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </>
    )
}
