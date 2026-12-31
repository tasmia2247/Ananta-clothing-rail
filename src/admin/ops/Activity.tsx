import React, { useState } from "react"
import { api } from "../../lib/api.ts"
import { fmtDate } from "../../lib/format.ts"
import { Alert, Empty, Loading, PageHead, Pagination, SearchBox, useAsync, useDebounced } from "../../components/ui.tsx"
import { prettyJson } from "./common.tsx"
import type { Rec } from "../../types.ts"

export default function Activity() {
    const [q, setQ] = useState("")
    const [entity, setEntity] = useState("")
    const [page, setPage] = useState(1)
    const [open, setOpen] = useState<number | null>(null)
    const dq = useDebounced(q)
    const { data, error, loading } = useAsync(() => api.get("/admin/activity", { q: dq, entity_type: entity, page }), [dq, entity, page])

    return (
        <div>
            <PageHead eyebrow="Administration" title="Activity log" subtitle="Audit trail of staff and buyer actions." />
            <div className="toolbar">
                <SearchBox value={q} onChange={(v) => (setQ(v), setPage(1))} placeholder="Search summary, action or email" style={{ width: 320 }} />
                <select className="select" style={{ width: 200 }} value={entity} onChange={(e) => (setEntity(e.target.value), setPage(1))} aria-label="Record type">
                    <option value="">All record types</option>
                    {data?.entity_types.map((t: string) => (
                        <option key={t} value={t}>
                            {t.replace(/_/g, " ")}
                        </option>
                    ))}
                </select>
                {data && <span className="small muted">{data.total} entries</span>}
            </div>
            <Alert tone="error">{error?.message}</Alert>
            {loading && !data ? (
                <Loading />
            ) : !data?.items.length ? (
                <Empty title="No activity found" />
            ) : (
                <>
                    <div className="table-wrap">
                        <table className="table">
                            <thead>
                                <tr>
                                    <th>When</th>
                                    <th>User</th>
                                    <th>Action</th>
                                    <th>Summary</th>
                                    <th>Record</th>
                                    <th>IP</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.items.map((a: Rec) => (
                                    <React.Fragment key={a.id}>
                                        <tr className={a.details ? "clickable" : ""} onClick={() => a.details && setOpen(open === a.id ? null : a.id)}>
                                            <td className="small" style={{ whiteSpace: "nowrap" }}>
                                                {fmtDate(a.created_at, true)}
                                            </td>
                                            <td>
                                                <div className="small">{a.user_name || "System"}</div>
                                                {a.user_email && <div className="tiny muted">{a.user_email}</div>}
                                            </td>
                                            <td className="mono">{a.action}</td>
                                            <td className="small">
                                                {a.summary}
                                                {a.details && <span className="tiny link"> {open === a.id ? "Hide details" : "Details"}</span>}
                                            </td>
                                            <td className="small muted">{a.entity_type ? `${a.entity_type.replace(/_/g, " ")}${a.entity_id ? ` #${a.entity_id}` : ""}` : "—"}</td>
                                            <td className="tiny muted mono">{a.ip}</td>
                                        </tr>
                                        {open === a.id && (
                                            <tr>
                                                <td colSpan={6}>
                                                    <pre className="pre">{prettyJson(a.details)}</pre>
                                                </td>
                                            </tr>
                                        )}
                                    </React.Fragment>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <Pagination page={data.page} pages={data.pages} onPage={setPage} />
                </>
            )}
        </div>
    )
}
