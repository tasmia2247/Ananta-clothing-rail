import { Link } from "react-router-dom"
import { api } from "../lib/api.ts"
import { Loading, Alert, useAsync } from "../components/ui.tsx"
import type { Rec } from "../types.ts"
import "./public.css"

export default function CollectionsOverview() {
    const { data, error, loading } = useAsync(() => api.get("/public/categories"), [])
    return (
        <>
            <section className="page-hero">
                <div className="container">
                    <div className="eyebrow">Collections</div>
                    <h1>Product categories</h1>
                    <p>Sign in as an approved buyer to see full specifications and minimum order quantities, and to place orders.</p>
                </div>
            </section>
            <div className="container section">
            {loading && <Loading />}
            {error && <Alert tone="error">{error.message}</Alert>}
            <div className="stack" style={{ "--gap": "28px" }}>
                {data?.categories.map((c: Rec) => (
                    <section key={c.id} className="grid grid-2" style={{ alignItems: "center" }}>
                        <Link to={`/portal/catalog/${c.slug}`} className="cat-tile" style={{ border: "1px solid var(--grey-200)" }}>
                            <div className="img">{c.image_path && <img src={c.image_path} alt="" loading="lazy" />}</div>
                            <div className="body">
                                <h3>{c.name}</h3>
                                <span className="count">{c.product_count} styles</span>
                            </div>
                        </Link>
                        <div>
                            {c.description && <p className="lead">{c.description}</p>}
                            <div className="row-wrap mt-4">
                                {c.subcategories.map((s: Rec) => (
                                    <Link key={s.id} className="chip" to={`/portal/catalog/${c.slug}?subcategory=${s.id}`}>
                                        {s.name} <span className="muted">{s.product_count ?? ""}</span>
                                    </Link>
                                ))}
                            </div>
                        </div>
                    </section>
                ))}
            </div>
            </div>
        </>
    )
}
