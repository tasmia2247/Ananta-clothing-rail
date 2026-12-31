import { useState } from "react"
import type { ChangeEvent, FormEvent } from "react"
import type { Rec } from "../../types.ts"
import { Link } from "react-router-dom"
import { api } from "../../lib/api.ts"
import { Alert, Empty, Field, Icon, Img, ImageDrop, Loading, Modal, PageHead, Toggle, useAsync, useConfirm } from "../../components/ui.tsx"
import { ActiveBadge, move, MoveButtons, useCategories, useRunner } from "./shared.tsx"

type FieldEvent = ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>

function CategoryModal({ cat, sizeSets, onClose, onSaved }: { cat: Rec | null; sizeSets: Rec[]; onClose: () => void; onSaved: (msg: string | null, id?: number) => void }) {
    const isNew = !cat?.id
    const [f, setF] = useState(() => ({
        name: cat?.name || "", code: cat?.code || "", slug: cat?.slug || "", description: cat?.description || "",
        default_size_set_id: cat?.default_size_set_id ? String(cat.default_size_set_id) : "", is_active: cat ? cat.is_active : true, is_featured: cat ? cat.is_featured : false,
    }))
    const [err, setErr] = useState("")
    const [busy, setBusy] = useState(false)
    const runner = useRunner()
    const set = (k: string) => (e: FieldEvent | boolean) => setF((x) => ({ ...x, [k]: typeof e === "object" && e?.target ? e.target.value : e }))
    const submit = async (e: FormEvent) => {
        e.preventDefault()
        setErr("")
        setBusy(true)
        const body = { ...f, default_size_set_id: f.default_size_set_id ? Number(f.default_size_set_id) : null }
        if (isNew && !body.slug) delete body.slug
        try {
            const r = isNew ? await api.post("/admin/categories", body) : await api.put(`/admin/categories/${cat!.id}`, body)
            onSaved(isNew ? "Category created" : "Category saved", r?.id)
        } catch (ex) {
            setErr((ex as Error).message)
        }
        setBusy(false)
    }
    return (
        <Modal
            open
            onClose={onClose}
            title={isNew ? "New category" : `Edit ${cat!.name}`}
            footer={
                <>
                    <button className="btn btn-secondary" onClick={onClose}>
                        Cancel
                    </button>
                    <button className="btn" form="cat-form" disabled={busy}>
                        Save
                    </button>
                </>
            }
        >
            <form id="cat-form" className="stack" onSubmit={submit}>
                {err && <Alert tone="error">{err}</Alert>}
                <div className="grid grid-2">
                    <Field label="Name" required>
                        <input className="input" value={f.name} onChange={set("name")} required autoFocus />
                    </Field>
                    <Field label="Code" required hint="2–6 letters, used in style numbers (AN-DNM-001).">
                        <input className="input" value={f.code} onChange={set("code")} required maxLength={6} style={{ textTransform: "uppercase" }} />
                    </Field>
                    <Field label="URL slug" hint="Leave empty to generate from the name.">
                        <input className="input" value={f.slug} onChange={set("slug")} />
                    </Field>
                    <Field label="Default size set" hint="Used for new products in this category.">
                        <select className="select" value={f.default_size_set_id} onChange={set("default_size_set_id")}>
                            <option value="">None</option>
                            {sizeSets.map((s: Rec) => (
                                <option key={s.id} value={s.id}>
                                    {s.name}
                                </option>
                            ))}
                        </select>
                    </Field>
                </div>
                <Field label="Description">
                    <textarea className="textarea" value={f.description} onChange={set("description")} />
                </Field>
                <div className="row-wrap" style={{ "--gap": "24px" }}>
                    <Toggle checked={f.is_active} onChange={set("is_active")} label="Active" />
                    <Toggle checked={f.is_featured} onChange={set("is_featured")} label="Featured on homepage" />
                </div>
                {cat?.id && (
                    <div>
                        <span className="label">Category image</span>
                        <div className="row mt-2" style={{ alignItems: "flex-start" }}>
                            {cat.image_path && <Img src={cat.image_path} className="swatch-thumb" style={{ width: 90, height: 90 }} />}
                            <div className="grow">
                                <ImageDrop
                                    multiple={false}
                                    label="Drop a JPEG or PNG to replace the image"
                                    onFiles={async (files) => (await runner(() => api.upload(`/admin/categories/${cat.id}/image`, files[0]), "Image updated")) && onSaved(null)}
                                />
                                {cat.image_path && (
                                    <button type="button" className="link small mt-2" onClick={async () => (await runner(() => api.del(`/admin/categories/${cat.id}/image`), "Image removed")) && onSaved(null)}>
                                        Remove image
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </form>
        </Modal>
    )
}

function SubcategoryList({ cat, reload }: { cat: Rec; reload: () => unknown }) {
    const runner = useRunner()
    const confirm = useConfirm()
    const [name, setName] = useState("")
    const [editing, setEditing] = useState<{ id: number; name: string } | null>(null)
    const subs: Rec[] = cat.subcategories
    const add = async (e: FormEvent) => {
        e.preventDefault()
        if (!name.trim()) return
        if (await runner(() => api.post(`/admin/categories/${cat.id}/subcategories`, { name }), "Subcategory added")) {
            setName("")
            reload()
        }
    }
    const reorder = async (i: number, d: number) => (await runner(() => api.put(`/admin/categories/${cat.id}/subcategories/order`, { ids: move(subs, i, d).map((s) => s.id) }))) && reload()
    return (
        <div className="cat-row-subs">
            {!subs.length && <p className="small muted">No subcategories yet.</p>}
            {subs.map((s, i) => (
                <div key={s.id} className="sub-item">
                    <MoveButtons index={i} count={subs.length} onMove={(d) => reorder(i, d)} label={s.name} />
                    {editing?.id === s.id ? (
                        <form
                            className="row grow"
                            style={{ "--gap": "6px" }}
                            onSubmit={async (e) => {
                                e.preventDefault()
                                if (await runner(() => api.put(`/admin/categories/subcategories/${s.id}`, { name: editing!.name }), "Renamed")) {
                                    setEditing(null)
                                    reload()
                                }
                            }}
                        >
                            <input className="input input-sm" value={editing!.name} onChange={(e) => setEditing({ ...editing!, name: e.target.value })} autoFocus aria-label="Subcategory name" />
                            <button className="btn btn-sm">Save</button>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(null)}>
                                Cancel
                            </button>
                        </form>
                    ) : (
                        <>
                            <span className="grow small">
                                {s.name} <span className="tiny muted">/{s.slug} · {s.product_count} product{s.product_count === 1 ? "" : "s"}</span>
                            </span>
                            <label className="check small" title="Visible to buyers">
                                <input
                                    type="checkbox"
                                    checked={s.is_active}
                                    onChange={async (e) => (await runner(() => api.put(`/admin/categories/subcategories/${s.id}`, { is_active: e.target.checked }))) && reload()}
                                />
                                Active
                            </label>
                            <button className="btn btn-ghost btn-icon btn-sm" aria-label={`Rename ${s.name}`} onClick={() => setEditing({ id: s.id, name: s.name })}>
                                <Icon name="edit" size={14} />
                            </button>
                            <button
                                className="btn btn-ghost btn-icon btn-sm"
                                aria-label={`Delete ${s.name}`}
                                onClick={async () =>
                                    (await confirm({ title: `Delete ${s.name}?`, message: "Only possible when no products use it.", danger: true, confirmText: "Delete" })) &&
                                    (await runner(() => api.del(`/admin/categories/subcategories/${s.id}`), "Subcategory deleted")) &&
                                    reload()
                                }
                            >
                                <Icon name="trash" size={14} />
                            </button>
                        </>
                    )}
                </div>
            ))}
            <form className="row mt-2" style={{ "--gap": "6px" }} onSubmit={add}>
                <input className="input input-sm" style={{ maxWidth: 280 }} placeholder={`New ${cat.name} subcategory`} value={name} onChange={(e) => setName(e.target.value)} aria-label="New subcategory name" />
                <button className="btn btn-secondary btn-sm" disabled={!name.trim()}>
                    <Icon name="plus" size={14} /> Add
                </button>
            </form>
        </div>
    )
}

export default function Categories() {
    const cats = useCategories()
    const sizeSets = useAsync<Rec[]>(() => api.get("/admin/size-sets").then((d) => d.items), [])
    const runner = useRunner()
    const confirm = useConfirm()
    const [modal, setModal] = useState<Rec | null>(null)
    const [open, setOpen] = useState(() => new Set<number>())
    const list = cats.data || []
    const reorder = async (i: number, d: number) => (await runner(() => api.put("/admin/categories/order/categories", { ids: move(list, i, d).map((c) => c.id) }))) && cats.reload()
    const toggleOpen = (id: number) =>
        setOpen((s) => {
            const n = new Set(s)
            n.has(id) ? n.delete(id) : n.add(id)
            return n
        })
    return (
        <>
            <PageHead
                eyebrow="Catalog"
                title="Categories"
                subtitle="Main garment categories and their subcategories. Order here is the order buyers see."
                actions={
                    <button className="btn" onClick={() => setModal({})}>
                        <Icon name="plus" size={16} /> New category
                    </button>
                }
            />
            {cats.error && <Alert tone="error">{cats.error.message}</Alert>}
            {cats.loading && !cats.data ? (
                <Loading />
            ) : !list.length ? (
                <Empty title="No categories yet" />
            ) : (
                list.map((c, i) => (
                    <div key={c.id} className="cat-row">
                        <div className="cat-row-head">
                            <MoveButtons index={i} count={list.length} onMove={(d) => reorder(i, d)} label={c.name} />
                            <Img src={c.image_path} className="swatch-thumb" fallback="" />
                            <div className="grow">
                                <div className="row-wrap" style={{ "--gap": "8px" }}>
                                    <strong>{c.name}</strong>
                                    <span className="badge badge-outline mono">{c.code}</span>
                                    <ActiveBadge active={c.is_active} />
                                    {c.is_featured && <span className="badge badge-navy">Featured</span>}
                                </div>
                                <div className="tiny muted">
                                    /{c.slug} · <Link to={`/admin/products?category=${c.id}`} className="link">{c.product_count} product{c.product_count === 1 ? "" : "s"}</Link> · {c.subcategories.length} subcategor
                                    {c.subcategories.length === 1 ? "y" : "ies"}
                                    {c.default_size_set_id && ` · size set: ${(sizeSets.data || []).find((s) => s.id === c.default_size_set_id)?.name || "—"}`}
                                </div>
                            </div>
                            <button className="btn btn-ghost btn-sm" onClick={() => toggleOpen(c.id)} aria-expanded={open.has(c.id)}>
                                Subcategories <Icon name="chevronDown" size={14} style={{ transform: open.has(c.id) ? "rotate(180deg)" : "none" }} />
                            </button>
                            <button className="btn btn-ghost btn-icon btn-sm" aria-label={`Edit ${c.name}`} onClick={() => setModal(c)}>
                                <Icon name="edit" size={15} />
                            </button>
                            <button
                                className="btn btn-ghost btn-icon btn-sm"
                                aria-label={`Delete ${c.name}`}
                                onClick={async () =>
                                    (await confirm({ title: `Delete ${c.name}?`, message: "Only possible when the category has no products. Its subcategories are deleted too.", danger: true, confirmText: "Delete" })) &&
                                    (await runner(() => api.del(`/admin/categories/${c.id}`), "Category deleted")) &&
                                    cats.reload()
                                }
                            >
                                <Icon name="trash" size={15} />
                            </button>
                        </div>
                        {open.has(c.id) && <SubcategoryList cat={c} reload={cats.reload} />}
                    </div>
                ))
            )}
            {modal && (
                <CategoryModal
                    key={modal.id || "new"}
                    cat={modal.id ? list.find((c) => c.id === modal.id) || modal : null}
                    sizeSets={sizeSets.data || []}
                    onClose={() => setModal(null)}
                    onSaved={(msg) => {
                        cats.reload()
                        if (msg) {
                            runner(async () => true, msg)
                            setModal(null)
                        }
                    }}
                />
            )}
        </>
    )
}
