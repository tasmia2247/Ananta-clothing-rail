import { useState } from "react"
import type { ChangeEvent, FormEvent } from "react"
import type { Rec } from "../../types.ts"
import { Link } from "react-router-dom"
import { api } from "../../lib/api.ts"
import { Alert, Empty, Field, Icon, Img, ImageDrop, Loading, Modal, PageHead, SearchBox, Swatch, Toggle, useAsync, useConfirm, useDebounced } from "../../components/ui.tsx"
import { ActiveBadge, useRunner } from "./shared.tsx"
import { LookupManager } from "./Fabrics.tsx"

const HEX = /^#[0-9a-fA-F]{6}$/

type FieldEvent = ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>

function ColourModal({ colourId, families, onClose, onSaved }: { colourId: number | null; families: Rec[]; onClose: () => void; onSaved: (msg?: string, newId?: number) => void }) {
    const isNew = !colourId
    const runner = useRunner()
    const confirm = useConfirm()
    const detail = useAsync(() => (isNew ? Promise.resolve(null) : api.get(`/admin/colours/${colourId}`)), [colourId])
    const [f, setF] = useState<Rec | null>(null)
    const [err, setErr] = useState("")
    const c = detail.data?.colour
    if (!f && (isNew || c))
        setF({ code: c?.code || "", name: c?.name || "", hex: c?.hex || "#1F2F4D", colour_family_id: c?.colour_family_id ? String(c.colour_family_id) : "", is_active: c ? c.is_active : true })
    const set = (k: string) => (e: FieldEvent | boolean) => setF((x) => ({ ...x, [k]: typeof e === "object" && e?.target ? e.target.value : e }))
    const submit = async (e: FormEvent) => {
        e.preventDefault()
        setErr("")
        if (!HEX.test(f!.hex.trim())) return setErr("HEX must look like #1F2F4D.")
        const body = { ...f, colour_family_id: f!.colour_family_id ? Number(f!.colour_family_id) : null }
        try {
            if (isNew) {
                const r = await api.post("/admin/colours", body)
                onSaved("Colour created", r.id)
            } else {
                await api.put(`/admin/colours/${colourId}`, body)
                onSaved("Colour saved")
            }
        } catch (ex) {
            setErr((ex as Error).message)
        }
    }
    const products = detail.data?.products || []
    return (
        <Modal
            open
            size="lg"
            onClose={onClose}
            title={isNew ? "New colour" : `${c?.name || ""} (${c?.code || ""})`}
            footer={
                <>
                    <button className="btn btn-secondary" onClick={onClose}>
                        Close
                    </button>
                    <button className="btn" form="colour-form" disabled={!f}>
                        Save
                    </button>
                </>
            }
        >
            {!f ? (
                <Loading />
            ) : (
                <form id="colour-form" className="stack" onSubmit={submit}>
                    {err && <Alert tone="error">{err}</Alert>}
                    {!isNew && <Alert>Renaming or recolouring updates every product using this colour. Submitted orders keep the colour name, code and HEX they were placed with.</Alert>}
                    <div className="grid grid-3">
                        <Field label="Colour code" required hint="Used in SKUs, e.g. DIN">
                            <input className="input" value={f.code} onChange={set("code")} required style={{ textTransform: "uppercase" }} />
                        </Field>
                        <Field label="Colour name" required>
                            <input className="input" value={f.name} onChange={set("name")} required />
                        </Field>
                        <Field label="Colour family">
                            <select className="select" value={f.colour_family_id} onChange={set("colour_family_id")}>
                                <option value="">None</option>
                                {families.map((x: Rec) => (
                                    <option key={x.id} value={x.id}>
                                        {x.name}
                                    </option>
                                ))}
                            </select>
                        </Field>
                        <Field label="HEX" required>
                            <div className="row" style={{ "--gap": "6px" }}>
                                <input type="color" value={HEX.test(f.hex) ? f.hex : "#000000"} onChange={(e) => setF((x) => ({ ...x, hex: e.target.value.toUpperCase() }))} aria-label="Pick colour" style={{ width: 44, height: 38, padding: 2, border: "1px solid var(--grey-300)", borderRadius: 6, background: "#fff" }} />
                                <input className="input mono" value={f.hex} onChange={set("hex")} aria-invalid={!HEX.test(f.hex)} />
                            </div>
                        </Field>
                        <div style={{ gridColumn: "span 2", alignSelf: "end" }}>
                            <Toggle checked={f.is_active} onChange={set("is_active")} label="Active (selectable for products)" />
                        </div>
                    </div>
                    {!isNew && (
                        <>
                            <div>
                                <span className="label">Swatch image</span>
                                <p className="tiny muted">Optional texture swatch. Product images per colour are uploaded on each product.</p>
                                <div className="row mt-2" style={{ alignItems: "flex-start" }}>
                                    {c?.swatch_path ? <Img src={c.swatch_path} className="swatch-thumb" style={{ width: 80, height: 80 }} /> : <Swatch hex={f.hex} size="lg" />}
                                    <div className="grow">
                                        <ImageDrop multiple={false} label="Drop a JPEG or PNG swatch" onFiles={async (files) => (await runner(() => api.upload(`/admin/colours/${colourId}/swatch`, files[0]), "Swatch updated")) && (detail.reload(), onSaved())} />
                                        {c?.swatch_path && (
                                            <button type="button" className="link small mt-2" onClick={async () => (await runner(() => api.del(`/admin/colours/${colourId}/swatch`), "Swatch removed")) && (detail.reload(), onSaved())}>
                                                Remove swatch
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                            <div>
                                <div className="row between">
                                    <span className="label">Used by {products.length} product{products.length === 1 ? "" : "s"}</span>
                                    <Link to={`/admin/colour-assignment?colour=${colourId}`} className="link small">
                                        Assign to products
                                    </Link>
                                </div>
                                <div className="stack mt-2" style={{ "--gap": "4px", maxHeight: 220, overflowY: "auto" }}>
                                    {products.map((p: Rec) => (
                                        <div key={p.id} className="row between small">
                                            <Link to={`/admin/products/${p.id}?tab=colours`} className="link">
                                                <span className="style-no">{p.style_number}</span> {p.name}
                                            </Link>
                                            <span className="row" style={{ "--gap": "6px" }}>
                                                <span className={`badge ${p.image_count ? "" : "badge-danger"}`}>{p.image_count} image{p.image_count === 1 ? "" : "s"}</span>
                                                <button
                                                    type="button"
                                                    className="btn btn-ghost btn-sm"
                                                    onClick={async () =>
                                                        (await confirm({ title: `Remove ${c.name} from ${p.style_number}?`, message: "Only this product is affected. Its images for this colour are deleted.", danger: true, confirmText: "Remove" })) &&
                                                        (await runner(() => api.del(`/admin/colours/${colourId}/assign/${p.id}`), "Removed")) &&
                                                        (detail.reload(), onSaved())
                                                    }
                                                >
                                                    Remove
                                                </button>
                                            </span>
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

export default function Colours() {
    const runner = useRunner()
    const confirm = useConfirm()
    const [q, setQ] = useState("")
    const dq = useDebounced(q)
    const [family, setFamily] = useState("")
    const [active, setActive] = useState("")
    const [modal, setModal] = useState<{ id: number | null } | null>(null)
    const fams = useAsync<Rec[]>(() => api.get("/admin/colour-families").then((d) => d.items), [])
    const list = useAsync<Rec[]>(() => api.get("/admin/colours", { q: dq, family, active }).then((d) => d.items), [dq, family, active])
    const items = list.data || []
    return (
        <>
            <PageHead
                eyebrow="Product configuration"
                title="Colour Master"
                subtitle="Central colour library with codes and HEX values. Each product colour still needs its own images."
                actions={
                    <>
                        <Link to="/admin/colour-assignment" className="btn btn-secondary">
                            Assign to products
                        </Link>
                        <button className="btn" onClick={() => setModal({ id: null })}>
                            <Icon name="plus" size={16} /> New colour
                        </button>
                    </>
                }
            />
            <div className="assign-layout" style={{ gridTemplateColumns: "minmax(0,1fr) 260px" }}>
                <div>
                    <div className="toolbar">
                        <SearchBox value={q} onChange={setQ} placeholder="Search name, code or HEX…" style={{ flex: 1, minWidth: 220 }} />
                        <select className="select" style={{ width: 170 }} value={family} onChange={(e) => setFamily(e.target.value)} aria-label="Colour family">
                            <option value="">All families</option>
                            {(fams.data || []).map((x: Rec) => (
                                <option key={x.id} value={x.id}>
                                    {x.name}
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
                        <Empty title="No colours found" />
                    ) : (
                        <div className="table-wrap">
                            <table className="table">
                                <thead>
                                    <tr>
                                        <th>Colour</th>
                                        <th>Code</th>
                                        <th>HEX</th>
                                        <th>Family</th>
                                        <th className="right">Products</th>
                                        <th>Status</th>
                                        <th />
                                    </tr>
                                </thead>
                                <tbody>
                                    {items.map((c: Rec) => (
                                        <tr key={c.id} className="clickable" onClick={() => setModal({ id: c.id })}>
                                            <td>
                                                <div className="row" style={{ "--gap": "10px" }}>
                                                    <Swatch hex={c.hex} size="lg" title={c.hex} />
                                                    <strong className="small">{c.name}</strong>
                                                </div>
                                            </td>
                                            <td className="mono">{c.code}</td>
                                            <td className="mono">{c.hex}</td>
                                            <td className="small">{c.family || "—"}</td>
                                            <td className="right num">{c.product_count}</td>
                                            <td>
                                                <ActiveBadge active={c.is_active} />
                                            </td>
                                            <td className="right" onClick={(e) => e.stopPropagation()} style={{ whiteSpace: "nowrap" }}>
                                                <button className="btn btn-ghost btn-icon btn-sm" aria-label={`Edit ${c.name}`} onClick={() => setModal({ id: c.id })}>
                                                    <Icon name="edit" size={15} />
                                                </button>
                                                <button
                                                    className="btn btn-ghost btn-icon btn-sm"
                                                    aria-label={`Delete ${c.name}`}
                                                    onClick={async () =>
                                                        (await confirm({
                                                            title: `Delete ${c.name}?`,
                                                            message: c.product_count ? `It is used by ${c.product_count} product(s); remove it from them first or deactivate it.` : "This cannot be undone.",
                                                            danger: true,
                                                            confirmText: "Delete",
                                                        })) &&
                                                        (await runner(() => api.del(`/admin/colours/${c.id}`), "Colour deleted")) &&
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
                <LookupManager title="Colour families" items={fams.data || []} endpoint="/admin/colour-families" countLabel="colour_count" onChange={() => (fams.reload(), list.reload())} />
            </div>
            {modal && (
                <ColourModal
                    key={modal.id || "new"}
                    colourId={modal.id}
                    families={fams.data || []}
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
