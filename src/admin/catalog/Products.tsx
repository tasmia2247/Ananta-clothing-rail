import { useEffect, useState } from "react"
import type { FormEvent } from "react"
import type { Json, Rec } from "../../types.ts"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { api } from "../../lib/api.ts"
import { fmtDate, fmtNum, PRODUCT_STATUS } from "../../lib/format.ts"
import { Alert, Empty, Field, Icon, Img, Loading, Modal, PageHead, Pagination, SearchBox, StatusBadge, Swatch, useAsync, useConfirm, useDebounced } from "../../components/ui.tsx"
import { useCategories, useRunner } from "./shared.tsx"

function DuplicateModal({ product, onClose, onDone }: { product: Rec | null; onClose: () => void; onDone: (id: number) => void }) {
    const [style, setStyle] = useState("")
    const [name, setName] = useState("")
    const [busy, setBusy] = useState(false)
    const runner = useRunner()
    useEffect(() => {
        if (!product) return
        setName(`${product.name} (copy)`)
        setStyle("")
        api.get("/admin/products/next-style", { category_id: product.category.id }).then((d) => setStyle(d.style_number)).catch(() => {})
    }, [product])
    const submit = async (e: FormEvent) => {
        e.preventDefault()
        setBusy(true)
        const r = await runner(() => api.post(`/admin/products/${product!.id}/duplicate`, { style_number: style, name }), `Duplicated as ${style.toUpperCase()}`)
        setBusy(false)
        if (r) onDone(r.id)
    }
    return (
        <Modal
            open={!!product}
            onClose={onClose}
            title={`Duplicate ${product?.style_number || ""}`}
            footer={
                <>
                    <button className="btn btn-secondary" onClick={onClose}>
                        Cancel
                    </button>
                    <button className="btn" form="dup-form" disabled={busy || !style.trim()}>
                        Duplicate
                    </button>
                </>
            }
        >
            <form id="dup-form" className="stack" onSubmit={submit}>
                <p className="small muted">Copies details, sizes, fabrics, colours, restrictions and all images. The copy starts inactive with status “New Development”.</p>
                <Field label="New style number" required hint="Must be unique.">
                    <input className="input" value={style} onChange={(e) => setStyle(e.target.value)} autoFocus />
                </Field>
                <Field label="Product name">
                    <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
                </Field>
            </form>
        </Modal>
    )
}

export default function Products() {
    const [params, setParams] = useSearchParams()
    const nav = useNavigate()
    const confirm = useConfirm()
    const runner = useRunner()
    const cats = useCategories()
    const [q, setQ] = useState(params.get("q") || "")
    const dq = useDebounced(q)
    const category = params.get("category") || ""
    const status = params.get("status") || ""
    const active = params.get("active") || ""
    const sort = params.get("sort") || "newest"
    const page = Number(params.get("page") || 1)
    const [dup, setDup] = useState<Rec | null>(null)
    const set = (k: string, v: string) => {
        const p = new URLSearchParams(params)
        v ? p.set(k, v) : p.delete(k)
        if (k !== "page") p.delete("page")
        setParams(p, { replace: true })
    }
    useEffect(() => {
        if (dq !== (params.get("q") || "")) set("q", dq)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dq])
    const list = useAsync(() => api.get("/admin/products", { q: params.get("q"), category, status, active, sort, page, page_size: 25 }), [params.toString()])

    const toggleActive = async (p: Rec) => {
        if (await runner(() => api.put(`/admin/products/${p.id}/active`, { is_active: !p.is_active }), `${p.style_number} ${p.is_active ? "deactivated" : "activated"}`))
            list.setData((d: Json) => ({ ...d, items: d.items.map((x: Rec) => (x.id === p.id ? { ...x, is_active: !p.is_active } : x)) }))
    }
    const remove = async (p: Rec) => {
        const ok = await confirm({
            title: `Delete ${p.style_number}?`,
            message: `This permanently removes ${p.name}, its colours and images from the catalog. Submitted orders keep their snapshot of this style. Consider deactivating instead.`,
            danger: true,
            confirmText: "Delete product",
        })
        if (ok && (await runner(() => api.del(`/admin/products/${p.id}`), `${p.style_number} deleted`))) list.reload()
    }
    const data = list.data
    return (
        <>
            <PageHead
                eyebrow="Catalog"
                title="Products"
                subtitle={data ? `${fmtNum(data.total)} style${data.total === 1 ? "" : "s"}` : ""}
                actions={
                    <Link to="/admin/products/new" className="btn">
                        <Icon name="plus" size={16} /> Add product
                    </Link>
                }
            />
            <div className="toolbar">
                <SearchBox value={q} onChange={setQ} placeholder="Search style no., name, colour, fabric…" style={{ flex: 1, minWidth: 240 }} />
                <select className="select" style={{ width: 170 }} value={category} onChange={(e) => set("category", e.target.value)} aria-label="Category">
                    <option value="">All categories</option>
                    {(cats.data || []).map((c) => (
                        <option key={c.id} value={c.id}>
                            {c.name}
                        </option>
                    ))}
                </select>
                <select className="select" style={{ width: 170 }} value={status} onChange={(e) => set("status", e.target.value)} aria-label="Status">
                    <option value="">Any status</option>
                    {Object.entries(PRODUCT_STATUS).map(([k, v]) => (
                        <option key={k} value={k}>
                            {v.label}
                        </option>
                    ))}
                </select>
                <select className="select" style={{ width: 140 }} value={active} onChange={(e) => set("active", e.target.value)} aria-label="Active">
                    <option value="">Active & inactive</option>
                    <option value="1">Active only</option>
                    <option value="0">Inactive only</option>
                </select>
                <select className="select" style={{ width: 150 }} value={sort} onChange={(e) => set("sort", e.target.value)} aria-label="Sort">
                    <option value="newest">Newest</option>
                    <option value="oldest">Oldest</option>
                    <option value="style">Style no. A–Z</option>
                    <option value="style_desc">Style no. Z–A</option>
                    <option value="name">Name</option>
                    <option value="updated">Recently updated</option>
                    <option value="popular">Most viewed</option>
                </select>
            </div>
            {list.error && <Alert tone="error">{list.error.message}</Alert>}
            {!data && list.loading ? (
                <Loading />
            ) : !data?.items.length ? (
                <Empty title="No products found" action={<Link to="/admin/products/new" className="btn">Add product</Link>}>
                    Try another search or filter.
                </Empty>
            ) : (
                <>
                    <div className="table-wrap" style={{ opacity: list.loading ? 0.6 : 1 }}>
                        <table className="table">
                            <thead>
                                <tr>
                                    <th>Style</th>
                                    <th>Category</th>
                                    <th>Colours</th>
                                    <th>Fabrics</th>
                                    <th>Status</th>
                                    <th className="right">MOQ</th>
                                    <th>Active</th>
                                    <th>Updated</th>
                                    <th />
                                </tr>
                            </thead>
                            <tbody>
                                {data.items.map((p: Rec) => (
                                    <tr key={p.id}>
                                        <td>
                                            <Link to={`/admin/products/${p.id}`} className="row" style={{ "--gap": "10px", textDecoration: "none", color: "inherit" }}>
                                                <Img src={p.main_image} className="mini-thumb" fallback="" />
                                                <span>
                                                    <span className="style-no">{p.style_number}</span>
                                                    <span className="small" style={{ display: "block" }}>
                                                        {p.name}
                                                    </span>
                                                    <span className="row-wrap" style={{ "--gap": "4px" }}>
                                                        {p.is_featured && <span className="badge badge-navy">Featured</span>}
                                                        {p.is_new_arrival && <span className="badge badge-info">New arrival</span>}
                                                    </span>
                                                </span>
                                            </Link>
                                        </td>
                                        <td className="small">
                                            {p.category?.name}
                                            <div className="tiny muted">{p.subcategory?.name}</div>
                                        </td>
                                        <td>
                                            <div className="row" style={{ "--gap": "3px" }}>
                                                {p.colours.slice(0, 6).map((c: Rec) => (
                                                    <span key={c.id} style={{ opacity: c.is_available ? 1 : 0.35 }}>
                                                        <Swatch hex={c.hex} size="sm" title={`${c.name}${c.is_available ? "" : " (unavailable)"}`} />
                                                    </span>
                                                ))}
                                                {p.colours.length > 6 && <span className="tiny muted">+{p.colours.length - 6}</span>}
                                                {!p.colours.length && <span className="tiny muted">None</span>}
                                            </div>
                                        </td>
                                        <td className="small">{p.fabrics.length || <span className="muted">None</span>}</td>
                                        <td>
                                            <StatusBadge kind="product" status={p.status} />
                                        </td>
                                        <td className="right num small">{fmtNum(p.moq)}</td>
                                        <td>
                                            <label className="check" title={p.is_active ? "Visible to buyers" : "Hidden from buyers"}>
                                                <input type="checkbox" checked={p.is_active} onChange={() => toggleActive(p)} aria-label={`${p.style_number} active`} />
                                            </label>
                                        </td>
                                        <td className="small muted">{fmtDate(p.updated_at)}</td>
                                        <td className="right" style={{ whiteSpace: "nowrap" }}>
                                            <button className="btn btn-ghost btn-icon btn-sm" title="Edit" aria-label={`Edit ${p.style_number}`} onClick={() => nav(`/admin/products/${p.id}`)}>
                                                <Icon name="edit" size={15} />
                                            </button>
                                            <button className="btn btn-ghost btn-icon btn-sm" title="Duplicate" aria-label={`Duplicate ${p.style_number}`} onClick={() => setDup(p)}>
                                                <Icon name="copy" size={15} />
                                            </button>
                                            <button className="btn btn-ghost btn-icon btn-sm" title="Delete" aria-label={`Delete ${p.style_number}`} onClick={() => remove(p)}>
                                                <Icon name="trash" size={15} />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <Pagination page={data.page} pages={data.pages} onPage={(n) => set("page", String(n))} />
                </>
            )}
            <DuplicateModal product={dup} onClose={() => setDup(null)} onDone={(id) => nav(`/admin/products/${id}`)} />
        </>
    )
}
