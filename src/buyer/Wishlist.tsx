import { useState } from "react"
import type { Rec } from "../types.ts"
import { Link } from "react-router-dom"
import { api, errorText } from "../lib/api.ts"
import { Alert, Empty, Loading, PageHead, SearchBox, useAsync, useDebounced } from "../components/ui.tsx"
import ProductCard from "../components/ProductCard.tsx"
import { AddToCollectionModal, SelectionBar, useAddToOrder, useWishlist } from "./common.tsx"

export default function Wishlist() {
    const [q, setQ] = useState("")
    const [sort, setSort] = useState("newest")
    const dq = useDebounced(q, 250)
    const { data, error, loading, setData } = useAsync(() => api.get("/buyer/wishlist", { q: dq, sort }), [dq, sort])
    const [selected, setSelected] = useState<number[]>([])
    const [collect, setCollect] = useState(false)
    const addToOrder = useAddToOrder()
    const toggleSave = useWishlist((p, saved) => {
        if (!saved) {
            setData((d: Rec) => ({ ...d, items: d.items.filter((x: Rec) => x.id !== p.id), total: d.total - 1 }))
            setSelected((s) => s.filter((x) => x !== p.id))
        }
    })
    return (
        <div>
            <PageHead eyebrow="Saved" title="Wishlist" subtitle="Styles you have saved. Select several to add them to a collection board or an order." />
            <div className="toolbar">
                <SearchBox value={q} onChange={setQ} placeholder="Search saved styles" style={{ width: "min(320px, 100%)" }} />
                <select className="select input-sm" style={{ width: "auto" }} value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
                    <option value="newest">Newest styles</option>
                    <option value="style">Style number</option>
                    <option value="name">Name</option>
                </select>
                {data?.items.length > 0 && (
                    <button className="btn btn-ghost btn-sm" style={{ marginLeft: "auto" }} onClick={() => setSelected(selected.length === data.items.length ? [] : data.items.map((p: Rec) => p.id))}>
                        {selected.length === data.items.length ? "Clear selection" : "Select all"}
                    </button>
                )}
            </div>
            {error && <Alert tone="error">{errorText(error)}</Alert>}
            {loading && !data ? (
                <Loading />
            ) : !data?.items.length ? (
                <Empty title={q ? "No saved styles match" : "Nothing saved yet"} action={!q && <Link className="btn" to="/portal/catalog">Browse the catalog</Link>}>
                    {q ? "Try another search." : "Tap the heart on any style to save it here."}
                </Empty>
            ) : (
                <div className="grid grid-cards">
                    {data.items.map((p: Rec) => (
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
            <SelectionBar ids={selected} onClear={() => setSelected([])} onCollection={() => setCollect(true)} onOrder={() => addToOrder(selected).then((r) => r && setSelected([]))} pdfTitle="Wishlist selection" />
            <AddToCollectionModal open={collect} onClose={() => setCollect(false)} productIds={selected} onDone={() => setSelected([])} />
        </div>
    )
}
