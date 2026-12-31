import { useState } from "react"
import type { FormEvent } from "react"
import type { Rec } from "../../types.ts"
import { useNavigate, useSearchParams } from "react-router-dom"
import { api } from "../../lib/api.ts"
import { useAuth } from "../../lib/auth.tsx"
import { fmtDate } from "../../lib/format.ts"
import { Alert, Badge, Empty, Icon, Loading, Modal, PageHead, SearchBox, StatusBadge, useAsync, useConfirm, useDebounced } from "../../components/ui.tsx"
import { useAction, useForm } from "./common.tsx"
import { BuyerFormFields, actionLabel, actionsFor, buyerStatusAction } from "./buyerShared.tsx"

const STATUSES = [
    ["", "All"],
    ["pending", "Pending"],
    ["active", "Active"],
    ["suspended", "Suspended"],
    ["rejected", "Rejected"],
]

function CreateBuyer({ open, onClose, onCreated, countries }: { open: boolean; onClose: () => void; onCreated: (id: number) => void; countries: string[] }) {
    const [values, set, setValues] = useForm({})
    const [run, busy] = useAction()
    const submit = async (e: FormEvent) => {
        e.preventDefault()
        const r = await run(() => api.post("/admin/buyers", values), "Buyer created. A link to set their password was emailed.")
        if (r) {
            setValues({})
            onCreated(r.id)
        }
    }
    return (
        <Modal
            open={open}
            onClose={onClose}
            title="Add buyer"
            size="lg"
            footer={
                <>
                    <button className="btn btn-secondary" onClick={onClose}>
                        Cancel
                    </button>
                    <button className="btn" form="create-buyer" disabled={busy}>
                        Create buyer
                    </button>
                </>
            }
        >
            <form id="create-buyer" onSubmit={submit}>
                <p className="small muted mb-4">The account is active immediately. The buyer receives an email with a link to choose their password.</p>
                <BuyerFormFields values={values} set={set} countries={countries} />
            </form>
        </Modal>
    )
}

export default function Buyers() {
    const { can } = useAuth()
    const manage = can("buyers.manage")
    const nav = useNavigate()
    const confirm = useConfirm()
    const [run, busy] = useAction()
    const [params, setParams] = useSearchParams()
    const status = params.get("status") || ""
    const [q, setQ] = useState(params.get("q") || "")
    const [country, setCountry] = useState("")
    const dq = useDebounced(q)
    const [creating, setCreating] = useState(false)
    const { data, error, loading, reload } = useAsync(() => api.get("/admin/buyers", { status, q: dq, country }), [status, dq, country])
    const total = data ? Object.values<number>(data.counts).reduce((a, b) => a + b, 0) : 0

    const act = async (b: Rec, action: string) => {
        if (await buyerStatusAction({ buyer: b, action, confirm, run })) reload()
    }

    return (
        <div>
            <PageHead
                eyebrow="Buyers & orders"
                title="Buyers"
                subtitle="Approve registrations, manage buyer companies and account access."
                actions={
                    manage && (
                        <button className="btn" onClick={() => setCreating(true)}>
                            <Icon name="plus" size={16} /> Add buyer
                        </button>
                    )
                }
            />
            <div className="row-wrap mb-4">
                {STATUSES.map(([k, label]) => (
                    <button key={k} className="chip" aria-pressed={status === k} onClick={() => setParams(k ? { status: k } : {})}>
                        {label} <span style={{ opacity: 0.7 }}>{k ? data?.counts[k] || 0 : total}</span>
                    </button>
                ))}
            </div>
            <div className="toolbar">
                <SearchBox value={q} onChange={setQ} placeholder="Search company, contact, email, phone" style={{ width: 340 }} />
                <select className="select" style={{ width: 200 }} value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Country">
                    <option value="">All countries</option>
                    {data?.countries.map((c: string) => (
                        <option key={c}>{c}</option>
                    ))}
                </select>
            </div>
            <Alert tone="error">{error?.message}</Alert>
            {loading && !data ? (
                <Loading />
            ) : !data?.items.length ? (
                <Empty title="No buyers found" />
            ) : (
                <div className="table-wrap">
                    <table className="table">
                        <thead>
                            <tr>
                                <th>Company</th>
                                <th>Contact</th>
                                <th>Country</th>
                                <th>Status</th>
                                <th className="right">Orders</th>
                                <th>Last order</th>
                                <th>Registered</th>
                                {manage && <th />}
                            </tr>
                        </thead>
                        <tbody>
                            {data.items.map((b: Rec) => (
                                <tr key={b.id} className="clickable" onClick={() => nav(`/admin/buyers/${b.id}`)}>
                                    <td>
                                        <div className="strong">{b.company_name}</div>
                                        {b.website && <div className="tiny muted">{b.website}</div>}
                                    </td>
                                    <td>
                                        <div>{b.contact_name}</div>
                                        <div className="tiny muted">
                                            {b.email} {!b.email_verified_at && <Badge tone="warning">Unverified</Badge>}
                                        </div>
                                    </td>
                                    <td className="small">{[b.city, b.country].filter(Boolean).join(", ")}</td>
                                    <td>
                                        <StatusBadge kind="account" status={b.status} />
                                    </td>
                                    <td className="right num">{b.order_count}</td>
                                    <td className="small">{fmtDate(b.last_order_at)}</td>
                                    <td className="small muted">{fmtDate(b.created_at)}</td>
                                    {manage && (
                                        <td className="right" onClick={(e) => e.stopPropagation()}>
                                            <div className="row" style={{ "--gap": "6px", justifyContent: "flex-end" }}>
                                                {actionsFor(b.status).map((a) => (
                                                    <button key={a} className={`btn btn-sm ${a === "reject" || a === "suspend" ? "btn-secondary" : ""}`} disabled={busy} onClick={() => act(b, a)}>
                                                        {actionLabel(a)}
                                                    </button>
                                                ))}
                                            </div>
                                        </td>
                                    )}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            <CreateBuyer open={creating} onClose={() => setCreating(false)} countries={data?.countries || []} onCreated={(id) => nav(`/admin/buyers/${id}`)} />
        </div>
    )
}
