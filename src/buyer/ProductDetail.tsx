import { useEffect, useMemo, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { api, errorText, openPdf } from "../lib/api.ts"
import { GENDER_LABEL, VIEW_LABEL, fabricWeight } from "../lib/format.ts"
import { Alert, Icon, Img, Loading, Modal, StatusBadge, Swatch, useAsync, useToast, Empty } from "../components/ui.tsx"
import ProductCard from "../components/ProductCard.tsx"
import { ColourRail, SpinViewer, viewsOf } from "../components/Garment3D.tsx"
import { useCart } from "../layouts/BuyerLayout.tsx"
import ItemConfigurator, { allowedFabrics, allowedSizeIds, type ItemConfig } from "./ItemConfigurator.tsx"
import { AddToCollectionModal, useWishlist } from "./common.tsx"
import type { Rec } from "../types.ts"

const VIEW_ORDER = ["front", "back", "side", "detail", "fabric", "other"]

function Gallery({ images, name }: { images: Rec[]; name: string }) {
    const [idx, setIdx] = useState(0)
    const [zoom, setZoom] = useState(false)
    const [origin, setOrigin] = useState("50% 50%")
    const [lightbox, setLightbox] = useState(false)
    useEffect(() => { setIdx(0) }, [images])
    const img = images[idx]
    const go = (d: number) => setIdx((i) => (i + d + images.length) % images.length)
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.target as Element).closest("input, textarea, select")) return
            if (e.key === "ArrowLeft") go(-1)
            if (e.key === "ArrowRight") go(1)
        }
        window.addEventListener("keydown", onKey)
        return () => window.removeEventListener("keydown", onKey)
    })
    if (!images.length) return <div className="b-stage" style={{ display: "flex", alignItems: "center", justifyContent: "center" }}><span className="muted">No images uploaded yet</span></div>
    return (
        <div className="b-gallery">
            <div
                className={`b-stage ${zoom ? "zoomed" : ""}`}
                onMouseMove={(e) => {
                    const r = e.currentTarget.getBoundingClientRect()
                    setOrigin(`${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`)
                }}
                onMouseEnter={() => setZoom(true)}
                onMouseLeave={() => setZoom(false)}
                onClick={() => setLightbox(true)}
            >
                <img src={img.path} alt={`${name}, ${VIEW_LABEL[img.view_type] || img.view_type} view`} style={{ transformOrigin: origin }} />
                {images.length > 1 && (
                    <>
                        <button className="icon-btn b-nav prev" onClick={(e) => (e.stopPropagation(), go(-1))} aria-label="Previous image">
                            <Icon name="chevronLeft" />
                        </button>
                        <button className="icon-btn b-nav next" onClick={(e) => (e.stopPropagation(), go(1))} aria-label="Next image">
                            <Icon name="chevronRight" />
                        </button>
                    </>
                )}
                <span className="badge b-view-label">{VIEW_LABEL[img.view_type] || img.view_type}</span>
                <button className="icon-btn b-zoom-btn" onClick={(e) => (e.stopPropagation(), setLightbox(true))} aria-label="Open full-size image">
                    <Icon name="zoom" size={16} />
                </button>
            </div>
            <div className="b-thumbs" role="tablist" aria-label="Product images">
                {images.map((im, i) => (
                    <button key={im.id} className="b-thumb" aria-current={i === idx} role="tab" aria-selected={i === idx} onClick={() => setIdx(i)}>
                        <img src={im.path} alt="" loading="lazy" />
                        <span>{VIEW_LABEL[im.view_type] || im.view_type}</span>
                    </button>
                ))}
            </div>
            <Modal open={lightbox} onClose={() => setLightbox(false)} title={`${name} · ${VIEW_LABEL[img.view_type] || img.view_type}`} size="xl">
                <div className="b-lightbox" style={{ position: "relative" }}>
                    <img src={img.path} alt="" />
                    {images.length > 1 && (
                        <div className="row mt-3" style={{ justifyContent: "center" }}>
                            <button className="btn btn-secondary btn-sm" onClick={() => go(-1)}>
                                <Icon name="chevronLeft" size={14} /> Previous
                            </button>
                            <span className="small muted">
                                {idx + 1} / {images.length}
                            </span>
                            <button className="btn btn-secondary btn-sm" onClick={() => go(1)}>
                                Next <Icon name="chevronRight" size={14} />
                            </button>
                        </div>
                    )}
                </div>
            </Modal>
        </div>
    )
}

function ProductViews({ product, colour, images }: { product: Rec; colour: Rec | null; images: Rec[] }) {
    const [mode, setMode] = useState("photos")
    const v = viewsOf(colour?.images || [])
    return (
        <div>
            <div className="view-switch" role="group" aria-label="How to view this style">
                {[["photos", "Photos"], ["3d", "3D view"], ["rail", "Colour rail"]].map(([k, l]) => (
                    <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>
                ))}
            </div>
            {mode === "photos" && <Gallery images={images} name={product.name} />}
            {mode === "3d" && <SpinViewer key={colour?.id} front={v.front} back={v.back} side={v.side} name={`${product.name}${colour ? `, ${colour.name}` : ""}`} />}
            {mode === "rail" && <ColourRail product={product} />}
        </div>
    )
}

export default function ProductDetail() {
    const { style } = useParams()
    const toast = useToast()
    const { refreshCart } = useCart()
    const { data, error, loading, reload, setData } = useAsync(() => api.get(`/catalog/products/${encodeURIComponent(style!)}`).then((d) => d.product), [style])
    const [colourId, setColourId] = useState<number | null>(null)
    const [fabricId, setFabricId] = useState<number | null>(null)
    const [collectOpen, setCollectOpen] = useState(false)
    const [cartConfig, setCartConfig] = useState<Rec | null | undefined>(undefined) // undefined = loading, null = not in cart
    const [cartId, setCartId] = useState<number | null>(null)
    const toggleSave = useWishlist((_p, saved) => setData((d: Rec) => ({ ...d, saved })))

    const p = data
    useEffect(() => {
        if (!p) return
        setColourId((id) => (p.colours.some((c: Rec) => c.id === id) ? id : p.colours[0]?.id ?? null))
        setCartConfig(undefined)
        if (p.in_cart_item_id) {
            api.get("/buyer/cart").then(async ({ order }) => {
                setCartId(order.id)
                const c = await api.get(`/buyer/orders/${order.id}/items/${p.in_cart_item_id}/config`)
                setCartConfig(c)
            }).catch(() => setCartConfig(null))
        } else setCartConfig(null)
    }, [p?.id, p?.in_cart_item_id])

    const colour = p?.colours.find((c: Rec) => c.id === colourId) || null
    const fabricsForColour: Rec[] = p && colour ? allowedFabrics(p, colour) : p?.fabrics || []
    useEffect(() => {
        if (!p) return
        if (!fabricsForColour.some((f) => f.id === fabricId)) setFabricId((fabricsForColour.find((f) => f.is_default) || fabricsForColour[0])?.id ?? null)
    }, [colourId, p?.id])

    // The gallery always shows the selected colour's own uploaded images; general product images follow.
    const images = useMemo(() => {
        if (!p) return []
        const own = [...(colour?.images || [])].sort((a, b) => VIEW_ORDER.indexOf(a.view_type) - VIEW_ORDER.indexOf(b.view_type) || a.display_order - b.display_order)
        return [...own, ...p.images]
    }, [p, colour])

    if (loading && !p) return <Loading />
    if (error) return <Empty title="Style not available">{errorText(error)}</Empty>
    if (!p) return null

    const sizeIds = colour ? allowedSizeIds(p, colour) : new Set(p.sizes.map((s: Rec) => s.id))
    const discontinued = p.status === "discontinued"

    const saveToCart = async (config: ItemConfig) => {
        if (p.in_cart_item_id && cartId) {
            await api.put(`/buyer/orders/${cartId}/items/${p.in_cart_item_id}`, config)
            toast.success(`${p.style_number} updated in your order cart`)
        } else {
            const { order } = await api.get("/buyer/cart")
            await api.post(`/buyer/orders/${order.id}/items`, { product_id: p.id, ...config })
            toast.success(`${p.style_number} added to your order cart`)
        }
        refreshCart()
        reload()
    }

    return (
        <div>
            <nav className="small muted mb-4" aria-label="Breadcrumb">
                <Link to="/portal/catalog">Catalog</Link> / <Link to={`/portal/catalog/${p.category.slug}`}>{p.category.name}</Link>
                {p.subcategory && (
                    <>
                        {" "}
                        / <Link to={`/portal/catalog/${p.category.slug}?subcategory=${p.subcategory.id}`}>{p.subcategory.name}</Link>
                    </>
                )}{" "}
                / <span style={{ color: "var(--ink)" }}>{p.style_number}</span>
            </nav>
            <div className="b-pd">
                <ProductViews product={p} colour={colour} images={images} />
                <div className="stack" style={{ "--gap": "20px" }}>
                    <div>
                        <div className="row between" style={{ alignItems: "flex-start" }}>
                            <div>
                                <div className="style-no" style={{ fontSize: 15 }}>
                                    {p.style_number}
                                </div>
                                <h1 className="mt-1">{p.name}</h1>
                            </div>
                            <button className={`icon-btn ${p.saved ? "active" : ""}`} style={{ width: 42, height: 42, border: "1px solid var(--grey-200)" }} onClick={() => toggleSave(p)} aria-pressed={p.saved} aria-label={p.saved ? "Remove from wishlist" : "Save to wishlist"}>
                                <Icon name="heart" fill={p.saved ? "currentColor" : "none"} />
                            </button>
                        </div>
                        <div className="row-wrap mt-3" style={{ "--gap": "6px" }}>
                            <StatusBadge kind="product" status={p.status} />
                            {p.is_new_arrival && <span className="badge badge-info">New arrival</span>}
                            {p.gender && <span className="badge badge-outline">{GENDER_LABEL[p.gender] || p.gender}</span>}
                        </div>
                        {p.description && <p className="mt-3" style={{ color: "var(--muted)", maxWidth: 560 }}>{p.description}</p>}
                    </div>

                    <dl className="b-kv">
                        <dt>Category</dt>
                        <dd>
                            {p.category.name}
                            {p.subcategory ? ` · ${p.subcategory.name}` : ""}
                        </dd>
                        <dt>MOQ</dt>
                        <dd>
                            {p.moq ? `${p.moq.toLocaleString()} pcs per style` : "On request"}
                            {p.moq_per_colour ? `, ${p.moq_per_colour.toLocaleString()} pcs per colour` : ""}
                        </dd>
                        {p.size_set && (
                            <>
                                <dt>Size set</dt>
                                <dd>{p.size_set.name}</dd>
                            </>
                        )}
                    </dl>

                    <section>
                        <div className="row between">
                            <h4>Colour</h4>
                            <span className="small muted">{p.colours.length} available</span>
                        </div>
                        <div className="b-colour-row mt-2" role="radiogroup" aria-label="Colour">
                            {p.colours.map((c: Rec) => (
                                <button key={c.id} className="swatch-btn" role="radio" aria-checked={c.id === colourId} aria-pressed={c.id === colourId} onClick={() => setColourId(c.id)} title={c.name} aria-label={c.name}>
                                    <Swatch hex={c.hex} size="lg" />
                                </button>
                            ))}
                        </div>
                        {colour && (
                            <dl className="b-kv mt-3 card card-pad soft" style={{ padding: 14 }}>
                                <dt>Colour</dt>
                                <dd className="row" style={{ "--gap": "8px" }}>
                                    <Swatch hex={colour.hex} size="sm" /> <strong>{colour.name}</strong>
                                    {colour.family && <span className="tiny muted">{colour.family}</span>}
                                </dd>
                                <dt>Code / HEX</dt>
                                <dd className="mono">
                                    {colour.code} · {colour.hex}
                                </dd>
                                {colour.sku && (
                                    <>
                                        <dt>SKU</dt>
                                        <dd className="mono">{colour.sku}</dd>
                                    </>
                                )}
                                <dt>Availability</dt>
                                <dd>{colour.is_available ? <span className="badge badge-success">Available</span> : <span className="badge">Unavailable</span>}</dd>
                                <dt>Images</dt>
                                <dd>{colour.images.length ? colour.images.map((i: Rec) => VIEW_LABEL[i.view_type] || i.view_type).join(", ") : "None uploaded"}</dd>
                            </dl>
                        )}
                    </section>

                    {p.fabrics.length > 0 && (
                        <section>
                            <div className="row between">
                                <h4>Fabric options</h4>
                                {colour && fabricsForColour.length < p.fabrics.length && <span className="small muted">{fabricsForColour.length} of {p.fabrics.length} offered in {colour.name}</span>}
                            </div>
                            <div className="stack mt-2" style={{ "--gap": "8px" }}>
                                {p.fabrics.map((f: Rec) => {
                                    const ok = fabricsForColour.some((x) => x.id === f.id)
                                    return (
                                        <button key={f.id} className="b-fabric" aria-pressed={f.id === fabricId} disabled={!ok} onClick={() => setFabricId(f.id)} title={ok ? undefined : `Not offered in ${colour?.name}`}>
                                            <input type="radio" readOnly checked={f.id === fabricId} tabIndex={-1} aria-hidden="true" />
                                            {f.swatch_path ? <img className="b-fabric-sw" src={f.swatch_path} alt="" /> : <span className="b-fabric-sw" />}
                                            <span style={{ minWidth: 0 }}>
                                                <strong className="small">{f.name}</strong> <span className="tiny muted mono">{f.code}</span>
                                                <span className="tiny muted" style={{ display: "block" }}>
                                                    {f.composition} · {f.fabric_type}
                                                    {fabricWeight(f) ? ` · ${fabricWeight(f)}` : ""}
                                                    {f.stretch_type ? ` · ${f.stretch_type}` : ""}
                                                </span>
                                                {f.sustainability && <span className="tiny" style={{ color: "var(--success)", display: "block" }}>{f.sustainability}</span>}
                                            </span>
                                        </button>
                                    )
                                })}
                            </div>
                        </section>
                    )}

                    <section>
                        <h4>Sizes {colour && sizeIds.size < p.sizes.length ? <span className="small muted">in {colour.name}</span> : null}</h4>
                        <div className="row-wrap mt-2" style={{ "--gap": "6px" }}>
                            {p.sizes.length === 0 && <span className="small muted">No sizes set up.</span>}
                            {p.sizes.map((s: Rec) => (
                                <span key={s.id} className={`badge ${sizeIds.has(s.id) ? "badge-outline" : ""}`} style={sizeIds.has(s.id) ? { color: "var(--ink)" } : { textDecoration: "line-through" }} title={sizeIds.has(s.id) ? undefined : `Not offered in ${colour?.name}`}>
                                    {s.label}
                                </span>
                            ))}
                        </div>
                    </section>

                    <div className="row-wrap" style={{ "--gap": "8px" }}>
                        <button className="btn btn-secondary" onClick={() => setCollectOpen(true)}>
                            <Icon name="grid" size={16} /> Add to collection
                        </button>
                        <button className="btn btn-secondary" onClick={() => openPdf(`/style/${encodeURIComponent(p.style_number)}?${colourId ? `colour=${colourId}` : ""}${fabricId ? `&fabric=${fabricId}` : ""}`)}>
                            <Icon name="download" size={16} /> Style sheet PDF{colour ? ` (${colour.name})` : ""}
                        </button>
                        <button className="btn btn-ghost" onClick={() => openPdf(`/style/${encodeURIComponent(p.style_number)}`)}>
                            <Icon name="printer" size={16} /> Full sheet
                        </button>
                    </div>

                    {p.specifications?.length > 0 && (
                        <section>
                            <h4>Specifications</h4>
                            <div className="table-wrap mt-2">
                                <table className="table">
                                    <tbody>
                                        {p.specifications.map((s: Rec, i: number) => (
                                            <tr key={i}>
                                                <td className="muted" style={{ width: "40%" }}>
                                                    {s.label ?? s.key ?? s.name}
                                                </td>
                                                <td>{s.value}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </section>
                    )}
                </div>
            </div>

            <section className="mt-8" id="order">
                {discontinued ? (
                    <Alert tone="warning">This style is discontinued and can no longer be ordered.</Alert>
                ) : cartConfig === undefined ? (
                    <Loading />
                ) : (
                    <>
                        {p.in_cart_item_id && (
                            <div className="mb-4">
                                <Alert>
                                    This style is already in your <Link to="/portal/cart">order cart</Link>. Changes here update that line.
                                </Alert>
                            </div>
                        )}
                        <ItemConfigurator
                            key={`${p.id}-${p.in_cart_item_id || "new"}`}
                            product={p}
                            initial={cartConfig ? { lines: cartConfig.lines, remarks: cartConfig.remarks } : { lines: colourId ? [{ product_colour_id: colourId, product_fabric_id: fabricId, sizes: {} }] : [] }}
                            submitLabel={p.in_cart_item_id ? "Update in cart" : "Add to order cart"}
                            onColourFocus={setColourId}
                            onSubmit={saveToCart}
                        />
                    </>
                )}
            </section>

            {p.related?.length > 0 && (
                <section className="mt-8">
                    <h2 className="mb-4">Related styles</h2>
                    <div className="grid grid-cards">
                        {p.related.map((r: Rec) => (
                            <ProductCard key={r.id} p={r} />
                        ))}
                    </div>
                </section>
            )}
            <AddToCollectionModal open={collectOpen} onClose={() => setCollectOpen(false)} productIds={[p.id]} onDone={reload} />
        </div>
    )
}
