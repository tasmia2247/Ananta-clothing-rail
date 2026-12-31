import React, { useState } from "react"
import { Link } from "react-router-dom"
import { api } from "../../lib/api.ts"
import { useAuth } from "../../lib/auth.tsx"
import { fmtDate } from "../../lib/format.ts"
import { Alert, Empty, Loading, PageHead, useAsync } from "../../components/ui.tsx"
import "./ops.css"
import type { Rec } from "../../types.ts"

export default function Wishlists() {
    const { can } = useAuth()
    const [buyer, setBuyer] = useState<Rec | null>(null)
    const { data, error, loading } = useAsync(() => api.get("/admin/engagement/wishlists", { buyer_id: buyer?.id }), [buyer?.id])
    const productLink = (p: Rec) => (can("products.manage") ? <Link className="link" to={`/admin/products/${p.id}`}>{p.style_number}</Link> : <span className="style-no">{p.style_number}</span>)

    if (loading && !data) return <Loading />
    return (
        <div>
            <PageHead eyebrow="Buyer engagement" title="Wishlist overview" subtitle="Which styles buyers save most, and each buyer's saved styles." />
            <Alert tone="error">{error?.message}</Alert>
            <div className="grid grid-2">
                <div className="panel">
                    <h3 className="mb-4">Most saved styles</h3>
                    {!data?.top_products.length ? (
                        <Empty title="No saved styles yet" />
                    ) : (
                        <div className="table-wrap">
                            <table className="table">
                                <thead>
                                    <tr>
                                        <th>Style</th>
                                        <th>Name</th>
                                        <th>Category</th>
                                        <th className="right">Saves</th>
                                        <th>Last saved</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.top_products.map((p: Rec) => (
                                        <tr key={p.id}>
                                            <td>{productLink(p)}</td>
                                            <td>{p.name}</td>
                                            <td className="small">{p.category_name}</td>
                                            <td className="right num strong">{p.saves}</td>
                                            <td className="small muted">{fmtDate(p.last_saved)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
                <div className="stack" style={{ "--gap": "16px" }}>
                    <div className="panel">
                        <h3 className="mb-4">By buyer</h3>
                        {!data?.by_buyer.length ? (
                            <p className="small muted">No buyer has saved a style yet.</p>
                        ) : (
                            <div className="list-nav">
                                {data.by_buyer.map((b: Rec) => (
                                    <button key={b.id} className={buyer?.id === b.id ? "active" : ""} onClick={() => setBuyer(buyer?.id === b.id ? null : b)}>
                                        <span>
                                            {b.company_name} <span className="tiny muted">{b.country}</span>
                                        </span>
                                        <span className="muted small">
                                            {b.saves} saved · {fmtDate(b.last_saved)}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                    {buyer && (
                        <div className="panel">
                            <h3 className="mb-4">Saved by {buyer.company_name}</h3>
                            {!data?.buyer_items ? (
                                <Loading />
                            ) : (
                                <div className="table-wrap">
                                    <table className="table">
                                        <tbody>
                                            {data.buyer_items.map((p: Rec) => (
                                                <tr key={p.id}>
                                                    <td>{productLink(p)}</td>
                                                    <td>{p.name}</td>
                                                    <td className="small muted">{fmtDate(p.created_at)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
