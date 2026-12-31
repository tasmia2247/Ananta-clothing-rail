import { useState } from "react"
import type { FormEvent } from "react"
import type { Rec } from "../../types.ts"
import { Link, useParams } from "react-router-dom"
import { api, openPdf } from "../../lib/api.ts"
import { useAuth } from "../../lib/auth.tsx"
import { fmtDate, fmtNum, ORDER_STATUS } from "../../lib/format.ts"
import { Alert, Badge, Field, Icon, Loading, PageHead, StatusBadge, Swatch, Toggle, useAsync } from "../../components/ui.tsx"
import { KV, useAction } from "./common.tsx"

function ItemCard({ it }: { it: Rec }) {
    // One column per size used anywhere in this style, in size order.
    const sizeMap = new Map<string, number>()
    for (const l of it.lines) for (const s of l.sizes) if (!sizeMap.has(s.size_label)) sizeMap.set(s.size_label, s.size_order)
    const sizes = [...sizeMap.entries()].sort((a, b) => a[1] - b[1]).map(([label]) => label)
    const colTotal = (label: string) => it.lines.reduce((sum: number, l: Rec) => sum + (l.sizes.find((s: Rec) => s.size_label === label)?.quantity || 0), 0)
    return (
        <div className="ops-item">
            <div className="ops-item-head">
                {it.image_path ? <img src={it.image_path} alt={it.product_name} /> : <div className="ph" />}
                <div className="grow">
                    <div className="row-wrap" style={{ "--gap": "8px" }}>
                        <span className="style-no">{it.style_number}</span>
                        {!it.product_exists && <Badge tone="warning">No longer in catalog</Badge>}
                        {it.product_exists && it.product_id && (
                            <Link className="tiny link" to={`/admin/products/${it.product_id}`}>
                                Open product
                            </Link>
                        )}
                    </div>
                    <div className="strong">{it.product_name}</div>
                    <div className="small muted">
                        {it.category_name}
                        {it.subcategory_name ? ` · ${it.subcategory_name}` : ""} · MOQ {fmtNum(it.moq)} per style
                        {it.moq_per_colour ? `, ${fmtNum(it.moq_per_colour)} per colour` : ""}
                    </div>
                    {it.remarks && (
                        <div className="small mt-2">
                            <span className="muted">Style remarks: </span>
                            {it.remarks}
                        </div>
                    )}
                    {it.reference_image_path && (
                        <a className="small link mt-1" href={it.reference_image_path} target="_blank" rel="noreferrer" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                            <Icon name="image" size={14} /> Reference image
                        </a>
                    )}
                </div>
                <div className="right">
                    <div className="tiny muted">Style total</div>
                    <div className="strong num" style={{ fontSize: 18 }}>
                        {fmtNum(it.total_quantity)}
                    </div>
                </div>
            </div>
            <div style={{ overflowX: "auto" }}>
                <table className="ops-qty">
                    <thead>
                        <tr>
                            <th className="l">Colour</th>
                            <th className="l">Fabric</th>
                            {sizes.map((s) => (
                                <th key={s}>{s}</th>
                            ))}
                            <th>Total</th>
                        </tr>
                    </thead>
                    <tbody>
                        {it.lines.map((l: Rec) => (
                            <tr key={l.id}>
                                <td className="l">
                                    <div className="row" style={{ "--gap": "8px" }}>
                                        <Swatch hex={l.hex} size="sm" />
                                        <div>
                                            <div>
                                                {l.colour_name} <span className="tiny muted">{l.colour_code}</span>
                                            </div>
                                            {l.sku && <div className="tiny muted mono">{l.sku}</div>}
                                        </div>
                                    </div>
                                </td>
                                <td className="l small">
                                    {l.fabric ? (
                                        <>
                                            <div>
                                                {l.fabric.fabric_name} <span className="tiny muted">{l.fabric.fabric_code}</span>
                                            </div>
                                            <div className="tiny muted">
                                                {[l.fabric.composition, l.fabric.weight, l.fabric.stretch_type].filter(Boolean).join(" · ")}
                                            </div>
                                        </>
                                    ) : (
                                        <span className="muted">—</span>
                                    )}
                                </td>
                                {sizes.map((s) => (
                                    <td key={s}>{l.sizes.find((x: Rec) => x.size_label === s)?.quantity ?? "—"}</td>
                                ))}
                                <td className="strong">{fmtNum(l.total_quantity)}</td>
                            </tr>
                        ))}
                    </tbody>
                    {it.lines.length > 1 && (
                        <tfoot>
                            <tr>
                                <td className="l" colSpan={2}>
                                    All colours
                                </td>
                                {sizes.map((s) => (
                                    <td key={s}>{fmtNum(colTotal(s))}</td>
                                ))}
                                <td>{fmtNum(it.total_quantity)}</td>
                            </tr>
                        </tfoot>
                    )}
                </table>
            </div>
        </div>
    )
}

export default function OrderDetail() {
    const { id } = useParams()
    const { can } = useAuth()
    const manage = can("orders.manage")
    const { data, error, loading, reload } = useAsync(() => api.get(`/admin/orders/${id}`), [id])
    const [run, busy] = useAction()
    const [status, setStatus] = useState("")
    const [statusNote, setStatusNote] = useState("")
    const [buyerVisible, setBuyerVisible] = useState(true)
    const [note, setNote] = useState("")
    const [noteVis, setNoteVis] = useState("internal")
    const [formErr, setFormErr] = useState("")

    if (loading && !data) return <Loading />
    if (error && !data) return <Alert tone="error">{error.message}</Alert>
    const o = data.order

    const changeStatus = async (e: FormEvent) => {
        e.preventDefault()
        setFormErr("")
        if (!status) return setFormErr("Choose the new status.")
        if (status === "modification_required" && !statusNote.trim()) return setFormErr("Tell the buyer what needs to change.")
        const ok = await run(() => api.post(`/admin/orders/${o.id}/status`, { status, note: statusNote, buyer_visible: buyerVisible }), `Order moved to ${ORDER_STATUS[status].label}. The buyer was notified.`)
        if (ok) {
            setStatus("")
            setStatusNote("")
            reload()
        }
    }
    const addNote = async (e: FormEvent) => {
        e.preventDefault()
        if (!note.trim()) return
        const ok = await run(() => api.post(`/admin/orders/${o.id}/notes`, { body: note, visibility: noteVis }), noteVis === "buyer" ? "Remark sent to the buyer." : "Internal note added.")
        if (ok) {
            setNote("")
            reload()
        }
    }

    return (
        <div>
            <div className="small mb-2">
                <Link to="/admin/orders" className="link">
                    ← All orders
                </Link>
            </div>
            <PageHead
                eyebrow={`Submitted ${fmtDate(o.submitted_at, true)}`}
                title={
                    <span className="row-wrap" style={{ "--gap": "12px" }}>
                        {o.order_number} <StatusBadge status={o.status} />
                    </span>
                }
                subtitle={`${o.total_styles} style${o.total_styles === 1 ? "" : "s"} · ${fmtNum(o.total_quantity)} pieces`}
                actions={
                    <>
                        <button className="btn btn-secondary" onClick={() => openPdf(`/order/${o.id}`)}>
                            <Icon name="download" size={16} /> Buyer PDF
                        </button>
                        <button className="btn btn-secondary" onClick={() => openPdf(`/order/${o.id}?internal=1`)}>
                            <Icon name="file" size={16} /> Internal PDF
                        </button>
                    </>
                }
            />
            <div className="ops-split">
                <div className="stack" style={{ "--gap": "16px" }}>
                    {o.buyer_remarks && (
                        <div className="panel">
                            <div className="eyebrow mb-2">Buyer remarks</div>
                            <p style={{ whiteSpace: "pre-line" }}>{o.buyer_remarks}</p>
                        </div>
                    )}
                    {o.items.map((it: Rec) => (
                        <ItemCard key={it.id} it={it} />
                    ))}
                    <div className="panel row between">
                        <strong>Order total</strong>
                        <strong className="num" style={{ fontSize: 18 }}>
                            {fmtNum(o.total_quantity)} pcs
                        </strong>
                    </div>

                    <div className="panel">
                        <div className="panel-title">
                            <h3>Notes & remarks</h3>
                        </div>
                        {!o.notes.length && <p className="small muted">No notes yet.</p>}
                        <div className="stack" style={{ "--gap": "8px" }}>
                            {o.notes.map((n: Rec) => (
                                <div key={n.id} className={`note ${n.visibility === "buyer" ? "buyer" : ""}`}>
                                    <div className="row between tiny muted mb-2">
                                        <span>
                                            <strong style={{ color: "var(--ink)" }}>{n.author_name || "System"}</strong> {n.author_is_staff ? "(Ananta)" : "(buyer)"}
                                        </span>
                                        <span className="row" style={{ "--gap": "6px" }}>
                                            <Badge tone={n.visibility === "buyer" ? "info" : ""}>{n.visibility === "buyer" ? "Visible to buyer" : "Internal"}</Badge>
                                            {fmtDate(n.created_at, true)}
                                        </span>
                                    </div>
                                    <div className="small" style={{ whiteSpace: "pre-line" }}>
                                        {n.body}
                                    </div>
                                </div>
                            ))}
                        </div>
                        {manage && (
                            <form onSubmit={addNote} className="stack mt-4" style={{ "--gap": "8px" }}>
                                <textarea className="textarea" placeholder="Write a note…" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
                                <div className="row between">
                                    <select className="select" style={{ width: 220 }} value={noteVis} onChange={(e) => setNoteVis(e.target.value)} aria-label="Visibility">
                                        <option value="internal">Internal note (staff only)</option>
                                        <option value="buyer">Remark visible to buyer</option>
                                    </select>
                                    <button className="btn btn-sm" disabled={busy || !note.trim()}>
                                        Add note
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>
                </div>

                <div className="stack" style={{ "--gap": "16px" }}>
                    {manage && (
                        <form className="panel stack" onSubmit={changeStatus}>
                            <h3>Update status</h3>
                            <Field label="New status">
                                <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
                                    <option value="">Choose…</option>
                                    {Object.entries(ORDER_STATUS)
                                        .filter(([k]) => k !== "draft" && k !== o.status)
                                        .map(([k, v]) => (
                                            <option key={k} value={k}>
                                                {v.label}
                                            </option>
                                        ))}
                                </select>
                            </Field>
                            <Field label="Message" hint={status === "modification_required" ? "Required: explain what the buyer must change." : "Optional. Included in the buyer's notification and email."}>
                                <textarea className="textarea" value={statusNote} onChange={(e) => setStatusNote(e.target.value)} />
                            </Field>
                            <Toggle checked={buyerVisible} onChange={setBuyerVisible} label="Message visible to buyer" />
                            <Alert tone="error">{formErr}</Alert>
                            <button className="btn" disabled={busy}>
                                Update status
                            </button>
                        </form>
                    )}
                    <div className="panel">
                        <div className="panel-title">
                            <h3>Buyer</h3>
                            {(can("buyers.view") || can("buyers.manage")) && (
                                <Link className="small link" to={`/admin/buyers/${o.buyer_id}`}>
                                    View buyer
                                </Link>
                            )}
                        </div>
                        <KV label="Company">{o.company_name}</KV>
                        <KV label="Contact">{o.contact_name}</KV>
                        <KV label="Email">
                            <a className="link" href={`mailto:${o.buyer_email}`}>
                                {o.buyer_email}
                            </a>
                        </KV>
                        <KV label="Phone">{o.phone}</KV>
                        <KV label="Location">{[o.city, o.country].filter(Boolean).join(", ")}</KV>
                        <KV label="Address">{o.address}</KV>
                    </div>
                    <div className="panel">
                        <h3 className="mb-4">Status history</h3>
                        <ul className="timeline">
                            {o.history.map((h: Rec) => (
                                <li key={h.id}>
                                    <div className="small strong">{ORDER_STATUS[h.to_status]?.label || h.to_status}</div>
                                    <div className="tiny muted">
                                        {fmtDate(h.created_at, true)} · {h.changed_by_name || "System"}
                                    </div>
                                    {h.note && <div className="small mt-1">{h.note}</div>}
                                </li>
                            ))}
                        </ul>
                        {o.cancel_reason && <Alert tone="warning">Cancellation reason: {o.cancel_reason}</Alert>}
                    </div>
                </div>
            </div>
        </div>
    )
}
