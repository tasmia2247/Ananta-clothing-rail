// Redraws generated demo art (listed by list-generated-images.js) with the current renderer,
// overwriting each file in place so database references stay valid. Uploaded photos are never touched.
import fs from "node:fs"
import path from "node:path"
import { DATA_DIR } from "../db.ts"
import { renderGarment, renderSwatch } from "../lib/garmentArt.ts"
import { absPath } from "../lib/files.ts"

interface GeneratedList {
    images: { path: string; kind: string; hex: string; view: string }[]
    categories: { path: string; kind: string; hex: string; view: string }[]
    swatches: { path: string; hex: string; texture: string; size: number }[]
}
const list: GeneratedList = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "generated-images.json"), "utf8"))
let n = 0
for (const g of [...list.images, ...list.categories]) {
    fs.writeFileSync(absPath(g.path)!, renderGarment(g.kind, g.hex, g.view))
    if (++n % 50 === 0) console.log(`${n} images`)
}
for (const s of list.swatches) fs.writeFileSync(absPath(s.path)!, renderSwatch(s.hex, s.texture, s.size))
console.log(`Redrew ${n} garment images and ${list.swatches.length} swatches.`)
