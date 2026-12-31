// PDF generation with pdfkit: style sheets (single, multiple, collection) and order summaries.
// Everything comes from the database and uploaded image files.
import PDFDocument from "pdfkit"
import fs from "node:fs"
import { one, all, run } from "../db.ts"
import { absPath } from "./files.ts"
import { STATUS_LABELS } from "../services/orders.ts"
import type { Response } from "express"
import type { Row } from "../types.ts"

type Doc = PDFKit.PDFDocument
type Align = "left" | "center" | "right" | "justify"
/** A table column. */
interface Col {
    header: string
    width: number
    align?: Align
}
/** A table cell: plain text, or a colour swatch with a label. */
type Cell = string | number | null | undefined | { swatch: string; text: string }
interface TableRow {
    cells: Cell[]
    bold?: boolean
}
/** Narrows a style sheet to one colour (product_colours.id) and fabric (product_fabrics.id). */
interface StyleOptions {
    colourId?: number | string | null
    fabricId?: number | string | null
}

const INK = "#16202E"
const MUTED = "#6B7280"
const RULE = "#E5E2DA"

export async function loadTemplate(templateId?: number | null): Promise<Row> {
    const t = (templateId && await one("SELECT * FROM style_sheet_templates WHERE id = ?", templateId)) || await one("SELECT * FROM style_sheet_templates ORDER BY is_default DESC, id LIMIT 1")
    if (!t) return { company_name: "Ananta Companies", header_text: "Product Specification Sheet", footer_text: "", accent_color: "#1B2A41", page_size: "A4", fields: null }
    const cfg = await all("SELECT field_key, is_visible FROM style_sheet_configurations WHERE template_id = ? ORDER BY display_order", t.id)
    t.fields = cfg.length ? new Set(cfg.filter((c) => c.is_visible).map((c) => c.field_key)) : null
    return t
}
const show = (t: Row, key: string): boolean => !t.fields || t.fields.has(key)

function imageOk(publicPath: string | null | undefined): string | null {
    const p = absPath(publicPath)
    return p && fs.existsSync(p) ? p : null
}
function fitImage(doc: Doc, publicPath: string | null | undefined, x: number, y: number, w: number, h: number, { frame = true, bg = "#F5F3EE" }: { frame?: boolean; bg?: string } = {}): void {
    if (frame) doc.save().rect(x, y, w, h).fill(bg).restore()
    const p = imageOk(publicPath)
    if (p) {
        try {
            doc.image(p, x + 4, y + 4, { fit: [w - 8, h - 8], align: "center", valign: "center" })
        } catch {
            /* unreadable image: leave frame empty */
        }
    } else {
        doc.fillColor(MUTED).fontSize(8).text("No image", x, y + h / 2 - 4, { width: w, align: "center" })
    }
}

function newDoc(t: Row, title: string): Doc {
    return new PDFDocument({ size: t.page_size || "A4", margins: { top: 90, bottom: 60, left: 44, right: 44 }, bufferPages: true, info: { Title: title, Author: t.company_name || "Ananta Companies" } })
}

/** Header and footer on every page (drawn at the end with buffered pages). */
function decorate(doc: Doc, t: Row, subtitle: string | undefined, headerText?: string): void {
    const range = doc.bufferedPageRange()
    for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i)
        // Header/footer sit inside the page margins; zero them while drawing so pdfkit does not add pages.
        const savedMargins = { ...doc.page.margins }
        doc.page.margins.top = 0
        doc.page.margins.bottom = 0
        const W = doc.page.width
        const M = doc.page.margins.left
        doc.save()
        doc.rect(0, 0, W, 6).fill(t.accent_color || INK)
        let x = M
        const logo = t.logo_path && imageOk(t.logo_path)
        if (logo) {
            try {
                doc.image(logo, M, 24, { fit: [110, 36] })
                x = M + 120
            } catch {
                /* ignore */
            }
        }
        doc.fillColor(INK).font("Helvetica-Bold").fontSize(13).text(t.company_name || "Ananta Companies", x, 26, { lineBreak: false })
        doc.font("Helvetica").fontSize(8.5).fillColor(MUTED).text(headerText ?? t.header_text ?? "", x, 44, { lineBreak: false })
        if (subtitle) doc.fontSize(8.5).fillColor(MUTED).text(subtitle, M, 30, { width: W - 2 * M, align: "right", lineBreak: false })
        doc.moveTo(M, 68).lineTo(W - M, 68).lineWidth(0.6).strokeColor(RULE).stroke()
        const fy = doc.page.height - 40
        doc.moveTo(M, fy - 8).lineTo(W - M, fy - 8).lineWidth(0.6).strokeColor(RULE).stroke()
        doc.fontSize(7.5).fillColor(MUTED).text(t.footer_text || "", M, fy, { width: W - 2 * M - 80, lineBreak: false })
        doc.text(`Page ${i - range.start + 1} of ${range.count}`, W - M - 80, fy, { width: 80, align: "right", lineBreak: false })
        doc.restore()
        doc.page.margins = savedMargins
    }
}

function label(doc: Doc, text: string, x: number, y: number, w: number): void {
    doc.font("Helvetica-Bold").fontSize(7.5).fillColor(MUTED).text(text.toUpperCase(), x, y, { width: w, characterSpacing: 0.8 })
}
function sectionTitle(doc: Doc, text: string): void {
    ensureSpace(doc, 40)
    doc.moveDown(0.8)
    const y = doc.y
    doc.font("Helvetica-Bold").fontSize(10.5).fillColor(INK).text(text, doc.page.margins.left, y)
    doc.moveTo(doc.page.margins.left, doc.y + 3).lineTo(doc.page.width - doc.page.margins.right, doc.y + 3).lineWidth(0.5).strokeColor(RULE).stroke()
    doc.moveDown(0.6)
}
function ensureSpace(doc: Doc, h: number): void {
    if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage()
}

/** Simple table. cols: [{ header, width, align }]. */
function table(doc: Doc, cols: Col[], rows: TableRow[], { zebra = true }: { zebra?: boolean } = {}): void {
    const M = doc.page.margins.left
    const drawHeader = () => {
        let x = M
        const y = doc.y
        doc.save().rect(M, y - 3, cols.reduce((n, c) => n + c.width, 0), 16).fill("#F1EFE9").restore()
        for (const c of cols) {
            doc.font("Helvetica-Bold").fontSize(7.5).fillColor(INK).text(c.header, x + 4, y, { width: c.width - 8, align: c.align || "left" })
            x += c.width
        }
        doc.y = y + 16
    }
    ensureSpace(doc, 40)
    drawHeader()
    rows.forEach((row, ri) => {
        const heights = cols.map((c, i) => doc.font(row.bold ? "Helvetica-Bold" : "Helvetica").fontSize(8).heightOfString(String(row.cells[i] ?? ""), { width: c.width - 8 }))
        const h = Math.max(14, ...heights) + 4
        if (doc.y + h > doc.page.height - doc.page.margins.bottom) {
            doc.addPage()
            drawHeader()
        }
        const y = doc.y
        if (zebra && ri % 2 === 1) doc.save().rect(M, y - 2, cols.reduce((n, c) => n + c.width, 0), h).fill("#FAF9F6").restore()
        let x = M
        cols.forEach((c, i) => {
            const cell = row.cells[i]
            if (cell && typeof cell === "object" && cell.swatch) {
                doc.save().rect(x + 4, y + 1, 10, 10).fill(cell.swatch).restore()
                doc.save().rect(x + 4, y + 1, 10, 10).lineWidth(0.4).strokeColor("#BBB").stroke().restore()
                doc.font("Helvetica").fontSize(8).fillColor(INK).text(cell.text, x + 18, y + 1, { width: c.width - 22 })
            } else {
                doc.font(row.bold ? "Helvetica-Bold" : "Helvetica").fontSize(8).fillColor(INK).text(String(cell ?? ""), x + 4, y + 1, { width: c.width - 8, align: c.align || "left" })
            }
            x += c.width
        })
        doc.y = y + h
    })
    doc.x = M
}

const weight = (f: Row): string => (f.weight_value ? `${f.weight_value} ${f.weight_unit || ""}`.trim() : "—")

/**
 * One style per page (or more if long). opts.colourId / opts.fabricId narrow the sheet
 * to a selected colour (product_colours.id) and fabric (product_fabrics.id).
 */
function renderStyle(doc: Doc, t: Row, p: Row, opts: StyleOptions = {}): void {
    const M = doc.page.margins.left
    const W = doc.page.width - 2 * M
    const colours = opts.colourId ? p.colours.filter((c: Row) => c.id === Number(opts.colourId)) : p.colours
    const fabrics = opts.fabricId ? p.fabrics.filter((f: Row) => f.id === Number(opts.fabricId)) : p.fabrics
    const lead = colours[0] || p.colours[0]
    const leadImg = lead?.images.find((i: Row) => i.view_type === "front")?.path || lead?.images[0]?.path || p.main_image

    const top = doc.y
    const imgW = 200,
        imgH = 290
    if (show(t, "main_image")) fitImage(doc, leadImg, M, top, imgW, imgH)
    const tx = show(t, "main_image") ? M + imgW + 22 : M
    const tw = W - (tx - M)
    if (show(t, "style_info")) {
        doc.font("Helvetica-Bold").fontSize(20).fillColor(INK).text(p.style_number, tx, top, { width: tw })
        doc.font("Helvetica").fontSize(13).fillColor(INK).text(p.name, tx, doc.y + 2, { width: tw })
        doc.moveDown(0.8)
        const facts = [
            ["Category", p.category.name],
            ["Subcategory", p.subcategory?.name || "—"],
            ["Gender", p.gender[0].toUpperCase() + p.gender.slice(1)],
            ["Status", p.status.replace("_", " ")],
        ]
        if (show(t, "moq")) facts.push(["MOQ", p.moq ? `${p.moq} pcs per style${p.moq_per_colour ? `, ${p.moq_per_colour} per colour` : ""}` : "On request"])
        if (opts.colourId && lead) facts.push(["Selected colour", `${lead.name}${lead.code ? ` (${lead.code})` : ""}`])
        if (opts.fabricId && fabrics[0]) facts.push(["Selected fabric", `${fabrics[0].name} — ${fabrics[0].composition}`])
        for (const [k, v] of facts) {
            const y = doc.y
            label(doc, k, tx, y + 1, 90)
            doc.font("Helvetica").fontSize(9).fillColor(INK).text(v, tx + 92, y, { width: tw - 92 })
            doc.moveDown(0.35)
        }
    }
    if (show(t, "description") && p.description) {
        doc.moveDown(0.6)
        label(doc, "Description", tx, doc.y, tw)
        doc.font("Helvetica").fontSize(9).fillColor(INK).text(p.description, tx, doc.y + 2, { width: tw, lineGap: 1.5 })
    }
    doc.y = Math.max(doc.y, show(t, "main_image") ? top + imgH : doc.y) + 6
    doc.x = M

    if (show(t, "specifications") && p.specifications?.length) {
        sectionTitle(doc, "Specifications")
        table(doc, [{ header: "Attribute", width: 160 }, { header: "Value", width: W - 160 }], p.specifications.map((s: Row) => ({ cells: [s.label, s.value] })))
    }
    if (show(t, "colours") && colours.length) {
        sectionTitle(doc, opts.colourId ? "Selected colour" : "Available colours")
        table(
            doc,
            [{ header: "Colour", width: 170 }, { header: "Code", width: 70 }, { header: "HEX", width: 80 }, { header: "SKU", width: W - 320 }],
            colours.map((c: Row) => ({ cells: [{ swatch: c.hex, text: c.name }, c.code || "—", c.hex, c.sku || "—"] }))
        )
    }
    if (show(t, "fabrics") && fabrics.length) {
        sectionTitle(doc, opts.fabricId ? "Selected fabric" : "Fabric options")
        table(
            doc,
            [{ header: "Fabric", width: 130 }, { header: "Composition", width: 150 }, { header: "Type", width: 60 }, { header: "Weight", width: 60 }, { header: "Stretch", width: W - 400 }],
            fabrics.map((f: Row) => ({ cells: [`${f.name}${f.code ? `\n${f.code}` : ""}`, f.composition + (f.sustainability ? `\n${f.sustainability}` : ""), f.fabric_type, weight(f), f.stretch_type || "—"] }))
        )
    }
    if (show(t, "sizes") && p.sizes.length) {
        sectionTitle(doc, "Available sizes")
        const sizes = lead && opts.colourId && lead.size_ids.length ? p.sizes.filter((s: Row) => lead.size_ids.includes(s.id)) : p.sizes
        doc.font("Helvetica").fontSize(9).fillColor(INK).text(`${p.size_set?.name ? p.size_set.name + ": " : ""}${sizes.map((s: Row) => s.label).join("  ·  ")}`, M, doc.y, { width: W })
    }
    if (show(t, "colour_images") && colours.length) {
        ensureSpace(doc, 210)
        sectionTitle(doc, "Images by colour")
        const cellW = 100,
            cellH = 145,
            gap = 10
        const perRow = Math.max(1, Math.floor((W + gap) / (cellW + gap)))
        for (const c of colours) {
            const imgs = c.images.slice(0, perRow)
            if (!imgs.length) continue
            ensureSpace(doc, cellH + 30)
            doc.save().rect(M, doc.y + 1, 9, 9).fill(c.hex).restore()
            doc.font("Helvetica-Bold").fontSize(8.5).fillColor(INK).text(c.name, M + 14, doc.y, { width: W - 14 })
            const y = doc.y + 4
            imgs.forEach((im: Row, i: number) => {
                const x = M + i * (cellW + gap)
                fitImage(doc, im.path, x, y, cellW, cellH)
                doc.font("Helvetica").fontSize(7).fillColor(MUTED).text(im.view_type, x, y + cellH + 2, { width: cellW, align: "center" })
            })
            doc.y = y + cellH + 16
            doc.x = M
        }
    }
}

/** Stream a style sheet PDF for one or more products (each starts on a new page). */
export interface StyleSheetPdfOptions extends StyleOptions {
    title: string
    template?: Row | null
    coverTitle?: string
    coverSubtitle?: string
    filename?: string
}
export async function styleSheetPdf(res: Response, products: Row[], { title, template, colourId, fabricId, coverTitle, coverSubtitle, filename }: StyleSheetPdfOptions): Promise<void> {
    const t = template || await loadTemplate()
    const doc = newDoc(t, title)
    res.setHeader("Content-Type", "application/pdf")
    res.setHeader("Content-Disposition", `inline; filename="${filename || "style-sheet.pdf"}"`)
    doc.pipe(res)
    if (coverTitle) {
        doc.font("Helvetica-Bold").fontSize(24).fillColor(INK).text(coverTitle, doc.page.margins.left, 140)
        if (coverSubtitle) doc.font("Helvetica").fontSize(11).fillColor(MUTED).text(coverSubtitle, { width: 420 })
        doc.moveDown(1.5)
        doc.font("Helvetica").fontSize(9).fillColor(INK).text(`${products.length} style${products.length === 1 ? "" : "s"} · generated ${new Date().toISOString().slice(0, 10)}`)
        // Contact sheet of all styles
        const M = doc.page.margins.left
        const cellW = 115,
            cellH = 150,
            gap = 12
        const perRow = Math.floor((doc.page.width - 2 * M + gap) / (cellW + gap))
        let y = doc.y + 20
        products.forEach((p, i) => {
            const col = i % perRow
            if (i && col === 0) y += cellH + 34
            if (y + cellH + 30 > doc.page.height - doc.page.margins.bottom) {
                doc.addPage()
                y = doc.page.margins.top
            }
            const x = M + col * (cellW + gap)
            fitImage(doc, p.main_image, x, y, cellW, cellH)
            doc.font("Helvetica-Bold").fontSize(8).fillColor(INK).text(p.style_number, x, y + cellH + 4, { width: cellW })
            doc.font("Helvetica").fontSize(7.5).fillColor(MUTED).text(p.name, x, y + cellH + 15, { width: cellW, height: 18, ellipsis: true })
        })
        doc.addPage()
    }
    products.forEach((p, i) => {
        if (i > 0) doc.addPage()
        renderStyle(doc, t, p, products.length === 1 ? { colourId, fabricId } : {})
    })
    decorate(doc, t, title)
    doc.end()
}

/** Order summary PDF. Uses only the order's snapshot rows. */
export async function orderPdf(res: Response, order: Row, { internal = false }: { internal?: boolean } = {}): Promise<void> {
    const t = await loadTemplate()
    const doc = newDoc(t, `Order ${order.order_number || "draft"}`)
    res.setHeader("Content-Type", "application/pdf")
    res.setHeader("Content-Disposition", `inline; filename="${order.order_number || "draft-order"}.pdf"`)
    doc.pipe(res)
    const M = doc.page.margins.left
    const W = doc.page.width - 2 * M
    doc.font("Helvetica-Bold").fontSize(20).fillColor(INK).text(`Order ${order.order_number || "(draft)"}`, M, doc.y)
    doc.font("Helvetica").fontSize(10).fillColor(MUTED).text(`Status: ${STATUS_LABELS[order.status]}${order.submitted_at ? `   ·   Submitted ${order.submitted_at.slice(0, 16)} UTC` : ""}`)
    doc.moveDown(0.8)
    const y0 = doc.y
    label(doc, "Buyer", M, y0, 200)
    doc.font("Helvetica").fontSize(9).fillColor(INK).text([order.company_name, order.contact_name, order.buyer_email, order.phone, [order.city, order.country].filter(Boolean).join(", ")].filter(Boolean).join("\n"), M, y0 + 12, { width: 240 })
    const yA = doc.y
    label(doc, "Totals", M + 280, y0, 200)
    doc.font("Helvetica").fontSize(9).fillColor(INK).text(`${order.total_styles} style${order.total_styles === 1 ? "" : "s"}\n${order.total_quantity.toLocaleString("en-US")} pcs`, M + 280, y0 + 12)
    doc.y = Math.max(yA, doc.y) + 6
    if (order.buyer_remarks) {
        label(doc, "Buyer remarks", M, doc.y, W)
        doc.font("Helvetica").fontSize(9).fillColor(INK).text(order.buyer_remarks, M, doc.y + 2, { width: W })
    }
    for (const it of order.items) {
        sectionTitle(doc, `${it.style_number} — ${it.product_name}`)
        const y = doc.y
        fitImage(doc, it.image_path, M, y, 70, 100)
        doc.font("Helvetica").fontSize(8.5).fillColor(INK).text(
            [`Category: ${[it.category_name, it.subcategory_name].filter(Boolean).join(" / ")}`, `Style total: ${it.total_quantity.toLocaleString("en-US")} pcs`, it.moq ? `MOQ: ${it.moq} pcs` : null, it.remarks ? `Remarks: ${it.remarks}` : null].filter(Boolean).join("\n"),
            M + 82, y, { width: W - 82 }
        )
        doc.y = Math.max(doc.y, y + 104)
        doc.x = M
        for (const l of it.lines) {
            const sizes: Row[] = l.sizes
            const sizeCols = sizes.map((s: Row): Col => ({ header: s.size_label, width: Math.max(32, Math.min(50, (W - 250) / Math.max(1, sizes.length))), align: "right" }))
            const used = sizeCols.reduce((n, c) => n + c.width, 0)
            table(
                doc,
                [{ header: "Colour", width: 120 }, { header: "Fabric", width: Math.max(80, W - 120 - used - 60) }, ...sizeCols, { header: "Total", width: 60, align: "right" }],
                [{ cells: [{ swatch: l.hex || "#ccc", text: l.colour_name }, l.fabric ? `${l.fabric.fabric_name}\n${l.fabric.composition || ""}${l.fabric.weight ? ` · ${l.fabric.weight}` : ""}` : "—", ...sizes.map((s: Row) => s.quantity.toLocaleString("en-US")), l.total_quantity.toLocaleString("en-US")] }],
                { zebra: false }
            )
            doc.moveDown(0.3)
        }
    }
    const notes = order.notes.filter((n: Row) => internal || n.visibility === "buyer")
    if (notes.length) {
        sectionTitle(doc, "Remarks and feedback")
        for (const n of notes) {
            ensureSpace(doc, 30)
            doc.font("Helvetica-Bold").fontSize(8).fillColor(INK).text(`${n.author_name || "—"} · ${n.created_at.slice(0, 16)}${internal && n.visibility === "internal" ? " · INTERNAL" : ""}`)
            doc.font("Helvetica").fontSize(8.5).fillColor(INK).text(n.body, { width: W })
            doc.moveDown(0.4)
        }
    }
    decorate(doc, t, `Order ${order.order_number || ""}`, "Order Summary")
    doc.end()
}

export async function logGenerated(userId: number, templateId: number | null | undefined, kind: string, title: string, productIds: number[], options: Record<string, unknown> = {}, referenceId: number | null = null): Promise<void> {
    await run(
        "INSERT INTO generated_style_sheets (user_id, template_id, kind, title, product_ids, options, reference_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
        userId, templateId ?? null, kind, title, JSON.stringify(productIds), JSON.stringify(options), referenceId
    )
}
