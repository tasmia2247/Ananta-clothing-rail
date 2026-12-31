import { useState } from "react"
import type { ChangeEvent, FormEvent } from "react"
import type { Rec } from "../../types.ts"
import { Link } from "react-router-dom"
import { api } from "../../lib/api.ts"
import { fabricWeight } from "../../lib/format.ts"
import { Alert, Empty, Field, Icon, Img, ImageDrop, Loading, Modal, PageHead, SearchBox, Toggle, useAsync, useConfirm, useDebounced } from "../../components/ui.tsx"
import { ActiveBadge, titleCase, useRunner } from "./shared.tsx"

const TYPES = ["denim", "woven", "knit", "fleece", "other"]
type FieldEvent = ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>

const STRETCH = ["Rigid (no stretch)", "Light stretch", "Comfort stretch", "Power stretch", "Mechanical stretch", "2-way stretch", "4-way stretch"]

/** Small inline manager for name-only lookup lists (fabric categories, colour families). */
export function LookupManager({ title, items, endpoint, onChange, countLabel }: { title: string; items: Rec[]; endpoint: string; onChange: () => unknown; countLabel: string }) {
    const runner = useRunner()
    const confirm = useConfirm()
    const [name, setName] = useState("")
    const [edit, setEdit] = useState<{ id: number; name: string } | null>(null)
    return (
        <div className="panel">
            <h3 className="mb-2">{title}</h3>
            <div className="stack" style={{ "--gap": "4px" }}>
                {items.map((it) =>
                    edit?.id === it.id ? (
                        <form
                            key={it.id}
                            className="row"
                            style={{ "--gap": "4px" }}
                            onSubmit={async (e) => {
                                e.preventDefault()
                                if (await runner(() => api.put(`${endpoint}/${it.id}`, { name: edit!.name }), "Renamed")) {
                                    setEdit(null)
                                    onChange()
                                }
                            }}
                        >
                            <input className="input input-sm" value={edit!.name} onChange={(e) => setEdit({ ...edit!, name: e.target.value })} autoFocus aria-label="Name" />
                            <button className="btn btn-sm">Save</button>
                        </form>
                    ) : (
                        <div key={it.id} className="row between small">
                            <span>
                                {it.name} <span className="tiny muted">{it[countLabel]}</span>
                            </span>
                            <span className="row" style={{ "--gap": "0" }}>
                                <button className="btn btn-ghost btn-icon btn-sm" aria-label={`Rename ${it.name}`} onClick={() => setEdit({ id: it.id, name: it.name })}>
                                    <Icon name="edit" size={13} />
                                </button>
                                <button
                                    className="btn btn-ghost btn-icon btn-sm"
                                    aria-label={`Delete ${it.name}`}
                                    onClick={async () =>
                                        (await confirm({ title: `Delete ${it.name}?`, message: "Items in it are kept and become uncategorised.", danger: true, confirmText: "Delete" })) &&
                                        (await runner(() => api.del(`${endpoint}/${it.id}`), "Deleted")) &&
                                        onChange()
                                    }
                                >
                                    <Icon name="trash" size={13} />
                                </button>
                            </span>
                        </div>
                    )
                )}
            </div>
            <form
                className="row mt-3"
                style={{ "--gap": "6px" }}
                onSubmit={async (e) => {
                    e.preventDefault()
                    if (name.trim() && (await runner(() => api.post(endpoint, { name }), "Added"))) {
                        setName("")
                        onChange()
                    }
                }}
            >
                <input className="input input-sm" placeholder="New…" value={name} onChange={(e) => setName(e.target.value)} aria-label={`New ${title}`} />
                <button className="btn btn-secondary btn-sm" disabled={!name.trim()}>
                    Add
                </button>
            </form>
        </div>
    )
}

function FabricModal({ fabricId, categories, onClose, onSaved }: { fabricId: number | null; categories: Rec[]; onClose: () => void; onSaved: (msg?: string, newId?: number) => void }) {
    const isNew = !fabricId
    const runner = useRunner()
    const confirm = useConfirm()
    const detail = useAsync(() => (isNew ? Promise.resolve(null) : api.get(`/admin/fabrics/${fabricId}`)), [fabricId])
    const [f, setF] = useState<Rec | null>(null)
    const [err, setErr] = useState("")
    const fab = detail.data?.fabric
    if (!f && (isNew || fab))
        setF({
            code: fab?.code || "", name: fab?.name || "", fabric_category_id: fab?.fabric_category_id ? String(fab.fabric_category_id) : "", fabric_type: fab?.fabric_type || "woven",
            material_type: fab?.material_type || "", composition: fab?.composition || "", weight_value: fab?.weight_value ?? "", weight_unit: fab?.weight_unit || "gsm",
            stretch_type: fab?.stretch_type || "", sustainability: fab?.sustainability || "", description: fab?.description || "", is_active: fab ? fab.is_active : true,
        })
    const set = (k: string) => (e: FieldEvent | boolean) => setF((x) => ({ ...x, [k]: typeof e === "object" && e?.target ? e.target.value : e }))
    const submit = async (e: FormEvent) => {
        e.preventDefault()
        setErr("")
        const body = { ...f, fabric_category_id: f!.fabric_category_id ? Number(f!.fabric_category_id) : null, weight_value: f!.weight_value === "" ? null : Number(f!.weight_value) }
        try {
            if (isNew) {
                const r = await api.post("/admin/fabrics", body)
                onSaved("Fabric created", r.id)
            } else {
                await api.put(`/admin/fabrics/${fabricId}`, body)
                onSaved("Fabric saved")
            }
        } catch (ex) {
            setErr((ex as Error).message)
        }
    }
    return (
        <Modal
            open
            size="lg"
            onClose={onClose}
            title={isNew ? "New fabric" : `${fab?.code || ""} ${fab?.name || ""}`}
            footer={
                <>
                    <button className="btn btn-secondary" onClick={onClose}>
                        Close
                    </button>
                    <button className="btn" form="fabric-form" disabled={!f}>
                        Save
                    </button>
                </>
            }
        >
            {!f ? (
                <Loading />
            ) : (
                <form id="fabric-form" className="stack" onSubmit={submit}>
                    {err && <Alert tone="error">{err}</Alert>}
                    {!isNew && <Alert>Changes apply to every product using this fabric. Submitted orders keep the fabric details they were placed with.</Alert>}
                    <div className="grid grid-3">
                        <Field label="Fabric code" required>
                            <input className="input" value={f.code} onChange={set("code")} required style={{ textTransform: "uppercase" }} />
                        </Field>
                        <div style={{ gridColumn: "span 2" }}>
                            <Field label="Fabric name" required>
                                <input className="input" value={f.name} onChange={set("name")} required />
                            </Field>
                        </div>
                        <Field label="Fabric category">
                            <select className="select" value={f.fabric_category_id} onChange={set("fabric_category_id")}>
                                <option value="">None</option>
                                {categories.map((c: Rec) => (
                                    <option key={c.id} value={c.id}>
                                        {c.name}
                                    </option>
                                ))}
                            </select>
                        </Field>
                        <Field label="Fabric type" required>
                            <select className="select" value={f.fabric_type} onChange={set("fabric_type")}>
                                {[...new Set([...TYPES, f.fabric_type])].map((t) => (
                                    <option key={t} value={t}>
                                        {titleCase(t)}
                                    </option>
                                ))}
                            </select>
                        </Field>
                        <Field label="Material type" hint="e.g. Cotton, Cotton blend">
                            <input className="input" value={f.material_type} onChange={set("material_type")} />
                        </Field>
                        <div style={{ gridColumn: "span 2" }}>
                            <Field label="Composition" required hint="e.g. 98% Cotton, 2% Elastane">
                                <input className="input" value={f.composition} onChange={set("composition")} required />
                            </Field>
                        </div>
                        <Field label="Weight">
                            <div className="row" style={{ "--gap": "6px" }}>
                                <input className="input" type="number" min="0" step="0.1" value={f.weight_value} onChange={set("weight_value")} aria-label="Weight value" />
                                <select className="select" style={{ width: 90 }} value={f.weight_unit} onChange={set("weight_unit")} aria-label="Weight unit">
                                    <option value="gsm">GSM</option>
                                    <option value="oz">oz</option>
                                </select>
                            </div>
                        </Field>
                        <Field label="Stretch">
                            <input className="input" list="stretch-options" value={f.stretch_type} onChange={set("stretch_type")} />
                            <datalist id="stretch-options">
                                {STRETCH.map((s) => (
                                    <option key={s} value={s} />
                                ))}
                            </datalist>
                        </Field>
                        <div style={{ gridColumn: "span 2" }}>
                            <Field label="Sustainability" hint="Certifications or recycled content, if any.">
                                <input className="input" value={f.sustainability} onChange={set("sustainability")} />
                            </Field>
                        </div>
                    </div>
                    <Field label="Description">
                        <textarea className="textarea" value={f.description} onChange={set("description")} />
                    </Field>
                    <Toggle checked={f.is_active} onChange={set("is_active")} label="Active (selectable for products)" />
                    {!isNew && (
                        <>
                            <div>
                                <span className="label">Swatch image</span>
                                <div className="row mt-2" style={{ alignItems: "flex-start" }}>
                                    <Img src={fab?.swatch_path} className="swatch-thumb" style={{ width: 80, height: 80 }} fallback="None" />
                                    <div className="grow">
                                        <ImageDrop multiple={false} label="Drop a JPEG or PNG swatch" onFiles={async (files) => (await runner(() => api.upload(`/admin/fabrics/${fabricId}/swatch`, files[0]), "Swatch updated")) && (detail.reload(), onSaved())} />
                                        {fab?.swatch_path && (
                                            <button type="button" className="link small mt-2" onClick={async () => (await runner(() => api.del(`/admin/fabrics/${fabricId}/swatch`), "Swatch removed")) && (detail.reload(), onSaved())}>
                                                Remove swatch
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                            <div>
                                <div className="row between">
                                    <span className="label">Used by {detail.data.products.length} product{detail.data.products.length === 1 ? "" : "s"}</span>
                                    <Link to={`/admin/fabric-assignment?fabric=${fabricId}`} className="link small">
                                        Assign to products
                                    </Link>
                                </div>
                                <div className="stack mt-2" style={{ "--gap": "4px", maxHeight: 200, overflowY: "auto" }}>
                                    {detail.data.products.map((p: Rec) => (
                                        <div key={p.id} className="row between small">
                                            <Link to={`/admin/products/${p.id}?tab=fabrics`} className="link">
                                                <span className="style-no">{p.style_number}</span> {p.name}
                                            </Link>
                                            <button
                                                type="button"
                                                className="btn btn-ghost btn-sm"
                                                onClick={async () =>
                                                    (await confirm({ title: `Remove ${fab.code} from ${p.style_number}?`, message: "Only this product is affected.", danger: true, confirmText: "Remove" })) &&
                                                    (await runner(() => api.del(`/admin/fabrics/${fabricId}/assign/${p.id}`), "Removed")) &&
                                                    (detail.reload(), onSaved())
                                                }
                                            >
                                                Remove
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </>
                    )}
                </form>
            )}
        </Modal>
    )
}

export default function Fabrics() {
    const runner = useRunner()
    const confirm = useConfirm()
    const [q, setQ] = useState("")
    const dq = useDebounced(q)
    const [type, setType] = useState("")
    const [category, setCategory] = useState("")
    const [active, setActive] = useState("")
    const [modal, setModal] = useState<{ id: number | null } | null>(null)
    const cats = useAsync<Rec[]>(() => api.get("/admin/fabric-categories").then((d) => d.items), [])
    const list = useAsync<Rec[]>(() => api.get("/admin/fabrics", { q: dq, type, category, active }).then((d) => d.items), [dq, type, category, active])
    const items = list.data || []
    const types = [...new Set([...TYPES, ...items.map((f: Rec): string => f.fabric_type)])]
    return (
        <>
            <PageHead
                eyebrow="Product configuration"
                title="Fabric Master"
                subtitle="One central fabric library. Assign fabrics to any number of products."
                actions={
                    <>
                        <Link to="/admin/fabric-assignment" className="btn btn-secondary">
                            Assign to products
                        </Link>
                        <button className="btn" onClick={() => setModal({ id: null })}>
                            <Icon name="plus" size={16} /> New fabric
                        </button>
                    </>
                }
            />
            <div className="assign-layout" style={{ gridTemplateColumns: "minmax(0,1fr) 260px" }}>
                <div>
                    <div className="toolbar">
                        <SearchBox value={q} onChange={setQ} placeholder="Search code, name, composition…" style={{ flex: 1, minWidth: 220 }} />
                        <select className="select" style={{ width: 140 }} value={type} onChange={(e) => setType(e.target.value)} aria-label="Fabric type">
                            <option value="">All types</option>
                            {types.map((t) => (
                                <option key={t} value={t}>
                                    {titleCase(t)}
                                </option>
                            ))}
                        </select>
                        <select className="select" style={{ width: 170 }} value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Fabric category">
                            <option value="">All categories</option>
                            {(cats.data || []).map((c: Rec) => (
                                <option key={c.id} value={c.id}>
                                    {c.name}
                                </option>
                            ))}
                        </select>
                        <select className="select" style={{ width: 130 }} value={active} onChange={(e) => setActive(e.target.value)} aria-label="Active">
                            <option value="">All</option>
                            <option value="1">Active</option>
                            <option value="0">Inactive</option>
                        </select>
                    </div>
                    {list.error && <Alert tone="error">{list.error.message}</Alert>}
                    {list.loading && !list.data ? (
                        <Loading />
                    ) : !items.length ? (
                        <Empty title="No fabrics found" />
                    ) : (
                        <div className="table-wrap">
                            <table className="table">
                                <thead>
                                    <tr>
                                        <th>Fabric</th>
                                        <th>Composition</th>
                                        <th>Type</th>
                                        <th>Weight</th>
                                        <th>Stretch</th>
                                        <th className="right">Products</th>
                                        <th>Status</th>
                                        <th />
                                    </tr>
                                </thead>
                                <tbody>
                                    {items.map((f: Rec) => (
                                        <tr key={f.id} className="clickable" onClick={() => setModal({ id: f.id })}>
                                            <td>
                                                <div className="row" style={{ "--gap": "10px" }}>
                                                    <Img src={f.swatch_path} className="swatch-thumb" fallback="" />
                                                    <span>
                                                        <strong className="small">{f.name}</strong>
                                                        <div className="tiny muted mono">
                                                            {f.code}
                                                            {f.fabric_category ? ` · ${f.fabric_category}` : ""}
                                                        </div>
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="small">{f.composition}</td>
                                            <td className="small">{titleCase(f.fabric_type)}</td>
                                            <td className="small">{fabricWeight(f) || "—"}</td>
                                            <td className="small">{f.stretch_type || "—"}</td>
                                            <td className="right num">{f.product_count}</td>
                                            <td>
                                                <ActiveBadge active={f.is_active} />
                                            </td>
                                            <td className="right" onClick={(e) => e.stopPropagation()} style={{ whiteSpace: "nowrap" }}>
                                                <button className="btn btn-ghost btn-icon btn-sm" aria-label={`Edit ${f.code}`} onClick={() => setModal({ id: f.id })}>
                                                    <Icon name="edit" size={15} />
                                                </button>
                                                <button
                                                    className="btn btn-ghost btn-icon btn-sm"
                                                    aria-label={`Delete ${f.code}`}
                                                    onClick={async () =>
                                                        (await confirm({
                                                            title: `Delete ${f.code} ${f.name}?`,
                                                            message: f.product_count ? `It is used by ${f.product_count} product(s); remove it from them first or deactivate it.` : "This cannot be undone.",
                                                            danger: true,
                                                            confirmText: "Delete",
                                                        })) &&
                                                        (await runner(() => api.del(`/admin/fabrics/${f.id}`), "Fabric deleted")) &&
                                                        list.reload()
                                                    }
                                                >
                                                    <Icon name="trash" size={15} />
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
                <LookupManager title="Fabric categories" items={cats.data || []} endpoint="/admin/fabric-categories" countLabel="fabric_count" onChange={() => (cats.reload(), list.reload())} />
            </div>
            {modal && (
                <FabricModal
                    key={modal.id || "new"}
                    fabricId={modal.id}
                    categories={cats.data || []}
                    onClose={() => setModal(null)}
                    onSaved={(msg, newId) => {
                        list.reload()
                        if (msg) runner(async () => true, msg)
                        if (newId) setModal({ id: newId })
                        else if (msg) setModal(null)
                    }}
                />
            )}
        </>
    )
}
