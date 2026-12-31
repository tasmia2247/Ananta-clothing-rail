import React, { useEffect, useState } from "react"
import { api } from "../../lib/api.ts"
import { fmtDate } from "../../lib/format.ts"
import { Alert, Badge, Empty, Loading, PageHead, useAsync } from "../../components/ui.tsx"
import { useAction } from "./common.tsx"
import "./ops.css"
import type { Rec } from "../../types.ts"

export default function Settings() {
    const [run, busy] = useAction()
    const { data, error, loading, reload } = useAsync(() => api.get("/admin/settings"), [])
    const { data: outbox, reload: reloadOutbox } = useAsync(() => api.get("/admin/outbox"), [])
    const [cancellable, setCancellable] = useState<string[]>([])
    const [open, setOpen] = useState<number | null>(null)
    useEffect(() => { data && setCancellable(data.buyer_cancellable_statuses) }, [data])

    if (loading && !data) return <Loading />
    const dirty = data && JSON.stringify([...cancellable].sort()) !== JSON.stringify([...data.buyer_cancellable_statuses].sort())
    const save = async () => {
        if (await run(() => api.put("/admin/settings", { buyer_cancellable_statuses: cancellable }), "Settings saved.")) reload()
    }

    return (
        <div>
            <PageHead eyebrow="Administration" title="Settings" subtitle="Order rules and email delivery." />
            <Alert tone="error">{error?.message}</Alert>
            <div className="grid grid-2 mb-6">
                <div className="panel">
                    <h3>Buyer cancellation</h3>
                    <p className="small muted mb-4">Buyers can cancel their own order while it has one of these statuses. Outside them, they must contact Ananta.</p>
                    <div className="stack" style={{ "--gap": "8px" }}>
                        {data?.statuses.map((s: Rec) => (
                            <label key={s.key} className="check">
                                <input type="checkbox" checked={cancellable.includes(s.key)} onChange={(e) => setCancellable(e.target.checked ? [...cancellable, s.key] : cancellable.filter((x) => x !== s.key))} />
                                {s.label}
                            </label>
                        ))}
                    </div>
                    <button className="btn mt-4" disabled={busy || !dirty} onClick={save}>
                        Save
                    </button>
                </div>
                <div className="panel">
                    <h3>Email delivery</h3>
                    <p className="small mt-2">
                        {data?.smtp_configured ? (
                            <>
                                <Badge tone="success">SMTP configured</Badge> Emails are sent through the SMTP server set in the environment and also recorded below.
                            </>
                        ) : (
                            <>
                                <Badge tone="warning">No SMTP server</Badge> Emails are recorded in the outbox below and printed to the server log, but not delivered. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM on the server to send them.
                            </>
                        )}
                    </p>
                </div>
            </div>
            <div className="panel">
                <div className="panel-title">
                    <h3>Email outbox</h3>
                    <button className="btn btn-ghost btn-sm" onClick={reloadOutbox}>
                        Refresh
                    </button>
                </div>
                <p className="small muted mb-4">The latest 100 emails: verification, password reset, approval and order status messages.</p>
                {!outbox ? (
                    <Loading />
                ) : !outbox.items.length ? (
                    <Empty title="No emails yet" />
                ) : (
                    <div className="table-wrap">
                        <table className="table">
                            <thead>
                                <tr>
                                    <th>Created</th>
                                    <th>To</th>
                                    <th>Subject</th>
                                    <th>Delivery</th>
                                </tr>
                            </thead>
                            <tbody>
                                {outbox.items.map((m: Rec) => (
                                    <React.Fragment key={m.id}>
                                        <tr className="clickable" onClick={() => setOpen(open === m.id ? null : m.id)}>
                                            <td className="small" style={{ whiteSpace: "nowrap" }}>
                                                {fmtDate(m.created_at, true)}
                                            </td>
                                            <td className="small">{m.to_address}</td>
                                            <td className="small">{m.subject}</td>
                                            <td>{m.error ? <Badge tone="danger" title={m.error}>Failed</Badge> : m.sent_at ? <Badge tone="success">Sent</Badge> : <Badge>Recorded only</Badge>}</td>
                                        </tr>
                                        {open === m.id && (
                                            <tr>
                                                <td colSpan={4}>
                                                    <pre className="pre">{m.body}</pre>
                                                    {m.error && <Alert tone="error">{m.error}</Alert>}
                                                </td>
                                            </tr>
                                        )}
                                    </React.Fragment>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    )
}
