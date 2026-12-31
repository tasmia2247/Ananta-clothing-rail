import { useEffect, useMemo, useState } from "react"
import type { ChangeEvent, Dispatch, FormEvent, SetStateAction } from "react"
import type { Rec } from "../../types.ts"
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom"
import { api, openPdf } from "../../lib/api.ts"
import { fmtNum, GENDER_LABEL, PRODUCT_STATUS, VIEW_LABEL, fabricWeight } from "../../lib/format.ts"
import { Alert, Empty, Field, Icon, Img, ImageDrop, Loading, Modal, PageHead, StatusBadge, Swatch, Toggle, useAsync, useConfirm } from "../../components/ui.tsx"
import { ColourRail, SpinViewer, viewsOf } from "../../components/Garment3D.tsx"
import { move, MoveButtons, titleCase, useCategories, useRunner, VIEW_TYPES } from "./shared.tsx"

type FieldEvent = ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>

const TABS = [
    { key: "general", label: "General" },
    { key: "colours", label: "Colours & images" },
    { key: "fabrics", label: "Fabrics" },
    { key: "sizes", label: "Sizes & MOQ" },
    { key: "images", label: "General images" },
]

// ---------- 3D preview ----------
function Preview3D({ product, open, onClose }: { product: Rec; open: boolean; onClose: () => void }) {
    const withFront: Rec[] = product.colours.filter((c: Rec) => viewsOf(c.images).front)
    const [mode, setMode] = useState("3d")
    const [cid, setCid] = useState(withFront[0]?.id)
    const colour = withFront.find((c) => c.id === cid) || withFront[0]
    const v = viewsOf(colour?.images || [])
    return (
        <Modal open={open} onClose={onClose} title={`3D preview · ${product.style_number}`} size="xl">
            <div className="row between mb-2" style={{ flexWrap: "wrap", gap: 12 }}>
                <div className="view-switch" style={{ marginBottom: 0 }} role="group" aria-label="Preview type">
                    {[["3d", "3D view"], ["rail", "Colour rail"]].map(([k, l]) => (
                        <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>
                    ))}
                </div>
                {mode === "3d" && withFront.length > 1 && (
                    <div className="row-wrap" style={{ "--gap": "6px" }}>
                        {withFront.map((c) => (
                            <button key={c.id} type="button" className={`chip ${c.id === colour?.id ? "active" : ""}`} onClick={() => setCid(c.id)}>
                                <Swatch hex={c.hex} /> {c.name}
                            </button>
                        ))}
                    </div>
                )}
            </div>
            <p className="small muted mb-4">This is how buyers see the style. Upload Front, Back and Side images for each colour for the full turn.</p>
            {mode === "3d" ? <SpinViewer key={colour?.id} front={v.front} back={v.back} side={v.side} name={product.name} height={480} /> : <ColourRail product={product} height={520} />}
        </Modal>
    )
}

// ---------- General ----------
interface Spec {
    label: string
    value: string
}
interface ProductForm {
    style_number: string
    name: string
    category_id: string
    subcategory_id: string
    gender: string
    garment_kind: string
    description: string
    status: string
    moq: string
    moq_per_colour: string
    is_active: boolean
    is_featured: boolean
    is_new_arrival: boolean
    specifications: Spec[]
    size_set_id: string
}
const emptyForm: ProductForm = {
    style_number: "", name: "", category_id: "", subcategory_id: "", gender: "unisex", garment_kind: "other", description: "", status: "available",
    moq: "", moq_per_colour: "0", is_active: true, is_featured: false, is_new_arrival: false, specifications: [], size_set_id: "",
}

function GeneralTab({ product, meta, onSaved }: { product: Rec | null; meta: Rec; onSaved: (id: number, created: boolean) => void }) {
    const isNew = !product
    const cats = useCategories()
    const sizeSets = useAsync<Rec[]>(() => (isNew ? api.get("/admin/size-sets").then((d) => d.items) : Promise.resolve([])), [isNew])
    const [f, setF] = useState(emptyForm)
    const [busy, setBusy] = useState(false)
    const [err, setErr] = useState("")
    const runner = useRunner()
    useEffect(() => {
        if (product)
            setF({
                style_number: product.style_number, name: product.name, category_id: String(product.category.id), subcategory_id: product.subcategory ? String(product.subcategory.id) : "",
                gender: product.gender, garment_kind: product.garment_kind, description: product.description || "", status: product.status, moq: String(product.moq ?? 0),
                moq_per_colour: String(product.moq_per_colour ?? 0), is_active: product.is_active, is_featured: product.is_featured, is_new_arrival: product.is_new_arrival,
                specifications: product.specifications || [], size_set_id: "",
            })
    }, [product])
    const set = (k: string) => (e: FieldEvent | boolean) => setF((x) => ({ ...x, [k]: typeof e === "object" && e?.target ? (e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value) : e }))
    const cat = (cats.data || []).find((c) => String(c.id) === f.category_id)
    const suggest = async () => {
        if (!f.category_id) return setErr("Choose a category first to suggest a style number.")
        const r = await runner(() => api.get("/admin/products/next-style", { category_id: f.category_id }))
        if (r) setF((x) => ({ ...x, style_number: r.style_number }))
    }
    const onCategory = (e: ChangeEvent<HTMLSelectElement>) => {
        const id = e.target.value
        const c = (cats.data || []).find((x) => String(x.id) === id)
        setF((x) => ({ ...x, category_id: id, subcategory_id: "", size_set_id: isNew && c?.default_size_set_id ? String(c.default_size_set_id) : x.size_set_id }))
    }
    const specs = f.specifications
    const setSpec = (i: number, k: string, v: string) => setF((x) => ({ ...x, specifications: x.specifications.map((s, j) => (j === i ? { ...s, [k]: v } : s)) }))
    const submit = async (e: FormEvent) => {
        e.preventDefault()
        setErr("")
        const body: Rec = {
            ...f,
            category_id: Number(f.category_id) || "",
            subcategory_id: f.subcategory_id ? Number(f.subcategory_id) : null,
            moq: f.moq === "" ? undefined : f.moq,
            specifications: specs.filter((s) => s.label?.trim()),
        }
        delete body.size_set_id
        if (isNew && f.size_set_id) body.size_set_id = Number(f.size_set_id)
        setBusy(true)
        try {
            if (isNew) {
                const r = await api.post("/admin/products", body)
                onSaved(r.id, true)
            } else {
                await api.put(`/admin/products/${product!.id}`, body)
                onSaved(product!.id, false)
            }
        } catch (ex) {
            setErr((ex as Error).message)
        }
        setBusy(false)
    }
    return (
        <form className="stack" style={{ "--gap": "20px" }} onSubmit={submit}>
            {err && <Alert tone="error">{err}</Alert>}
            <div className="panel">
                <h3 className="mb-4">Style details</h3>
                <div className="grid grid-3">
                    <Field label="Category" required>
                        <select className="select" value={f.category_id} onChange={onCategory} required>
                            <option value="">Choose…</option>
                            {(cats.data || []).map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.name} ({c.code})
                                </option>
                            ))}
                        </select>
                    </Field>
                    <Field label="Subcategory">
                        <select className="select" value={f.subcategory_id} onChange={set("subcategory_id")} disabled={!cat}>
                            <option value="">None</option>
                            {(cat?.subcategories || []).map((s: Rec) => (
                                <option key={s.id} value={s.id}>
                                    {s.name}
                                    {s.is_active ? "" : " (inactive)"}
                                </option>
                            ))}
                        </select>
                    </Field>
                    <Field label="Style number" required hint="Unique, e.g. AN-DNM-001">
                        <div className="row" style={{ "--gap": "6px" }}>
                            <input className="input" value={f.style_number} onChange={set("style_number")} required style={{ textTransform: "uppercase" }} />
                            <button type="button" className="btn btn-secondary btn-sm" onClick={suggest} title="Suggest the next free number for this category">
                                Suggest
                            </button>
                        </div>
                    </Field>
                    <div style={{ gridColumn: "span 2" }}>
                        <Field label="Product name" required>
                            <input className="input" value={f.name} onChange={set("name")} required />
                        </Field>
                    </div>
                    <Field label="Status">
                        <select className="select" value={f.status} onChange={set("status")}>
                            {meta.statuses.map((s: string) => (
                                <option key={s} value={s}>
                                    {PRODUCT_STATUS[s]?.label || s}
                                </option>
                            ))}
                        </select>
                    </Field>
                    <Field label="Gender">
                        <select className="select" value={f.gender} onChange={set("gender")}>
                            {meta.genders.map((g: string) => (
                                <option key={g} value={g}>
                                    {GENDER_LABEL[g] || g}
                                </option>
                            ))}
                        </select>
                    </Field>
                    <Field label="Garment type" hint="Used for the homepage clothing rail.">
                        <select className="select" value={f.garment_kind} onChange={set("garment_kind")}>
                            {meta.garment_kinds.map((g: string) => (
                                <option key={g} value={g}>
                                    {titleCase(g)}
                                </option>
                            ))}
                        </select>
                    </Field>
                    {isNew ? (
                        <Field label="Size set" hint="Defaults to the category's size set.">
                            <select className="select" value={f.size_set_id} onChange={set("size_set_id")}>
                                <option value="">None</option>
                                {(sizeSets.data || []).map((s) => (
                                    <option key={s.id} value={s.id}>
                                        {s.name} ({s.sizes.map((z: Rec) => z.label).join(", ")})
                                    </option>
                                ))}
                            </select>
                        </Field>
                    ) : (
                        <div />
                    )}
                    <Field label="MOQ per style (pcs)" hint={isNew ? "Leave empty to use the size set's default." : "Total pieces across colours."}>
                        <input className="input" type="number" min="0" step="1" value={f.moq} onChange={set("moq")} />
                    </Field>
                    <Field label="MOQ per colour (pcs)" hint="0 = no per-colour minimum.">
                        <input className="input" type="number" min="0" step="1" value={f.moq_per_colour} onChange={set("moq_per_colour")} />
                    </Field>
                </div>
                <div className="mt-4">
                    <Field label="Description">
                        <textarea className="textarea" rows={4} value={f.description} onChange={set("description")} />
                    </Field>
                </div>
                <div className="row-wrap mt-4" style={{ "--gap": "24px" }}>
                    <Toggle checked={f.is_active} onChange={set("is_active")} label="Active (visible to buyers)" />
                    <Toggle checked={f.is_featured} onChange={set("is_featured")} label="Featured (homepage rail)" />
                    <Toggle checked={f.is_new_arrival} onChange={set("is_new_arrival")} label="New arrival" />
                </div>
            </div>
            <div className="panel">
                <div className="panel-title">
                    <div>
                        <h3>Specifications</h3>
                        <div className="small muted">Fit, rise, closure, wash, trims… shown on the product page and style sheet.</div>
                    </div>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setF((x) => ({ ...x, specifications: [...x.specifications, { label: "", value: "" }] }))}>
                        <Icon name="plus" size={14} /> Add row
                    </button>
                </div>
                {!specs.length && <p className="small muted">No specifications yet.</p>}
                <div className="stack" style={{ "--gap": "8px" }}>
                    {specs.map((s, i) => (
                        <div key={i} className="spec-row">
                            <input className="input" placeholder="Attribute (e.g. Fit)" value={s.label} onChange={(e) => setSpec(i, "label", e.target.value)} aria-label="Specification attribute" />
                            <input className="input" placeholder="Value" value={s.value} onChange={(e) => setSpec(i, "value", e.target.value)} aria-label="Specification value" />
                            <span className="row" style={{ "--gap": "2px" }}>
                                <MoveButtons index={i} count={specs.length} onMove={(d) => setF((x) => ({ ...x, specifications: move(x.specifications, i, d) }))} label="row" />
                                <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label="Remove row" onClick={() => setF((x) => ({ ...x, specifications: x.specifications.filter((_, j) => j !== i) }))}>
                                    <Icon name="trash" size={14} />
                                </button>
                            </span>
                        </div>
                    ))}
                </div>
            </div>
            <div className="row" style={{ justifyContent: "flex-end" }}>
                <button className="btn btn-lg" disabled={busy}>
                    {isNew ? "Create product" : "Save changes"}
                </button>
            </div>
        </form>
    )
}

// ---------- image grid (general and per-colour) ----------
function ImageGrid({
    images,
    onUpload,
    onViewType,
    onDelete,
    onReorder,
    defaultView = "front",
    emptyText,
}: {
    images: Rec[]
    onUpload: (files: File[], view: string) => unknown
    onViewType: (im: Rec, view: string) => unknown
    onDelete: (im: Rec) => unknown
    onReorder: (ids: number[]) => unknown
    defaultView?: string
    emptyText?: string
}) {
    const [view, setView] = useState(defaultView)
    const [busy, setBusy] = useState(false)
    return (
        <div className="stack">
            {!images.length && <p className="small muted">{emptyText || "No images yet."}</p>}
            <div className="row-wrap" style={{ alignItems: "flex-start" }}>
                {images.map((im, i) => (
                    <div key={im.id} className="img-card">
                        <a href={im.path} target="_blank" rel="noreferrer">
                            <Img src={im.path} alt={im.view_type} className="ph" />
                        </a>
                        <div className="bar">
                            <select value={im.view_type} onChange={(e) => onViewType(im, e.target.value)} aria-label="View type">
                                {VIEW_TYPES.map((v) => (
                                    <option key={v} value={v}>
                                        {VIEW_LABEL[v]}
                                    </option>
                                ))}
                            </select>
                            <div className="row between">
                                <MoveButtons index={i} count={images.length} onMove={(d) => onReorder(move(images, i, d).map((x) => x.id))} label="image" />
                                <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label="Delete image" onClick={() => onDelete(im)}>
                                    <Icon name="trash" size={14} />
                                </button>
                            </div>
                        </div>
                    </div>
                ))}
            </div>
            <div className="row-wrap" style={{ alignItems: "stretch" }}>
                <Field label="View type for new uploads">
                    <select className="select" style={{ width: 170 }} value={view} onChange={(e) => setView(e.target.value)}>
                        {VIEW_TYPES.map((v) => (
                            <option key={v} value={v}>
                                {VIEW_LABEL[v]}
                            </option>
                        ))}
                    </select>
                </Field>
                <div className="grow" style={{ minWidth: 240 }}>
                    <ImageDrop
                        disabled={busy}
                        label={busy ? "Uploading…" : "Drop photos here, or click to choose (JPEG, PNG, WebP and more; large photos are resized)"}
                        onFiles={async (files) => {
                            setBusy(true)
                            await onUpload(files, view)
                            setBusy(false)
                        }}
                    />
                </div>
            </div>
        </div>
    )
}

function ImagesTab({ product, reload }: { product: Rec; reload: () => unknown }) {
    const runner = useRunner()
    const confirm = useConfirm()
    const id = product.id
    return (
        <div className="panel">
            <div className="panel-title">
                <div>
                    <h3>General images</h3>
                    <div className="small muted">Style-level images (e.g. technical flats, detail shots). Colour-specific photos belong under Colours & images.</div>
                </div>
            </div>
            <ImageGrid
                images={product.images}
                defaultView="detail"
                onUpload={async (files, view) => (await runner(() => api.upload(`/admin/products/${id}/images`, files, "images", { view_type: view }), "Images uploaded")) && reload()}
                onViewType={async (im, v) => (await runner(() => api.put(`/admin/products/images/${im.id}`, { view_type: v }))) && reload()}
                onDelete={async (im) => (await confirm({ title: "Delete image?", message: "The image file is removed unless an order still references it.", danger: true, confirmText: "Delete" })) && (await runner(() => api.del(`/admin/products/images/${im.id}`), "Image deleted")) && reload()}
                onReorder={async (ids) => (await runner(() => api.put(`/admin/products/${id}/images/order`, { ids }))) && reload()}
            />
        </div>
    )
}

// ---------- Colours ----------
function ColourBlock({ product, c, index, count, onReorder, reload }: { product: Rec; c: Rec; index: number; count: number; onReorder: (dir: number) => void; reload: () => unknown }) {
    const runner = useRunner()
    const confirm = useConfirm()
    const [open, setOpen] = useState(index === 0)
    const [sku, setSku] = useState(c.sku || "")
    const [fabricIds, setFabricIds] = useState(new Set<number>(c.fabric_ids))
    const [sizeIds, setSizeIds] = useState(new Set<number>(c.size_ids))
    useEffect(() => {
        setSku(c.sku || "")
        setFabricIds(new Set(c.fabric_ids))
        setSizeIds(new Set(c.size_ids))
    }, [c])
    const base = `/admin/products/${product.id}/colours/${c.id}`
    const availSizes: Rec[] = product.sizes.filter((s: Rec) => s.is_available)
    const toggle = (setter: Dispatch<SetStateAction<Set<number>>>) => (id: number, on: boolean) =>
        setter((s) => {
            const n = new Set(s)
            on ? n.add(id) : n.delete(id)
            return n
        })
    const dirty = [...fabricIds].sort().join() !== [...c.fabric_ids].sort().join() || [...sizeIds].sort().join() !== [...c.size_ids].sort().join()
    const front = c.images.find((i: Rec) => i.view_type === "front") || c.images[0]
    return (
        <div className="colour-block">
            <div className="colour-head">
                <MoveButtons index={index} count={count} onMove={onReorder} label={c.name} />
                {front ? <Img src={front.path} className="mini-thumb" fallback="" /> : <Swatch hex={c.hex} size="lg" />}
                <div style={{ minWidth: 160 }}>
                    <div className="row" style={{ "--gap": "6px" }}>
                        <Swatch hex={c.hex} size="sm" />
                        <strong>{c.name}</strong>
                        <span className="tiny muted mono">
                            {c.code} · {c.hex}
                        </span>
                    </div>
                    <div className="tiny muted">
                        {c.family || "No family"} · {c.images.length} image{c.images.length === 1 ? "" : "s"}
                        {!c.master_active && <span className="badge badge-warning" style={{ marginLeft: 6 }}>Master colour inactive</span>}
                    </div>
                </div>
                <Field label="SKU">
                    <input
                        className="input input-sm"
                        style={{ width: 190 }}
                        value={sku}
                        onChange={(e) => setSku(e.target.value)}
                        onBlur={async () => sku !== (c.sku || "") && (await runner(() => api.put(base, { sku }), "SKU saved")) && reload()}
                    />
                </Field>
                <Toggle checked={c.is_available} onChange={async (v) => (await runner(() => api.put(base, { is_available: v }), v ? `${c.name} available` : `${c.name} hidden from buyers`)) && reload()} label="Available" />
                {!c.images.length && <span className="badge badge-danger">Needs images</span>}
                <span className="grow" />
                <button className="btn btn-ghost btn-sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
                    {open ? "Collapse" : "Images & restrictions"} <Icon name="chevronDown" size={14} style={{ transform: open ? "rotate(180deg)" : "none" }} />
                </button>
                <button
                    className="btn btn-ghost btn-icon btn-sm"
                    aria-label={`Remove ${c.name} from this product`}
                    title="Remove from this product"
                    onClick={async () =>
                        (await confirm({
                            title: `Remove ${c.name} from ${product.style_number}?`,
                            message: "Only this product is affected: the colour stays in the Colour Master and on other products. Its images for this product are deleted (submitted orders keep their snapshots).",
                            danger: true,
                            confirmText: "Remove colour",
                        })) &&
                        (await runner(() => api.del(base), `${c.name} removed`)) &&
                        reload()
                    }
                >
                    <Icon name="trash" size={15} />
                </button>
            </div>
            {open && (
                <div className="colour-body">
                    <div>
                        <h4 className="mb-2">Images for {c.name}</h4>
                        <p className="small muted mb-2">Upload real photos of this colourway: front, back, side, detail and fabric close-up. Buyers see these when they pick the colour.</p>
                        <ImageGrid
                            images={c.images}
                            emptyText="No images for this colour yet."
                            defaultView={c.images.some((i: Rec) => i.view_type === "front") ? (c.images.some((i: Rec) => i.view_type === "back") ? "detail" : "back") : "front"}
                            onUpload={async (files, view) => (await runner(() => api.upload(`${base}/images`, files, "images", { view_type: view }), "Images uploaded")) && reload()}
                            onViewType={async (im, v) => (await runner(() => api.put(`/admin/products/colour-images/${im.id}`, { view_type: v }))) && reload()}
                            onDelete={async (im) => (await confirm({ title: "Delete image?", message: "The image file is removed unless an order still references it.", danger: true, confirmText: "Delete" })) && (await runner(() => api.del(`/admin/products/colour-images/${im.id}`), "Image deleted")) && reload()}
                            onReorder={async (ids) => (await runner(() => api.put(`${base}/images/order`, { ids }))) && reload()}
                        />
                    </div>
                    <div className="grid grid-2">
                        <div>
                            <h4>Fabric restriction</h4>
                            <p className="tiny muted mb-2">Tick the fabrics this colour can be made in. Leave all unticked to allow every fabric on the product.</p>
                            {!product.fabrics.length ? (
                                <p className="small muted">Add fabrics to the product first.</p>
                            ) : (
                                <div className="check-grid">
                                    {product.fabrics.map((f: Rec) => (
                                        <label key={f.id} className="check">
                                            <input type="checkbox" checked={fabricIds.has(f.id)} onChange={(e) => toggle(setFabricIds)(f.id, e.target.checked)} />
                                            <span>
                                                {f.name} <span className="tiny muted">{f.code}</span>
                                            </span>
                                        </label>
                                    ))}
                                </div>
                            )}
                        </div>
                        <div>
                            <h4>Size restriction</h4>
                            <p className="tiny muted mb-2">Tick the sizes offered in this colour. Leave all unticked to allow every available size.</p>
                            {!availSizes.length ? (
                                <p className="small muted">Set up sizes for the product first.</p>
                            ) : (
                                <div className="check-grid">
                                    {availSizes.map((s) => (
                                        <label key={s.id} className="check">
                                            <input type="checkbox" checked={sizeIds.has(s.id)} onChange={(e) => toggle(setSizeIds)(s.id, e.target.checked)} />
                                            {s.label}
                                        </label>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                    <div className="row" style={{ justifyContent: "flex-end" }}>
                        <span className="small muted">
                            {fabricIds.size ? `${fabricIds.size} fabric${fabricIds.size === 1 ? "" : "s"}` : "All fabrics"} · {sizeIds.size ? `${sizeIds.size} size${sizeIds.size === 1 ? "" : "s"}` : "All sizes"}
                        </span>
                        <button
                            className="btn btn-sm"
                            disabled={!dirty}
                            onClick={async () => (await runner(() => api.put(base, { fabric_ids: [...fabricIds], size_ids: [...sizeIds] }), "Restrictions saved")) && reload()}
                        >
                            Save restrictions
                        </button>
                    </div>
                </div>
            )}
        </div>
    )
}

function ColoursTab({ product, reload }: { product: Rec; reload: () => unknown }) {
    const runner = useRunner()
    const master = useAsync<Rec[]>(() => api.get("/admin/colours", { active: "1" }).then((d) => d.items), [])
    const [pick, setPick] = useState("")
    const used = new Set(product.colours.map((c: Rec) => c.colour_id))
    const options = (master.data || []).filter((c) => !used.has(c.id))
    const add = async () => {
        if (!pick) return
        if (await runner(() => api.post(`/admin/products/${product.id}/colours`, { colour_id: Number(pick) }), "Colour added. Upload its images below.")) {
            setPick("")
            reload()
        }
    }
    const reorder = (i: number, d: number) => {
        const ids = move<Rec>(product.colours, i, d).map((c) => c.id)
        runner(() => api.put(`/admin/products/${product.id}/colours-order`, { ids })).then((ok) => ok && reload())
    }
    return (
        <div className="stack" style={{ "--gap": "16px" }}>
            <div className="panel">
                <div className="row-wrap between">
                    <div>
                        <h3>Colours</h3>
                        <div className="small muted">Pick colours from the Colour Master. Each colour needs its own uploaded images; colours without images are hidden from the gallery.</div>
                    </div>
                    <div className="row" style={{ "--gap": "8px" }}>
                        <select className="select" style={{ width: 240 }} value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Colour to add">
                            <option value="">Add a colour…</option>
                            {options.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.name} ({c.code}) {c.family ? `· ${c.family}` : ""}
                                </option>
                            ))}
                        </select>
                        <button className="btn" onClick={add} disabled={!pick}>
                            Add
                        </button>
                    </div>
                </div>
                <div className="small muted mt-2">
                    Missing a colour? <Link to="/admin/colours" className="link">Create it in the Colour Master</Link>.
                </div>
            </div>
            {!product.colours.length ? (
                <Empty title="No colours yet">Add at least one colour so buyers can order this style.</Empty>
            ) : (
                <div>
                    {product.colours.map((c: Rec, i: number) => (
                        <ColourBlock key={c.id} product={product} c={c} index={i} count={product.colours.length} onReorder={(d) => reorder(i, d)} reload={reload} />
                    ))}
                </div>
            )}
        </div>
    )
}

// ---------- Fabrics ----------
function FabricsTab({ product, reload }: { product: Rec; reload: () => unknown }) {
    const runner = useRunner()
    const master = useAsync<Rec[]>(() => api.get("/admin/fabrics").then((d) => d.items), [])
    const initial = (): number[] => product.fabrics.map((f: Rec) => f.fabric_id)
    const [ids, setIds] = useState(initial)
    const [def, setDef] = useState(() => product.fabrics.find((f: Rec) => f.is_default)?.fabric_id || product.fabrics[0]?.fabric_id)
    const [pick, setPick] = useState("")
    useEffect(() => {
        setIds(initial())
        setDef(product.fabrics.find((f: Rec) => f.is_default)?.fabric_id || product.fabrics[0]?.fabric_id)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [product])
    const byId = useMemo(() => Object.fromEntries((master.data || []).map((f) => [f.id, f])), [master.data])
    const dirty = ids.join() !== initial().join() || def !== (product.fabrics.find((f: Rec) => f.is_default)?.fabric_id || product.fabrics[0]?.fabric_id)
    const removedRestricted: Rec[] = product.fabrics.filter((f: Rec) => !ids.includes(f.fabric_id) && product.colours.some((c: Rec) => c.fabric_ids.includes(f.id)))
    const save = async () => {
        if (await runner(() => api.put(`/admin/products/${product.id}/fabrics`, { fabric_ids: ids, default_fabric_id: ids.includes(def) ? def : ids[0] }), "Fabrics saved")) reload()
    }
    const options = (master.data || []).filter((f) => !ids.includes(f.id) && f.is_active)
    return (
        <div className="panel">
            <div className="panel-title">
                <div>
                    <h3>Fabric options</h3>
                    <div className="small muted">Choose from the Fabric Master. Changing a master fabric later updates this product, but submitted orders keep their fabric snapshot.</div>
                </div>
            </div>
            <div className="row" style={{ "--gap": "8px" }}>
                <select className="select" style={{ maxWidth: 420 }} value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Fabric to add">
                    <option value="">Add a fabric…</option>
                    {options.map((f) => (
                        <option key={f.id} value={f.id}>
                            {f.code} · {f.name} · {f.composition} {fabricWeight(f) ? `· ${fabricWeight(f)}` : ""}
                        </option>
                    ))}
                </select>
                <button
                    className="btn btn-secondary"
                    disabled={!pick}
                    onClick={() => {
                        setIds((x) => [...x, Number(pick)])
                        if (!def) setDef(Number(pick))
                        setPick("")
                    }}
                >
                    Add
                </button>
                <Link to="/admin/fabrics" className="link small">
                    Manage Fabric Master
                </Link>
            </div>
            <div className="table-wrap mt-4">
                <table className="table">
                    <thead>
                        <tr>
                            <th style={{ width: 70 }}>Order</th>
                            <th>Fabric</th>
                            <th>Composition</th>
                            <th>Type</th>
                            <th>Weight</th>
                            <th>Stretch</th>
                            <th>Default</th>
                            <th />
                        </tr>
                    </thead>
                    <tbody>
                        {!ids.length && (
                            <tr>
                                <td colSpan={8} className="muted">
                                    No fabrics yet.
                                </td>
                            </tr>
                        )}
                        {ids.map((fid, i) => {
                            const f = byId[fid] || product.fabrics.find((x: Rec) => x.fabric_id === fid) || {}
                            return (
                                <tr key={fid}>
                                    <td>
                                        <MoveButtons index={i} count={ids.length} onMove={(d) => setIds((x) => move(x, i, d))} label="fabric" />
                                    </td>
                                    <td>
                                        <div className="row" style={{ "--gap": "8px" }}>
                                            <Img src={f.swatch_path} className="swatch-thumb" fallback="" />
                                            <span>
                                                <strong className="small">{f.name}</strong>
                                                <div className="tiny muted mono">{f.code}</div>
                                            </span>
                                            {f.is_active === false && <span className="badge badge-warning">Inactive</span>}
                                        </div>
                                    </td>
                                    <td className="small">{f.composition}</td>
                                    <td className="small">{titleCase(f.fabric_type)}</td>
                                    <td className="small">{fabricWeight(f)}</td>
                                    <td className="small">{f.stretch_type || "—"}</td>
                                    <td>
                                        <input type="radio" name="default-fabric" checked={def === fid} onChange={() => setDef(fid)} aria-label={`Default fabric ${f.name}`} />
                                    </td>
                                    <td className="right">
                                        <button className="btn btn-ghost btn-icon btn-sm" aria-label={`Remove ${f.name}`} onClick={() => setIds((x) => x.filter((y) => y !== fid))}>
                                            <Icon name="trash" size={14} />
                                        </button>
                                    </td>
                                </tr>
                            )
                        })}
                    </tbody>
                </table>
            </div>
            {removedRestricted.length > 0 && (
                <div className="mt-3">
                    <Alert tone="warning">Removing {removedRestricted.map((f) => f.name).join(", ")} also removes it from colour-specific fabric restrictions.</Alert>
                </div>
            )}
            <div className="row mt-4" style={{ justifyContent: "flex-end" }}>
                {dirty && (
                    <button className="btn btn-ghost" onClick={() => (setIds(initial()), setDef(product.fabrics.find((f: Rec) => f.is_default)?.fabric_id))}>
                        Discard
                    </button>
                )}
                <button className="btn" disabled={!dirty} onClick={save}>
                    Save fabrics
                </button>
            </div>
        </div>
    )
}

// ---------- Sizes ----------
function SizesTab({ product, reload }: { product: Rec; reload: () => unknown }) {
    const runner = useRunner()
    const sets = useAsync<Rec[]>(() => api.get("/admin/size-sets").then((d) => d.items), [])
    const [setId, setSetId] = useState(product.size_set?.id ? String(product.size_set.id) : "")
    const [avail, setAvail] = useState(new Set<number>(product.sizes.filter((s: Rec) => s.is_available).map((s: Rec) => s.id)))
    const [moq, setMoq] = useState(String(product.moq ?? 0))
    const [moqColour, setMoqColour] = useState(String(product.moq_per_colour ?? 0))
    useEffect(() => {
        setSetId(product.size_set?.id ? String(product.size_set.id) : "")
        setAvail(new Set(product.sizes.filter((s: Rec) => s.is_available).map((s: Rec) => s.id)))
        setMoq(String(product.moq ?? 0))
        setMoqColour(String(product.moq_per_colour ?? 0))
    }, [product])
    const chosen = (sets.data || []).find((s) => String(s.id) === setId)
    const changedSet = setId !== (product.size_set?.id ? String(product.size_set.id) : "")
    const sizes: Rec[] = changedSet ? chosen?.sizes || [] : product.sizes
    const onSet = (v: string) => {
        setSetId(v)
        const s = (sets.data || []).find((x) => String(x.id) === v)
        if (v !== String(product.size_set?.id || "")) setAvail(new Set((s?.sizes || []).map((z: Rec) => z.id)))
        else setAvail(new Set(product.sizes.filter((z: Rec) => z.is_available).map((z: Rec) => z.id)))
    }
    const save = async () => {
        const body: Rec = { size_set_id: setId ? Number(setId) : null, moq, moq_per_colour: moqColour }
        // A new set makes all its sizes available first; the availability list applies after.
        body.available_size_ids = [...avail]
        if (await runner(() => api.put(`/admin/products/${product.id}/sizes`, body), "Sizes and MOQ saved")) reload()
    }
    return (
        <div className="panel">
            <h3>Sizes & minimum order quantity</h3>
            <p className="small muted mb-4">The size set defines the size columns buyers fill in. Untick sizes this style is not offered in.</p>
            <div className="grid grid-3">
                <Field label="Size set">
                    <select className="select" value={setId} onChange={(e) => onSet(e.target.value)}>
                        <option value="">No size set</option>
                        {(sets.data || []).map((s) => (
                            <option key={s.id} value={s.id}>
                                {s.name}
                                {s.is_active ? "" : " (inactive)"}
                            </option>
                        ))}
                    </select>
                </Field>
                <Field label="MOQ per style (pcs)">
                    <input className="input" type="number" min="0" step="1" value={moq} onChange={(e) => setMoq(e.target.value)} />
                </Field>
                <Field label="MOQ per colour (pcs)" hint="0 = no per-colour minimum.">
                    <input className="input" type="number" min="0" step="1" value={moqColour} onChange={(e) => setMoqColour(e.target.value)} />
                </Field>
            </div>
            {changedSet && product.colours.some((c: Rec) => c.size_ids.length) && (
                <div className="mt-3">
                    <Alert tone="warning">Changing the size set clears colour-specific size restrictions on this product.</Alert>
                </div>
            )}
            {chosen && changedSet && chosen.default_moq > 0 && (
                <p className="small muted mt-2">
                    This set suggests an MOQ of {fmtNum(chosen.default_moq)} pcs.{" "}
                    <button className="link" onClick={() => setMoq(String(chosen.default_moq))}>
                        Use it
                    </button>
                </p>
            )}
            <div className="mt-4">
                <span className="label">Available sizes</span>
                {!sizes.length ? (
                    <p className="small muted mt-1">{setId ? "This size set has no sizes." : "Choose a size set."}</p>
                ) : (
                    <div className="check-grid mt-2">
                        {sizes.map((s) => (
                            <label key={s.id} className="chip" aria-pressed={avail.has(s.id)} style={{ cursor: "pointer" }}>
                                <input
                                    type="checkbox"
                                    hidden
                                    checked={avail.has(s.id)}
                                    onChange={(e) =>
                                        setAvail((x) => {
                                            const n = new Set(x)
                                            e.target.checked ? n.add(s.id) : n.delete(s.id)
                                            return n
                                        })
                                    }
                                />
                                {avail.has(s.id) && <Icon name="check" size={13} />} {s.label}
                            </label>
                        ))}
                    </div>
                )}
            </div>
            <div className="row mt-6" style={{ justifyContent: "flex-end" }}>
                <Link to="/admin/size-sets" className="link small">
                    Manage size sets
                </Link>
                <button className="btn" onClick={save}>
                    Save sizes & MOQ
                </button>
            </div>
        </div>
    )
}

// ---------- page ----------
export default function ProductEdit() {
    const { id } = useParams()
    const isNew = !id
    const nav = useNavigate()
    const confirm = useConfirm()
    const runner = useRunner()
    const [params, setParams] = useSearchParams()
    const [preview, setPreview] = useState(false)
    const tab = isNew ? "general" : params.get("tab") || "general"
    const meta = useAsync(() => api.get("/admin/products/meta"), [])
    const prod = useAsync(() => (isNew ? Promise.resolve(null) : api.get(`/admin/products/${id}`).then((d) => d.product)), [id])
    const product = prod.data
    if (meta.loading || (prod.loading && !product && !isNew)) return <Loading />
    if (prod.error) return <Alert tone="error">{prod.error.message}</Alert>
    const reload = () => prod.reload()
    const onSaved = (newId: number, created: boolean) => {
        if (created) {
            runner(async () => true, "Product created. Now add colours and their images.")
            nav(`/admin/products/${newId}?tab=colours`, { replace: true })
        } else {
            runner(async () => true, "Product saved")
            reload()
        }
    }
    const remove = async () => {
        const ok = await confirm({
            title: `Delete ${product.style_number}?`,
            message: "This permanently removes the product, its colours and images. Submitted orders keep their snapshot. Consider deactivating instead.",
            danger: true,
            confirmText: "Delete product",
        })
        if (ok && (await runner(() => api.del(`/admin/products/${product.id}`), `${product.style_number} deleted`))) nav("/admin/products")
    }
    const missingImages: Rec[] = product?.colours.filter((c: Rec) => !c.images.length) || []
    return (
        <>
            <div className="small mb-2">
                <Link to="/admin/products" className="link">
                    ← Products
                </Link>
            </div>
            <PageHead
                eyebrow={isNew ? "New product" : product.category.name}
                title={isNew ? "Add product" : `${product.style_number} · ${product.name}`}
                subtitle={
                    !isNew && (
                        <span className="row-wrap" style={{ "--gap": "8px" }}>
                            <StatusBadge kind="product" status={product.status} />
                            <span className={`badge ${product.is_active ? "badge-success" : ""}`}>{product.is_active ? "Active" : "Inactive"}</span>
                            <span className="small muted">
                                {fmtNum(product.view_count)} views · in {fmtNum(product.order_count)} order{product.order_count === 1 ? "" : "s"} · saved by {fmtNum(product.wishlist_count)} buyer{product.wishlist_count === 1 ? "" : "s"}
                            </span>
                        </span>
                    )
                }
                actions={
                    !isNew && (
                        <>
                            <button
                                className="btn btn-secondary"
                                onClick={async () => (await runner(() => api.put(`/admin/products/${product.id}/active`, { is_active: !product.is_active }), product.is_active ? "Deactivated" : "Activated")) && reload()}
                            >
                                {product.is_active ? "Deactivate" : "Activate"}
                            </button>
                            <button className="btn btn-secondary" onClick={() => setPreview(true)}>
                                <Icon name="eye" size={16} /> 3D preview
                            </button>
                            <button className="btn btn-secondary" onClick={() => openPdf(`/style/${product.id}`)}>
                                <Icon name="download" size={16} /> Style sheet
                            </button>
                            <button className="btn btn-ghost btn-icon" onClick={remove} aria-label="Delete product" title="Delete product">
                                <Icon name="trash" />
                            </button>
                        </>
                    )
                }
            />
            {!isNew && missingImages.length > 0 && (
                <div className="mb-4">
                    <Alert tone="warning">
                        {missingImages.map((c) => c.name).join(", ")} {missingImages.length === 1 ? "has" : "have"} no images yet. Upload real colour images under Colours & images.
                    </Alert>
                </div>
            )}
            {isNew && (
                <>
                    <div className="tabs mb-4" role="tablist">
                        {TABS.map((t) => (
                            <button
                                key={t.key}
                                type="button"
                                role="tab"
                                className="tab"
                                aria-selected={t.key === "general"}
                                disabled={t.key !== "general"}
                                title={t.key === "general" ? undefined : "Available after you create the product"}
                                style={t.key === "general" ? undefined : { opacity: 0.45, cursor: "not-allowed" }}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>
                    <div className="mb-6">
                        <Alert>
                            <strong>Step 1 of 2:</strong> fill in the details below and click <strong>Create product</strong>. The
                            product's <strong>Colours &amp; images</strong> tab then opens, where you add colours and upload each
                            colour's photos (front, back, side, detail, fabric).
                        </Alert>
                    </div>
                </>
            )}
            {!isNew && (
                <div className="tabs mb-6" role="tablist">
                    {TABS.map((t) => (
                        <button key={t.key} role="tab" className="tab" aria-selected={tab === t.key} onClick={() => setParams({ tab: t.key }, { replace: true })}>
                            {t.label}
                            {t.key === "colours" && ` (${product.colours.length})`}
                            {t.key === "fabrics" && ` (${product.fabrics.length})`}
                            {t.key === "images" && ` (${product.images.length})`}
                        </button>
                    ))}
                </div>
            )}
            {tab === "general" && <GeneralTab product={product} meta={meta.data} onSaved={onSaved} />}
            {tab === "colours" && product && <ColoursTab product={product} reload={reload} />}
            {tab === "fabrics" && product && <FabricsTab product={product} reload={reload} />}
            {tab === "sizes" && product && <SizesTab product={product} reload={reload} />}
            {tab === "images" && product && <ImagesTab product={product} reload={reload} />}
            {product && preview && <Preview3D product={product} open onClose={() => setPreview(false)} />}
        </>
    )
}
