// Catalog queries shared by the buyer API, admin API and PDF generation.
import { one, all } from "../db.ts"
import type { Row, SqlValue } from "../types.ts"

/** Catalog search filters (usually the request query string). */
export type SearchParams = Record<string, unknown>
/** One row of a product's specification table. */
export interface Specification {
    label: string
    value: string
}

const inList = (ids: unknown[]): string => ids.map(() => "?").join(",") || "NULL"
const parseJSON = <T>(s: string, fb: T): T => {
    try {
        return JSON.parse(s)
    } catch {
        return fb
    }
}

/** Main image per product: first front image of the first available colour, else first general image. */
async function mainImages(productIds: number[]): Promise<Record<number, string>> {
    if (!productIds.length) return {}
    const rows = await all(
        `SELECT pc.product_id, pci.path, pc.display_order AS co, pci.display_order AS io,
                CASE pci.view_type WHEN 'front' THEN 0 ELSE 1 END AS vo
         FROM product_colours pc JOIN product_colour_images pci ON pci.product_colour_id = pc.id
         WHERE pc.product_id IN (${inList(productIds)}) AND pc.is_available = 1
         ORDER BY pc.product_id, co, vo, io`,
        ...productIds
    )
    const out: Record<number, string> = {}
    for (const r of rows) if (!out[r.product_id]) out[r.product_id] = r.path
    const missing = productIds.filter((id) => !out[id])
    if (missing.length) {
        for (const r of await all(
            `SELECT product_id, path FROM product_images WHERE product_id IN (${inList(missing)}) ORDER BY product_id, display_order, id`,
            ...missing
        ))
            if (!out[r.product_id]) out[r.product_id] = r.path
    }
    return out
}

/** Decorates product rows with category, colours, fabrics and main image for cards. */
export async function toCards(rows: Row[]) {
    if (!rows.length) return []
    const ids = rows.map((r) => r.id)
    const imgs = await mainImages(ids)
    const colours = await all(
        `SELECT pc.id, pc.product_id, pc.colour_id, pc.is_available, c.name, c.hex, c.code,
                (SELECT path FROM product_colour_images i WHERE i.product_colour_id = pc.id
                 ORDER BY CASE i.view_type WHEN 'front' THEN 0 ELSE 1 END, i.display_order, i.id LIMIT 1) AS image
         FROM product_colours pc JOIN colours c ON c.id = pc.colour_id
         WHERE pc.product_id IN (${inList(ids)}) ORDER BY pc.display_order, pc.id`,
        ...ids
    )
    const fabrics = await all(
        `SELECT pf.id, pf.product_id, pf.fabric_id, f.name, f.composition, f.code
         FROM product_fabrics pf JOIN fabrics f ON f.id = pf.fabric_id
         WHERE pf.product_id IN (${inList(ids)}) ORDER BY pf.display_order, pf.id`,
        ...ids
    )
    return rows.map((r) => ({
        id: r.id,
        style_number: r.style_number,
        name: r.name,
        gender: r.gender,
        garment_kind: r.garment_kind,
        status: r.status,
        is_active: !!r.is_active,
        is_featured: !!r.is_featured,
        is_new_arrival: !!r.is_new_arrival,
        moq: r.moq,
        created_at: r.created_at,
        updated_at: r.updated_at,
        view_count: r.view_count,
        category: { id: r.category_id, name: r.category_name, slug: r.category_slug },
        subcategory: r.subcategory_id ? { id: r.subcategory_id, name: r.subcategory_name, slug: r.subcategory_slug } : null,
        main_image: imgs[r.id] || null,
        colours: colours
            .filter((c) => c.product_id === r.id)
            .map((c) => ({ id: c.id, colour_id: c.colour_id, name: c.name, hex: c.hex, code: c.code, is_available: !!c.is_available, image: c.image })),
        fabrics: fabrics.filter((f) => f.product_id === r.id).map((f) => ({ id: f.id, fabric_id: f.fabric_id, name: f.name, composition: f.composition, code: f.code })),
    }))
}

const BASE_SELECT = `SELECT p.*, c.name AS category_name, c.slug AS category_slug, s.name AS subcategory_name, s.slug AS subcategory_slug
    FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN subcategories s ON s.id = p.subcategory_id`

const SORTS: Record<string, string> = {
    newest: "p.created_at DESC, p.id DESC",
    oldest: "p.created_at ASC, p.id ASC",
    style: "p.style_number ASC",
    style_desc: "p.style_number DESC",
    name: "lower(p.name) ASC",
    popular: "p.view_count DESC, p.id DESC",
    updated: "p.updated_at DESC",
}

const toArray = (v: unknown): string[] => (v == null || v === "" ? [] : Array.isArray(v) ? v : String(v).split(",")).filter(Boolean)
/** Numeric ids from a list; anything that is not a whole number becomes -1, which matches nothing. */
const toIds = (v: unknown): number[] => toArray(v).map((x) => (/^\d+$/.test(String(x).trim()) ? Number(x) : -1))

/**
 * Product search used by buyer catalog (publicOnly) and admin product list.
 * Filters: q, category (id or slug), subcategory (id or slug, list), gender (list), colour (master ids, list),
 * colour_family, fabric (master ids, list), fabric_type, status, featured, new_arrival, ids.
 */
export async function searchProducts(params: SearchParams = {}, { publicOnly = true }: { publicOnly?: boolean } = {}) {
    const where: string[] = []
    const args: SqlValue[] = []
    if (publicOnly) where.push("p.is_active = 1 AND c.is_active = 1 AND (s.id IS NULL OR s.is_active = 1)")
    else if (params.active === "1" || params.active === "0") {
        where.push("p.is_active = ?")
        args.push(Number(params.active))
    }
    if (params.q) {
        const like = `%${String(params.q).trim().replace(/[%_]/g, (m) => "\\" + m)}%`
        where.push(`(p.style_number LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\'
            OR c.name LIKE ? ESCAPE '\\' OR s.name LIKE ? ESCAPE '\\'
            OR EXISTS (SELECT 1 FROM product_colours pc JOIN colours co ON co.id = pc.colour_id WHERE pc.product_id = p.id AND (co.name LIKE ? ESCAPE '\\' OR co.code LIKE ? ESCAPE '\\'))
            OR EXISTS (SELECT 1 FROM product_fabrics pf JOIN fabrics f ON f.id = pf.fabric_id WHERE pf.product_id = p.id AND (f.name LIKE ? ESCAPE '\\' OR f.composition LIKE ? ESCAPE '\\' OR f.fabric_type LIKE ? ESCAPE '\\')))`)
        args.push(like, like, like, like, like, like, like, like, like, like)
    }
    const cats = toArray(params.category)
    if (cats.length) {
        where.push(`(CAST(p.category_id AS text) IN (${inList(cats)}) OR c.slug IN (${inList(cats)}))`)
        args.push(...cats, ...cats)
    }
    const subs = toArray(params.subcategory)
    if (subs.length) {
        where.push(`(CAST(p.subcategory_id AS text) IN (${inList(subs)}) OR s.slug IN (${inList(subs)}))`)
        args.push(...subs, ...subs)
    }
    const genders = toArray(params.gender)
    if (genders.length) {
        where.push(`p.gender IN (${inList(genders)})`)
        args.push(...genders)
    }
    const colours = toIds(params.colour)
    if (colours.length) {
        where.push(`EXISTS (SELECT 1 FROM product_colours pc WHERE pc.product_id = p.id AND pc.colour_id IN (${inList(colours)})${publicOnly ? " AND pc.is_available = 1" : ""})`)
        args.push(...colours)
    }
    const families = toIds(params.colour_family)
    if (families.length) {
        where.push(`EXISTS (SELECT 1 FROM product_colours pc JOIN colours co ON co.id = pc.colour_id WHERE pc.product_id = p.id AND co.colour_family_id IN (${inList(families)}))`)
        args.push(...families)
    }
    const fabrics = toIds(params.fabric)
    if (fabrics.length) {
        where.push(`EXISTS (SELECT 1 FROM product_fabrics pf WHERE pf.product_id = p.id AND pf.fabric_id IN (${inList(fabrics)}))`)
        args.push(...fabrics)
    }
    const ftypes = toArray(params.fabric_type)
    if (ftypes.length) {
        where.push(`EXISTS (SELECT 1 FROM product_fabrics pf JOIN fabrics f ON f.id = pf.fabric_id WHERE pf.product_id = p.id AND f.fabric_type IN (${inList(ftypes)}))`)
        args.push(...ftypes)
    }
    const statuses = toArray(params.status)
    if (statuses.length) {
        where.push(`p.status IN (${inList(statuses)})`)
        args.push(...statuses)
    }
    if (params.featured === "1" || params.featured === true) where.push("p.is_featured = 1")
    if (params.new_arrival === "1" || params.new_arrival === true) where.push("p.is_new_arrival = 1")
    const ids = toArray(params.ids).map(Number).filter(Boolean)
    if (ids.length) {
        where.push(`p.id IN (${inList(ids)})`)
        args.push(...ids)
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : ""
    const pageSize = Math.min(100, Math.max(1, Number(params.page_size) || 24))
    const page = Math.max(1, Number(params.page) || 1)
    const total = (await one<{ n: number }>(
        `SELECT COUNT(*) AS n FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN subcategories s ON s.id = p.subcategory_id ${whereSql}`,
        ...args
    ))!.n
    const rows = await all(`${BASE_SELECT} ${whereSql} ORDER BY ${SORTS[params.sort as string] || SORTS.newest} LIMIT ? OFFSET ?`, ...args, pageSize, (page - 1) * pageSize)
    return { items: await toCards(rows), total, page, page_size: pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) }
}

export async function productRow(idOrStyle: number | string) {
    const isId = /^\d+$/.test(String(idOrStyle))
    return await one(`${BASE_SELECT} WHERE ${isId ? "p.id = ?" : "p.style_number = ?"}`, isId ? Number(idOrStyle) : String(idOrStyle))
}

/** Full product detail with colours (and their images and restrictions), fabrics, sizes and gallery. */
export async function getProductDetail(idOrStyle: number | string, { publicOnly = true }: { publicOnly?: boolean } = {}) {
    const r = await productRow(idOrStyle)
    if (!r) return null
    if (publicOnly && !r.is_active) return null
    const [card] = await toCards([r])
    const pid = r.id
    const colourRows = await all(
        `SELECT pc.*, c.name, c.code, c.hex, c.swatch_path, c.is_active AS master_active, cf.name AS family
         FROM product_colours pc JOIN colours c ON c.id = pc.colour_id LEFT JOIN colour_families cf ON cf.id = c.colour_family_id
         WHERE pc.product_id = ? ORDER BY pc.display_order, pc.id`,
        pid
    )
    const pcIds = colourRows.map((c) => c.id)
    const cImages = await all(
        `SELECT * FROM product_colour_images WHERE product_colour_id IN (${inList(pcIds)}) ORDER BY display_order, id`,
        ...pcIds
    )
    const cFabrics = await all(`SELECT * FROM product_colour_fabrics WHERE product_colour_id IN (${inList(pcIds)})`, ...pcIds)
    const cSizes = await all(`SELECT * FROM product_colour_sizes WHERE product_colour_id IN (${inList(pcIds)})`, ...pcIds)
    const fabrics = await all(
        `SELECT pf.id, pf.fabric_id, pf.is_default, pf.display_order, f.code, f.name, f.composition, f.fabric_type, f.material_type,
                f.weight_value, f.weight_unit, f.stretch_type, f.sustainability, f.description, f.swatch_path, f.is_active AS master_active,
                fc.name AS fabric_category
         FROM product_fabrics pf JOIN fabrics f ON f.id = pf.fabric_id LEFT JOIN fabric_categories fc ON fc.id = f.fabric_category_id
         WHERE pf.product_id = ? ORDER BY pf.display_order, pf.id`,
        pid
    )
    const sizeSet = r.size_set_id ? await one("SELECT * FROM size_sets WHERE id = ?", r.size_set_id) : null
    const sizes = await all(
        `SELECT s.id, s.label, s.display_order, COALESCE(ps.is_available, 0) AS is_available, ps.id AS product_size_id
         FROM sizes s LEFT JOIN product_sizes ps ON ps.size_id = s.id AND ps.product_id = ?
         WHERE s.size_set_id = ? ORDER BY s.display_order, s.id`,
        pid,
        r.size_set_id ?? -1
    )
    const images = await all("SELECT * FROM product_images WHERE product_id = ? ORDER BY display_order, id", pid)
    const colours = colourRows
        .filter((c) => !publicOnly || (c.is_available && c.master_active))
        .map((c) => ({
            id: c.id,
            colour_id: c.colour_id,
            name: c.name,
            code: c.code,
            hex: c.hex,
            family: c.family,
            swatch_path: c.swatch_path,
            sku: c.sku,
            is_available: !!c.is_available,
            master_active: !!c.master_active,
            display_order: c.display_order,
            images: cImages.filter((i) => i.product_colour_id === c.id).map(({ id, path, view_type, display_order }) => ({ id, path, view_type, display_order })),
            fabric_ids: cFabrics.filter((x) => x.product_colour_id === c.id).map((x) => x.product_fabric_id),
            size_ids: cSizes.filter((x) => x.product_colour_id === c.id).map((x) => x.size_id),
        }))
    return {
        ...card,
        description: r.description,
        specifications: parseJSON<Specification[]>(r.specifications, []),
        moq: r.moq,
        moq_per_colour: r.moq_per_colour,
        size_set: sizeSet ? { id: sizeSet.id, name: sizeSet.name, default_moq: sizeSet.default_moq } : null,
        sizes: publicOnly ? sizes.filter((s) => s.is_available) : sizes.map((s): Row => ({ ...s, is_available: !!s.is_available })),
        colours,
        fabrics: fabrics
            .filter((f) => !publicOnly || f.master_active)
            .map((f): Row => ({ ...f, is_default: !!f.is_default, master_active: !!f.master_active })),
        images: images.map(({ id, path, view_type, display_order }) => ({ id, path, view_type, display_order })),
    }
}

export async function categoriesTree({ publicOnly = true }: { publicOnly?: boolean } = {}) {
    const cats = await all(
        `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id ${publicOnly ? "AND p.is_active = 1" : ""}) AS product_count
         FROM categories c ${publicOnly ? "WHERE c.is_active = 1" : ""} ORDER BY c.display_order, c.name`
    )
    const subs = await all(
        `SELECT s.*, (SELECT COUNT(*) FROM products p WHERE p.subcategory_id = s.id ${publicOnly ? "AND p.is_active = 1" : ""}) AS product_count
         FROM subcategories s ${publicOnly ? "WHERE s.is_active = 1" : ""} ORDER BY s.display_order, s.name`
    )
    return cats.map((c): Row => ({
        ...c,
        is_active: !!c.is_active,
        is_featured: !!c.is_featured,
        subcategories: subs.filter((s) => s.category_id === c.id).map((s): Row => ({ ...s, is_active: !!s.is_active })),
    }))
}
