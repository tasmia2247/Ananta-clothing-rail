import { type ReactNode } from "react"
import { Link } from "react-router-dom"
import { Img, Icon, Swatch, StatusBadge } from "./ui.tsx"
import type { Rec } from "../types.ts"

/**
 * Visual product card. Props:
 *  p: card from the API (style_number, name, category, subcategory, colours, fabrics, main_image, status, saved)
 *  to: link target (defaults to the buyer product page)
 *  onToggleSave(p): optional heart button
 *  selectable/selected/onSelect: optional checkbox for multi-select
 *  extra: optional node rendered at the bottom
 */
export interface ProductCardProps {
    p: Rec
    to?: string
    onToggleSave?: (p: Rec) => void
    selectable?: boolean
    selected?: boolean
    onSelect?: (p: Rec, on: boolean) => void
    extra?: ReactNode
    showFabrics?: boolean
}

export default function ProductCard({ p, to, onToggleSave, selectable, selected, onSelect, extra, showFabrics = true }: ProductCardProps) {
    const href = to || `/portal/styles/${encodeURIComponent(p.style_number)}`
    const colours = p.colours?.filter((c: Rec) => c.is_available !== false) || []
    return (
        <div className="p-card">
            <Link to={href} className="p-card-img" aria-label={`${p.style_number} ${p.name}`}>
                <Img src={p.main_image} alt={`${p.name}, ${colours[0]?.name || ""}`} />
            </Link>
            {selectable && (
                <label className="p-card-select icon-btn" title="Select">
                    <input type="checkbox" checked={!!selected} onChange={(e) => onSelect?.(p, e.target.checked)} aria-label={`Select ${p.style_number}`} />
                </label>
            )}
            {onToggleSave && (
                <div className="p-card-actions">
                    <button className={`icon-btn ${p.saved ? "active" : ""}`} onClick={() => onToggleSave(p)} aria-pressed={!!p.saved} aria-label={p.saved ? "Remove from wishlist" : "Save to wishlist"}>
                        <Icon name="heart" size={16} fill={p.saved ? "currentColor" : "none"} />
                    </button>
                </div>
            )}
            <Link to={href} className="p-card-body" style={{ textDecoration: "none", color: "inherit" }}>
                <div className="row between" style={{ "--gap": "8px" }}>
                    <span className="style-no">{p.style_number}</span>
                    {p.status && p.status !== "available" && <StatusBadge kind="product" status={p.status} />}
                </div>
                <div className="p-card-name">{p.name}</div>
                <div className="p-card-meta">
                    {p.category?.name}
                    {p.subcategory ? ` · ${p.subcategory.name}` : ""}
                </div>
                {colours.length > 0 && (
                    <div className="row mt-1" style={{ "--gap": "4px" }} aria-label={`Colours: ${colours.map((c: Rec) => c.name).join(", ")}`}>
                        {colours.slice(0, 7).map((c: Rec) => (
                            <Swatch key={c.id} hex={c.hex} size="sm" title={c.name} />
                        ))}
                        {colours.length > 7 && <span className="tiny muted">+{colours.length - 7}</span>}
                    </div>
                )}
                {showFabrics && p.fabrics?.length > 0 && (
                    <div className="tiny muted truncate" title={p.fabrics.map((f: Rec) => f.name).join(", ")}>
                        {p.fabrics.length} fabric option{p.fabrics.length === 1 ? "" : "s"} · {p.fabrics[0].composition}
                    </div>
                )}
            </Link>
            {extra && <div style={{ padding: "0 14px 14px" }}>{extra}</div>}
        </div>
    )
}
