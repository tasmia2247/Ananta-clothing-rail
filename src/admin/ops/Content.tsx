import { useEffect, useState } from "react"
import type { FormEvent, ReactNode } from "react"
import type { Rec } from "../../types.ts"
import { useSearchParams } from "react-router-dom"
import { api } from "../../lib/api.ts"
import { Alert, Badge, Empty, Field, Icon, ImageDrop, Img, Loading, Modal, PageHead, SearchBox, Toggle, useAsync, useConfirm, useDebounced } from "../../components/ui.tsx"
import { move, useAction, useForm } from "./common.tsx"

const TABS: [string, string][] = [
    ["slider", "Homepage slider"],
    ["sections", "Content sections"],
    ["featured", "Featured"],
    ["company", "Company information"],
]

/** [key, label, input type, required, hint] */
type EntryField = [string, string, string?, boolean?, string?]

// ---------- generic edit modal for slides and content entries ----------
function EntryModal({
    open,
    onClose,
    title,
    entry,
    fields,
    onSave,
    busy,
}: {
    open: boolean
    onClose: () => void
    title: ReactNode
    entry: Rec | null
    fields: EntryField[]
    onSave: (v: Rec) => void
    busy: boolean
}) {
    const [v, set, setV] = useForm<Rec>({})
    useEffect(() => {
        if (open) setV({ is_active: true, ...entry })
    }, [open, entry]) // eslint-disable-line react-hooks/exhaustive-deps
    return (
        <Modal
            open={open}
            onClose={onClose}
            title={title}
            size="lg"
            footer={
                <>
                    <button className="btn btn-secondary" onClick={onClose}>
                        Cancel
                    </button>
                    <button className="btn" form="entry-form" disabled={busy}>
                        Save
                    </button>
                </>
            }
        >
            <form
                id="entry-form"
                className="stack"
                onSubmit={(e) => {
                    e.preventDefault()
                    onSave(v)
                }}
            >
                {fields.map(([k, label, type, req, hint]) =>
                    type === "textarea" ? (
                        <Field key={k} label={label} required={req} hint={hint}>
                            <textarea className="textarea" style={{ minHeight: 140 }} value={v[k] || ""} onChange={set(k)} required={req} />
                        </Field>
                    ) : (
                        <Field key={k} label={label} required={req} hint={hint}>
                            <input className="input" value={v[k] || ""} onChange={set(k)} required={req} />
                        </Field>
                    )
                )}
                <Toggle checked={v.is_active} onChange={(x) => setV({ ...v, is_active: x })} label="Visible on the website" />
            </form>
        </Modal>
    )
}

const SLIDE_FIELDS: EntryField[] = [
    ["title", "Title", "text", true],
    ["subtitle", "Subtitle", "textarea"],
    ["button_text", "Button text"],
    ["button_link", "Button link", "text", false, "A site path such as /collections or /register, or a full URL."],
]
const CONTENT_FIELDS: EntryField[] = [
    ["title", "Title"],
    ["subtitle", "Subtitle"],
    ["body", "Body text", "textarea", false, "Plain text. Line breaks are kept."],
    ["link", "Link", "text", false, "Optional path or URL."],
    ["link_text", "Link text"],
]

// A list of entries (slides or content) with image, visibility, reorder, edit and delete.
function EntryList({
    items,
    base,
    orderUrl,
    fields,
    entityName,
    reload,
    section,
}: {
    items: Rec[]
    base: string
    orderUrl: string
    fields: EntryField[]
    entityName: string
    reload: () => void
    section?: string
}) {
    const confirm = useConfirm()
    const [run, busy] = useAction()
    const [editing, setEditing] = useState<Rec | null>(null) // entry or {} for new
    const [list, setList] = useState<Rec[]>(items)
    useEffect(() => { setList(items) }, [items])

    const save = async (v: Rec) => {
        const body = Object.fromEntries([...fields.map(([k]) => k), "is_active"].map((k) => [k, v[k] ?? (k === "is_active" ? true : "")]))
        if (section && !v.id) body.section = section
        const ok = await run(() => (v.id ? api.put(`${base}/${v.id}`, body) : api.post(base, body)), `${entityName} saved.`)
        if (ok) {
            setEditing(null)
            reload()
        }
    }
    const toggle = async (it: Rec) => {
        if (await run(() => api.put(`${base}/${it.id}`, { is_active: !it.is_active }))) reload()
    }
    const remove = async (it: Rec) => {
        if (!(await confirm({ title: `Delete ${entityName.toLowerCase()}?`, message: `"${it.title || "Untitled"}" is removed from the website.`, danger: true, confirmText: "Delete" }))) return
        if (await run(() => api.del(`${base}/${it.id}`), `${entityName} deleted.`)) reload()
    }
    const reorder = async (i: number, dir: number) => {
        const next = move(list, i, dir)
        setList(next)
        if (!(await run(() => api.put(orderUrl, { ids: next.map((x) => x.id) })))) reload()
    }
    const upload = async (it: Rec, files: File[]) => {
        if (await run(() => api.upload(`${base}/${it.id}/image`, files[0]), "Image uploaded.")) reload()
    }
    const removeImage = async (it: Rec) => {
        if (await run(() => api.del(`${base}/${it.id}/image`), "Image removed.")) reload()
    }

    return (
        <div className="stack" style={{ "--gap": "10px" }}>
            {!list.length && <Empty title={`No ${entityName.toLowerCase()} entries yet`} />}
            {list.map((it, i) => (
                <div key={it.id} className="panel row" style={{ alignItems: "flex-start", padding: 14, opacity: it.is_active ? 1 : 0.65 }}>
                    <div className="stack" style={{ "--gap": "2px" }}>
                        <button className="btn btn-ghost btn-icon" disabled={busy || i === 0} onClick={() => reorder(i, -1)} aria-label="Move up">
                            <Icon name="arrowUp" size={15} />
                        </button>
                        <button className="btn btn-ghost btn-icon" disabled={busy || i === list.length - 1} onClick={() => reorder(i, 1)} aria-label="Move down">
                            <Icon name="arrowDown" size={15} />
                        </button>
                    </div>
                    <Img src={it.image_path} className={base.includes("slider") ? "slide-thumb" : "content-thumb"} alt="" fallback="No image" />
                    <div className="grow">
                        <div className="row-wrap" style={{ "--gap": "8px" }}>
                            <strong>{it.title || <span className="muted">Untitled</span>}</strong>
                            {!it.is_active && <Badge>Hidden</Badge>}
                        </div>
                        {it.subtitle && <div className="small muted">{it.subtitle}</div>}
                        {it.body && (
                            <div className="small mt-1" style={{ whiteSpace: "pre-line", maxHeight: 60, overflow: "hidden" }}>
                                {it.body}
                            </div>
                        )}
                        {(it.button_text || it.link_text) && (
                            <div className="tiny muted mt-1">
                                {it.button_text || it.link_text} → {it.button_link || it.link}
                            </div>
                        )}
                        <div className="row-wrap mt-2" style={{ "--gap": "6px" }}>
                            <label className="btn btn-secondary btn-sm" style={{ cursor: "pointer" }}>
                                <Icon name="image" size={14} /> {it.image_path ? "Replace image" : "Add image"}
                                <input type="file" accept="image/jpeg,image/png" hidden onChange={(e) => (e.target.files![0] && upload(it, [e.target.files![0]]), (e.target.value = ""))} />
                            </label>
                            {it.image_path && !base.includes("slider") && (
                                <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => removeImage(it)}>
                                    Remove image
                                </button>
                            )}
                        </div>
                    </div>
                    <div className="row" style={{ "--gap": "4px" }}>
                        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => toggle(it)}>
                            {it.is_active ? "Hide" : "Show"}
                        </button>
                        <button className="btn btn-ghost btn-icon" onClick={() => setEditing(it)} aria-label="Edit">
                            <Icon name="edit" size={15} />
                        </button>
                        <button className="btn btn-ghost btn-icon" disabled={busy} onClick={() => remove(it)} aria-label="Delete">
                            <Icon name="trash" size={15} />
                        </button>
                    </div>
                </div>
            ))}
            <div>
                <button className="btn btn-secondary" onClick={() => setEditing({})}>
                    <Icon name="plus" size={16} /> Add {entityName.toLowerCase()}
                </button>
            </div>
            <EntryModal
                open={!!editing}
                onClose={() => setEditing(null)}
                title={editing?.id ? `Edit ${entityName.toLowerCase()}` : `New ${entityName.toLowerCase()}`}
                entry={editing}
                fields={fields}
                onSave={(v) => save({ ...editing, ...v })}
                busy={busy}
            />
        </div>
    )
}

function SliderTab() {
    const { data, error, loading, reload } = useAsync(() => api.get("/admin/sliders"), [])
    if (loading && !data) return <Loading />
    return (
        <>
            <p className="small muted mb-4">Slides rotate at the top of the public homepage. Use wide JPEG or PNG images (at least 1600 px).</p>
            <Alert tone="error">{error?.message}</Alert>
            <EntryList items={data?.items || []} base="/admin/sliders" orderUrl="/admin/sliders-order" fields={SLIDE_FIELDS} entityName="Slide" reload={reload} />
        </>
    )
}

function SectionsTab() {
    const [params, setParams] = useSearchParams()
    const { data, error, loading, reload } = useAsync(() => api.get("/admin/contents"), [])
    if (loading && !data) return <Loading />
    const sections: Record<string, string> = data?.sections || {}
    const section = params.get("section") || Object.keys(sections)[0]
    const items = (data?.items || []).filter((c: Rec) => c.section === section)
    const count = (k: string) => (data?.items || []).filter((c: Rec) => c.section === k).length
    return (
        <div className="ops-split-left">
            <div className="panel">
                <div className="list-nav">
                    {Object.entries(sections).map(([k, label]) => (
                        <button key={k} className={section === k ? "active" : ""} onClick={() => setParams({ tab: "sections", section: k })}>
                            <span>{label}</span>
                            <span className="tiny muted">{count(k)}</span>
                        </button>
                    ))}
                </div>
            </div>
            <div>
                <h3 className="mb-4">{sections[section]}</h3>
                <Alert tone="error">{error?.message}</Alert>
                <EntryList
                    key={section}
                    items={items}
                    base="/admin/contents"
                    orderUrl="/admin/contents-order"
                    fields={CONTENT_FIELDS}
                    entityName="Entry"
                    reload={reload}
                    section={section}
                />
            </div>
        </div>
    )
}
function FeaturedTab() {
    const [run, busy] = useAction()
    const { data: cats } = useAsync(() => api.get("/public/categories"), [])
    const { data: feat, reload } = useAsync(() => api.get("/catalog/products", { featured: 1, page_size: 100, sort: "style" }), [])
    const [catIds, setCatIds] = useState<number[] | null>(null)
    const [products, setProducts] = useState<Rec[] | null>(null)
    const [q, setQ] = useState("")
    const dq = useDebounced(q)
    const { data: results } = useAsync(() => (dq.trim() ? api.get("/catalog/products", { q: dq, page_size: 12 }) : Promise.resolve(null)), [dq])
    useEffect(() => { cats && setCatIds(cats.categories.filter((c: Rec) => c.is_featured).map((c: Rec) => c.id)) }, [cats])
    useEffect(() => { feat && setProducts(feat.items) }, [feat])
    if (!cats || !feat || !catIds || !products) return <Loading />
    const ids = new Set(products.map((p) => p.id))
    const save = async () => {
        if (await run(() => api.put("/admin/featured", { category_ids: catIds, product_ids: products.map((p) => p.id) }), "Featured selection saved.")) reload()
    }
    return (
        <div className="stack" style={{ "--gap": "16px" }}>
            <div className="panel">
                <h3>Featured categories</h3>
                <p className="small muted mb-4">Highlighted on the homepage and the collections overview.</p>
                <div className="row-wrap">
                    {cats.categories.map((c: Rec) => (
                        <label key={c.id} className="chip" aria-pressed={catIds.includes(c.id)} style={{ cursor: "pointer" }}>
                            <input type="checkbox" hidden checked={catIds.includes(c.id)} onChange={(e) => setCatIds(e.target.checked ? [...catIds, c.id] : catIds.filter((x) => x !== c.id))} />
                            {catIds.includes(c.id) && <Icon name="check" size={13} />} {c.name}
                        </label>
                    ))}
                </div>
            </div>
            <div className="panel">
                <h3>Featured styles</h3>
                <p className="small muted mb-4">These styles hang on the clothing rail on the homepage (up to 12 are shown). Only active styles are listed.</p>
                <div className="grid grid-2">
                    <div>
                        <div className="label mb-2">Selected ({products.length})</div>
                        {!products.length && <p className="small muted">No featured styles.</p>}
                        {products.map((p, i) => (
                            <div key={p.id} className="picker-row">
                                <Img src={p.main_image} alt="" />
                                <div className="grow">
                                    <div className="style-no small">{p.style_number}</div>
                                    <div className="small">{p.name}</div>
                                </div>
                                <button className="btn btn-ghost btn-icon" disabled={i === 0} onClick={() => setProducts(move(products, i, -1))} aria-label="Move up">
                                    <Icon name="arrowUp" size={14} />
                                </button>
                                <button className="btn btn-ghost btn-icon" onClick={() => setProducts(products.filter((x) => x.id !== p.id))} aria-label={`Remove ${p.style_number}`}>
                                    <Icon name="x" size={14} />
                                </button>
                            </div>
                        ))}
                    </div>
                    <div>
                        <div className="label mb-2">Add styles</div>
                        <SearchBox value={q} onChange={setQ} placeholder="Search style number or name" />
                        {results?.items.map((p: Rec) => (
                            <div key={p.id} className="picker-row">
                                <Img src={p.main_image} alt="" />
                                <div className="grow">
                                    <div className="style-no small">{p.style_number}</div>
                                    <div className="small">{p.name}</div>
                                </div>
                                <button className="btn btn-secondary btn-sm" disabled={ids.has(p.id)} onClick={() => setProducts([...products, p])}>
                                    {ids.has(p.id) ? "Added" : "Add"}
                                </button>
                            </div>
                        ))}
                        {results && !results.items.length && <p className="small muted mt-2">No styles found.</p>}
                    </div>
                </div>
                <p className="tiny muted mt-4">The homepage orders featured styles by newest first; the order above is for your reference.</p>
            </div>
            <div>
                <button className="btn" onClick={save} disabled={busy}>
                    Save featured selection
                </button>
            </div>
        </div>
    )
}

function CompanyTab() {
    const [run, busy] = useAction()
    const { data, reload } = useAsync(() => api.get("/admin/company"), [])
    const [v, set, setV] = useForm<Rec>({})
    useEffect(() => { data && setV(data.company) }, [data]) // eslint-disable-line react-hooks/exhaustive-deps
    if (!data) return <Loading />
    const save = async (e: FormEvent) => {
        e.preventDefault()
        if (await run(() => api.put("/admin/company", v), "Company information saved.")) reload()
    }
    return (
        <form className="panel stack" style={{ maxWidth: 720 }} onSubmit={save}>
            <p className="small muted">Used in the website footer, emails and as the default company name on PDFs.</p>
            <div className="grid grid-2" style={{ "--gap": "12px" }}>
                <Field label="Company name" required>
                    <input className="input" value={v.name || ""} onChange={set("name")} required />
                </Field>
                <Field label="Tagline">
                    <input className="input" value={v.tagline || ""} onChange={set("tagline")} />
                </Field>
                <Field label="Email">
                    <input className="input" type="email" value={v.email || ""} onChange={set("email")} />
                </Field>
                <Field label="Phone">
                    <input className="input" value={v.phone || ""} onChange={set("phone")} />
                </Field>
                <Field label="Website">
                    <input className="input" value={v.website || ""} onChange={set("website")} />
                </Field>
            </div>
            <Field label="Address">
                <textarea className="textarea" value={v.address || ""} onChange={set("address")} />
            </Field>
            <div>
                <button className="btn" disabled={busy}>
                    Save
                </button>
            </div>
        </form>
    )
}

export default function Content() {
    const [params, setParams] = useSearchParams()
    const tab = params.get("tab") || "slider"
    return (
        <div>
            <PageHead eyebrow="Website" title="Homepage & content" subtitle="Everything shown on the public website, managed from the database." actions={<a className="btn btn-secondary" href="/" target="_blank" rel="noreferrer">View website</a>} />
            <div className="tabs mb-6" role="tablist">
                {TABS.map(([k, label]) => (
                    <button key={k} className="tab" role="tab" aria-selected={tab === k} onClick={() => setParams({ tab: k })}>
                        {label}
                    </button>
                ))}
            </div>
            {tab === "slider" && <SliderTab />}
            {tab === "sections" && <SectionsTab />}
            {tab === "featured" && <FeaturedTab />}
            {tab === "company" && <CompanyTab />}
        </div>
    )
}
