import React, { useEffect, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { api, qs } from "../../lib/api.ts"
import { useAuth } from "../../lib/auth.tsx"
import { fmtDate, fmtNum } from "../../lib/format.ts"
import { Alert, Empty, Icon, Loading, PageHead, Pagination, StatusBadge, useAsync } from "../../components/ui.tsx"
import "./ops.css"
import type { Rec } from "../../types.ts"

const FILTER_KEYS = ["status", "q", "order_number", "style", "category", "buyer_id", "date_from", "date_to"]

export default function Orders() {
    const { can } = useAuth()
    const nav = useNavigate()
    const [params, setParams] = useSearchParams()
    const filters = Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) || ""]))
    const page = Number(params.get("page")) || 1
    const [draft, setDraft] = useState(filters)
    useEffect(() => { setDraft(filters) }, [params.toString()]) // eslint-disable-line react-hooks/exhaustive-deps

    const { data, error, loading } = useAsync(() => api.get("/admin/orders", { ...filters, page }), [params.toString()])
    const { data: cats } = useAsync(() => api.get("/public/categories"), [])
    const { data: buyers } = useAsync(() => (can("buyers.view") || can("buyers.manage") ? api.get("/admin/buyers") : Promise.resolve(null)), [])

    const apply = (next: Record<string, string>) => {
        const p: Record<string, string> = {}
        for (const [k, v] of Object.entries(next)) if (v) p[k] = v
        setParams(p)
    }
    const setStatus = (s: string) => apply({ ...filters, status: s })
    const exportUrl = `/api/admin/orders/export${qs(filters)}`
    const totalAll = data ? Object.values<number>(data.counts).reduce((a, b) => a + b, 0) : 0

    return (
        <div>
            <PageHead
                eyebrow="Buyers & orders"
                title="Orders"
                subtitle="Submitted buyer orders. Drafts stay private to the buyer until they submit."
                actions={
                    can("orders.export") && (
                        <a className="btn btn-secondary" href={exportUrl}>
                            <Icon name="download" size={16} /> Export CSV
                        </a>
                    )
                }
            />
            <div className="row-wrap mb-4">
                <button className="chip" aria-pressed={!filters.status} onClick={() => setStatus("")}>
                    All <span className="muted">{totalAll}</span>
                </button>
                {data?.statuses.map((s: Rec) => (
                    <button key={s.key} className="chip" aria-pressed={filters.status === s.key} onClick={() => setStatus(s.key)}>
                        {s.label} <span style={{ opacity: 0.7 }}>{data.counts[s.key] || 0}</span>
                    </button>
                ))}
            </div>
            <form
                className="panel mb-4"
                onSubmit={(e) => {
                    e.preventDefault()
                    apply(draft)
                }}
            >
                <div className="filters-grid">
                    <input className="input" placeholder="Search order, buyer, style…" value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} aria-label="Search" />
                    <input className="input" placeholder="Order number" value={draft.order_number} onChange={(e) => setDraft({ ...draft, order_number: e.target.value })} aria-label="Order number" />
                    <input className="input" placeholder="Style number" value={draft.style} onChange={(e) => setDraft({ ...draft, style: e.target.value })} aria-label="Style number" />
                    <select className="select" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} aria-label="Category">
                        <option value="">All categories</option>
                        {cats?.categories.map((c: Rec) => (
                            <option key={c.id} value={c.name}>
                                {c.name}
                            </option>
                        ))}
                    </select>
                    {buyers && (
                        <select className="select" value={draft.buyer_id} onChange={(e) => setDraft({ ...draft, buyer_id: e.target.value })} aria-label="Buyer">
                            <option value="">All buyers</option>
                            {buyers.items.map((b: Rec) => (
                                <option key={b.id} value={b.id}>
                                    {b.company_name}
                                </option>
                            ))}
                        </select>
                    )}
                    <label className="field">
                        <span className="tiny muted">Submitted from</span>
                        <input className="input" type="date" value={draft.date_from} onChange={(e) => setDraft({ ...draft, date_from: e.target.value })} />
                    </label>
                    <label className="field">
                        <span className="tiny muted">Submitted to</span>
                        <input className="input" type="date" value={draft.date_to} onChange={(e) => setDraft({ ...draft, date_to: e.target.value })} />
                    </label>
                </div>
                <div className="row">
                    <button className="btn btn-sm" type="submit">
                        Apply filters
                    </button>
                    <button className="btn btn-ghost btn-sm" type="button" onClick={() => setParams({})}>
                        Clear
                    </button>
                </div>
            </form>
            <Alert tone="error">{error?.message}</Alert>
            {loading && !data ? (
                <Loading />
            ) : !data?.items.length ? (
                <Empty title="No orders match these filters" />
            ) : (
                <>
                    <div className="small muted mb-2">
                        {data.total} order{data.total === 1 ? "" : "s"}
                    </div>
                    <div className="table-wrap">
                        <table className="table">
                            <thead>
                                <tr>
                                    <th>Order</th>
                                    <th>Buyer</th>
                                    <th>Styles</th>
                                    <th className="right">Pieces</th>
                                    <th>Status</th>
                                    <th>Submitted</th>
                                    <th>Updated</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.items.map((o: Rec) => (
                                    <tr key={o.id} className="clickable" onClick={() => nav(`/admin/orders/${o.id}`)}>
                                        <td>
                                            <a className="style-no" href={`/admin/orders/${o.id}`} onClick={(e) => e.preventDefault()}>
                                                {o.order_number}
                                            </a>
                                        </td>
                                        <td>
                                            <div>{o.company_name}</div>
                                            <div className="tiny muted">{o.country}</div>
                                        </td>
                                        <td className="small" style={{ maxWidth: 260 }}>
                                            <div className="truncate" title={o.styles}>
                                                {o.styles}
                                            </div>
                                            <div className="tiny muted">{o.total_styles} style{o.total_styles === 1 ? "" : "s"}</div>
                                        </td>
                                        <td className="right num">{fmtNum(o.total_quantity)}</td>
                                        <td>
                                            <StatusBadge status={o.status} />
                                        </td>
                                        <td className="small">{fmtDate(o.submitted_at)}</td>
                                        <td className="small muted">{fmtDate(o.updated_at)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <Pagination page={data.page} pages={data.pages} onPage={(p) => setParams({ ...Object.fromEntries(params), page: String(p) })} />
                </>
            )}
        </div>
    )
}
