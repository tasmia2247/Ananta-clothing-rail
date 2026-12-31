import React, { useState } from "react"
import { api } from "../../lib/api.ts"
import { fmtDate } from "../../lib/format.ts"
import { Alert, Badge, Empty, Loading, PageHead, Pagination, SearchBox, useAsync, useDebounced } from "../../components/ui.tsx"
import type { Rec } from "../../types.ts"

const KINDS: Record<string, string> = { style: "Style sheet", multi: "Multi-style pack", collection: "Collection", order: "Order summary" }

export default function PdfHistory() {
    const [kind, setKind] = useState("")
    const [q, setQ] = useState("")
    const [page, setPage] = useState(1)
    const dq = useDebounced(q)
    const { data, error, loading } = useAsync(() => api.get("/admin/documents/history", { kind, q: dq, page }), [kind, dq, page])

    return (
        <div>
            <PageHead eyebrow="Documents" title="Generated PDFs" subtitle="Every style sheet, collection and order PDF downloaded by buyers and staff." />
            <div className="toolbar">
                <SearchBox value={q} onChange={(v) => (setQ(v), setPage(1))} placeholder="Search title or user" style={{ width: 300 }} />
                <select className="select" style={{ width: 200 }} value={kind} onChange={(e) => (setKind(e.target.value), setPage(1))} aria-label="Document type">
                    <option value="">All document types</option>
                    {Object.entries(KINDS).map(([k, v]) => (
                        <option key={k} value={k}>
                            {v}
                        </option>
                    ))}
                </select>
                {data && <span className="small muted">{data.total} documents</span>}
            </div>
            <Alert tone="error">{error?.message}</Alert>
            {loading && !data ? (
                <Loading />
            ) : !data?.items.length ? (
                <Empty title="No PDFs generated yet" />
            ) : (
                <>
                    <div className="table-wrap">
                        <table className="table">
                            <thead>
                                <tr>
                                    <th>Generated</th>
                                    <th>Document</th>
                                    <th>Type</th>
                                    <th>By</th>
                                    <th>Template</th>
                                    <th className="right">Styles</th>
                                    <th>Options</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.items.map((g: Rec) => (
                                    <tr key={g.id}>
                                        <td className="small">{fmtDate(g.created_at, true)}</td>
                                        <td>{g.title}</td>
                                        <td>
                                            <Badge>{KINDS[g.kind] || g.kind}</Badge>
                                        </td>
                                        <td>
                                            <div className="small">{g.user_name || "Deleted user"}</div>
                                            <div className="tiny muted">{g.is_staff ? "Ananta staff" : g.company_name || g.user_email}</div>
                                        </td>
                                        <td className="small">{g.template_name || (g.kind === "order" ? "—" : "Default")}</td>
                                        <td className="right num">{g.product_ids.length}</td>
                                        <td className="tiny muted">
                                            {Object.entries(g.options || {})
                                                .filter(([, v]) => v != null && v !== "")
                                                .map(([k, v]) => `${k.replace(/Id$/, "")}: ${v}`)
                                                .join(", ") || "—"}
                                        </td>
                                    </tr>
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
