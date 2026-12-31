// Shared page for assigning one master fabric or colour to many products.
import { useState } from "react"
import type { ReactNode } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { api } from "../../lib/api.ts"
import { fabricWeight } from "../../lib/format.ts"
import { Alert, Empty, Img, Loading, PageHead, SearchBox, Swatch, useAsync, useConfirm } from "../../components/ui.tsx"
import { ProductPicker, titleCase, useRunner } from "./shared.tsx"
import type { Json, Rec } from "../../types.ts"

type Kind = "fabric" | "colour"
interface KindConfig {
    title: string
    subtitle: string
    list: string
    param: string
    masterLink: string
    tab: string
    label: (m: Rec) => string
    sub: (m: Rec) => string
    thumb: (m: Rec) => ReactNode
    detail: (id: number) => Promise<{ item: Rec; products: Rec[] }>
}

const KINDS: Record<Kind, KindConfig> = {
    fabric: {
        title: "Fabric Assignment",
        subtitle: "Pick a fabric from the Fabric Master, then add it to as many products as you need.",
        list: "/admin/fabrics",
        param: "fabric",
        masterLink: "/admin/fabrics",
        tab: "fabrics",
        label: (f) => `${f.code} · ${f.name}`,
        sub: (f) => [f.composition, fabricWeight(f)].filter(Boolean).join(" · "),
        thumb: (f) => <Img src={f.swatch_path} className="swatch-thumb" fallback="" />,
        detail: (id) => api.get(`/admin/fabrics/${id}`).then((d) => ({ item: d.fabric, products: d.products })),
    },
    colour: {
        title: "Colour Assignment",
        subtitle: "Pick a colour from the Colour Master and add it to many products. Each product then needs its own images for that colour.",
        list: "/admin/colours",
        param: "colour",
        masterLink: "/admin/colours",
        tab: "colours",
        label: (c) => `${c.name} (${c.code})`,
        sub: (c) => [c.hex, c.family].filter(Boolean).join(" · "),
        thumb: (c) => <Swatch hex={c.hex} size="lg" />,
        detail: (id) => api.get(`/admin/colours/${id}`).then((d) => ({ item: d.colour, products: d.products })),
    },
}

export default function AssignPage({ kind }: { kind: Kind }) {
    const K = KINDS[kind]
    const runner = useRunner()
    const confirm = useConfirm()
    const [params, setParams] = useSearchParams()
    const selectedId = Number(params.get(K.param)) || null
    const [q, setQ] = useState("")
    const [picked, setPicked] = useState(new Set<number>())
    const [busy, setBusy] = useState(false)
    const master = useAsync<Rec[]>(() => api.get(K.list).then((d) => d.items), [kind])
    const detail = useAsync<Json>(() => (selectedId ? K.detail(selectedId) : Promise.resolve(null)), [selectedId])
    const items = (master.data || []).filter((m) => !q || `${K.label(m)} ${K.sub(m)}`.toLowerCase().includes(q.toLowerCase()))
    const select = (id: number) => {
        setPicked(new Set<number>())
        setParams({ [K.param]: String(id) }, { replace: true })
    }
    const assigned = new Set<number>((detail.data?.products || []).map((p: Rec) => p.id))
    const assign = async () => {
        setBusy(true)
        const r = await runner(() => api.post(`${K.list}/${selectedId}/assign`, { product_ids: [...picked] }))
        setBusy(false)
        if (r) {
            runner(async () => true, `Added to ${r.added} product${r.added === 1 ? "" : "s"}${kind === "colour" ? ". Upload images for each product." : ""}`)
            setPicked(new Set<number>())
            detail.reload()
            master.reload()
        }
    }
    const remove = async (p: Rec) => {
        const item = detail.data.item
        const ok = await confirm({
            title: `Remove ${K.label(item)} from ${p.style_number}?`,
            message:
                kind === "colour"
                    ? "Only this product is affected. Its images for this colour are deleted; submitted orders keep their snapshot."
                    : "Only this product is affected. Colour-specific restrictions using this fabric on the product are removed too.",
            danger: true,
            confirmText: "Remove",
        })
        if (ok && (await runner(() => api.del(`${K.list}/${selectedId}/assign/${p.id}`), "Removed"))) {
            detail.reload()
            master.reload()
        }
    }
    const item = detail.data?.item
    const products = detail.data?.products || []
    return (
        <>
            <PageHead eyebrow="Product configuration" title={K.title} subtitle={K.subtitle} actions={<Link to={K.masterLink} className="btn btn-secondary">Open {kind === "fabric" ? "Fabric" : "Colour"} Master</Link>} />
            <div className="assign-layout">
                <div className="panel" style={{ padding: 12 }}>
                    <SearchBox value={q} onChange={setQ} placeholder={`Find a ${kind}…`} />
                    <div className="master-list mt-2">
                        {master.loading && !master.data && <Loading />}
                        {items.map((m) => (
                            <button key={m.id} className={`master-item ${m.id === selectedId ? "active" : ""}`} onClick={() => select(m.id)} aria-pressed={m.id === selectedId}>
                                {K.thumb(m)}
                                <span className="grow" style={{ minWidth: 0 }}>
                                    <span className="small strong truncate" style={{ display: "block" }}>
                                        {K.label(m)}
                                    </span>
                                    <span className="tiny muted truncate" style={{ display: "block" }}>
                                        {K.sub(m)}
                                    </span>
                                </span>
                                <span className="tiny muted" title="Products">
                                    {m.product_count}
                                </span>
                                {!m.is_active && <span className="badge">Off</span>}
                            </button>
                        ))}
                        {master.data && !items.length && <p className="small muted" style={{ padding: 10 }}>Nothing matches.</p>}
                    </div>
                </div>
                <div className="stack" style={{ "--gap": "20px" }}>
                    {!selectedId ? (
                        <div className="panel">
                            <Empty title={`Choose a ${kind}`}>Select one on the left to see where it is used and assign it to more products.</Empty>
                        </div>
                    ) : detail.loading && !item ? (
                        <Loading />
                    ) : detail.error ? (
                        <Alert tone="error">{detail.error.message}</Alert>
                    ) : (
                        <>
                            <div className="panel">
                                <div className="row" style={{ "--gap": "14px" }}>
                                    {K.thumb(item)}
                                    <div className="grow">
                                        <h3>{K.label(item)}</h3>
                                        <div className="small muted">
                                            {kind === "fabric" ? [titleCase(item.fabric_type), item.composition, fabricWeight(item), item.stretch_type].filter(Boolean).join(" · ") : K.sub(item)}
                                        </div>
                                    </div>
                                    {!item.is_active && <span className="badge badge-warning">Inactive in master</span>}
                                </div>
                            </div>
                            <div className="panel">
                                <div className="panel-title">
                                    <h3>
                                        Assigned to {products.length} product{products.length === 1 ? "" : "s"}
                                    </h3>
                                </div>
                                {!products.length ? (
                                    <p className="small muted">Not assigned to any product yet.</p>
                                ) : (
                                    <div className="table-wrap" style={{ maxHeight: 360, overflowY: "auto" }}>
                                        <table className="table">
                                            <thead>
                                                <tr>
                                                    <th>Style</th>
                                                    <th>Category</th>
                                                    {kind === "colour" && <th>Images</th>}
                                                    {kind === "colour" && <th>Available</th>}
                                                    <th />
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {products.map((p: Rec) => (
                                                    <tr key={p.id}>
                                                        <td>
                                                            <Link to={`/admin/products/${p.id}?tab=${K.tab}`} className="link">
                                                                <span className="style-no">{p.style_number}</span>
                                                            </Link>{" "}
                                                            <span className="small">{p.name}</span> {!p.is_active && <span className="badge">Inactive</span>}
                                                        </td>
                                                        <td className="small muted">{p.category_name}</td>
                                                        {kind === "colour" && (
                                                            <td>
                                                                {p.image_count ? (
                                                                    <span className="badge">{p.image_count}</span>
                                                                ) : (
                                                                    <Link to={`/admin/products/${p.id}?tab=colours`} className="badge badge-danger" style={{ textDecoration: "none" }}>
                                                                        Upload images
                                                                    </Link>
                                                                )}
                                                            </td>
                                                        )}
                                                        {kind === "colour" && <td className="small">{p.is_available ? "Yes" : "No"}</td>}
                                                        <td className="right">
                                                            <button className="btn btn-ghost btn-sm" onClick={() => remove(p)}>
                                                                Remove
                                                            </button>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                            <div className="panel">
                                <div className="panel-title">
                                    <div>
                                        <h3>Assign to more products</h3>
                                        <div className="small muted">Products that already have it are marked and cannot be selected again.</div>
                                    </div>
                                    <button className="btn" disabled={!picked.size || busy} onClick={assign}>
                                        Assign to {picked.size || ""} product{picked.size === 1 ? "" : "s"}
                                    </button>
                                </div>
                                <ProductPicker selected={picked} onChange={setPicked} exclude={assigned} />
                            </div>
                        </>
                    )}
                </div>
            </div>
        </>
    )
}
