import { api } from "../lib/api.ts"
import { Img, Loading, useAsync } from "../components/ui.tsx"
import { SmartLink } from "./site.tsx"
import type { Rec } from "../types.ts"
import "./public.css"

/** CMS-driven page: renders every active entry of one or more website content sections. */
export default function ContentPage({ section, title }: { section: string; title: string }) {
    const { data, loading } = useAsync(() => api.get("/public/home"), [])
    if (loading && !data) return <Loading />
    const s = data?.sections || {}
    const main = s[section] || []
    // "about" has one main text entry; other sections are lists of cards under the page title.
    const intro = section === "about"
    const extra = section === "about" ? [["company_info", "Company information"], ["business_units", "Business units"], ["services", "Services"]] : []
    return (
        <>
            <section className="page-hero">
                <div className="container">
                    <div className="eyebrow">{data?.company?.name}</div>
                    <h1>{intro ? main[0]?.title || title : title}</h1>
                    {intro && main[0]?.subtitle && <p>{main[0].subtitle}</p>}
                </div>
            </section>
            <div className="container section">
            <div className={intro ? "stack" : "grid grid-3"} style={{ "--gap": "20px", maxWidth: intro ? 860 : undefined }}>
                {main.map((c: Rec, i: number) => (
                    <article key={c.id} className={intro && i === 0 ? "" : "info-card"}>
                        {!(intro && i === 0) && <h3 className="mb-2">{c.title}</h3>}
                        {c.image_path && <Img src={c.image_path} alt="" style={{ maxHeight: 360, objectFit: "cover", borderRadius: 2, marginBottom: 16, width: "100%" }} />}
                        <p className={intro && i === 0 ? "lead" : "muted"} style={{ whiteSpace: "pre-line", maxWidth: "none" }}>{c.body}</p>
                        {c.link && <SmartLink className="link mt-2" href={c.link}>{c.link_text || "Learn more"} →</SmartLink>}
                    </article>
                ))}
            </div>
            {extra.map(([key, label]) =>
                s[key]?.length ? (
                    <section key={key} className="mt-8">
                        <h2 className="mb-4">{label}</h2>
                        <div className="grid grid-3">
                            {s[key].map((c: Rec) => (
                                <div key={c.id} className="info-card">
                                    <h4>{c.title}</h4>
                                    <p className="small muted mt-1" style={{ whiteSpace: "pre-line" }}>{c.body}</p>
                                </div>
                            ))}
                        </div>
                    </section>
                ) : null
            )}
        </div>
        </>
    )
}
