import React, { useState } from "react"
import { useSearchParams } from "react-router-dom"
import { api, openPdf } from "../../lib/api.ts"
import { useAuth } from "../../lib/auth.tsx"
import { fmtDate } from "../../lib/format.ts"
import { Alert, Badge, Empty, Icon, Loading, PageHead, SearchBox, useAsync, useDebounced } from "../../components/ui.tsx"
import ProductCard from "../../components/ProductCard.tsx"
import "./ops.css"
import type { Rec } from "../../types.ts"

function CollectionDetail({ id, onBack }: { id: string; onBack: () => void }) {
    const { can } = useAuth()
    const { data, error, loading } = useAsync(() => api.get(`/admin/engagement/collections/${id}`), [id])
    if (loading && !data) return <Loading />
    if (error) return <Alert tone="error">{error.message}</Alert>
    const c = data.collection
    return (
        <div>
            <div className="small mb-2">
                <button className="link" onClick={onBack}>
                    ← All collections
                </button>
            </div>
            <PageHead
                eyebrow={`${c.company_name} · updated ${fmtDate(c.updated_at)}`}
                title={c.name}
                subtitle={c.description}
                actions={
                    data.items.length > 0 && (
                        <button className="btn btn-secondary" onClick={() => openPdf(`/collection/${c.id}`)}>
                            <Icon name="download" size={16} /> Collection PDF
                        </button>
                    )
                }
            />
            <div className="row-wrap mb-4">
                <Badge tone={c.allow_sharing ? "info" : ""}>{c.allow_sharing ? "Sharing allowed" : "Private"}</Badge>
                <span className="small muted">
                    {data.items.length} style{data.items.length === 1 ? "" : "s"}
                </span>
            </div>
            {!data.items.length ? (
                <Empty title="This collection is empty" />
            ) : (
                <div className="grid grid-cards">
                    {data.items.map((p: Rec) => (
                        <ProductCard key={p.id} p={p} to={can("products.manage") ? `/admin/products/${p.id}` : `/admin/engagement/collections?id=${c.id}`} />
                    ))}
                </div>
            )}
            {data.links.length > 0 && (
                <div className="panel mt-6">
                    <h3 className="mb-4">Share links</h3>
                    <div className="table-wrap">
                        <table className="table">
                            <thead>
                                <tr>
                                    <th>Created</th>
                                    <th>Expires</th>
                                    <th>Views</th>
                                    <th>State</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.links.map((l: Rec) => (
                                    <tr key={l.id}>
                                        <td className="small">{fmtDate(l.created_at, true)}</td>
                                        <td className="small">{l.expires_at ? fmtDate(l.expires_at) : "Never"}</td>
                                        <td className="num">{l.view_count}</td>
                                        <td>{l.revoked_at ? <Badge>Revoked</Badge> : <Badge tone="success">Active</Badge>}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    )
}

export default function BuyerCollections() {
    const [params, setParams] = useSearchParams()
    const id = params.get("id")
    const [q, setQ] = useState("")
    const dq = useDebounced(q)
    const { data, error, loading } = useAsync(() => (id ? Promise.resolve(null) : api.get("/admin/engagement/collections", { q: dq })), [dq, id])
    if (id) return <CollectionDetail id={id} onBack={() => setParams({})} />
    return (
        <div>
            <PageHead eyebrow="Buyer engagement" title="Buyer collections" subtitle="Collection boards buyers have built. Opening a collection is recorded in the activity log." />
            <div className="toolbar">
                <SearchBox value={q} onChange={setQ} placeholder="Search collection or buyer" style={{ width: 320 }} />
            </div>
            <Alert tone="error">{error?.message}</Alert>
            {loading && !data ? (
                <Loading />
            ) : !data?.items.length ? (
                <Empty title="No collections found" />
            ) : (
                <div className="table-wrap">
                    <table className="table">
                        <thead>
                            <tr>
                                <th>Collection</th>
                                <th>Buyer</th>
                                <th className="right">Styles</th>
                                <th>Sharing</th>
                                <th>Updated</th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.items.map((c: Rec) => (
                                <tr key={c.id} className="clickable" onClick={() => setParams({ id: String(c.id) })}>
                                    <td>
                                        <div className="strong">{c.name}</div>
                                        {c.description && <div className="tiny muted truncate" style={{ maxWidth: 360 }}>{c.description}</div>}
                                    </td>
                                    <td>{c.company_name}</td>
                                    <td className="right num">{c.item_count}</td>
                                    <td>
                                        {c.allow_sharing ? <Badge tone="info">{c.active_links} active link{c.active_links === 1 ? "" : "s"}</Badge> : <Badge>Private</Badge>}
                                    </td>
                                    <td className="small muted">{fmtDate(c.updated_at)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    )
}
