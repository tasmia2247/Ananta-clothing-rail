// Helpers shared by buyer portal pages: wishlist toggling, add-to-collection, add-to-order, read-only order lines.
import { useEffect, useState, type FormEvent, type ReactNode } from "react"
import { Link } from "react-router-dom"
import { api, errorText, openPdf } from "../lib/api.ts"
import { Icon, Modal, Swatch, useToast, Loading, Field } from "../components/ui.tsx"
import { useCart } from "../layouts/BuyerLayout.tsx"
import type { Rec } from "../types.ts"
import "./buyer.css"

/** Returns toggle(p) that saves/unsaves a style and calls onChange(p, saved). */
export function useWishlist(onChange?: (p: Rec, saved: boolean) => void) {
    const toast = useToast()
    return async (p: Rec) => {
        try {
            if (p.saved) await api.del(`/buyer/wishlist/${p.id}`)
            else await api.post("/buyer/wishlist", { product_id: p.id })
            onChange?.(p, !p.saved)
            toast(p.saved ? `${p.style_number} removed from wishlist` : `${p.style_number} saved to wishlist`)
        } catch (e) {
            toast.error(errorText(e))
        }
    }
}

/** Adds unconfigured styles to the cart (configure quantities later in the cart). */
export function useAddToOrder() {
    const toast = useToast()
    const { refreshCart } = useCart()
    return async (productIds: number[]): Promise<Rec | undefined> => {
        if (!productIds.length) return
        try {
            const r = await api.post("/buyer/cart/add-products", { product_ids: productIds })
            refreshCart()
            toast.success(
                `${r.added} style${r.added === 1 ? "" : "s"} added to your order cart${r.skipped ? `, ${r.skipped} already there` : ""}. Set colours and quantities in the cart.`
            )
            return r
        } catch (e) {
            toast.error(errorText(e))
        }
    }
}

/** Opens a style-sheet PDF for several styles. */
export const pdfForStyles = (ids: (number | string)[], title?: string) => openPdf(`/styles?ids=${ids.join(",")}${title ? `&title=${encodeURIComponent(title)}` : ""}`)

/** Modal: add one or many styles to an existing or new collection board. */
export interface AddToCollectionModalProps {
    open: boolean
    onClose: () => void
    productIds?: number[]
    onDone?: () => void
}
export function AddToCollectionModal({ open, onClose, productIds = [], onDone }: AddToCollectionModalProps) {
    const toast = useToast()
    const [cols, setCols] = useState<Rec[] | null>(null)
    const [name, setName] = useState("")
    const [busy, setBusy] = useState(false)
    useEffect(() => {
        if (!open) return
        setName("")
        api.get("/buyer/collections").then((d) => setCols(d.collections), (e) => toast.error(errorText(e)))
    }, [open])
    const addTo = async (c: Rec) => {
        setBusy(true)
        try {
            await api.post(`/buyer/collections/${c.id}/items`, { product_ids: productIds })
            toast.success(`Added ${productIds.length} style${productIds.length === 1 ? "" : "s"} to “${c.name}”`)
            onDone?.()
            onClose()
        } catch (e) {
            toast.error(errorText(e))
        } finally {
            setBusy(false)
        }
    }
    const create = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        if (!name.trim()) return
        setBusy(true)
        try {
            const { id } = await api.post("/buyer/collections", { name: name.trim() })
            await addTo({ id, name: name.trim() })
        } catch (err) {
            toast.error(errorText(err))
            setBusy(false)
        }
    }
    return (
        <Modal open={open} onClose={onClose} title={`Add ${productIds.length > 1 ? `${productIds.length} styles` : "style"} to a collection`}>
            {!cols ? (
                <Loading />
            ) : (
                <div className="stack">
                    {cols.length === 0 && <p className="muted small">You have no collection boards yet. Create one below.</p>}
                    {cols.map((c) => (
                        <button key={c.id} className="btn btn-secondary" style={{ justifyContent: "space-between", borderRadius: "var(--radius-sm)" }} disabled={busy} onClick={() => addTo(c)}>
                            <span className="truncate">{c.name}</span>
                            <span className="tiny muted">{c.item_count} styles</span>
                        </button>
                    ))}
                    <form onSubmit={create} className="row mt-2" style={{ alignItems: "flex-end" }}>
                        <div className="grow">
                            <Field label="New collection">
                                <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. SS27 denim shortlist" maxLength={120} />
                            </Field>
                        </div>
                        <button className="btn" disabled={busy || !name.trim()}>
                            <Icon name="plus" size={16} /> Create & add
                        </button>
                    </form>
                </div>
            )}
        </Modal>
    )
}

/** Toolbar shown when cards are selected. */
export interface SelectionBarProps {
    ids: number[]
    onClear: () => void
    onCollection?: () => void
    onOrder?: () => void
    pdfTitle?: string
    children?: ReactNode
}
export function SelectionBar({ ids, onClear, onCollection, onOrder, pdfTitle, children }: SelectionBarProps) {
    if (!ids.length) return null
    return (
        <div className="b-selection-bar" role="region" aria-label="Selected styles">
            <strong className="small">{ids.length} selected</strong>
            <div className="row-wrap" style={{ marginLeft: "auto", "--gap": "6px" }}>
                {onCollection && (
                    <button className="btn btn-secondary btn-sm" onClick={onCollection}>
                        <Icon name="grid" size={14} /> Add to collection
                    </button>
                )}
                {onOrder && (
                    <button className="btn btn-secondary btn-sm" onClick={onOrder}>
                        <Icon name="cart" size={14} /> Add to order
                    </button>
                )}
                <button className="btn btn-secondary btn-sm" onClick={() => pdfForStyles(ids, pdfTitle)}>
                    <Icon name="download" size={14} /> Style sheets PDF
                </button>
                {children}
                <button className="btn btn-ghost btn-sm" style={{ color: "#fff" }} onClick={onClear}>
                    Clear
                </button>
            </div>
        </div>
    )
}

/** Read-only size breakdown for one order item (from its snapshot lines). */
export function ItemLines({ item }: { item: Rec }) {
    if (!item.lines?.length) return <p className="small muted">No colours or quantities set yet.</p>
    const labels: { label: string; order: number }[] = []
    for (const l of item.lines) for (const s of l.sizes) if (!labels.some((x) => x.label === s.size_label)) labels.push({ label: s.size_label, order: s.size_order })
    labels.sort((a, b) => a.order - b.order)
    return (
        <div style={{ overflowX: "auto" }}>
            <table className="b-sizes-table">
                <thead>
                    <tr>
                        <th>Colour / fabric</th>
                        {labels.map((l) => (
                            <th key={l.label}>{l.label}</th>
                        ))}
                        <th>Total</th>
                    </tr>
                </thead>
                <tbody>
                    {item.lines.map((l: Rec) => (
                        <tr key={l.id}>
                            <td>
                                <div className="row" style={{ "--gap": "6px" }}>
                                    <Swatch hex={l.hex} size="sm" />
                                    <span>
                                        <strong>{l.colour_name}</strong> <span className="muted">{l.colour_code}</span>
                                        {l.fabric && (
                                            <span className="tiny muted" style={{ display: "block" }}>
                                                {l.fabric.fabric_name} · {l.fabric.composition}
                                                {l.fabric.weight ? ` · ${l.fabric.weight}` : ""}
                                            </span>
                                        )}
                                    </span>
                                </div>
                            </td>
                            {labels.map((lb) => (
                                <td key={lb.label}>{l.sizes.find((s: Rec) => s.size_label === lb.label)?.quantity || "–"}</td>
                            ))}
                            <td className="strong">{l.total_quantity.toLocaleString()}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    )
}

export const StyleLink = ({ item, children }: { item: Rec; children?: ReactNode }) =>
    item.product_id && item.product_exists !== false ? <Link to={`/portal/styles/${encodeURIComponent(item.style_number)}`}>{children}</Link> : <>{children}</>
