import { useEffect, useState } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { api, errorText } from "../lib/api.ts"
import { fmtDate, ORDER_STATUS } from "../lib/format.ts"
import { Alert, Empty, Loading, PageHead, SearchBox, StatusBadge, useAsync, useDebounced } from "../components/ui.tsx"
import type { Rec } from "../types.ts"
import "./buyer.css"

const FILTERS = ["", "draft", "submitted", "under_review", "modification_required", "approved", "confirmed", "in_production", "completed", "rejected", "cancelled"]

export default function Orders() {
    const [sp, setSp] = useSearchParams()
    const nav = useNavigate()
    const status = sp.get("status") || ""
    const [q, setQ] = useState(sp.get("q") || "")
    const dq = useDebounced(q, 300)
    useEffect(() => {
        const next = new URLSearchParams(sp)
        dq ? next.set("q", dq) : next.delete("q")
        setSp(next, { replace: true })
    }, [dq])
    const { data, error, loading } = useAsync(() => api.get("/buyer/orders", { status, q: sp.get("q") || "" }), [status, sp.get("q")])
    const setStatus = (s: string) => {
        const next = new URLSearchParams(sp)
        s ? next.set("status", s) : next.delete("status")
        setSp(next)
    }
    return (
        <div>
            <PageHead
                eyebrow="Orders"
                title="My orders"
                subtitle="Track submitted orders, reopen drafts and respond to modification requests."
                actions={
                    <Link className="btn" to="/portal/cart">
                        Go to order cart
                    </Link>
                }
            />
            <div className="toolbar">
                <SearchBox value={q} onChange={setQ} placeholder="Order no., draft name or style no." style={{ width: "min(320px, 100%)" }} />
            </div>
            <div className="row-wrap mb-4" style={{ "--gap": "6px" }} role="group" aria-label="Filter by status">
                {FILTERS.map((s) => (
                    <button key={s || "all"} className="chip" aria-pressed={status === s} onClick={() => setStatus(s)}>
                        {s ? (s === "draft" ? "Saved drafts" : ORDER_STATUS[s].label) : "All orders"}
                    </button>
                ))}
            </div>
            {error && <Alert tone="error">{errorText(error)}</Alert>}
            {loading && !data ? (
                <Loading />
            ) : !data?.orders.length ? (
                <Empty title={status === "draft" ? "No saved drafts" : "No orders found"}>{status || sp.get("q") ? "Try another filter." : "Orders you submit will appear here."}</Empty>
            ) : (
                <div className="table-wrap">
                    <table className="table">
                        <thead>
                            <tr>
                                <th>Order</th>
                                <th>Status</th>
                                <th className="right">Styles</th>
                                <th className="right">Pieces</th>
                                <th>Submitted</th>
                                <th>Last update</th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.orders.map((o: Rec) => (
                                <tr key={o.id} className="clickable" onClick={() => nav(`/portal/orders/${o.id}`)}>
                                    <td>
                                        <Link to={`/portal/orders/${o.id}`} className="strong" onClick={(e) => e.stopPropagation()}>
                                            {o.order_number || o.title || "Untitled draft"}
                                        </Link>
                                        {o.order_number && o.title && <div className="tiny muted">{o.title}</div>}
                                    </td>
                                    <td>
                                        <StatusBadge status={o.status} />
                                    </td>
                                    <td className="right num">{o.total_styles}</td>
                                    <td className="right num">{o.total_quantity.toLocaleString()}</td>
                                    <td className="small">{fmtDate(o.submitted_at)}</td>
                                    <td className="small muted">{fmtDate(o.updated_at, true)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    )
}
