// One-off migration for databases seeded before side views existed:
// renders a side-profile image for every demo product colour that has none.
// Usage: node --disable-warning=ExperimentalWarning server/scripts/add-side-views.js
import { all, run, tx, closeDb } from "../db.ts"
import { renderGarment } from "../lib/garmentArt.ts"
import { saveBuffer } from "../lib/files.ts"

const rows = await all(`
    SELECT pc.id, p.style_number, p.garment_kind, c.hex FROM product_colours pc
    JOIN products p ON p.id = pc.product_id JOIN colours c ON c.id = pc.colour_id
    WHERE p.garment_kind IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM product_colour_images i WHERE i.product_colour_id = pc.id AND i.view_type = 'side')
      AND EXISTS (SELECT 1 FROM product_colour_images i WHERE i.product_colour_id = pc.id AND i.path LIKE '/uploads/products/%')`)
let n = 0
for (const r of rows) {
    const path = saveBuffer(`products/${r.style_number.toLowerCase()}`, renderGarment(r.garment_kind, r.hex, "side"), "png")
    await tx(async () => {
        await run("UPDATE product_colour_images SET display_order = display_order + 1 WHERE product_colour_id = ? AND view_type = 'fabric'", r.id)
        await run("INSERT INTO product_colour_images (product_colour_id, path, view_type, display_order) VALUES (?, ?, 'side', 2)", r.id, path)
    })
    n++
}
console.log(`Added ${n} side views.`)
await closeDb()
