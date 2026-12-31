import { useEffect, useState, type FormEvent } from "react"
import { Link, Navigate, useNavigate, useParams } from "react-router-dom"
import { api, errorText, openPdf } from "../lib/api.ts"
import { fmtDate, ORDER_STATUS } from "../lib/format.ts"
import { Alert, Empty, Icon, Loading, StatusBadge, useAsync, useConfirm, useToast } from "../components/ui.tsx"
import { useCart } from "../layouts/BuyerLayout.tsx"
import OrderItems, { OrderTotals } from "./OrderItems.tsx"
import { ReviewAndSubmit, RemarksEditor } from "./Cart.tsx"
import type { Rec } from "../types.ts"
import "./buyer.css"

export default function OrderDetail() {
    const { id } = useParams()
    const nav = useNavigate()
    const toast = useToast()
    const confirm = useConfirm()
    const { refreshCart } = useCart()
    const { data: order, error, loading, reload } = useAsync(() => api.get(`/buyer/orders/${id}`).then((d) => d.order), [id])
    const [step, setStep] = useState("view")
    const [remarks, setRemarks] = useState("")
    const [note, setNote] = useState("")
    const [busy, setBusy] = useState(false)
    useEffect(() => {
        if (order) setRemarks(order.buyer_remarks || "")
    }, [order?.id])

    if (loading && !order) return <Loading />
    if (error) return <Empty title="Order not found">{errorText(error)}</Empty>
    if (order.is_cart) return <Navigate to="/portal/cart" replace />

    const isDraft = order.status === "draft"
    const needsChanges = order.status === "modification_required"
    const lastRequest = [...order.history].reverse().find((h) => h.to_status === "modification_required")
    const feedback = order.notes.filter((n: Rec) => n.author_is_staff)

    const act = async (fn: () => Promise<unknown>, okMsg?: string) => {
        setBusy(true)
        try {
            await fn()
            if (okMsg) toast.success(okMsg)
        } catch (e) {
            toast.error(errorText(e))
        } finally {
            setBusy(false)
        }
    }
    const cancel = async () => {
        const r = await confirm({
            title: `Cancel ${order.order_number}?`,
            message: "Ananta will be notified. This cannot be undone online.",
            input: "Reason (optional)",
            multiline: true,
            danger: true,
            confirmText: "Cancel order",
        })
        if (r) act(() => api.post(`/buyer/orders/${order.id}/cancel`, { reason: r.value }).then(reload), "Order cancelled")
    }
    const del = async () => {
        if (await confirm({ title: "Delete draft?", message: `“${order.title || "Draft"}” will be deleted permanently.`, danger: true, confirmText: "Delete draft" }))
            act(() => api.del(`/buyer/orders/${order.id}`).then(() => nav("/portal/orders?status=draft")), "Draft deleted")
    }
    const restore = () =>
        act(async () => {
            await api.post(`/buyer/orders/${order.id}/restore`)
            refreshCart()
            nav("/portal/cart")
        }, "Draft moved to your order cart")
    const rename = async () => {
        const r = await confirm({ title: "Rename draft", input: "Draft name", defaultValue: order.title || "", inputRequired: true, confirmText: "Save" })
        if (r) act(() => api.put(`/buyer/orders/${order.id}/remarks`, { buyer_remarks: remarks, title: r.value.trim() }).then(reload))
    }
    const addNote = (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        if (!note.trim()) return
        act(() => api.post(`/buyer/orders/${order.id}/remarks`, { body: note.trim() }).then(() => (setNote(""), reload())), "Remark sent to Ananta")
    }

    const title = order.order_number || order.title || "Draft order"
    return (
        <div>
            <nav className="small muted mb-4" aria-label="Breadcrumb">
                <Link to="/portal/orders">Orders</Link> / <span style={{ color: "var(--ink)" }}>{title}</span>
            </nav>
            <div className="page-head">
                <div>
                    <div className="row" style={{ "--gap": "10px" }}>
                        <h1>{title}</h1>
                        <StatusBadge status={order.status} />
                    </div>
                    <p className="muted mt-1 small">
                        {order.order_number && order.title ? `${order.title} · ` : ""}
                        {order.submitted_at ? `Submitted ${fmtDate(order.submitted_at, true)}` : `Created ${fmtDate(order.created_at, true)}`} · Updated {fmtDate(order.updated_at, true)}
                    </p>
                </div>
                <div className="row-wrap" style={{ "--gap": "8px" }}>
                    <button className="btn btn-secondary" onClick={() => openPdf(`/order/${order.id}`)}>
                        <Icon name="download" size={16} /> PDF summary
                    </button>
                    {isDraft && (
                        <>
                            <button className="btn btn-secondary" onClick={rename} disabled={busy}>
                                <Icon name="edit" size={16} /> Rename
                            </button>
                            <button className="btn btn-secondary" onClick={restore} disabled={busy}>
                                <Icon name="cart" size={16} /> Move to cart
                            </button>
                            <button className="btn btn-ghost" onClick={del} disabled={busy} style={{ color: "var(--danger)" }}>
                                <Icon name="trash" size={16} /> Delete
                            </button>
                        </>
                    )}
                    {order.cancellable && (
                        <button className="btn btn-ghost" style={{ color: "var(--danger)" }} onClick={cancel} disabled={busy}>
                            Cancel order
                        </button>
                    )}
                </div>
            </div>

            {needsChanges && (
                <div className="mb-6">
                    <Alert tone="warning">
                        <strong>Ananta has asked for changes to this order.</strong>
                        {lastRequest?.note && <div className="mt-1">“{lastRequest.note}”</div>}
                        <div className="mt-1">Edit the styles below, then review and resubmit.</div>
                    </Alert>
                </div>
            )}
            {order.status === "rejected" && lastRequestNote(order, "rejected") && (
                <div className="mb-6">
                    <Alert tone="error">Rejected: {lastRequestNote(order, "rejected")}</Alert>
                </div>
            )}
            {order.status === "cancelled" && order.cancel_reason && (
                <div className="mb-6">
                    <Alert>Cancelled: {order.cancel_reason}</Alert>
                </div>
            )}

            {step === "review" ? (
                <ReviewAndSubmit
                    order={order}
                    remarks={remarks}
                    onBack={() => setStep("view")}
                    onSubmitted={(r) => {
                        toast.success(`Order ${r.order_number} ${needsChanges ? "resubmitted" : "submitted"}`)
                        setStep("view")
                        reload()
                    }}
                />
            ) : (
                <div className="b-cart-grid">
                    <div className="stack" style={{ "--gap": "16px" }}>
                        <OrderTotals order={order} />
                        {order.items.length ? <OrderItems order={order} onChange={reload} /> : <Empty title="No styles in this order" />}
                    </div>
                    <aside className="stack b-cart-side" style={{ "--gap": "16px" }}>
                        {order.editable ? (
                            <div className="panel stack">
                                <RemarksEditor order={order} value={remarks} onChange={setRemarks} />
                                <button
                                    className="btn btn-block btn-lg"
                                    disabled={!order.items.length}
                                    onClick={async () => {
                                        await api.put(`/buyer/orders/${order.id}/remarks`, { buyer_remarks: remarks }).catch(() => {})
                                        setStep("review")
                                        window.scrollTo({ top: 0 })
                                    }}
                                >
                                    {needsChanges ? "Review & resubmit" : "Review & submit"} <Icon name="chevronRight" size={16} />
                                </button>
                                {isDraft && <p className="tiny muted">To add more styles, move this draft to your cart, or add styles to the cart and save again.</p>}
                            </div>
                        ) : (
                            order.buyer_remarks && (
                                <div className="panel">
                                    <div className="eyebrow mb-2">Your order remarks</div>
                                    <p className="small" style={{ whiteSpace: "pre-line" }}>
                                        {order.buyer_remarks}
                                    </p>
                                </div>
                            )
                        )}

                        <div className="panel">
                            <h3 className="mb-4">Status history</h3>
                            <ol className="b-timeline">
                                {order.history.map((h: Rec) => (
                                    <li key={h.id}>
                                        <div className="small strong">{ORDER_STATUS[h.to_status]?.label || h.to_status}</div>
                                        <div className="tiny muted">
                                            {fmtDate(h.created_at, true)}
                                            {h.changed_by_name ? ` · ${h.changed_by_name}` : ""}
                                        </div>
                                        {h.note && <div className="small mt-1">{h.note}</div>}
                                    </li>
                                ))}
                                {!order.history.length && <li className="small muted">Not submitted yet.</li>}
                            </ol>
                        </div>

                        {!isDraft && (
                            <div className="panel stack">
                                <h3>Messages & feedback</h3>
                                {order.notes.length === 0 && <p className="small muted">No messages yet.</p>}
                                {order.notes.map((n: Rec) => (
                                    <div key={n.id} className={`b-note ${n.author_is_staff ? "staff" : ""}`}>
                                        <div className="tiny muted">
                                            {n.author_is_staff ? "Ananta" : "You"} · {n.author_name} · {fmtDate(n.created_at, true)}
                                        </div>
                                        <div className="small mt-1" style={{ whiteSpace: "pre-line" }}>
                                            {n.body}
                                        </div>
                                    </div>
                                ))}
                                {feedback.length === 0 && order.notes.length > 0 && <p className="tiny muted">Ananta's replies appear here.</p>}
                                <form onSubmit={addNote} className="stack" style={{ "--gap": "8px" }}>
                                    <textarea className="textarea" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} placeholder="Add a remark or question about this order" aria-label="Add a remark" />
                                    <button className="btn btn-secondary" disabled={busy || !note.trim()}>
                                        <Icon name="mail" size={16} /> Send remark
                                    </button>
                                </form>
                            </div>
                        )}
                    </aside>
                </div>
            )}
        </div>
    )
}

function lastRequestNote(order: Rec, status: string) {
    return [...order.history].reverse().find((h) => h.to_status === status)?.note
}
