import { useParams } from "react-router-dom"
import { api } from "../lib/api.ts"
import { Alert, Img, Loading, PageHead, Swatch, useAsync } from "../components/ui.tsx"
import type { Rec } from "../types.ts"

/** Read-only collection opened through a buyer's secure share link. No prices or order functions. */
export default function SharedCollection() {
    const { token } = useParams()
    const { data, error, loading } = useAsync(() => api.get(`/public/shared/${encodeURIComponent(token!)}`), [token])
    if (loading && !data) return <Loading />
    if (error) return <div className="container section"><Alert tone="error">{error.message}</Alert></div>
    const { collection, items } = data
    return (
        <div className="container section">
            <PageHead eyebrow={`Shared by ${collection.shared_by}`} title={collection.name} subtitle={collection.description} />
            {!items.length && <p className="muted">This collection is empty.</p>}
            <div className="grid grid-cards">
                {items.map((p: Rec) => (
                    <div key={p.id} className="p-card">
                        <div className="p-card-img"><Img src={p.main_image} alt={p.name} /></div>
                        <div className="p-card-body">
                            <span className="style-no">{p.style_number}</span>
                            <div className="p-card-name">{p.name}</div>
                            <div className="p-card-meta">{p.category?.name}{p.subcategory ? ` · ${p.subcategory.name}` : ""}</div>
                            <div className="row mt-1" style={{ "--gap": "4px" }}>
                                {p.colours.map((c: Rec) => <Swatch key={c.id} hex={c.hex} size="sm" title={c.name} />)}
                            </div>
                            {p.fabrics?.length > 0 && <div className="tiny muted">{p.fabrics.map((f: Rec) => f.name).join(", ")}</div>}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    )
}
