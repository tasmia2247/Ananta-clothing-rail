import { useEffect, useState } from "react"
import type { Rec } from "../types.ts"
import { Link, useNavigate } from "react-router-dom"
import { api, errorText } from "../lib/api.ts"
import { Alert, Empty, Icon, Loading, PageHead, useAsync, useConfirm, useToast } from "../components/ui.tsx"
import { useCart } from "../layouts/BuyerLayout.tsx"
import OrderItems, { OrderTotals } from "./OrderItems.tsx"
import { ItemLines } from "./common.tsx"
import "./buyer.css"

/** Shared review/submit step for the cart, drafts and orders sent back for modification. */
export interface ReviewAndSubmitProps {
    order: Rec
    remarks: string
    onBack: () => void
    onSubmitted: (r: Rec) => void
}
export function ReviewAndSubmit({ order, remarks, onBack, onSubmitted }: ReviewAndSubmitProps) {
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<Error | null>(null)
    const warnings: string[] = order.items.flatMap((it: Rec) => it.warnings || [])
    const submit = async () => {
        setBusy(true)
        setError(null)
        try {
            const r = await api.post(`/buyer/orders/${order.id}/submit`, { buyer_remarks: remarks })
            onSubmitted(r)
        } catch (e) {
            setError(e as Error)
        } finally {
            setBusy(false)
        }
    }
    return (
        <div className="stack" style={{ "--gap": "16px" }}>
            <OrderTotals order={order} />
            {warnings.length > 0 && (
                <Alert tone="warning">
                    Some styles need attention before this order can be submitted:
                    <ul>
                        {warnings.map((w, i) => (
                            <li key={i}>{w}</li>
                        ))}
                    </ul>
                </Alert>
            )}
            <div className="table-wrap">
                <table className="table">
                    <thead>
                        <tr>
                            <th>Style</th>
                            <th>Colours, fabrics and sizes</th>
                            <th className="right">Pieces</th>
                        </tr>
                    </thead>
                    <tbody>
                        {order.items.map((it: Rec) => (
                            <tr key={it.id} style={{ verticalAlign: "top" }}>
                                <td style={{ minWidth: 180 }}>
                                    <div className="style-no">{it.style_number}</div>
                                    <div className="small">{it.product_name}</div>
                                    {it.remarks && <div className="tiny muted mt-1">“{it.remarks}”</div>}
                                    {it.reference_image_path && <div className="tiny muted">Reference image attached</div>}
                                </td>
                                <td>
                                    <ItemLines item={it} />
                                </td>
                                <td className="right strong num">{it.total_quantity.toLocaleString()}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {remarks && (
                <div className="panel">
                    <div className="eyebrow mb-2">Order remarks</div>
                    <p style={{ whiteSpace: "pre-line" }}>{remarks}</p>
                </div>
            )}
            {error && <Alert tone="error">{errorText(error)}</Alert>}
            <div className="row" style={{ justifyContent: "flex-end" }}>
                <button className="btn btn-secondary" onClick={onBack}>
                    <Icon name="chevronLeft" size={14} /> Back to edit
                </button>
                <button className="btn btn-lg" onClick={submit} disabled={busy}>
                    <Icon name="check" size={16} /> {busy ? "Submitting…" : order.status === "modification_required" ? "Resubmit order" : "Submit order"}
                </button>
            </div>
            <p className="tiny muted right">Quantities and MOQ are re-checked against the live catalog when you submit. Product details are saved with the order.</p>
        </div>
    )
}

/** Order-level remarks editor that saves on blur. */
export function RemarksEditor({ order, value, onChange }: { order: Rec; value: string; onChange: (value: string) => void }) {
    const toast = useToast()
    const save = async () => {
        if ((order.buyer_remarks || "") === value) return
        try {
            await api.put(`/buyer/orders/${order.id}/remarks`, { buyer_remarks: value })
            order.buyer_remarks = value
        } catch (e) {
            toast.error(errorText(e))
        }
    }
    return (
        <label className="field">
            <span className="label">Order remarks</span>
            <textarea className="textarea" rows={3} value={value} onChange={(e) => onChange(e.target.value)} onBlur={save} maxLength={4000} placeholder="Delivery window, destination, packing, labelling or any other notes for the whole order" />
            <span className="hint">Saved automatically.</span>
        </label>
    )
}

export default function Cart() {
    const nav = useNavigate()
    const toast = useToast()
    const confirm = useConfirm()
    const { refreshCart } = useCart()
    const { data: order, error, loading, reload } = useAsync(() => api.get("/buyer/cart").then((d) => d.order), [])
    const [step, setStep] = useState("edit")
    const [remarks, setRemarks] = useState("")
    useEffect(() => {
        if (order) setRemarks(order.buyer_remarks || "")
    }, [order?.id])
    const changed = () => {
        reload()
        refreshCart()
    }

    if (loading && !order) return <Loading />
    if (error) return <Alert tone="error">{errorText(error)}</Alert>

    const saveDraft = async () => {
        const r = await confirm({ title: "Save as draft", message: "The cart is saved as a draft you can reopen later. Your cart will be empty afterwards.", input: "Draft name", defaultValue: `Draft ${new Date().toISOString().slice(0, 10)}`, confirmText: "Save draft" })
        if (!r) return
        try {
            await api.put(`/buyer/orders/${order.id}/remarks`, { buyer_remarks: remarks })
            const { draft_id } = await api.post("/buyer/cart/save-draft", { title: r.value })
            refreshCart()
            toast.success("Draft saved")
            nav(`/portal/orders/${draft_id}`)
        } catch (e) {
            toast.error(errorText(e))
        }
    }

    const empty = !order.items.length
    return (
        <div>
            <PageHead
                eyebrow="Order cart"
                title={step === "review" ? "Review your order" : "Order cart"}
                subtitle={step === "review" ? "Check every style, colour and size before you submit." : "Configure colours and size quantities for each style, then review and submit."}
                actions={
                    <div className="b-steps">
                        <span className={step === "edit" ? "on" : ""}>1. Configure</span>
                        <Icon name="chevronRight" size={12} />
                        <span className={step === "review" ? "on" : ""}>2. Review & submit</span>
                    </div>
                }
            />
            {empty ? (
                <Empty
                    title="Your order cart is empty"
                    action={
                        <div className="row" style={{ justifyContent: "center" }}>
                            <Link className="btn" to="/portal/catalog">
                                Browse the catalog
                            </Link>
                            <Link className="btn btn-secondary" to="/portal/orders?status=draft">
                                Open a saved draft
                            </Link>
                        </div>
                    }
                >
                    Add styles from the catalog, your wishlist or a collection board.
                </Empty>
            ) : step === "review" ? (
                <ReviewAndSubmit
                    order={order}
                    remarks={remarks}
                    onBack={() => setStep("edit")}
                    onSubmitted={(r) => {
                        refreshCart()
                        toast.success(`Order ${r.order_number} submitted. We will confirm by email.`)
                        nav(`/portal/orders/${r.order_id}`)
                    }}
                />
            ) : (
                <div className="b-cart-grid">
                    <OrderItems order={order} onChange={changed} editable />
                    <aside className="panel stack b-cart-side">
                        <h3>Summary</h3>
                        <div className="row between small">
                            <span className="muted">Styles</span>
                            <strong>{order.total_styles}</strong>
                        </div>
                        <div className="row between small">
                            <span className="muted">Total pieces</span>
                            <strong>{order.total_quantity.toLocaleString()}</strong>
                        </div>
                        {order.items.some((it: Rec) => it.warnings?.length) && <Alert tone="warning">Some styles are not ready yet. See the notes on each style.</Alert>}
                        <RemarksEditor order={order} value={remarks} onChange={setRemarks} />
                        <button className="btn btn-block btn-lg" onClick={async () => {
                            await api.put(`/buyer/orders/${order.id}/remarks`, { buyer_remarks: remarks }).catch(() => {})
                            setStep("review")
                            window.scrollTo({ top: 0 })
                        }}>
                            Review order <Icon name="chevronRight" size={16} />
                        </button>
                        <button className="btn btn-secondary btn-block" onClick={saveDraft}>
                            <Icon name="file" size={16} /> Save as draft
                        </button>
                        <Link to="/portal/catalog" className="small link center">
                            Continue browsing
                        </Link>
                    </aside>
                </div>
            )}
        </div>
    )
}
