// Helpers shared by the admin catalog pages.
import { useEffect, useState } from "react"
import type { Json, Rec } from "../../types.ts"
import { api, errorText } from "../../lib/api.ts"
import { Icon, Img, Pagination, SearchBox, useAsync, useDebounced, useToast } from "../../components/ui.tsx"
import "./catalog.css"

/** Wraps an API call: shows a success toast (if a message is given) or the error text. Returns the result or undefined. */
export type Runner = <T>(fn: () => T | Promise<T>, success?: string) => Promise<NonNullable<T> | true | undefined>

export function useRunner(): Runner {
    const toast = useToast()
    return async (fn, success) => {
        try {
            const r = await fn()
            if (success) toast.success(success)
            return r ?? true
        } catch (e) {
            toast.error(errorText(e))
            return undefined
        }
    }
}

/** Returns a copy of list with item i moved by dir (-1 up, +1 down). */
export function move<T>(list: T[], i: number, dir: number): T[] {
    const j = i + dir
    if (j < 0 || j >= list.length) return list
    const copy = [...list]
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
    return copy
}

export function MoveButtons({ index, count, onMove, label = "item" }: { index: number; count: number; onMove: (dir: number) => void; label?: string }) {
    return (
        <span className="row" style={{ "--gap": "2px" }}>
            <button type="button" className="btn btn-ghost btn-icon btn-sm" disabled={index === 0} onClick={() => onMove(-1)} aria-label={`Move ${label} up`} title="Move up">
                <Icon name="arrowUp" size={14} />
            </button>
            <button type="button" className="btn btn-ghost btn-icon btn-sm" disabled={index >= count - 1} onClick={() => onMove(1)} aria-label={`Move ${label} down`} title="Move down">
                <Icon name="arrowDown" size={14} />
            </button>
        </span>
    )
}

export const useCategories = () => useAsync<Rec[]>(() => api.get("/admin/categories").then((d) => d.categories), [])

export const ActiveBadge = ({ active }: { active: unknown }) => <span className={`badge ${active ? "badge-success" : ""}`}>{active ? "Active" : "Inactive"}</span>

/**
 * Multi-select product list with search and category filter.
 * selected: Set of product ids; onChange(Set). exclude: Set of ids to show as already assigned (disabled).
 */
export function ProductPicker({
    selected,
    onChange,
    exclude = new Set(),
    excludeLabel = "Assigned",
}: {
    selected: Set<number>
    onChange: (ids: Set<number>) => void
    exclude?: Set<number>
    excludeLabel?: string
}) {
    const [q, setQ] = useState("")
    const [category, setCategory] = useState("")
    const [page, setPage] = useState(1)
    const dq = useDebounced(q)
    const cats = useCategories()
    useEffect(() => { setPage(1) }, [dq, category])
    const { data, loading } = useAsync<Json>(() => api.get("/admin/products", { q: dq, category, page, page_size: 25, sort: "style" }), [dq, category, page])
    const items: Rec[] = data?.items || []
    const toggle = (id: number, on: boolean) => {
        const s = new Set(selected)
        on ? s.add(id) : s.delete(id)
        onChange(s)
    }
    const selectable = items.filter((p) => !exclude.has(p.id))
    const allOn = selectable.length > 0 && selectable.every((p) => selected.has(p.id))
    return (
        <div className="stack">
            <div className="toolbar" style={{ marginBottom: 0 }}>
                <SearchBox value={q} onChange={setQ} placeholder="Search style no., name…" style={{ flex: 1, minWidth: 200 }} />
                <select className="select" style={{ width: 180 }} value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category filter">
                    <option value="">All categories</option>
                    {(cats.data || []).map((c) => (
                        <option key={c.id} value={c.id}>
                            {c.name}
                        </option>
                    ))}
                </select>
            </div>
            <div className="table-wrap" style={{ maxHeight: 380, overflowY: "auto" }}>
                <table className="table">
                    <thead>
                        <tr>
                            <th style={{ width: 36 }}>
                                <input
                                    type="checkbox"
                                    aria-label="Select all on this page"
                                    checked={allOn}
                                    onChange={(e) => {
                                        const s = new Set(selected)
                                        selectable.forEach((p) => (e.target.checked ? s.add(p.id) : s.delete(p.id)))
                                        onChange(s)
                                    }}
                                />
                            </th>
                            <th>Style</th>
                            <th>Name</th>
                            <th>Category</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading && !items.length && (
                            <tr>
                                <td colSpan={4} className="muted">
                                    Loading…
                                </td>
                            </tr>
                        )}
                        {!loading && !items.length && (
                            <tr>
                                <td colSpan={4} className="muted">
                                    No products match.
                                </td>
                            </tr>
                        )}
                        {items.map((p) => {
                            const done = exclude.has(p.id)
                            return (
                                <tr key={p.id} className="clickable" onClick={() => !done && toggle(p.id, !selected.has(p.id))}>
                                    <td onClick={(e) => e.stopPropagation()}>
                                        <input type="checkbox" disabled={done} checked={done || selected.has(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} aria-label={`Select ${p.style_number}`} />
                                    </td>
                                    <td>
                                        <div className="row" style={{ "--gap": "8px" }}>
                                            <Img src={p.main_image} className="mini-thumb" fallback="" />
                                            <span className="style-no">{p.style_number}</span>
                                        </div>
                                    </td>
                                    <td>
                                        {p.name} {!p.is_active && <span className="badge">Inactive</span>}
                                    </td>
                                    <td className="muted">
                                        {p.category?.name}
                                        {done && <span className="badge badge-info" style={{ marginLeft: 8 }}>{excludeLabel}</span>}
                                    </td>
                                </tr>
                            )
                        })}
                    </tbody>
                </table>
            </div>
            <div className="row between">
                <span className="small muted">{selected.size} selected</span>
                <Pagination page={data?.page || 1} pages={data?.pages || 1} onPage={setPage} />
            </div>
        </div>
    )
}

export const VIEW_TYPES = ["front", "back", "side", "detail", "fabric", "other"]
export const titleCase = (s: unknown) => String(s || "").replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase())
