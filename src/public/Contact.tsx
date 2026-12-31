import { api } from "../lib/api.ts"
import { Loading, useAsync } from "../components/ui.tsx"
import { SmartLink } from "./site.tsx"
import type { Rec } from "../types.ts"
import "./public.css"

export default function Contact() {
    const { data, loading } = useAsync(() => api.get("/public/home"), [])
    if (loading && !data) return <Loading />
    const contacts = data?.sections?.contact || []
    const c = data?.company || {}
    return (
        <>
            <section className="page-hero">
                <div className="container">
                    <div className="eyebrow">Contact</div>
                    <h1>Talk to our sourcing team</h1>
                    <p>Approved buyers can also send remarks with each order from the buyer portal.</p>
                </div>
            </section>
            <div className="container section">
            <div className="grid grid-2">
                {contacts.map((x: Rec) => (
                    <div key={x.id} className="info-card">
                        <h3>{x.title}</h3>
                        <p className="mt-2" style={{ whiteSpace: "pre-line" }}>{x.body}</p>
                        {x.link && <SmartLink className="btn mt-4" href={x.link}>{x.link_text || "Contact"}</SmartLink>}
                    </div>
                ))}
                <div className="info-card beige" style={{ border: 0 }}>
                    <h3>{c.name || "Company"}</h3>
                    <div className="stack mt-2" style={{ "--gap": "4px" }}>
                        {c.email && <a className="link" href={`mailto:${c.email}`}>{c.email}</a>}
                        {c.phone && <span>{c.phone}</span>}
                        {c.address && <span style={{ whiteSpace: "pre-line" }}>{c.address}</span>}
                    </div>
                </div>
            </div>
            </div>
        </>
    )
}
