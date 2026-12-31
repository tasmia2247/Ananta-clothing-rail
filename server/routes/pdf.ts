// PDF downloads: style sheets, multi-style packs, collections and order summaries.
import { Router } from "express"
import type { Request } from "express"
import { one, all } from "../db.ts"
import { requireAuth, HttpError, notFound, can, bad } from "../lib/auth.ts"
import { getProductDetail } from "../services/catalog.ts"
import { getOrderDetail } from "../services/orders.ts"
import { styleSheetPdf, orderPdf, loadTemplate, logGenerated } from "../lib/pdf.ts"
import type { Row } from "../types.ts"

const r = Router()
r.use(requireAuth, (req, _res, next) => {
    if (req.user!.is_staff || (req.user!.buyer && req.user!.email_verified_at)) return next()
    next(new HttpError(403, "Not allowed."))
})

const templateFor = async (req: Request) => await loadTemplate(req.user!.is_staff && req.query.template ? Number(req.query.template) : null)
const safeName = (s: unknown) =>
 String(s).replace(/[^a-z0-9-_]+/gi, "-").slice(0, 60)

r.get("/style/:idOrStyle", async (req, res) => {
    const p = await getProductDetail(req.params.idOrStyle, { publicOnly: !req.user!.is_staff })
    if (!p) throw notFound("Style not found.")
    const t = await templateFor(req)
    const opts = { colourId: req.query.colour ? Number(req.query.colour) : null, fabricId: req.query.fabric ? Number(req.query.fabric) : null }
    if (opts.colourId && !p.colours.some((c) => c.id === opts.colourId)) throw bad("That colour is not available for this style.")
    if (opts.fabricId && !p.fabrics.some((f) => f.id === opts.fabricId)) throw bad("That fabric is not available for this style.")
    await logGenerated(req.user!.id, t.id, "style", `${p.style_number} style sheet`, [p.id], opts)
    await styleSheetPdf(res, [p], { title: `${p.style_number} Style Sheet`, template: t, ...opts, filename: `${safeName(p.style_number)}.pdf` })
})

r.get("/styles", async (req, res) => {
    const ids = String(req.query.ids || "").split(",").map(Number).filter(Boolean).slice(0, 100)
    if (!ids.length) throw bad("Select at least one style.")
    const products = (await Promise.all(ids.map(async (id) => await getProductDetail(id, { publicOnly: !req.user!.is_staff })))).filter(Boolean) as Row[]
    if (!products.length) throw notFound("No styles found.")
    const t = await templateFor(req)
    const title = String(req.query.title || "Selected styles").slice(0, 80)
    await logGenerated(req.user!.id, t.id, "multi", title, products.map((p) => p.id))
    await styleSheetPdf(res, products, { title, template: t, coverTitle: title, coverSubtitle: `Style sheets for ${products.length} selected styles.`, filename: `${safeName(title)}.pdf` })
})

r.get("/collection/:id", async (req, res) => {
    const c = await one("SELECT c.*, b.company_name FROM buyer_collections c JOIN buyers b ON b.id = c.buyer_id WHERE c.id = ?", Number(req.params.id))
    const allowed = c && ((req.user!.buyer && req.user!.buyer.id === c.buyer_id) || (req.user!.is_staff && can(req.user, "engagement.view")))
    if (!allowed) throw notFound("Collection not found.")
    const ids = (await all("SELECT product_id FROM buyer_collection_items WHERE collection_id = ? ORDER BY display_order, id", c.id)).map((x) => x.product_id)
    const products = (await Promise.all(ids.map(async (id) => await getProductDetail(id, { publicOnly: true })))).filter(Boolean) as Row[]
    if (!products.length) throw bad("This collection has no available styles.")
    const t = await templateFor(req)
    await logGenerated(req.user!.id, t.id, "collection", c.name, products.map((p) => p.id), {}, c.id)
    await styleSheetPdf(res, products, { title: c.name, template: t, coverTitle: c.name, coverSubtitle: c.description || `Collection prepared for ${c.company_name}.`, filename: `${safeName(c.name)}.pdf` })
})

r.get("/order/:id", async (req, res) => {
    const o = await getOrderDetail(Number(req.params.id), { internal: req.user!.is_staff })
    const allowed = o && ((req.user!.buyer && req.user!.buyer.id === o.buyer_id) || (req.user!.is_staff && can(req.user, "orders.view")))
    if (!allowed || (o.is_cart && !req.user!.buyer)) throw notFound("Order not found.")
    await logGenerated(req.user!.id, null, "order", `Order ${o.order_number || "draft"}`, o.items.map((i: Row) => i.product_id)
.filter(Boolean), {}, o.id)
    await orderPdf(res, o, { internal: req.user!.is_staff && req.query.internal === "1" })
})

export default r
