import { useEffect, useState } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { api, errorText, openPdf } from "../lib/api.ts"
import { fmtDate } from "../lib/format.ts"
import { Alert, Empty, Icon, ImageDrop, Loading, Modal, Toggle, useAsync, useConfirm, useToast } from "../components/ui.tsx"
import ProductCard from "../components/ProductCard.tsx"
import { CollectionForm } from "./Collections.tsx"
import { SelectionBar, useAddToOrder } from "./common.tsx"
import type { Rec } from "../types.ts"
import "./buyer.css"

function NoteEditor({ collectionId, item, onSaved }: { collectionId: number; item: Rec; onSaved: (note: string) => void }) {
    const toast = useToast()
    const [editing, setEditing] = useState(false)
    const [v, setV] = useState(item.note || "")
    const save = async () => {
        try {
            await api.put(`/buyer/collections/${collectionId}/items/${item.id}`, { note: v.trim() })
            setEditing(false)
            onSaved(v.trim())
        } catch (e) {
            toast.error(errorText(e))
        }
    }
    if (!editing)
        return (
            <button className="link small" style={{ textAlign: "left", color: item.note ? "var(--ink)" : undefined }} onClick={() => setEditing(true)}>
                {item.note ? `“${item.note}”` : "+ Add note"}
            </button>
        )
    return (
        <div className="stack" style={{ "--gap": "6px" }}>
            <textarea className="textarea" rows={2} value={v} onChange={(e) => setV(e.target.value)} maxLength={500} autoFocus aria-label={`Note for ${item.style_number}`} />
            <div className="row" style={{ "--gap": "6px" }}>
                <button className="btn btn-sm" onClick={save}>
                    Save
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
                    Cancel
                </button>
            </div>
        </div>
    )
}

function SharePanel({ collection, links, reload }: { collection: Rec; links: Rec[]; reload: () => void }) {
    const toast = useToast()
    const confirm = useConfirm()
    const [days, setDays] = useState("30")
    const url = (t: string) => `${window.location.origin}/shared/${t}`
    const copy = async (t: string) => {
        try {
            await navigator.clipboard.writeText(url(t))
            toast.success("Link copied")
        } catch {
            toast(url(t))
        }
    }
    const setSharing = async (on: boolean) => {
        try {
            await api.put(`/buyer/collections/${collection.id}`, { allow_sharing: on })
            reload()
        } catch (e) {
            toast.error(errorText(e))
        }
    }
    const create = async () => {
        try {
            const r = await api.post(`/buyer/collections/${collection.id}/links`, { expires_in_days: Number(days) })
            await copy(r.token)
            reload()
        } catch (e) {
            toast.error(errorText(e))
        }
    }
    const revoke = async (l: Rec) => {
        if (!(await confirm({ title: "Revoke link?", message: "Anyone using this link will lose access straight away.", danger: true, confirmText: "Revoke" }))) return
        try {
            await api.del(`/buyer/collections/${collection.id}/links/${l.id}`)
            reload()
        } catch (e) {
            toast.error(errorText(e))
        }
    }
    const active = links.filter((l) => !l.revoked_at && (!l.expires_at || new Date(l.expires_at) > new Date()))
    return (
        <div className="panel stack">
            <div className="row between">
                <h3>Share</h3>
                <Toggle checked={collection.allow_sharing} onChange={setSharing} label="Allow sharing" />
            </div>
            <p className="small muted">A share link shows this board's styles, images, colours and fabrics read-only. It never shows your orders or company details beyond your company name.</p>
            {collection.allow_sharing ? (
                <>
                    <div className="row" style={{ "--gap": "8px" }}>
                        <select className="select input-sm" value={days} onChange={(e) => setDays(e.target.value)} aria-label="Link expiry">
                            <option value="7">Expires in 7 days</option>
                            <option value="30">Expires in 30 days</option>
                            <option value="90">Expires in 90 days</option>
                            <option value="0">No expiry</option>
                        </select>
                        <button className="btn btn-sm" onClick={create}>
                            <Icon name="link" size={14} /> Create link
                        </button>
                    </div>
                    {links.length > 0 && (
                        <div className="stack" style={{ "--gap": "8px" }}>
                            {links.map((l) => {
                                const isActive = active.includes(l)
                                return (
                                    <div key={l.id} className="b-note" style={{ opacity: isActive ? 1 : 0.6 }}>
                                        <div className="row between" style={{ "--gap": "8px" }}>
                                            <span className="mono truncate" style={{ fontSize: 11.5 }}>
                                                /shared/{l.token.slice(0, 10)}…
                                            </span>
                                            {isActive ? (
                                                <div className="row" style={{ "--gap": "4px" }}>
                                                    <button className="btn btn-ghost btn-sm" onClick={() => copy(l.token)}>
                                                        <Icon name="copy" size={14} /> Copy
                                                    </button>
                                                    <button className="btn btn-ghost btn-sm" style={{ color: "var(--danger)" }} onClick={() => revoke(l)}>
                                                        Revoke
                                                    </button>
                                                </div>
                                            ) : (
                                                <span className="badge">{l.revoked_at ? "Revoked" : "Expired"}</span>
                                            )}
                                        </div>
                                        <div className="tiny muted">
                                            Created {fmtDate(l.created_at)} · {l.expires_at ? `expires ${fmtDate(l.expires_at)}` : "no expiry"} · {l.view_count} view{l.view_count === 1 ? "" : "s"}
                                            {l.last_viewed_at ? `, last ${fmtDate(l.last_viewed_at, true)}` : ""}
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    )}
                </>
            ) : (
                <p className="small">Sharing is off. Existing links stop working while sharing is off.</p>
            )}
        </div>
    )
}

export default function CollectionDetail() {
    const { id } = useParams()
    const nav = useNavigate()
    const toast = useToast()
    const confirm = useConfirm()
    const addToOrder = useAddToOrder()
    const { data, error, loading, reload, setData } = useAsync(() => api.get(`/buyer/collections/${id}`), [id])
    const [items, setItems] = useState<Rec[]>([])
    const [editing, setEditing] = useState(false)
    const [coverOpen, setCoverOpen] = useState(false)
    const [selected, setSelected] = useState<number[]>([])
    const [drag, setDrag] = useState<number | null>(null)
    const [over, setOver] = useState<number | null>(null)
    useEffect(() => {
        if (data) setItems(data.items)
    }, [data])

    if (loading && !data) return <Loading />
    if (error) return <Empty title="Collection not found">{errorText(error)}</Empty>
    const c = data.collection

    const saveOrder = async (next: Rec[]) => {
        setItems(next)
        try {
            await api.put(`/buyer/collections/${c.id}/order`, { product_ids: next.map((p) => p.id) })
        } catch (e) {
            toast.error(errorText(e))
            reload()
        }
    }
    const move = (i: number, d: number) => {
        const j = i + d
        if (j < 0 || j >= items.length) return
        const next = [...items]
        ;[next[i], next[j]] = [next[j], next[i]]
        saveOrder(next)
    }
    const dropOn = (targetId: number) => {
        if (drag == null || drag === targetId) return
        const next = items.filter((p) => p.id !== drag)
        const at = next.findIndex((p) => p.id === targetId)
        next.splice(at, 0, items.find((p) => p.id === drag)!)
        saveOrder(next)
    }
    const remove = async (p: Rec) => {
        try {
            await api.del(`/buyer/collections/${c.id}/items/${p.id}`)
            setItems((xs) => xs.filter((x) => x.id !== p.id))
            setSelected((s) => s.filter((x) => x !== p.id))
            toast(`${p.style_number} removed from collection`)
        } catch (e) {
            toast.error(errorText(e))
        }
    }
    const del = async () => {
        if (!(await confirm({ title: "Delete collection?", message: `“${c.name}” and its share links will be deleted. The styles stay in the catalog.`, danger: true, confirmText: "Delete" }))) return
        try {
            await api.del(`/buyer/collections/${c.id}`)
            toast("Collection deleted")
            nav("/portal/collections")
        } catch (e) {
            toast.error(errorText(e))
        }
    }
    const uploadCover = async (files: File[]) => {
        try {
            await api.upload(`/buyer/collections/${c.id}/cover`, files[0])
            setCoverOpen(false)
            reload()
        } catch (e) {
            toast.error(errorText(e))
        }
    }
    const removeCover = async () => {
        try {
            await api.del(`/buyer/collections/${c.id}/cover`)
            setCoverOpen(false)
            reload()
        } catch (e) {
            toast.error(errorText(e))
        }
    }
    const available = items.filter((p) => !p.unavailable).map((p) => p.id)
    const cover = c.cover_image_path || c.auto_cover

    return (
        <div>
            <nav className="small muted mb-4" aria-label="Breadcrumb">
                <Link to="/portal/collections">Collections</Link> / <span style={{ color: "var(--ink)" }}>{c.name}</span>
            </nav>
            <div className="b-cover-hero mb-6">
                {cover ? <img src={cover} alt="" className={c.cover_image_path ? "" : "contain"} /> : null}
                <button className="btn btn-secondary btn-sm" style={{ position: "absolute", right: 14, bottom: 14 }} onClick={() => setCoverOpen(true)}>
                    <Icon name="image" size={14} /> {c.cover_image_path ? "Change cover" : "Upload cover"}
                </button>
            </div>
            <div className="page-head">
                <div>
                    <div className="eyebrow mb-2">Collection board · private</div>
                    <h1>{c.name}</h1>
                    {c.description && <p className="muted mt-1">{c.description}</p>}
                    <p className="tiny muted mt-1">
                        {items.length} style{items.length === 1 ? "" : "s"} · updated {fmtDate(c.updated_at, true)}
                    </p>
                </div>
                <div className="row-wrap" style={{ "--gap": "8px" }}>
                    <button className="btn" disabled={!available.length} onClick={() => addToOrder(available)}>
                        <Icon name="cart" size={16} /> Add all to order
                    </button>
                    <button className="btn btn-secondary" disabled={!available.length} onClick={() => openPdf(`/collection/${c.id}`)}>
                        <Icon name="download" size={16} /> Collection PDF
                    </button>
                    <button className="btn btn-secondary" onClick={() => setEditing(true)}>
                        <Icon name="edit" size={16} /> Edit
                    </button>
                    <button className="btn btn-ghost" style={{ color: "var(--danger)" }} onClick={del}>
                        <Icon name="trash" size={16} />
                        <span className="hide-sm">Delete</span>
                    </button>
                </div>
            </div>

            <div className="b-cart-grid">
                <div>
                    {!items.length ? (
                        <Empty title="This board is empty" action={<Link className="btn" to="/portal/catalog">Find styles</Link>}>
                            Use “Add to collection” on any style, or select several in the catalog or wishlist.
                        </Empty>
                    ) : (
                        <>
                            <p className="small muted mb-4">Drag cards, or use the arrows, to set the order. The PDF and share page follow this order.</p>
                            <div className="grid grid-cards">
                                {items.map((p, i) => (
                                    <div
                                        key={p.id}
                                        className={`b-board-item ${drag === p.id ? "dragging" : ""} ${over === p.id && drag !== p.id ? "drop" : ""}`}
                                        draggable
                                        onDragStart={(e) => {
                                            setDrag(p.id)
                                            e.dataTransfer.effectAllowed = "move"
                                        }}
                                        onDragOver={(e) => {
                                            e.preventDefault()
                                            setOver(p.id)
                                        }}
                                        onDragLeave={() => setOver((o) => (o === p.id ? null : o))}
                                        onDrop={(e) => {
                                            e.preventDefault()
                                            dropOn(p.id)
                                            setDrag(null)
                                            setOver(null)
                                        }}
                                        onDragEnd={() => (setDrag(null), setOver(null))}
                                    >
                                        <ProductCard
                                            p={p}
                                            to={p.unavailable ? "#" : undefined}
                                            selectable={!p.unavailable}
                                            selected={selected.includes(p.id)}
                                            onSelect={(_p: Rec, on: boolean) => setSelected((s) => (on ? [...s, p.id] : s.filter((x) => x !== p.id)))}
                                            showFabrics={false}
                                            extra={
                                                <div className="stack" style={{ "--gap": "8px" }}>
                                                    {p.unavailable && <span className="badge badge-warning">No longer available</span>}
                                                    <NoteEditor collectionId={c.id} item={p} onSaved={(note) => setItems((xs) => xs.map((x) => (x.id === p.id ? { ...x, note } : x)))} />
                                                    <div className="row between">
                                                        <div className="row" style={{ "--gap": "2px" }}>
                                                            <button className="btn btn-ghost btn-icon" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${p.style_number} earlier`}>
                                                                <Icon name="chevronLeft" size={16} />
                                                            </button>
                                                            <button className="btn btn-ghost btn-icon" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${p.style_number} later`}>
                                                                <Icon name="chevronRight" size={16} />
                                                            </button>
                                                        </div>
                                                        <button className="btn btn-ghost btn-sm" onClick={() => remove(p)}>
                                                            Remove
                                                        </button>
                                                    </div>
                                                </div>
                                            }
                                        />
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </div>
                <aside className="b-cart-side">
                    <SharePanel collection={c} links={data.links} reload={reload} />
                </aside>
            </div>

            <SelectionBar ids={selected} onClear={() => setSelected([])} onOrder={() => addToOrder(selected).then((r) => r && setSelected([]))} pdfTitle={c.name} />

            {editing && (
                <CollectionForm
                    open
                    title="Edit collection"
                    initial={c}
                    onClose={() => setEditing(false)}
                    onSave={async (body) => {
                        await api.put(`/buyer/collections/${c.id}`, body)
                        setEditing(false)
                        setData((d: Rec) => ({ ...d, collection: { ...d.collection, ...body } }))
                        toast.success("Collection updated")
                    }}
                />
            )}
            <Modal open={coverOpen} onClose={() => setCoverOpen(false)} title="Collection cover">
                <div className="stack">
                    <ImageDrop multiple={false} onFiles={uploadCover} label="Drop a JPEG or PNG cover image, or click to choose" />
                    {c.cover_image_path && (
                        <button className="btn btn-secondary" onClick={removeCover}>
                            Remove cover (use first style instead)
                        </button>
                    )}
                </div>
            </Modal>
        </div>
    )
}
