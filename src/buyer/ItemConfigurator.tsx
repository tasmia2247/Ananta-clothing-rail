// Multi-colour size-by-quantity matrix for one style. Applies the style's per-colour fabric and size
// restrictions, validates whole non-negative numbers, totals rows/columns and shows MOQ progress.
import { useMemo, useState, type ReactNode } from "react"
import { Icon, Swatch, Alert } from "../components/ui.tsx"
import { errorText } from "../lib/api.ts"
import { fabricWeight } from "../lib/format.ts"
import type { Rec } from "../types.ts"

let seq = 0
const newKey = () => `l${++seq}`

/** One colour/fabric row of the matrix; sizes maps size id → the quantity as typed. */
interface Line {
    key: string
    pcId: number
    pfId: number | null
    sizes: Record<string, string>
}
/** What onSubmit receives: only rows with quantities. */
export interface ItemConfig {
    remarks: string | null
    lines: { product_colour_id: number; product_fabric_id: number | null; sizes: Record<string, number> }[]
}

export const allowedFabrics = (product: Rec, colour: Rec | undefined): Rec[] => (colour?.fabric_ids?.length ? product.fabrics.filter((f: Rec) => colour.fabric_ids.includes(f.id)) : product.fabrics)
export const allowedSizeIds = (product: Rec, colour: Rec | undefined) => new Set<number>(colour?.size_ids?.length ? colour.size_ids : product.sizes.map((s: Rec) => s.id))
const defaultFabric = (product: Rec, colour: Rec | undefined): number | null => {
    const list = allowedFabrics(product, colour)
    return (list.find((f) => f.is_default) || list[0])?.id ?? null
}
const lineTotal = (l: Line) => Object.values(l.sizes).reduce((n, v) => n + (/^\d+$/.test(String(v)) ? Number(v) : 0), 0)

/**
 * props:
 *  product: catalog product detail
 *  initial: { lines: [{product_colour_id, product_fabric_id, sizes:{size_id: qty}}], remarks }
 *  onSubmit(config) → Promise; config = { remarks, lines } (only lines with quantities)
 *  submitLabel, onCancel, onColourFocus(product_colour_id), allowEmpty (save style without quantities)
 */
export interface ItemConfiguratorProps {
    product: Rec
    initial?: Rec | null
    onSubmit: (config: ItemConfig) => Promise<unknown> | void
    submitLabel?: ReactNode
    onCancel?: () => void
    onColourFocus?: (productColourId: number) => void
    allowEmpty?: boolean
    title?: ReactNode
}
export default function ItemConfigurator({ product, initial, onSubmit, submitLabel = "Add to order", onCancel, onColourFocus, allowEmpty = false, title = "Order configuration" }: ItemConfiguratorProps) {
    const colourById = useMemo<Record<string, Rec>>(() => Object.fromEntries(product.colours.map((c: Rec) => [c.id, c])), [product])
    const [lines, setLines] = useState<Line[]>(() =>
        (initial?.lines || [])
            .filter((l: Rec) => colourById[l.product_colour_id])
            .map((l: Rec) => ({
                key: newKey(),
                pcId: l.product_colour_id,
                pfId: l.product_fabric_id ?? defaultFabric(product, colourById[l.product_colour_id]),
                sizes: Object.fromEntries(Object.entries(l.sizes || {}).map(([k, v]) => [k, String(v)])),
            }))
    )
    const [remarks, setRemarks] = useState(initial?.remarks || "")
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState("")

    const sizes: Rec[] = product.sizes
    const hasFabrics = product.fabrics.length > 0
    const coloursInUse = new Set(lines.map((l) => l.pcId))

    const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
    const addColour = (c: Rec) => {
        setError("")
        onColourFocus?.(c.id)
        setLines((ls) => {
            const used = ls.filter((l) => l.pcId === c.id).map((l) => l.pfId)
            const free = allowedFabrics(product, c).find((f) => !used.includes(f.id))
            if (ls.some((l) => l.pcId === c.id) && (!hasFabrics || !free)) return ls
            return [...ls, { key: newKey(), pcId: c.id, pfId: hasFabrics ? (ls.some((l) => l.pcId === c.id) ? free!.id : defaultFabric(product, c)) : null, sizes: {} }]
        })
    }
    const toggleColour = (c: Rec) => (coloursInUse.has(c.id) ? setLines((ls) => ls.filter((l) => l.pcId !== c.id)) : addColour(c))

    const invalid = (v: string | undefined) => v !== "" && v !== undefined && !/^\d+$/.test(String(v))
    const totals = lines.map(lineTotal)
    const grand = totals.reduce((a, b) => a + b, 0)
    const colTotal = (sid: number) => lines.reduce((n, l) => n + (/^\d+$/.test(String(l.sizes[sid] ?? "")) ? Number(l.sizes[sid]) : 0), 0)
    const anyInvalid = lines.some((l) => Object.values(l.sizes).some(invalid))
    const dupKeys = new Set<string>()
    const dup = lines.some((l) => {
        const k = `${l.pcId}:${l.pfId}`
        if (dupKeys.has(k)) return true
        dupKeys.add(k)
        return false
    })
    const warnings: string[] = []
    if (product.moq && grand > 0 && grand < product.moq) warnings.push(`Style total ${grand.toLocaleString()} pcs is below the minimum order of ${product.moq.toLocaleString()} pcs.`)
    if (product.moq_per_colour)
        lines.forEach((l, i) => {
            if (totals[i] > 0 && totals[i] < product.moq_per_colour)
                warnings.push(`${colourById[l.pcId]?.name}: ${totals[i]} pcs is below the per-colour minimum of ${product.moq_per_colour} pcs.`)
        })

    const submit = async () => {
        setError("")
        if (anyInvalid) return setError("Quantities must be whole numbers of zero or more.")
        if (dup) return setError("The same colour and fabric appears twice. Merge those rows.")
        const out = lines
            .map((l, i) => ({ l, total: totals[i] }))
            .filter((x) => x.total > 0)
            .map(({ l }) => ({
                product_colour_id: l.pcId,
                product_fabric_id: l.pfId,
                sizes: Object.fromEntries(Object.entries(l.sizes).filter(([, v]) => /^\d+$/.test(String(v)) && Number(v) > 0).map(([k, v]) => [k, Number(v)])),
            }))
        if (!out.length && !allowEmpty) return setError("Enter a quantity for at least one size.")
        if (hasFabrics && out.some((l) => !l.product_fabric_id)) return setError("Choose a fabric for every colour row.")
        setBusy(true)
        try {
            await onSubmit({ remarks: remarks.trim() || null, lines: out })
        } catch (e) {
            setError(errorText(e))
        } finally {
            setBusy(false)
        }
    }

    const moqPct = product.moq ? Math.min(100, Math.round((grand / product.moq) * 100)) : 100

    return (
        <div className="b-config">
            <div className="b-config-head">
                <div className="row between" style={{ flexWrap: "wrap" }}>
                    <h3>{title}</h3>
                    <span className="small muted">
                        MOQ {product.moq ? `${product.moq.toLocaleString()} pcs per style` : "not set"}
                        {product.moq_per_colour ? ` · ${product.moq_per_colour.toLocaleString()} per colour` : ""}
                    </span>
                </div>
                <p className="small muted mt-1">Choose colours, then enter quantities per size. Each colour can be ordered in more than one fabric.</p>
                <div className="b-colour-row mt-3" role="group" aria-label="Colours">
                    {product.colours.map((c: Rec) => (
                        <button
                            key={c.id}
                            type="button"
                            className="chip"
                            aria-pressed={coloursInUse.has(c.id)}
                            onClick={() => toggleColour(c)}
                            title={`${c.name} (${c.code})`}
                        >
                            <Swatch hex={c.hex} size="sm" /> {c.name}
                        </button>
                    ))}
                </div>
            </div>
            <div className="b-config-body">
                {!sizes.length && <Alert tone="warning">No sizes are set up for this style yet. Please contact Ananta.</Alert>}
                {lines.length === 0 ? (
                    <p className="small muted" style={{ padding: "12px 0" }}>
                        No colours selected.
                    </p>
                ) : (
                    <table className="matrix b-matrix">
                        <thead>
                            <tr>
                                <th>Colour</th>
                                {hasFabrics && <th style={{ textAlign: "left" }}>Fabric</th>}
                                {sizes.map((s) => (
                                    <th key={s.id}>{s.label}</th>
                                ))}
                                <th>Total</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {lines.map((l, i) => {
                                const c = colourById[l.pcId]
                                const fabs = allowedFabrics(product, c)
                                const okSizes = allowedSizeIds(product, c)
                                const canAddFabric = hasFabrics && fabs.some((f) => !lines.some((x) => x.pcId === c.id && x.pfId === f.id))
                                const firstOfColour = lines.findIndex((x) => x.pcId === l.pcId) === i
                                return (
                                    <tr key={l.key}>
                                        <td>
                                            <button type="button" className="row link" style={{ "--gap": "8px", color: "var(--ink)" }} onClick={() => onColourFocus?.(c.id)}>
                                                <Swatch hex={c.hex} />
                                                <span style={{ textAlign: "left" }}>
                                                    <strong className="small">{c.name}</strong>
                                                    <span className="tiny muted" style={{ display: "block" }}>
                                                        {c.code}
                                                    </span>
                                                </span>
                                            </button>
                                            {firstOfColour && canAddFabric && (
                                                <button type="button" className="link tiny" onClick={() => addColour(c)}>
                                                    + another fabric
                                                </button>
                                            )}
                                        </td>
                                        {hasFabrics && (
                                            <td className="fab">
                                                <select className="select input-sm" value={l.pfId ?? ""} onChange={(e) => update(l.key, { pfId: Number(e.target.value) || null })} aria-label={`Fabric for ${c.name}`}>
                                                    {!l.pfId && <option value="">Choose fabric</option>}
                                                    {fabs.map((f) => (
                                                        <option key={f.id} value={f.id}>
                                                            {f.name} · {fabricWeight(f)}
                                                        </option>
                                                    ))}
                                                </select>
                                            </td>
                                        )}
                                        {sizes.map((s) => {
                                            const allowed = okSizes.has(s.id)
                                            const v = l.sizes[s.id] ?? ""
                                            return (
                                                <td key={s.id}>
                                                    <input
                                                        inputMode="numeric"
                                                        pattern="[0-9]*"
                                                        value={allowed ? v : ""}
                                                        disabled={!allowed}
                                                        title={allowed ? undefined : `${s.label} is not offered in ${c.name}`}
                                                        placeholder={allowed ? "0" : "–"}
                                                        aria-invalid={invalid(v)}
                                                        aria-label={`${c.name} size ${s.label} quantity`}
                                                        onChange={(e) => update(l.key, { sizes: { ...l.sizes, [s.id]: e.target.value.trim() } })}
                                                    />
                                                </td>
                                            )
                                        })}
                                        <td className="total">{totals[i].toLocaleString()}</td>
                                        <td>
                                            <button type="button" className="btn btn-ghost btn-icon" aria-label={`Remove ${c.name} row`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                                                <Icon name="x" size={16} />
                                            </button>
                                        </td>
                                    </tr>
                                )
                            })}
                        </tbody>
                        <tfoot>
                            <tr>
                                <td>Total</td>
                                {hasFabrics && <td />}
                                {sizes.map((s) => (
                                    <td key={s.id}>{colTotal(s.id) || ""}</td>
                                ))}
                                <td className="total">{grand.toLocaleString()}</td>
                                <td />
                            </tr>
                        </tfoot>
                    </table>
                )}
            </div>
            <div className="b-config-foot stack">
                {product.moq > 0 && (
                    <div className="b-moq small">
                        <span className="num">
                            {grand.toLocaleString()} / {product.moq.toLocaleString()} pcs
                        </span>
                        <div className="b-moq-bar" aria-hidden="true">
                            <span className={grand >= product.moq ? "ok" : ""} style={{ width: `${moqPct}%` }} />
                        </div>
                        <span className={grand >= product.moq ? "" : "muted"}>{grand >= product.moq ? "MOQ met" : "below MOQ"}</span>
                    </div>
                )}
                {warnings.length > 0 && (
                    <Alert tone="warning">
                        MOQ is checked when you submit the order. You can still save this style now.
                        <ul>
                            {warnings.map((w) => (
                                <li key={w}>{w}</li>
                            ))}
                        </ul>
                    </Alert>
                )}
                <label className="field">
                    <span className="label">Style remarks</span>
                    <textarea className="textarea" rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={2000} placeholder="Wash, trims, labelling, packing or other notes for this style" />
                </label>
                {error && <Alert tone="error">{error}</Alert>}
                <div className="row" style={{ justifyContent: "flex-end" }}>
                    {onCancel && (
                        <button type="button" className="btn btn-secondary" onClick={onCancel}>
                            Cancel
                        </button>
                    )}
                    <button type="button" className="btn" disabled={busy || anyInvalid} onClick={submit}>
                        <Icon name="cart" size={16} /> {busy ? "Saving…" : submitLabel}
                    </button>
                </div>
            </div>
        </div>
    )
}
