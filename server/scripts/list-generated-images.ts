// Writes data/generated-images.json: every product colour image whose file is byte-identical to the
// current garment renderer's output, i.e. generated demo art rather than an uploaded photo.
// Used before changing the renderer, so that only generated images are redrawn.
import fs from "node:fs"
import path from "node:path"
import { all, DATA_DIR, closeDb } from "../db.ts"
import { renderGarment, renderSwatch } from "../lib/garmentArt.ts"
import crypto from "node:crypto"
import { absPath } from "../lib/files.ts"

const rows = await all(`SELECT i.id, i.path, i.view_type, p.garment_kind, c.hex FROM product_colour_images i
    JOIN product_colours pc ON pc.id = i.product_colour_id JOIN products p ON p.id = pc.product_id JOIN colours c ON c.id = pc.colour_id
    WHERE p.garment_kind IS NOT NULL AND i.path LIKE '%.png'`)
/** A product colour image that is generated demo art. */
interface GeneratedImage {
    id: number
    path: string
    view: string
    kind: string
    hex: string
}
const out: GeneratedImage[] = []
for (const r of rows) {
    const view = r.view_type === "fabric" ? "detail" : r.view_type
    if (!["front", "back", "side", "detail"].includes(view)) continue
    let file
    try { file = fs.readFileSync(absPath(r.path)!) } catch { continue }
    if (file.equals(renderGarment(r.garment_kind, r.hex, view))) out.push({ id: r.id, path: r.path, view, kind: r.garment_kind, hex: r.hex })
}
// Category images were saved from a product's generated front image: match them by content.
const byHash = new Map(out.map((o) => [crypto.createHash("sha1").update(renderGarment(o.kind, o.hex, o.view)).digest("hex"), o]))
const cats: GeneratedImage[] = []
for (const c of await all("SELECT id, image_path FROM categories WHERE image_path IS NOT NULL")) {
    try {
        const m = byHash.get(crypto.createHash("sha1").update(fs.readFileSync(absPath(c.image_path)!)).digest("hex"))
        if (m) cats.push({ id: c.id, path: c.image_path, kind: m.kind, hex: m.hex, view: m.view })
    } catch {}
}
// Swatches rendered for the colour and fabric masters.
const TEXTURE: Record<string, string> = { denim: "denim", woven: "woven", knit: "knit" }
const swatches: { path: string; hex: string; texture: string; size: number }[] = []
for (const c of await all("SELECT id, hex, swatch_path FROM colours WHERE swatch_path IS NOT NULL")) {
    try { if (fs.readFileSync(absPath(c.swatch_path)!).equals(renderSwatch(c.hex, "woven", 120))) swatches.push({ path: c.swatch_path, hex: c.hex, texture: "woven", size: 120 }) } catch {}
}
const SW = { denim: "#2D4470", woven: "#D9D2C2", knit: "#C9CCD1" }
for (const f of await all("SELECT id, fabric_type, swatch_path FROM fabrics WHERE swatch_path IS NOT NULL")) {
    for (const [type, hex] of Object.entries(SW)) {
        try {
            if (fs.readFileSync(absPath(f.swatch_path)!).equals(renderSwatch(hex, TEXTURE[type] || "woven", 160))) { swatches.push({ path: f.swatch_path, hex, texture: TEXTURE[type] || "woven", size: 160 }); break }
        } catch {}
    }
}
fs.writeFileSync(path.join(DATA_DIR, "generated-images.json"), JSON.stringify({ images: out, categories: cats, swatches }))
console.log(`${out.length} of ${rows.length} PNG product images, ${cats.length} category images and ${swatches.length} swatches are generated art.`)
await closeDb()
