// Order items list for the cart, drafts and orders. Editable orders get edit/remove/reference image controls.
import { useState } from "react"
import { api, errorText } from "../lib/api.ts"
import { Icon, Img, Modal, Loading, Alert, useAsync, useConfirm, useToast, ImageDrop } from "../components/ui.tsx"
import ItemConfigurator from "./ItemConfigurator.tsx"
import { ItemLines, StyleLink } from "./common.tsx"
import type { Rec } from "../types.ts"

function EditItemModal({ order, item, onClose, onSaved }: { order: Rec; item: Rec; onClose: () => void; onSaved: () => void }) {
    const { data, error, loading } = useAsync(
        () =>
            Promise.all([api.get(`/catalog/products/${item.product_id}`), api.get(`/buyer/orders/${order.id}/items/${item.id}/config`)]).then(([p, c]) => ({
                product: p.product,
                config: c,
            })),
        [item.id]
    )
    return (
        <Modal open onClose={onClose} title={`${item.style_number} · ${item.product_name}`} size="xl">
            {loading && !data && <Loading />}
            {error && <Alert tone="error">{errorText(error)}</Alert>}
            {data && (
                <ItemConfigurator
                    product={data.product}
                    initial={{ lines: data.config.lines, remarks: data.config.remarks }}
                    submitLabel="Save style"
                    allowEmpty
                    onCancel={onClose}
                    onSubmit={async (config) => {
                        await api.put(`/buyer/orders/${order.id}/items/${item.id}`, config)
                        onSaved()
                    }}
                />
            )}
        </Modal>
    )
}

export interface OrderItemsProps {
    order: Rec
    onChange: () => void
    editable?: boolean
}
export default function OrderItems({ order, onChange, editable = order.editable }: OrderItemsProps) {
    const toast = useToast()
    const confirm = useConfirm()
    const [editing, setEditing] = useState<Rec | null>(null)
    const [refFor, setRefFor] = useState<number | null>(null)

    const remove = async (it: Rec) => {
        if (!(await confirm({ title: "Remove style?", message: `Remove ${it.style_number} from this order?`, danger: true, confirmText: "Remove" }))) return
        try {
            await api.del(`/buyer/orders/${order.id}/items/${it.id}`)
            toast(`${it.style_number} removed`)
            onChange()
        } catch (e) {
            toast.error(errorText(e))
        }
    }
    const uploadRef = async (it: Rec, files: File[]) => {
        try {
            await api.upload(`/buyer/orders/${order.id}/items/${it.id}/reference`, files[0])
            toast.success("Reference image attached")
            setRefFor(null)
            onChange()
        } catch (e) {
            toast.error(errorText(e))
        }
    }
    const removeRef = async (it: Rec) => {
        try {
            await api.del(`/buyer/orders/${order.id}/items/${it.id}/reference`)
            onChange()
        } catch (e) {
            toast.error(errorText(e))
        }
    }

    return (
        <div className="stack" style={{ "--gap": "12px" }}>
            {order.items.map((it: Rec) => (
                <div className="b-item" key={it.id}>
                    <StyleLink item={it}>
                        <Img src={it.image_path} alt={it.product_name} className="b-item-img" />
                    </StyleLink>
                    <div className="stack" style={{ "--gap": "8px", minWidth: 0 }}>
                        <div className="row between" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
                            <div>
                                <StyleLink item={it}>
                                    <span className="style-no">{it.style_number}</span>
                                </StyleLink>
                                <div className="strong">{it.product_name}</div>
                                <div className="tiny muted">
                                    {it.category_name}
                                    {it.subcategory_name ? ` · ${it.subcategory_name}` : ""}
                                    {it.moq ? ` · MOQ ${it.moq.toLocaleString()}${it.moq_per_colour ? ` / ${it.moq_per_colour} per colour` : ""}` : ""}
                                </div>
                            </div>
                            <div className="row" style={{ "--gap": "6px" }}>
                                <span className="badge">{it.total_quantity.toLocaleString()} pcs</span>
                                {editable && it.product_exists && (
                                    <button className="btn btn-secondary btn-sm" onClick={() => setEditing(it)}>
                                        <Icon name="edit" size={14} /> {it.lines.length ? "Edit" : "Configure"}
                                    </button>
                                )}
                                {editable && (
                                    <button className="btn btn-ghost btn-icon" aria-label={`Remove ${it.style_number}`} onClick={() => remove(it)}>
                                        <Icon name="trash" size={16} />
                                    </button>
                                )}
                            </div>
                        </div>
                        <ItemLines item={it} />
                        {it.remarks && (
                            <p className="small">
                                <span className="muted">Remarks:</span> {it.remarks}
                            </p>
                        )}
                        {it.warnings?.length > 0 && (
                            <Alert tone="warning">
                                <ul style={{ margin: 0 }}>
                                    {it.warnings.map((w: string) => (
                                        <li key={w}>{w}</li>
                                    ))}
                                </ul>
                            </Alert>
                        )}
                        <div className="row-wrap" style={{ "--gap": "8px" }}>
                            {it.reference_image_path ? (
                                <div className="row" style={{ "--gap": "8px" }}>
                                    <a href={it.reference_image_path} target="_blank" rel="noreferrer" className="row small" style={{ "--gap": "6px" }}>
                                        <img src={it.reference_image_path} alt="Reference" style={{ width: 40, height: 40, objectFit: "cover", borderRadius: 6 }} /> Reference image
                                    </a>
                                    {editable && (
                                        <button className="link small" onClick={() => removeRef(it)}>
                                            Remove
                                        </button>
                                    )}
                                </div>
                            ) : (
                                editable && (
                                    <button className="link small" onClick={() => setRefFor(refFor === it.id ? null : it.id)}>
                                        <Icon name="image" size={14} /> Attach reference image
                                    </button>
                                )
                            )}
                        </div>
                        {refFor === it.id && <ImageDrop multiple={false} onFiles={(f) => uploadRef(it, f)} label="Drop a JPEG or PNG reference (artwork, wash, trim), or click to choose" />}
                    </div>
                </div>
            ))}
            {editing && (
                <EditItemModal
                    order={order}
                    item={editing}
                    onClose={() => setEditing(null)}
                    onSaved={() => {
                        setEditing(null)
                        toast.success(`${editing.style_number} updated`)
                        onChange()
                    }}
                />
            )}
        </div>
    )
}

/** Totals summary card. */
export function OrderTotals({ order }: { order: Rec }) {
    const colours: number = order.items.reduce((n: number, it: Rec) => n + it.lines.length, 0)
    return (
        <div className="grid grid-3" style={{ "--gap": "10px" }}>
            <div className="stat">
                <div className="eyebrow">Styles</div>
                <div className="v">{order.total_styles}</div>
            </div>
            <div className="stat">
                <div className="eyebrow">Colour lines</div>
                <div className="v">{colours}</div>
            </div>
            <div className="stat">
                <div className="eyebrow">Pieces</div>
                <div className="v">{order.total_quantity.toLocaleString()}</div>
            </div>
        </div>
    )
}
