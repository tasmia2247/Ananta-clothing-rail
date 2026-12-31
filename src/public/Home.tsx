import type { ReactNode } from "react"
import { Link } from "react-router-dom"
import ProductRail from "../components/ProductRail.tsx"
import { api } from "../lib/api.ts"
import { useAuth } from "../lib/auth.tsx"
import { Img, Loading, Alert, useAsync } from "../components/ui.tsx"
import { SmartLink, toRailItems } from "./site.tsx"
import type { Rec } from "../types.ts"
import "./public.css"

const pad = (n: number) => String(n).padStart(2, "0")

function SectionHead({ num, title, text, action }: { num: number; title: ReactNode; text?: ReactNode; action?: ReactNode }) {
    return (
        <div className="sec-head">
            <div>
                <div className="num">{pad(num)}</div>
                <h2>{title}</h2>
                {text && <p>{text}</p>}
            </div>
            {action}
        </div>
    )
}

export default function Home() {
    const { user } = useAuth()
    const { data, error, loading } = useAsync(() => api.get("/public/home"), [])
    if (loading && !data) return <Loading />
    if (error) return <div className="container section"><Alert tone="error">{error.message}</Alert></div>
    const sec = data.sections || {}
    const banner = sec.banner?.[0]
    const items = toRailItems(data.featured)
    const company = data.company || {}
    const stats = data.stats || {}
    const catalogueLink = user ? (user.is_staff ? "/admin" : "/portal/catalog") : "/register"
    const capabilities = [...(sec.business_units || []), ...(sec.services || [])]
    let n = 0
    return (
        <>
            {banner && !user && (
                <div className="notice-bar">
                    <div className="container">
                        <span><strong>{banner.title}.</strong> <span className="muted">{banner.body}</span></span>
                        <SmartLink className="arrow-link" href={banner.link}>{banner.link_text || "Learn more"} →</SmartLink>
                    </div>
                </div>
            )}

            <section className="pub-hero">
                <div className="container inner">
                    <div>
                        <div className="kicker">{company.tagline || "B2B apparel manufacturing"}</div>
                        <h1>{company.hero_title || "Denim, woven and knit garments, developed and produced for international brands."}</h1>
                        <p className="lead">
                            {company.hero_text ||
                                "Browse our current styles, configure colours, fabrics and size breakdowns, and place orders directly with our sourcing team."}
                        </p>
                        <div className="actions">
                            {user ? (
                                <Link className="btn btn-lg btn-light" to={catalogueLink}>{user.is_staff ? "Open admin panel" : "Open the catalogue"}</Link>
                            ) : (
                                <>
                                    <Link className="btn btn-lg btn-light" to="/register">Request buyer access</Link>
                                    <Link className="btn btn-lg btn-outline-light" to="/login">Buyer sign in</Link>
                                </>
                            )}
                        </div>
                    </div>
                    <div className="stat-grid" aria-label="Catalogue at a glance">
                        <div><div className="v">{stats.styles ?? "—"}</div><div className="l">Active styles</div></div>
                        <div><div className="v">{stats.categories ?? "—"}</div><div className="l">Product categories</div></div>
                        <div><div className="v">{stats.fabrics ?? "—"}</div><div className="l">Fabric qualities</div></div>
                        <div><div className="v">{stats.colourways ?? "—"}</div><div className="l">Colourways</div></div>
                    </div>
                </div>
            </section>

            {items.length > 0 && (
                <section className="section">
                    <div className="container">
                        <SectionHead
                            num={++n}
                            title="Showroom"
                            text="Featured styles from the current range. Slide along the rail and lift a piece to see the back."
                            action={<Link className="arrow-link" to={user ? "/portal/catalog" : "/collections"}>View all styles →</Link>}
                        />
                        <div className="showroom">
                            <ProductRail
                                autoplay
                                interval={3600}
                                theme="light"
                                hanger="wood"
                                eyebrow=""
                                heading=""
                                caption=""
                                buttonText=""
                                items={items}
                                labels={{ back: "Back", close: "Close", front: "Front", show: "Show" }}
                                style={{ width: "100%", height: "100%" }}
                            />
                        </div>
                    </div>
                </section>
            )}

            <section className="section-sm">
                <div className="container">
                    <SectionHead
                        num={++n}
                        title="Product categories"
                        text="Six product groups, each with its own fabric library, size sets and minimum order quantities."
                        action={<Link className="arrow-link" to="/collections">All categories →</Link>}
                    />
                    <div className="cat-grid">
                        {data.categories.map((c: Rec) => (
                            <Link key={c.id} to={`/portal/catalog/${c.slug}`} className="cat-tile">
                                <div className="img">{c.image_path && <img src={c.image_path} alt="" loading="lazy" />}</div>
                                <div className="body">
                                    <div>
                                        <h3>{c.name}</h3>
                                        <div className="meta">{c.subcategories.slice(0, 4).map((s: Rec) => s.name).join(" · ")}</div>
                                    </div>
                                    <span className="count">{pad(c.product_count)} styles</span>
                                </div>
                            </Link>
                        ))}
                    </div>
                </div>
            </section>

            {data.sliders?.length > 0 && (
                <section className="section">
                    <div className="container">
                        <SectionHead num={++n} title="Current programmes" text={sec.new_collections?.[0]?.body} />
                        <div className="prog-grid">
                            {data.sliders.map((s: Rec) => (
                                <div key={s.id} className="prog">
                                    <div className="img">{s.image_path && <img src={s.image_path} alt={s.title} loading="lazy" />}</div>
                                    <h3>{s.title}</h3>
                                    {s.subtitle && <p>{s.subtitle}</p>}
                                    {s.button_text && <SmartLink className="arrow-link" href={s.button_link}>{s.button_text} →</SmartLink>}
                                </div>
                            ))}
                        </div>
                    </div>
                </section>
            )}

            {capabilities.length > 0 && (
                <section className="section-sm">
                    <div className="container">
                        <SectionHead
                            num={++n}
                            title="Capabilities"
                            text="Specialist production units supported by development, sourcing and compliance teams."
                            action={<Link className="arrow-link" to="/about">About the company →</Link>}
                        />
                        <div className="cap-list">
                            {capabilities.map((c, i) => (
                                <div key={c.id} className="cap-item">
                                    <span className="n">{pad(i + 1)}</span>
                                    <div>
                                        <h4>{c.title}</h4>
                                        <p>{c.body}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </section>
            )}

            {sec.sustainability?.length > 0 && (
                <section className="section band-grey mt-8">
                    <div className="container">
                        <SectionHead
                            num={++n}
                            title="Responsible production"
                            text="Fibre content, certifications and recycled content are recorded in the fabric library and printed on every style sheet."
                            action={<Link className="arrow-link" to="/sustainability">Our approach →</Link>}
                        />
                        <div className="pillar-grid">
                            {sec.sustainability.map((s: Rec) => (
                                <div key={s.id} className="pillar">
                                    <h4>{s.title}</h4>
                                    <p>{s.body}</p>
                                </div>
                            ))}
                        </div>
                    </div>
                </section>
            )}

            {sec.buyer_showcase?.length > 0 && (
                <section className="section">
                    <div className="container">
                        <SectionHead num={++n} title="Selected partners" />
                        <div className="logo-row">
                            {sec.buyer_showcase.map((b: Rec) => (
                                <div key={b.id}>
                                    {b.image_path ? <Img src={b.image_path} alt={b.title} style={{ height: 40, objectFit: "contain", margin: "0 auto" }} /> : <strong>{b.title}</strong>}
                                    {b.subtitle && <span>{b.subtitle}</span>}
                                </div>
                            ))}
                        </div>
                    </div>
                </section>
            )}

            {!user && (
                <section className="section-sm">
                    <div className="container">
                        <div className="cta-band">
                            <div>
                                <h2>Become an approved buyer</h2>
                                <p>Register your company to see full specifications and minimum order quantities, build collections and submit orders online.</p>
                            </div>
                            <div className="row">
                                <Link className="btn btn-lg btn-light" to="/register">Request access</Link>
                                <Link className="btn btn-lg btn-outline-light" to="/login">Sign in</Link>
                            </div>
                        </div>
                    </div>
                </section>
            )}
        </>
    )
}
