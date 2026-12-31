import React, { useState } from "react"
import { Link } from "react-router-dom"
import { api } from "../../lib/api.ts"
import { useAuth } from "../../lib/auth.tsx"
import { fmtDate } from "../../lib/format.ts"
import { Alert, Badge, Empty, Loading, PageHead, useAsync, useConfirm } from "../../components/ui.tsx"
import { useAction } from "./common.tsx"
import type { Rec } from "../../types.ts"

const TONE: Record<string, string> = { active: "success", expired: "warning", revoked: "" }

export default function SharedLinks() {
    const { can } = useAuth()
    const confirm = useConfirm()
    const [run, busy] = useAction()
    const [state, setState] = useState("")
    const { data, error, loading, reload } = useAsync(() => api.get("/admin/engagement/shared-links"), [])
    const items = (data?.items || []).filter((l: Rec) => !state || l.state === state)

    const revoke = async (l: Rec) => {
        if (!(await confirm({ title: "Revoke share link?", message: `Anyone opening this link to "${l.collection_name}" (${l.company_name}) will see an error. The buyer can create a new link.`, danger: true, confirmText: "Revoke" }))) return
        if (await run(() => api.del(`/admin/engagement/shared-links/${l.id}`), "Link revoked.")) reload()
    }

    return (
        <div>
            <PageHead eyebrow="Buyer engagement" title="Shared collections" subtitle="Read-only links buyers created for their collection boards." />
            <div className="row-wrap mb-4">
                {["", "active", "expired", "revoked"].map((s) => (
                    <button key={s} className="chip" aria-pressed={state === s} onClick={() => setState(s)}>
                        {s ? s[0].toUpperCase() + s.slice(1) : "All"} <span style={{ opacity: 0.7 }}>{(data?.items || []).filter((l: Rec) => !s || l.state === s).length}</span>
                    </button>
                ))}
            </div>
            <Alert tone="error">{error?.message}</Alert>
            {loading && !data ? (
                <Loading />
            ) : !items.length ? (
                <Empty title="No shared links" />
            ) : (
                <div className="table-wrap">
                    <table className="table">
                        <thead>
                            <tr>
                                <th>Collection</th>
                                <th>Buyer</th>
                                <th>Token</th>
                                <th>Created</th>
                                <th>Expires</th>
                                <th className="right">Views</th>
                                <th>Last viewed</th>
                                <th>State</th>
                                {can("engagement.manage") && <th />}
                            </tr>
                        </thead>
                        <tbody>
                            {items.map((l: Rec) => (
                                <tr key={l.id}>
                                    <td>
                                        <Link className="link" to={`/admin/engagement/collections?id=${l.collection_id}`}>
                                            {l.collection_name}
                                        </Link>
                                    </td>
                                    <td>{l.company_name}</td>
                                    <td className="mono">{l.token}</td>
                                    <td className="small">{fmtDate(l.created_at)}</td>
                                    <td className="small">{l.expires_at ? fmtDate(l.expires_at) : "Never"}</td>
                                    <td className="right num">{l.view_count}</td>
                                    <td className="small muted">{fmtDate(l.last_viewed_at, true)}</td>
                                    <td>
                                        <Badge tone={TONE[l.state]}>{l.state}</Badge>
                                    </td>
                                    {can("engagement.manage") && (
                                        <td className="right">
                                            {l.state === "active" && (
                                                <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => revoke(l)}>
                                                    Revoke
                                                </button>
                                            )}
                                        </td>
                                    )}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    )
}
