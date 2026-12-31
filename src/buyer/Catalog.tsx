import { useEffect, useMemo, useState, type ReactNode } from "react"
import { Link, useParams, useSearchParams } from "react-router-dom"
import { api, errorText } from "../lib/api.ts"
import { GENDER_LABEL, PRODUCT_STATUS } from "../lib/format.ts"
import { Alert, Empty, Icon, Loading, Pagination, SearchBox, Swatch, useAsync } from "../components/ui.tsx"
import ProductCard from "../components/ProductCard.tsx"
import { AddToCollectionModal, SelectionBar, useAddToOrder, useWishlist } from "./common.tsx"
import type { Rec } from "../types.ts"

const SORTS = [
    ["newest", "Newest first"],
    ["oldest", "Oldest first"],
    ["style", "Style number A–Z"],
    ["style_desc", "Style number Z–A"],
    ["name", "Name A–Z"],
    ["popular", "Most viewed"],
]
const MULTI = ["subcategory", "colour", "colour_family", "fabric", "fabric_type", "gender", "status"]

function FilterGroup({ title, children, count, defaultOpen = true }: { title: ReactNode; children?: ReactNode; count: number; defaultOpen?: boolean }) {
    const [open, setOpen] = useState(defaultOpen)
    return (
        <div className="b-filter-group">
            <button onClick={() => setOpen((o) => !o)} aria-expanded={open}>
                <span>
                    {title} {count > 0 && <span className="badge badge-navy" style={{ height: 18, marginLeft: 4 }}>{count}</span>}
                </span>
                <Icon name="chevronDown" size={14} style={{ transform: open ? "rotate(180deg)" : "none" }} />
            </button>
            {open && <div className="b-filter-list">{children}</div>}
        </div>
    )
}

export default function Catalog() {
    const { slug } = useParams()
    const [sp, setSp] = useSearchParams()
    const [q, setQ] = useState(sp.get("q") || "")
    const [showFilters, setShowFilters] = useState(false)
    const [selected, setSelected] = useState<number[]>([])
    const [collectFor, setCollectFor] = useState<number[] | null>(null)
    const addToOrder = useAddToOrder()

    useEffect(() => { setQ(sp.get("q") || "") }, [sp.get("q")])
    useEffect(() => { setSelected([]) }, [slug])

    const params = useMemo(() => {
        const o: Record<string, string | number | undefined> = { category: slug, sort: sp.get("sort") || "newest", page: sp.get("page") || 1, page_size: 24, q: sp.get("q") || "" }
        for (const k of MULTI) o[k] = sp.get(k) || ""
        return o
    }, [slug, sp])

    const filters = useAsync(() => api.get("/catalog/filters", { category: slug }), [slug])
    const results = useAsync(() => api.get("/catalog/products", params), [JSON.stringify(params)])
    const toggleSave = useWishlist((p, saved) => results.setData((d: Rec) => ({ ...d, items: d.items.map((x: Rec) => (x.id === p.id ? { ...x, saved } : x)) })))

    const category = filters.data?.categories.find((c: Rec) => c.slug === slug)
    const families = useMemo(() => {
        const m = new Map<number | string, string>()
        for (const c of filters.data?.colours || []) if (c.family_id && !m.has(c.family_id)) m.set(c.family_id, c.family)
        return [...m.entries()]
    }, [filters.data])

    const setParam = (patch: Record<string, unknown>) => {
        const next = new URLSearchParams(sp)
        for (const [k, v] of Object.entries(patch)) {
            if (v === "" || v == null || (Array.isArray(v) && !v.length)) next.delete(k)
            else next.set(k, Array.isArray(v) ? v.join(",") : String(v))
        }
        if (!("page" in patch)) next.delete("page")
        setSp(next)
    }
    const listOf = (k: string) => (sp.get(k) ? sp.get(k)!.split(",") : [])
    const toggleIn = (k: string, v: number | string) => {
        const cur = listOf(k)
        setParam({ [k]: cur.includes(String(v)) ? cur.filter((x) => x !== String(v)) : [...cur, String(v)] })
    }
    const activeCount = MULTI.reduce((n, k) => n + listOf(k).length, 0)
    const check = (k: string, v: number | string, label: ReactNode, count?: number | null, extra?: ReactNode) => (
        <label className="check" key={`${k}-${v}`}>
            <input type="checkbox" checked={listOf(k).includes(String(v))} onChange={() => toggleIn(k, v)} />
            {extra}
            <span>{label}</span>
            {count != null && <span className="count">{count}</span>}
        </label>
    )

    const data = results.data
    const qParam = sp.get("q") ? `?q=${encodeURIComponent(sp.get("q")!)}` : ""
    const title = category ? category.name : sp.get("q") ? `Search: “${sp.get("q")}”` : "All styles"

    return (
        <div>
            <div className="row between mb-4" style={{ flexWrap: "wrap", alignItems: "flex-end" }}>
                <div>
                    <div className="eyebrow mb-2">{category ? "Category" : "Catalog"}</div>
                    <h1>{title}</h1>
                    {category?.description && <p className="muted mt-1">{category.description}</p>}
                </div>
                <SearchBox
                    value={q}
                    onChange={setQ}
                    placeholder="Search style no., name, fabric, colour, description"
                    onSubmit={(v) => setParam({ q: v.trim() })}
                    style={{ width: "min(420px, 100%)" }}
                />
            </div>

            <div className="row-wrap mb-4" style={{ "--gap": "6px" }} role="navigation" aria-label="Categories">
                <Link className={`chip ${!slug ? "active" : ""}`} to={`/portal/catalog${qParam}`}>
                    All
                </Link>
                {(filters.data?.categories || []).map((c: Rec) => (
                    <Link key={c.id} className={`chip ${c.slug === slug ? "active" : ""}`} to={`/portal/catalog/${c.slug}${qParam}`}>
                        {c.name} <span className="tiny" style={{ opacity: 0.6 }}>{c.product_count}</span>
                    </Link>
                ))}
            </div>
            {category?.subcategories?.length > 0 && (
                <div className="row-wrap mb-6" style={{ "--gap": "6px" }} aria-label="Subcategories">
                    <button className="chip" aria-pressed={!listOf("subcategory").length} onClick={() => setParam({ subcategory: [] })}>
                        All {category.name}
                    </button>
                    {category.subcategories.map((s: Rec) => (
                        <button key={s.id} className="chip" aria-pressed={listOf("subcategory").includes(String(s.id))} onClick={() => toggleIn("subcategory", s.id)}>
                            {s.name} <span className="tiny" style={{ opacity: 0.6 }}>{s.product_count}</span>
                        </button>
                    ))}
                </div>
            )}

            <div className="b-layout">
                <aside className={`b-filters ${showFilters ? "open" : ""}`} aria-label="Filters">
                    <div className="row between" style={{ paddingBottom: 10 }}>
                        <strong>Filters</strong>
                        {activeCount > 0 && (
                            <button className="link small" onClick={() => setParam(Object.fromEntries(MULTI.map((k) => [k, ""])))}>
                                Clear all
                            </button>
                        )}
                    </div>
                    {filters.loading && !filters.data && <Loading />}
                    {filters.data && (
                        <>
                            {filters.data.genders.length > 1 && (
                                <FilterGroup title="Gender" count={listOf("gender").length}>
                                    {filters.data.genders.map((g: Rec) => check("gender", g.gender, GENDER_LABEL[g.gender] || g.gender, g.product_count))}
                                </FilterGroup>
                            )}
                            {!category && (
                                <FilterGroup title="Subcategory" count={listOf("subcategory").length} defaultOpen={false}>
                                    {filters.data.categories.flatMap((c: Rec) =>
                                        c.subcategories.filter((s: Rec) => s.product_count).map((s: Rec) => check("subcategory", s.id, `${c.name} · ${s.name}`, s.product_count))
                                    )}
                                </FilterGroup>
                            )}
                            <FilterGroup title="Fabric type" count={listOf("fabric_type").length}>
                                {filters.data.fabric_types.map((t: string) => check("fabric_type", t, t[0].toUpperCase() + t.slice(1)))}
                            </FilterGroup>
                            <FilterGroup title="Fabric" count={listOf("fabric").length} defaultOpen={false}>
                                {filters.data.fabrics.map((f: Rec) => check("fabric", f.id, f.name, f.product_count))}
                            </FilterGroup>
                            {families.length > 0 && (
                                <FilterGroup title="Colour family" count={listOf("colour_family").length}>
                                    {families.map(([id, name]) => check("colour_family", id, name))}
                                </FilterGroup>
                            )}
                            <FilterGroup title="Colour" count={listOf("colour").length} defaultOpen={false}>
                                {filters.data.colours.map((c: Rec) => check("colour", c.id, c.name, c.product_count, <Swatch hex={c.hex} size="sm" />))}
                            </FilterGroup>
                            <FilterGroup title="Development status" count={listOf("status").length} defaultOpen={false}>
                                {Object.entries(PRODUCT_STATUS).map(([k, v]) => check("status", k, v.label))}
                            </FilterGroup>
                        </>
                    )}
                </aside>

                <div style={{ minWidth: 0 }}>
                    <div className="toolbar">
                        <button className="btn btn-secondary btn-sm b-filters-toggle" onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>
                            <Icon name="filter" size={14} /> Filters {activeCount ? `(${activeCount})` : ""}
                        </button>
                        <span className="small muted">{data ? `${data.total} style${data.total === 1 ? "" : "s"}` : ""}</span>
                        <div className="row" style={{ marginLeft: "auto", "--gap": "8px" }}>
                            {data?.items.length > 0 && (
                                <button className="btn btn-ghost btn-sm" onClick={() => setSelected(selected.length === data.items.length ? [] : data.items.map((p: Rec) => p.id))}>
                                    {selected.length === data.items.length ? "Clear selection" : "Select page"}
                                </button>
                            )}
                            <label className="small muted" htmlFor="sort">
                                Sort
                            </label>
                            <select id="sort" className="select input-sm" style={{ width: "auto" }} value={params.sort} onChange={(e) => setParam({ sort: e.target.value })}>
                                {SORTS.map(([v, l]) => (
                                    <option key={v} value={v}>
                                        {l}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>
                    {results.error && <Alert tone="error">{errorText(results.error)}</Alert>}
                    {results.loading && !data ? (
                        <Loading />
                    ) : data && !data.items.length ? (
                        <Empty
                            title="No styles match"
                            action={activeCount || sp.get("q") ? <button className="btn btn-secondary" onClick={() => setSp(new URLSearchParams())}>Clear search and filters</button> : null}
                        >
                            Try another search term or remove some filters.
                        </Empty>
                    ) : (
                        <div className="grid grid-cards" style={{ opacity: results.loading ? 0.6 : 1, transition: "opacity .15s" }}>
                            {data?.items.map((p: Rec) => (
                                <ProductCard
                                    key={p.id}
                                    p={p}
                                    onToggleSave={toggleSave}
                                    selectable
                                    selected={selected.includes(p.id)}
                                    onSelect={(_p: Rec, on: boolean) => setSelected((s) => (on ? [...s, p.id] : s.filter((x) => x !== p.id)))}
                                />
                            ))}
                        </div>
                    )}
                    {data && <Pagination page={data.page} pages={data.pages} onPage={(n) => (setParam({ page: n }), window.scrollTo({ top: 0, behavior: "smooth" }))} />}
                    <SelectionBar
                        ids={selected}
                        onClear={() => setSelected([])}
                        onCollection={() => setCollectFor(selected)}
                        onOrder={() => addToOrder(selected).then((r) => r && setSelected([]))}
                        pdfTitle={category ? `${category.name} selection` : "Selected styles"}
                    />
                </div>
            </div>
            <AddToCollectionModal open={!!collectFor} onClose={() => setCollectFor(null)} productIds={collectFor || []} onDone={() => setSelected([])} />
        </div>
    )
}
