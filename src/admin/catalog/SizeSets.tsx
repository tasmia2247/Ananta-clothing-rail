import { useState } from "react"
import type { ChangeEvent, FormEvent } from "react"
import type { Rec } from "../../types.ts"
import { api } from "../../lib/api.ts"
import { fmtNum } from "../../lib/format.ts"
import { Alert, Empty, Field, Icon, Loading, Modal, PageHead, Toggle, useAsync, useConfirm } from "../../components/ui.tsx"
import { ActiveBadge, move, MoveButtons, ProductPicker, useRunner } from "./shared.tsx"

let tmpKey = 0

type FieldEvent = ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
interface SizeRow {
    key: string
    id?: number
    label: string
}

function SetModal({ set, onClose, onSaved }: { set: Rec | null; onClose: () => void; onSaved: (msg: string) => void }) {
    const isNew = !set
    const [f, setF] = useState({ name: set?.name || "", description: set?.description || "", default_moq: String(set?.default_moq ?? 0), is_active: set ? set.is_active : true })
    const [sizes, setSizes] = useState<SizeRow[]>(() => (set?.sizes || []).map((s: Rec) => ({ key: `s${s.id}`, id: s.id, label: s.label })))
    const [newLabel, setNewLabel] = useState("")
    const [err, setErr] = useState("")
    const [busy, setBusy] = useState(false)
    const setField = (k: string) => (e: FieldEvent | boolean) => setF((x) => ({ ...x, [k]: typeof e === "object" && e?.target ? e.target.value : e }))
    const addSizes = () => {
        // Accept a comma separated list, e.g. "XS, S, M, L".
        const labels = newLabel.split(",").map((s) => s.trim()).filter(Boolean)
        if (!labels.length) return
        setSizes((x) => [...x, ...labels.map((label) => ({ key: `n${++tmpKey}`, label }))])
        setNewLabel("")
    }
    const removed: Rec[] = (set?.sizes || []).filter((s: Rec) => !sizes.some((z) => z.id === s.id))
    const submit = async (e: FormEvent) => {
        e.preventDefault()
        setErr("")
        const labels = sizes.map((s) => s.label.trim())
        if (labels.some((l) => !l)) return setErr("Size labels cannot be empty.")
        if (new Set(labels).size !== labels.length) return setErr("Size labels must be unique within a set.")
        setBusy(true)
        try {
            if (isNew) await api.post("/admin/size-sets", { ...f, sizes: labels })
            else await api.put(`/admin/size-sets/${set!.id}`, { ...f, sizes: sizes.map((s) => ({ id: s.id, label: s.label.trim() })) })
            onSaved(isNew ? "Size set created" : "Size set saved")
        } catch (ex) {
            setErr((ex as Error).message)
        }
        setBusy(false)
    }
    return (
        <Modal
            open
            onClose={onClose}
            title={isNew ? "New size set" : `Edit ${set!.name}`}
            footer={
                <>
                    <button className="btn btn-secondary" onClick={onClose}>
                        Cancel
                    </button>
                    <button className="btn" form="sizeset-form" disabled={busy}>
                        Save
                    </button>
                </>
            }
        >
            <form id="sizeset-form" className="stack" onSubmit={submit}>
                {err && <Alert tone="error">{err}</Alert>}
                <div className="grid grid-2">
                    <Field label="Name" required>
                        <input className="input" value={f.name} onChange={setField("name")} required autoFocus />
                    </Field>
                    <Field label="Default MOQ (pcs)" hint="Suggested MOQ for products using this set.">
                        <input className="input" type="number" min="0" step="1" value={f.default_moq} onChange={setField("default_moq")} />
                    </Field>
                </div>
                <Field label="Description">
                    <input className="input" value={f.description} onChange={setField("description")} />
                </Field>
                <Toggle checked={f.is_active} onChange={setField("is_active")} label="Active" />
                <div>
                    <span className="label">Sizes (in display order)</span>
                    <div className="stack mt-2" style={{ "--gap": "6px" }}>
                        {!sizes.length && <p className="small muted">No sizes yet.</p>}
                        {sizes.map((s, i) => (
                            <div key={s.key} className="row" style={{ "--gap": "6px" }}>
                                <MoveButtons index={i} count={sizes.length} onMove={(d) => setSizes((x) => move(x, i, d))} label={s.label} />
                                <input className="input input-sm" style={{ maxWidth: 160 }} value={s.label} onChange={(e) => setSizes((x) => x.map((z) => (z.key === s.key ? { ...z, label: e.target.value } : z)))} aria-label="Size label" />
                                {!s.id && <span className="badge badge-info">New</span>}
                                <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={`Remove ${s.label}`} onClick={() => setSizes((x) => x.filter((z) => z.key !== s.key))}>
                                    <Icon name="trash" size={14} />
                                </button>
                            </div>
                        ))}
                    </div>
                    <div className="row mt-3" style={{ "--gap": "6px" }}>
                        <input
                            className="input input-sm"
                            style={{ maxWidth: 260 }}
                            placeholder="Add sizes, e.g. XS, S, M"
                            value={newLabel}
                            onChange={(e) => setNewLabel(e.target.value)}
                            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addSizes())}
                            aria-label="New sizes"
                        />
                        <button type="button" className="btn btn-secondary btn-sm" onClick={addSizes} disabled={!newLabel.trim()}>
                            Add
                        </button>
                    </div>
                    {!isNew && set!.product_count > 0 && sizes.some((s) => !s.id) && <p className="tiny muted mt-2">New sizes become available on the {set!.product_count} product(s) using this set.</p>}
                    {removed.length > 0 && (
                        <div className="mt-2">
                            <Alert tone="warning">
                                Removing {removed.map((s) => s.label).join(", ")} takes {removed.length === 1 ? "it" : "them"} off every product using this set. Submitted orders keep their size labels.
                            </Alert>
                        </div>
                    )}
                </div>
            </form>
        </Modal>
    )
}

function AssignModal({ set, onClose, onDone }: { set: Rec; onClose: () => void; onDone: () => void }) {
    const runner = useRunner()
    const [picked, setPicked] = useState(new Set<number>())
    const [applyMoq, setApplyMoq] = useState(false)
    const [busy, setBusy] = useState(false)
    const go = async () => {
        setBusy(true)
        const ok = await runner(() => api.post(`/admin/size-sets/${set.id}/assign`, { product_ids: [...picked], apply_moq: applyMoq }), `${set.name} assigned to ${picked.size} product(s)`)
        setBusy(false)
        if (ok) onDone()
    }
    return (
        <Modal
            open
            size="lg"
            onClose={onClose}
            title={`Assign ${set.name}`}
            footer={
                <>
                    <button className="btn btn-secondary" onClick={onClose}>
                        Cancel
                    </button>
                    <button className="btn" disabled={!picked.size || busy} onClick={go}>
                        Assign to {picked.size || ""} product{picked.size === 1 ? "" : "s"}
                    </button>
                </>
            }
        >
            <Alert tone="warning">Products switching to this set get all of its sizes; their colour-specific size restrictions are cleared.</Alert>
            <div className="mt-3 mb-4">
                <Toggle checked={applyMoq} onChange={setApplyMoq} label={`Also set MOQ to the set default (${fmtNum(set.default_moq)} pcs)`} />
            </div>
            <ProductPicker selected={picked} onChange={setPicked} />
        </Modal>
    )
}

export default function SizeSets() {
    const runner = useRunner()
    const confirm = useConfirm()
    const list = useAsync<Rec[]>(() => api.get("/admin/size-sets").then((d) => d.items), [])
    const [edit, setEdit] = useState<Rec | null>(null)
    const [assign, setAssign] = useState<Rec | null>(null)
    const items = list.data || []
    return (
        <>
            <PageHead
                eyebrow="Product configuration"
                title="Size Sets"
                subtitle="Reusable size ranges. A product's size set defines the size-by-quantity grid buyers fill in."
                actions={
                    <button className="btn" onClick={() => setEdit({})}>
                        <Icon name="plus" size={16} /> New size set
                    </button>
                }
            />
            {list.error && <Alert tone="error">{list.error.message}</Alert>}
            {list.loading && !list.data ? (
                <Loading />
            ) : !items.length ? (
                <Empty title="No size sets yet" />
            ) : (
                <div className="grid grid-2">
                    {items.map((s: Rec) => (
                        <div key={s.id} className="panel">
                            <div className="row between">
                                <div>
                                    <h3>{s.name}</h3>
                                    {s.description && <div className="small muted">{s.description}</div>}
                                </div>
                                <ActiveBadge active={s.is_active} />
                            </div>
                            <div className="row-wrap mt-3" style={{ "--gap": "6px" }}>
                                {s.sizes.map((z: Rec) => (
                                    <span key={z.id} className="chip" style={{ cursor: "default" }}>
                                        {z.label}
                                    </span>
                                ))}
                                {!s.sizes.length && <span className="small muted">No sizes</span>}
                            </div>
                            <div className="row between mt-4">
                                <span className="small muted">
                                    Default MOQ {fmtNum(s.default_moq)} pcs · used by {s.product_count} product{s.product_count === 1 ? "" : "s"}
                                </span>
                                <span className="row" style={{ "--gap": "4px" }}>
                                    <button className="btn btn-secondary btn-sm" onClick={() => setAssign(s)}>
                                        Assign
                                    </button>
                                    <button className="btn btn-ghost btn-icon btn-sm" aria-label={`Edit ${s.name}`} onClick={() => setEdit(s)}>
                                        <Icon name="edit" size={15} />
                                    </button>
                                    <button
                                        className="btn btn-ghost btn-icon btn-sm"
                                        aria-label={`Delete ${s.name}`}
                                        onClick={async () =>
                                            (await confirm({
                                                title: `Delete ${s.name}?`,
                                                message: s.product_count ? `${s.product_count} product(s) use it; assign another set to them first.` : "This cannot be undone.",
                                                danger: true,
                                                confirmText: "Delete",
                                            })) &&
                                            (await runner(() => api.del(`/admin/size-sets/${s.id}`), "Size set deleted")) &&
                                            list.reload()
                                        }
                                    >
                                        <Icon name="trash" size={15} />
                                    </button>
                                </span>
                            </div>
                        </div>
                    ))}
                </div>
            )}
            {edit && (
                <SetModal
                    key={edit.id || "new"}
                    set={edit.id ? edit : null}
                    onClose={() => setEdit(null)}
                    onSaved={(msg) => {
                        runner(async () => true, msg)
                        setEdit(null)
                        list.reload()
                    }}
                />
            )}
            {assign && (
                <AssignModal
                    set={assign}
                    onClose={() => setAssign(null)}
                    onDone={() => {
                        setAssign(null)
                        list.reload()
                    }}
                />
            )}
        </>
    )
}
