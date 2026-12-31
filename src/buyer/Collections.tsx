import { useState, type FormEvent, type ReactNode } from "react"
import { Link, useNavigate } from "react-router-dom"
import { api, errorText } from "../lib/api.ts"
import { fmtDate } from "../lib/format.ts"
import { Alert, Empty, Field, Icon, Loading, Modal, PageHead, useAsync, useToast } from "../components/ui.tsx"
import type { Rec } from "../types.ts"
import "./buyer.css"

export interface CollectionFormBody {
    name: string
    description: string | null
}
export interface CollectionFormProps {
    open: boolean
    onClose: () => void
    initial?: Rec
    onSave: (body: CollectionFormBody) => Promise<void>
    title?: ReactNode
}
export function CollectionForm({ open, onClose, initial, onSave, title }: CollectionFormProps) {
    const [name, setName] = useState(initial?.name || "")
    const [description, setDescription] = useState(initial?.description || "")
    const [busy, setBusy] = useState(false)
    const [err, setErr] = useState("")
    const submit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        if (!name.trim()) return setErr("Name is required.")
        setBusy(true)
        try {
            await onSave({ name: name.trim(), description: description.trim() || null })
        } catch (e2) {
            setErr(errorText(e2))
        } finally {
            setBusy(false)
        }
    }
    return (
        <Modal open={open} onClose={onClose} title={title}>
            <form className="stack" onSubmit={submit}>
                <Field label="Name" required error={err}>
                    <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus />
                </Field>
                <Field label="Description">
                    <textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} placeholder="Season, customer, program or brief" />
                </Field>
                <div className="row" style={{ justifyContent: "flex-end" }}>
                    <button type="button" className="btn btn-secondary" onClick={onClose}>
                        Cancel
                    </button>
                    <button className="btn" disabled={busy}>
                        Save
                    </button>
                </div>
            </form>
        </Modal>
    )
}

export default function Collections() {
    const nav = useNavigate()
    const toast = useToast()
    const { data, error, loading } = useAsync(() => api.get("/buyer/collections").then((d) => d.collections), [])
    const [creating, setCreating] = useState(false)
    return (
        <div>
            <PageHead
                eyebrow="Collection boards"
                title="My collections"
                subtitle="Private boards for grouping styles by season, customer or program. Only you can see them unless you share a link."
                actions={
                    <button className="btn" onClick={() => setCreating(true)}>
                        <Icon name="plus" size={16} /> New collection
                    </button>
                }
            />
            {error && <Alert tone="error">{errorText(error)}</Alert>}
            {loading && !data ? (
                <Loading />
            ) : !data?.length ? (
                <Empty title="No collections yet" action={<button className="btn" onClick={() => setCreating(true)}>Create your first collection</button>}>
                    Add styles from the catalog or your wishlist to a board, then reorder, annotate, share or order them together.
                </Empty>
            ) : (
                <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))" }}>
                    {data.map((c: Rec) => (
                        <Link key={c.id} to={`/portal/collections/${c.id}`} className="b-board">
                            <div className="b-board-cover">
                                {c.cover_image_path || c.auto_cover ? (
                                    <img src={c.cover_image_path || c.auto_cover} alt="" className={c.cover_image_path ? "" : "contain"} />
                                ) : (
                                    <span className="muted small">Empty board</span>
                                )}
                            </div>
                            <div style={{ padding: "12px 14px" }}>
                                <div className="row between">
                                    <strong className="truncate">{c.name}</strong>
                                    {c.allow_sharing && <span className="badge badge-info">Sharing on</span>}
                                </div>
                                {c.description && <p className="small muted truncate mt-1">{c.description}</p>}
                                <div className="tiny muted mt-1">
                                    {c.item_count} style{c.item_count === 1 ? "" : "s"} · updated {fmtDate(c.updated_at)}
                                </div>
                            </div>
                        </Link>
                    ))}
                </div>
            )}
            {creating && (
                <CollectionForm
                    open
                    title="New collection"
                    onClose={() => setCreating(false)}
                    onSave={async (body) => {
                        const { id } = await api.post("/buyer/collections", body)
                        toast.success("Collection created")
                        nav(`/portal/collections/${id}`)
                    }}
                />
            )}
        </div>
    )
}
