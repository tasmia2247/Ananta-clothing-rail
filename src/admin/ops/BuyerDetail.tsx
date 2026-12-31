import { useEffect, useState } from "react"
import type { FormEvent } from "react"
import type { Rec } from "../../types.ts"
import { Link, useNavigate, useParams } from "react-router-dom"
import { api } from "../../lib/api.ts"
import { useAuth } from "../../lib/auth.tsx"
import { fmtDate, fmtNum } from "../../lib/format.ts"
import { Alert, Badge, Loading, PageHead, StatusBadge, useAsync, useConfirm, useToast } from "../../components/ui.tsx"
import { KV, useAction, useForm } from "./common.tsx"
import { BUYER_FIELDS, BuyerFormFields, actionLabel, actionsFor, buyerStatusAction } from "./buyerShared.tsx"

export default function BuyerDetail() {
    const { id } = useParams()
    const nav = useNavigate()
    const { can } = useAuth()
    const manage = can("buyers.manage")
    const confirm = useConfirm()
    const toast = useToast()
    const [run, busy] = useAction()
    const { data, error, loading, reload } = useAsync(() => api.get(`/admin/buyers/${id}`), [id])
    const [values, set, setValues] = useForm({})
    const [editing, setEditing] = useState(false)
    useEffect(() => {
        if (data) setValues(Object.fromEntries([...BUYER_FIELDS.map(([k]) => k), "address", "notes"].map((k) => [k, data.buyer[k] || ""])))
    }, [data]) // eslint-disable-line react-hooks/exhaustive-deps

    if (loading && !data) return <Loading />
    if (error && !data) return <Alert tone="error">{error.message}</Alert>
    const b = data.buyer

    const save = async (e: FormEvent) => {
        e.preventDefault()
        const ok = await run(() => api.put(`/admin/buyers/${b.id}`, values), "Buyer details saved.")
        if (ok) {
            setEditing(false)
            reload()
        }
    }
    const act = async (action: string) => {
        if (await buyerStatusAction({ buyer: b, action, confirm, run })) reload()
    }
    const resetPassword = async () => {
        if (!(await confirm({ title: "Send password reset?", message: `A reset link is emailed to ${b.email}. Their current sessions are signed out.`, confirmText: "Send link" }))) return
        const r = await run(() => api.post(`/admin/buyers/${b.id}/reset-password`))
        if (r) toast.success(r.message)
    }
    const resend = () => run(() => api.post(`/admin/buyers/${b.id}/resend-verification`), `Verification email sent to ${b.email}.`)
    const remove = async () => {
        if (!(await confirm({ title: "Delete buyer?", message: `${b.company_name} and the login ${b.email} are deleted permanently. This cannot be undone.`, danger: true, confirmText: "Delete permanently" }))) return
        if (await run(() => api.del(`/admin/buyers/${b.id}`), "Buyer deleted.")) nav("/admin/buyers")
    }

    return (
        <div>
            <div className="small mb-2">
                <Link to="/admin/buyers" className="link">
                    ← All buyers
                </Link>
            </div>
            <PageHead
                eyebrow={`Registered ${fmtDate(b.created_at)}`}
                title={
                    <span className="row-wrap" style={{ "--gap": "12px" }}>
                        {b.company_name} <StatusBadge kind="account" status={b.status} />
                    </span>
                }
                subtitle={`${b.contact_name}${b.designation ? `, ${b.designation}` : ""} · ${b.email}`}
                actions={
                    manage && (
                        <>
                            {actionsFor(b.status).map((a) => (
                                <button key={a} className={`btn ${a === "reject" || a === "suspend" ? "btn-secondary" : ""}`} disabled={busy} onClick={() => act(a)}>
                                    {actionLabel(a)}
                                </button>
                            ))}
                        </>
                    )
                }
            />
            {b.status === "rejected" && b.rejection_reason && <Alert tone="warning">Rejection reason: {b.rejection_reason}</Alert>}
            <div className="grid grid-4 mb-6 mt-4">
                <div className="stat">
                    <div className="eyebrow">Orders</div>
                    <div className="v">{b.order_count}</div>
                </div>
                <div className="stat">
                    <div className="eyebrow">Pieces ordered</div>
                    <div className="v">{fmtNum(data.stats.pieces)}</div>
                </div>
                <div className="stat">
                    <div className="eyebrow">Wishlist</div>
                    <div className="v">{data.stats.wishlist}</div>
                </div>
                <div className="stat">
                    <div className="eyebrow">Collections</div>
                    <div className="v">{data.stats.collections}</div>
                </div>
            </div>
            <div className="ops-split">
                <div className="stack" style={{ "--gap": "16px" }}>
                    <div className="panel">
                        <div className="panel-title">
                            <h3>Company & contact</h3>
                            {manage && !editing && (
                                <button className="btn btn-secondary btn-sm" onClick={() => setEditing(true)}>
                                    Edit
                                </button>
                            )}
                        </div>
                        {editing ? (
                            <form onSubmit={save}>
                                <BuyerFormFields values={values} set={set} />
                                <div className="row mt-4">
                                    <button className="btn" disabled={busy}>
                                        Save changes
                                    </button>
                                    <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>
                                        Cancel
                                    </button>
                                </div>
                            </form>
                        ) : (
                            <>
                                <KV label="Company">{b.company_name}</KV>
                                <KV label="Contact">{b.contact_name}</KV>
                                <KV label="Designation">{b.designation}</KV>
                                <KV label="Email">
                                    <a className="link" href={`mailto:${b.email}`}>
                                        {b.email}
                                    </a>{" "}
                                    {b.email_verified_at ? <Badge tone="success">Verified</Badge> : <Badge tone="warning">Not verified</Badge>}
                                </KV>
                                <KV label="Phone">{b.phone}</KV>
                                <KV label="Location">{[b.city, b.country].filter(Boolean).join(", ")}</KV>
                                <KV label="Address">{b.address}</KV>
                                <KV label="Website">{b.website}</KV>
                                <KV label="Internal notes">{b.notes}</KV>
                            </>
                        )}
                    </div>
                    <div className="panel">
                        <h3 className="mb-4">Orders</h3>
                        {!data.orders.length ? (
                            <p className="small muted">No submitted orders yet.</p>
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
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {data.orders.map((o: Rec) => (
                                            <tr key={o.id} className={can("orders.view") || can("orders.manage") ? "clickable" : ""} onClick={() => (can("orders.view") || can("orders.manage")) && nav(`/admin/orders/${o.id}`)}>
                                                <td className="style-no">{o.order_number}</td>
                                                <td>
                                                    <StatusBadge status={o.status} />
                                                </td>
                                                <td className="right num">{o.total_styles}</td>
                                                <td className="right num">{fmtNum(o.total_quantity)}</td>
                                                <td className="small">{fmtDate(o.submitted_at)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>
                <div className="stack" style={{ "--gap": "16px" }}>
                    <div className="panel">
                        <h3 className="mb-4">Account</h3>
                        <KV label="Status">
                            <StatusBadge kind="account" status={b.status} />
                        </KV>
                        <KV label="Last sign-in">{fmtDate(b.last_login_at, true)}</KV>
                        <KV label="Approved">{fmtDate(b.approved_at, true)}</KV>
                        {manage && (
                            <div className="stack mt-4" style={{ "--gap": "8px" }}>
                                <button className="btn btn-secondary btn-sm" disabled={busy} onClick={resetPassword}>
                                    Send password reset
                                </button>
                                {!b.email_verified_at && (
                                    <button className="btn btn-secondary btn-sm" disabled={busy} onClick={resend}>
                                        Resend verification email
                                    </button>
                                )}
                                {b.order_count === 0 ? (
                                    <button className="btn btn-danger btn-sm" disabled={busy} onClick={remove}>
                                        Delete buyer
                                    </button>
                                ) : (
                                    <p className="tiny muted">Buyers with orders cannot be deleted; suspend the account to keep the order history.</p>
                                )}
                            </div>
                        )}
                    </div>
                    <div className="panel">
                        <h3 className="mb-4">Activity</h3>
                        {!data.activity.length && <p className="small muted">No recorded activity.</p>}
                        <ul className="timeline">
                            {data.activity.map((a: Rec) => (
                                <li key={a.id}>
                                    <div className="small">{a.summary || a.action}</div>
                                    <div className="tiny muted">{fmtDate(a.created_at, true)}</div>
                                </li>
                            ))}
                        </ul>
                    </div>
                </div>
            </div>
        </div>
    )
}
