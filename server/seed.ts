// Roles/permissions sync (every start) and first-run demo data (only when the database is empty).
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { db, one, all, run, tx, setSetting, getSetting, DATA_DIR } from "./db.ts"
import { PERMISSIONS, ROLE_DEFAULTS, hashPassword } from "./lib/auth.ts"
import { renderGarment, renderSwatch } from "./lib/garmentArt.ts"
import { saveBuffer } from "./lib/files.ts"
import { getCart, addItem, submitOrder } from "./services/orders.ts"
import type { StyleConfig } from "./services/orders.ts"

/** Which generated password a seeded account uses. */
type PasswordGroup = "admin" | "staff" | "buyer"
/** Quantity per size label, e.g. { S: 50, M: 120 }. */
type SizeQtys = Record<string, number>
/** [colour code, fabric code, quantities per size label] */
type OrderLineSeed = [colourCode: string, fabricCode: string, qtys: SizeQtys]

export async function syncRolesAndPermissions() {
    await tx(async () => {
        for (const [key, name, group] of PERMISSIONS)
            await run(
                "INSERT INTO permissions (key, name, group_name) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET name = excluded.name, group_name = excluded.group_name",
                key, name, group
            )
        for (const [key, def] of Object.entries(ROLE_DEFAULTS)) {
            const exists = await one("SELECT id FROM roles WHERE key = ?", key)
            if (exists) continue
            const { lastInsertRowid } = await run(
                "INSERT INTO roles (key, name, description, is_system, is_staff) VALUES (?, ?, ?, 1, ?)",
                key, def.name, def.description, def.is_staff ?? 1
            )
            if (Array.isArray(def.perms))
                for (const p of def.perms)
                    await run("INSERT OR IGNORE INTO role_permissions (role_id, permission_id) SELECT CAST(? AS integer), id FROM permissions WHERE key = ?", lastInsertRowid, p)
        }
    })
    if (await getSetting("buyer_cancellable_statuses") == null) await setSetting("buyer_cancellable_statuses", ["submitted", "under_review", "modification_required"])
    if (await getSetting("company") == null)
        await setSetting("company", { name: "Ananta Companies", tagline: "B2B Garment Sourcing", email: "", phone: "", address: "" })
}

const roleId = async (key: string): Promise<number> => (await one("SELECT id FROM roles WHERE key = ?", key))!.id
const slug = (s: string): string => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")

// Development accounts. No sign-in name or password is stored in the code. Each install gets its own
// sign-in names (<role>.<random>@example.invalid, or SEED_LOGIN_SUFFIX / SEED_LOGIN_DOMAIN) and a random
// password per group (or SEED_ADMIN_PASSWORD / SEED_STAFF_PASSWORD / SEED_BUYER_PASSWORD), written only to
// data/demo-accounts.txt, which git ignores. Change or delete these accounts before going live.
const LOGIN_SUFFIX = (process.env.SEED_LOGIN_SUFFIX || crypto.randomBytes(4).toString("hex")).toLowerCase().replace(/[^a-z0-9]/g, "")
const LOGIN_DOMAIN = process.env.SEED_LOGIN_DOMAIN || "example.invalid"
/** Sign-in email for a demo account, unique to this install. */
export const demoLogin = (key: string): string => `${key}.${LOGIN_SUFFIX}@${LOGIN_DOMAIN}`
function randomPassword(): string {
    // 16 characters from an unambiguous alphabet, always with letters and digits (meets passwordProblem)
    const letters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz"
    const digits = "23456789"
    const all = letters + digits
    const pick = (set: string): string => set[crypto.randomInt(set.length)]
    const chars = [pick(letters), pick(digits), ...Array.from({ length: 14 }, () => pick(all))]
    for (let i = chars.length - 1; i > 0; i--) {
        const j = crypto.randomInt(i + 1)
        ;[chars[i], chars[j]] = [chars[j], chars[i]]
    }
    return chars.join("")
}
const SEED_PASSWORDS: Record<PasswordGroup, string> = {
    admin: process.env.SEED_ADMIN_PASSWORD || randomPassword(),
    staff: process.env.SEED_STAFF_PASSWORD || randomPassword(),
    buyer: process.env.SEED_BUYER_PASSWORD || randomPassword(),
}
export const DEV_ACCOUNTS: { email: string; name: string; role: string; group: PasswordGroup }[] = [
    { email: demoLogin("admin"), name: "Super Admin", role: "super_admin", group: "admin" },
    { email: demoLogin("ops"), name: "Portal Admin", role: "admin", group: "staff" },
    { email: demoLogin("products"), name: "Product Manager", role: "product_manager", group: "staff" },
    { email: demoLogin("buyers"), name: "Buyer Manager", role: "buyer_manager", group: "staff" },
    { email: demoLogin("orders"), name: "Order Manager", role: "order_manager", group: "staff" },
]
const DEMO_BUYER_EMAILS: string[] = []

/** Writes the generated sign-in details to data/demo-accounts.txt (readable by the owner only). */
export function writeDemoAccountsFile(passwords: Record<PasswordGroup, string> = SEED_PASSWORDS, buyerEmails: string[] = DEMO_BUYER_EMAILS): string {
    const lines = [
        "Ananta Buyer Portal - demo sign-in details (local development only)",
        "Generated on first seed. This file is in data/, which git ignores. Do not commit or share it.",
        "Change these passwords, or delete the accounts, before going live.",
        "",
        ...DEV_ACCOUNTS.map((a) => `${a.name.padEnd(18)} ${a.email.padEnd(26)} ${passwords[a.group]}`),
        ...buyerEmails.map((e) => `${"Buyer".padEnd(18)} ${e.padEnd(26)} ${passwords.buyer}`),
        "",
    ]
    const file = path.join(DATA_DIR, "demo-accounts.txt")
    fs.writeFileSync(file, lines.join("\n"), { mode: 0o600 })
    return file
}

interface NewUser {
    email: string
    name: string
    role: string
    password: string
    status?: string
    verified?: boolean
}
async function createUser({ email, name, role, password, status = "active", verified = true }: NewUser): Promise<number> {
    const { lastInsertRowid } = await run(
        "INSERT INTO users (email, password_hash, name, role_id, status, email_verified_at) VALUES (?, ?, ?, ?, ?, ?)",
        email, hashPassword(password), name, await roleId(role), status, verified ? new Date().toISOString() : null
    )
    return lastInsertRowid
}

// [family, [[code, name, hex], ...]]
const COLOURS: [family: string, colours: [code: string, name: string, hex: string][]][] = [
    ["Blue", [["DIN", "Dark Indigo", "#1F2F4D"], ["LIN", "Light Indigo", "#7FA3C8"], ["MBL", "Mid Blue", "#4D6E9C"], ["NVY", "Navy", "#1E2A44"], ["SKY", "Sky", "#A9CBE3"]]],
    ["Black & Grey", [["BLK", "Black", "#17181A"], ["WBK", "Washed Black", "#2C2D30"], ["GRY", "Grey", "#9EA2A6"], ["CHR", "Charcoal", "#3E4246"]]],
    ["Neutral", [["WHT", "White", "#F4F3EE"], ["ECR", "Ecru", "#EDE6D6"], ["BEG", "Beige", "#D8C7A8"], ["STN", "Stone", "#CFC6B4"], ["KHK", "Khaki", "#B5A27A"]]],
    ["Earth & Green", [["OLV", "Olive", "#6B7A4B"], ["FST", "Forest", "#2F5A43"], ["RST", "Rust", "#A4553A"]]],
    ["Pink & Red", [["PNK", "Pink", "#E7B3BE"]]],
]

// [category, fabric type, [[code, name, composition, material, weight, unit, stretch, sustainability, description], ...]]
type FabricSeed = [code: string, name: string, composition: string, material: string, weight: number, unit: string, stretch: string, sustainability: string | null, description: string]
const FABRICS: [category: string, type: string, fabrics: FabricSeed[]][] = [
    ["Denim", "denim", [
        ["FD-001", "100% Cotton Denim", "100% Cotton", "Cotton", 13.5, "oz", "Rigid (no stretch)", null, "Classic rigid 3x1 right-hand twill."],
        ["FD-002", "Comfort Stretch Denim", "98% Cotton, 2% Elastane", "Cotton blend", 11, "oz", "Comfort stretch", null, "Soft hand, 25–30% stretch."],
        ["FD-003", "Light Stretch Denim", "99% Cotton, 1% Elastane", "Cotton blend", 12, "oz", "Light stretch", null, "Authentic look with a little give."],
        ["FD-004", "Recycled Cotton Denim", "80% Cotton, 20% Recycled Cotton", "Cotton", 12, "oz", "Rigid (no stretch)", "20% post-industrial recycled cotton", "Lower-impact denim with recycled fibre."],
        ["FD-005", "BCI Cotton Denim", "100% BCI Cotton", "Cotton", 12.5, "oz", "Rigid (no stretch)", "Better Cotton Initiative sourced", "Responsibly sourced cotton denim."],
    ]],
    ["Woven", "woven", [
        ["FW-001", "Cotton Twill", "100% Cotton", "Cotton", 220, "gsm", "No stretch", null, "Durable twill for chinos and workwear."],
        ["FW-002", "Poly-Cotton Poplin", "65% Polyester, 35% Cotton", "Blend", 120, "gsm", "No stretch", null, "Easy-care shirting poplin."],
        ["FW-003", "Stretch Cotton Twill", "97% Cotton, 3% Elastane", "Cotton blend", 260, "gsm", "Mechanical stretch", null, "Twill with comfort stretch for trousers."],
        ["FW-004", "Polyester Taslan", "100% Polyester", "Synthetic", 110, "gsm", "No stretch", null, "Water-repellent shell fabric."],
        ["FW-005", "Recycled Polyester Shell", "100% Recycled Polyester", "Synthetic", 95, "gsm", "No stretch", "GRS certified recycled polyester", "Lightweight recycled outer shell."],
        ["FW-006", "Cotton Oxford", "100% Cotton", "Cotton", 140, "gsm", "No stretch", null, "Basket-weave oxford shirting."],
    ]],
    ["Knit", "knit", [
        ["FK-001", "Single Jersey", "100% Cotton", "Cotton", 180, "gsm", "Natural knit stretch", null, "Combed ring-spun single jersey."],
        ["FK-002", "Organic Cotton Jersey", "100% Organic Cotton", "Cotton", 200, "gsm", "Natural knit stretch", "GOTS certified organic cotton", "Heavier organic jersey."],
        ["FK-003", "Cotton Piqué", "100% Cotton", "Cotton", 220, "gsm", "Natural knit stretch", null, "Classic polo piqué."],
        ["FK-004", "Brushed Fleece", "80% Cotton, 20% Polyester", "Blend", 320, "gsm", "Natural knit stretch", null, "Brushed-back fleece for sweats."],
        ["FK-005", "Cotton Spandex Jersey", "95% Cotton, 5% Spandex", "Cotton blend", 190, "gsm", "Two-way stretch", null, "Fitted jersey with recovery."],
    ]],
]

const SIZE_SETS: [name: string, description: string, defaultMoq: number, labels: string[]][] = [
    ["Men's Tops", "Alpha sizes for men's tops and outerwear", 300, ["XS", "S", "M", "L", "XL", "XXL", "3XL"]],
    ["Men's Waist", "Waist sizes for men's bottoms", 500, ["28", "30", "32", "34", "36", "38", "40"]],
    ["Women's Waist", "Waist sizes for women's bottoms", 500, ["24", "26", "28", "30", "32", "34"]],
    ["Women's Tops", "Alpha sizes for women's tops", 300, ["XS", "S", "M", "L", "XL"]],
    ["Kids Age", "Age sizes for kidswear", 300, ["2Y", "4Y", "6Y", "8Y", "10Y", "12Y"]],
]

const CATEGORIES: [name: string, code: string, description: string, sizeSet: string, subcategories: string[]][] = [
    ["Denim", "DNM", "Rigid and stretch denim for men, women and kids.", "Men's Waist", ["Men's Denim", "Women's Denim", "Kids Denim", "Denim Jeans", "Denim Shorts", "Denim Trousers", "Denim Jackets"]],
    ["Woven", "WVN", "Shirts, chinos, cargos and tailored bottoms in woven fabrics.", "Men's Waist", ["Men's Woven", "Women's Woven", "Woven Pants", "Chinos", "Cargo Pants", "Formal Trousers", "Woven Shorts"]],
    ["Knit", "KNT", "Jersey, piqué and fleece essentials.", "Men's Tops", ["T-shirts", "Polo Shirts", "Sweatshirts", "Joggers"]],
    ["Outerwear", "OTW", "Jackets and layering pieces.", "Men's Tops", ["Bomber Jackets", "Lightweight Jackets", "Vests"]],
    ["Bottoms", "BTM", "Casual bottoms across fabrics.", "Men's Waist", ["Shorts", "Casual Trousers", "Skirts"]],
    ["Other Garments", "OTH", "Workwear, loungewear and special projects.", "Men's Tops", ["Workwear", "Loungewear"]],
]

// [style, name, category code, subcategory, gender, kind, size set, moq, moq/colour, colours, fabrics, flags, description, specs]
type ProductSeed = [
    style: string, name: string, categoryCode: string, subcategory: string, gender: string, kind: string, sizeSet: string, moq: number, moqPerColour: number,
    colours: string[], fabrics: string[], flags: string, description: string, specs: [label: string, value: string][],
]
const PRODUCTS: ProductSeed[] = [
    ["AN-DNM-001", "Men's Slim Fit 5-Pocket Jeans", "DNM", "Men's Denim", "men", "jeans", "Men's Waist", 600, 150, ["DIN", "LIN", "BLK", "WHT", "PNK", "GRY"], ["FD-001", "FD-002", "FD-003", "FD-004", "FD-005"], "featured,new",
        "Slim fit through hip and thigh with a tapered leg. Classic five-pocket construction with copper rivets and contrast topstitching.",
        [["Fit", "Slim"], ["Rise", "Mid rise"], ["Closure", "Zip fly, metal shank button"], ["Pockets", "5-pocket"], ["Wash options", "Rinse, stone, bleach"]]],
    ["AN-DNM-002", "Women's High-Rise Wide Leg Jeans", "DNM", "Women's Denim", "women", "wide_jeans", "Women's Waist", 500, 150, ["MBL", "LIN", "ECR", "BLK"], ["FD-001", "FD-003", "FD-005"], "featured,new",
        "High waist with a full wide leg that falls straight from the hip. Long front rise and patch back pockets.",
        [["Fit", "Wide leg"], ["Rise", "High rise"], ["Inseam", "32 in"], ["Closure", "Button fly"]]],
    ["AN-DNM-003", "Kids 5-Pocket Jeans", "DNM", "Kids Denim", "kids", "jeans", "Kids Age", 400, 100, ["MBL", "DIN", "GRY"], ["FD-002", "FD-003"], "",
        "Easy regular fit for kids with an adjustable inner waistband and reinforced knees.",
        [["Fit", "Regular"], ["Waist", "Adjustable button elastic"]]],
    ["AN-DNM-004", "Men's Denim Shorts", "DNM", "Denim Shorts", "men", "denim_shorts", "Men's Waist", 500, 150, ["LIN", "MBL", "BLK"], ["FD-001", "FD-002", "FD-004"], "new",
        "Regular fit five-pocket shorts with a 9 inch inseam and clean hem.",
        [["Fit", "Regular"], ["Inseam", "9 in"]]],
    ["AN-DNM-005", "Women's Straight Denim Trousers", "DNM", "Denim Trousers", "women", "jeans", "Women's Waist", 500, 150, ["DIN", "ECR", "WBK"], ["FD-003", "FD-005"], "",
        "Straight-leg denim trouser with a clean front and pressed crease.",
        [["Fit", "Straight"], ["Rise", "High rise"]]],
    ["AN-DNM-006", "Men's Trucker Denim Jacket", "DNM", "Denim Jackets", "men", "denim_jacket", "Men's Tops", 300, 100, ["DIN", "LIN", "BLK"], ["FD-001", "FD-005"], "featured",
        "Classic trucker jacket with pointed chest flap pockets, front pleats and adjustable waist tabs.",
        [["Fit", "Regular"], ["Closure", "Metal shank buttons"], ["Pockets", "2 chest flap, 2 hand"]]],
    ["AN-WVN-001", "Men's Button-Down Oxford Shirt", "WVN", "Men's Woven", "men", "shirt", "Men's Tops", 300, 100, ["SKY", "WHT", "PNK", "NVY"], ["FW-006", "FW-002"], "featured,new",
        "Regular fit oxford shirt with a button-down collar, chest pocket and box pleat at the back yoke.",
        [["Fit", "Regular"], ["Collar", "Button-down"], ["Cuff", "Single button, rounded"]]],
    ["AN-WVN-002", "Men's Slim Chino", "WVN", "Chinos", "men", "chino", "Men's Waist", 500, 150, ["KHK", "NVY", "STN", "OLV", "BLK"], ["FW-001", "FW-003"], "featured",
        "Slim chino with slanted front pockets, welt back pockets and a clean hem.",
        [["Fit", "Slim"], ["Front pockets", "Slant"], ["Back pockets", "Welt with button"]]],
    ["AN-WVN-003", "Men's Utility Cargo Pants", "WVN", "Cargo Pants", "men", "cargo", "Men's Waist", 500, 150, ["OLV", "KHK", "BLK"], ["FW-001", "FW-003"], "new",
        "Relaxed cargo pants with bellowed thigh pockets and flap closures.",
        [["Fit", "Relaxed"], ["Pockets", "6-pocket"]]],
    ["AN-WVN-004", "Men's Tailored Formal Trousers", "WVN", "Formal Trousers", "men", "chino", "Men's Waist", 400, 100, ["CHR", "NVY", "BLK"], ["FW-003", "FW-002"], "",
        "Flat-front tailored trousers with extended tab closure and a pressed crease.",
        [["Fit", "Tailored"], ["Closure", "Extended tab, hook and bar"]]],
    ["AN-WVN-005", "Women's Relaxed Poplin Shirt", "WVN", "Women's Woven", "women", "shirt", "Women's Tops", 300, 100, ["WHT", "SKY", "PNK"], ["FW-002", "FW-006"], "new",
        "Relaxed fit poplin shirt with a dropped shoulder and curved hem.",
        [["Fit", "Relaxed"], ["Hem", "Curved shirttail"]]],
    ["AN-WVN-006", "Men's Woven Chino Shorts", "WVN", "Woven Shorts", "men", "shorts", "Men's Waist", 500, 150, ["STN", "NVY", "OLV"], ["FW-001"], "",
        "Classic chino shorts with an 8 inch inseam.",
        [["Inseam", "8 in"]]],
    ["AN-WVN-007", "Women's Wide Leg Woven Pants", "WVN", "Woven Pants", "women", "chino", "Women's Waist", 400, 100, ["BEG", "BLK", "OLV"], ["FW-003", "FW-001"], "",
        "High-rise wide leg trousers with front pleats.",
        [["Fit", "Wide leg"], ["Rise", "High rise"]]],
    ["AN-KNT-001", "Men's Crew Neck T-shirt", "KNT", "T-shirts", "men", "tee", "Men's Tops", 500, 150, ["WHT", "BLK", "NVY", "GRY", "OLV", "RST"], ["FK-001", "FK-002", "FK-005"], "featured,new",
        "Regular fit crew neck tee with a 1x1 rib collar and twin-needle hems.",
        [["Fit", "Regular"], ["Neck", "1x1 rib crew"]]],
    ["AN-KNT-002", "Men's Classic Piqué Polo", "KNT", "Polo Shirts", "men", "polo", "Men's Tops", 400, 100, ["NVY", "WHT", "FST", "SKY"], ["FK-003"], "featured",
        "Classic polo with a flat-knit collar, two-button placket and ribbed sleeve bands.",
        [["Fit", "Regular"], ["Placket", "2-button"]]],
    ["AN-KNT-003", "Unisex Fleece Hoodie", "KNT", "Sweatshirts", "unisex", "hoodie", "Men's Tops", 300, 100, ["GRY", "BLK", "NVY", "OLV"], ["FK-004"], "featured,new",
        "Brushed fleece pullover hoodie with a lined hood, kangaroo pocket and rib trims.",
        [["Fit", "Relaxed"], ["Hood", "Double layer with flat drawcord"]]],
    ["AN-KNT-004", "Men's Crew Sweatshirt", "KNT", "Sweatshirts", "men", "sweatshirt", "Men's Tops", 300, 100, ["GRY", "ECR", "NVY"], ["FK-004"], "",
        "Classic crew sweatshirt in brushed fleece with ribbed neck, cuffs and hem.",
        [["Fit", "Regular"]]],
    ["AN-KNT-005", "Men's Fleece Joggers", "KNT", "Joggers", "men", "jogger", "Men's Tops", 300, 100, ["GRY", "BLK", "NVY"], ["FK-004"], "new",
        "Tapered fleece joggers with an elastic drawcord waist and rib cuffs.",
        [["Fit", "Tapered"], ["Waist", "Elastic with drawcord"]]],
    ["AN-KNT-006", "Kids Crew Neck T-shirt", "KNT", "T-shirts", "kids", "tee", "Kids Age", 400, 100, ["SKY", "PNK", "WHT", "OLV"], ["FK-001", "FK-002"], "",
        "Soft everyday tee for kids with a taped neck.",
        [["Fit", "Regular"]]],
    ["AN-OTW-001", "Men's Padded Bomber Jacket", "OTW", "Bomber Jackets", "men", "jacket", "Men's Tops", 300, 100, ["OLV", "BLK", "NVY"], ["FW-004", "FW-005"], "featured",
        "Lightly padded bomber with a rib collar, cuffs and hem, and a two-way front zip.",
        [["Fit", "Regular"], ["Padding", "80 gsm"], ["Closure", "Two-way zip"]]],
    ["AN-OTW-002", "Women's Lightweight Jacket", "OTW", "Lightweight Jackets", "women", "jacket", "Women's Tops", 300, 100, ["STN", "BLK", "SKY"], ["FW-005", "FW-004"], "new",
        "Packable lightweight jacket with a stand collar and welt pockets.",
        [["Fit", "Regular"], ["Feature", "Packable"]]],
    ["AN-BTM-001", "Men's Pull-On Shorts", "BTM", "Shorts", "men", "shorts", "Men's Waist", 400, 100, ["KHK", "NVY", "GRY"], ["FW-001", "FW-003"], "",
        "Pull-on shorts with an elastic waist, drawcord and side pockets.",
        [["Waist", "Elastic with drawcord"]]],
    ["AN-BTM-002", "Women's Pull-On Trousers", "BTM", "Casual Trousers", "women", "chino", "Women's Waist", 400, 100, ["BEG", "BLK", "STN"], ["FW-003"], "",
        "Easy pull-on trousers with an elastic back waist.",
        [["Fit", "Straight"], ["Waist", "Elastic back"]]],
    ["AN-OTH-001", "Unisex Work Jacket", "OTH", "Workwear", "unisex", "jacket", "Men's Tops", 300, 100, ["NVY", "KHK"], ["FW-001"], "",
        "Durable twill work jacket with reinforced seams and utility pockets.",
        [["Fit", "Boxy"], ["Seams", "Triple-needle"]]],
]

const TEXTURE: Record<string, string> = { denim: "denim", woven: "woven", knit: "knit" }

export async function seedDemoData(): Promise<boolean> {
    if ((await one("SELECT COUNT(*) AS n FROM users"))!.n > 0) return false
    console.log("Seeding demo data (first run). This takes a few seconds...")
    const started = Date.now()
    await tx(async () => {
        const ids: Record<string, number> = {}
        for (const a of DEV_ACCOUNTS) ids[a.role] = await createUser({ ...a, password: SEED_PASSWORDS[a.group] })

        // ---- colour and fabric master ----
        const colourId: Record<string, number> = {}
        for (const [fi, [family, list]] of (COLOURS).entries()) {
            const famId = (await run("INSERT INTO colour_families (name, display_order) VALUES (?, ?)", family, fi)).lastInsertRowid
            for (const [code, name, hex] of list) {
                const sw = saveBuffer("swatches/colours", renderSwatch(hex, "woven", 120), "png")
                colourId[code] = (await run("INSERT INTO colours (code, name, hex, colour_family_id, swatch_path) VALUES (?, ?, ?, ?, ?)", code, name, hex, famId, sw)).lastInsertRowid
            }
        }
        const fabricId: Record<string, number> = {}
        const swatchHex: Record<string, string> = { denim: "#2D4470", woven: "#D9D2C2", knit: "#C9CCD1" }
        for (const [ci, [cat, type, list]] of (FABRICS).entries()) {
            const catId = (await run("INSERT INTO fabric_categories (name, display_order) VALUES (?, ?)", cat, ci)).lastInsertRowid
            for (const [code, name, comp, material, w, unit, stretch, sustain, desc] of list) {
                const sw = saveBuffer("swatches/fabrics", renderSwatch(swatchHex[type], TEXTURE[type], 160), "png")
                fabricId[code] = (await run(
                    `INSERT INTO fabrics (code, name, fabric_category_id, fabric_type, material_type, composition, weight_value, weight_unit, stretch_type, sustainability, description, swatch_path)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    code, name, catId, type, material, comp, w, unit, stretch, sustain, desc, sw
                )).lastInsertRowid
            }
        }

        // ---- sizes ----
        const sizeSetId: Record<string, number> = {}
        for (const [name, desc, moq, labels] of SIZE_SETS) {
            const id = (await run("INSERT INTO size_sets (name, description, default_moq) VALUES (?, ?, ?)", name, desc, moq)).lastInsertRowid
            sizeSetId[name] = id
            for (const [i, l] of (labels).entries()) { await run("INSERT INTO sizes (size_set_id, label, display_order) VALUES (?, ?, ?)", id, l, i) }
        }

        // ---- categories ----
        const catId: Record<string, number> = {}
        const subId: Record<string, number> = {}
        for (const [i, [name, code, desc, setName, subs]] of (CATEGORIES).entries()) {
            catId[code] = (await run(
                "INSERT INTO categories (name, slug, code, description, default_size_set_id, display_order, is_featured) VALUES (?, ?, ?, ?, ?, ?, ?)",
                name, slug(name), code, desc, sizeSetId[setName], i, i < 4 ? 1 : 0
            )).lastInsertRowid
            for (const [j, s] of (subs).entries()) {
                subId[`${code}:${s}`] = (await run("INSERT INTO subcategories (category_id, name, slug, display_order) VALUES (?, ?, ?, ?)", catId[code], s, slug(s), j)).lastInsertRowid
            }
        }

        // ---- products with per-colour images ----
        const hexOf: Record<string, string> = Object.fromEntries(COLOURS.flatMap(([, l]) => l.map(([c, , h]) => [c, h])))
        const categoryImage: Record<string, Buffer> = {}
        for (const [pi, [style, name, cat, sub, gender, kind, setName, moq, moqColour, colours, fabrics, flags, desc, specs]] of (PRODUCTS).entries()) {
            // Stagger creation dates so "newest" and "recently added" have a meaningful order.
            const created = new Date(Date.now() - (PRODUCTS.length - pi) * 36e5 * 20).toISOString().replace("T", " ").slice(0, 19)
            const pid = (await run(
                `INSERT INTO products (style_number, name, category_id, subcategory_id, gender, garment_kind, description, specifications, status,
                    is_featured, is_new_arrival, size_set_id, moq, moq_per_colour, view_count, created_by, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                style, name, catId[cat], subId[`${cat}:${sub}`], gender, kind, desc, JSON.stringify(specs.map(([label, value]) => ({ label, value }))),
                pi % 9 === 8 ? "sampling" : "available", flags.includes("featured") ? 1 : 0, flags.includes("new") ? 1 : 0,
                sizeSetId[setName], moq, moqColour, (pi * 37) % 120, ids.product_manager, created, created
            )).lastInsertRowid
            for (const s of await all("SELECT id FROM sizes WHERE size_set_id = ?", sizeSetId[setName]))
                await run("INSERT INTO product_sizes (product_id, size_id) VALUES (?, ?)", pid, s.id)
            const pfIds: Record<string, number> = {}
            for (const [i, f] of (fabrics).entries()) {
                pfIds[f] = (await run("INSERT INTO product_fabrics (product_id, fabric_id, is_default, display_order) VALUES (?, ?, ?, ?)", pid, fabricId[f], i === 0 ? 1 : 0, i)).lastInsertRowid
            }
            for (const [ci, code] of (colours).entries()) {
                const pcId = (await run(
                    "INSERT INTO product_colours (product_id, colour_id, sku, display_order) VALUES (?, ?, ?, ?)",
                    pid, colourId[code], `${style}-${code}`, ci
                )).lastInsertRowid
                ;for (const [vi, view] of (["front", "back", "side", "detail"]).entries()) {
                    const png = renderGarment(kind, hexOf[code], view)
                    const p = saveBuffer(`products/${style.toLowerCase()}`, png, "png")
                    await run("INSERT INTO product_colour_images (product_colour_id, path, view_type, display_order) VALUES (?, ?, ?, ?)", pcId, p, view === "detail" ? "fabric" : view, vi)
                    if (view === "front" && ci === 0 && !categoryImage[cat]) categoryImage[cat] = png
                }
            }
            // Colour-specific restrictions on the flagship style, to exercise the rules.
            if (style === "AN-DNM-001") {
                const pc = async (code: string): Promise<number> => (await one("SELECT id FROM product_colours WHERE product_id = ? AND colour_id = ?", pid, colourId[code]))!.id
                for (const f of ["FD-001", "FD-003"]) await run("INSERT INTO product_colour_fabrics VALUES (?, ?)", await pc("WHT"), pfIds[f])
                await run("INSERT INTO product_colour_fabrics VALUES (?, ?)", await pc("PNK"), pfIds["FD-002"])
                for (const s of await all("SELECT id FROM sizes WHERE size_set_id = ? AND label IN ('28','30','32','34')", sizeSetId[setName]))
                    await run("INSERT INTO product_colour_sizes VALUES (?, ?)", await pc("PNK"), s.id)
            }
        }
        for (const [code, png] of Object.entries(categoryImage))
            await run("UPDATE categories SET image_path = ? WHERE id = ?", saveBuffer("categories", png, "png"), catId[code])

        // ---- buyers ----
        const buyer = async (email: string, company: string, contact: string, country: string, status: string, verified: boolean, extra: { designation?: string; phone?: string; city?: string; address?: string; rejection?: string } = {}) => {
            const uid = await createUser({ email, name: contact, role: "buyer", password: SEED_PASSWORDS.buyer, status, verified })
            DEMO_BUYER_EMAILS.push(email)
            return (await run(
                `INSERT INTO buyers (user_id, company_name, contact_name, designation, phone, country, city, address, approved_by, approved_at, rejection_reason)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                uid, company, contact, extra.designation || "Sourcing Manager", extra.phone || "+44 20 0000 0000", country, extra.city || null, extra.address || null,
                status === "active" ? ids.super_admin : null, status === "active" ? new Date().toISOString() : null, extra.rejection || null
            )).lastInsertRowid
        }
        const b1 = await buyer(demoLogin("buyer1"), "Northline Apparel Ltd", "Emma Clarke", "United Kingdom", "active", true, { city: "London", address: "12 Example Street, London" })
        const b2 = await buyer(demoLogin("buyer2"), "Rhein Mode GmbH", "Jonas Weber", "Germany", "active", true, { city: "Hamburg", designation: "Head of Buying" })
        await buyer(demoLogin("pending"), "Atlas Retail Group", "Sofia Martins", "Portugal", "pending", true)
        await buyer(demoLogin("unverified"), "Harbor & Co", "Liam Chen", "Canada", "pending", false)

        // ---- website content ----
        const prodImg = async (style: string): Promise<string> =>
            (await one(
                `SELECT pci.path FROM products p JOIN product_colours pc ON pc.product_id = p.id JOIN product_colour_images pci ON pci.product_colour_id = pc.id
                 WHERE p.style_number = ? AND pci.view_type = 'front' ORDER BY pc.display_order LIMIT 1`,
                style
            ))!.path
        const slides = [
            ["Denim, made to your spec", "Rigid, stretch, recycled and BCI denim across men's, women's and kids.", "AN-DNM-001", "Explore denim", "/portal/catalog/denim"],
            ["Woven essentials", "Oxford shirts, chinos and cargos with fabric options per style.", "AN-WVN-001", "Explore woven", "/portal/catalog/woven"],
            ["Knit and fleece", "Jersey tees, piqué polos and brushed fleece in season colours.", "AN-KNT-003", "Explore knit", "/portal/catalog/knit"],
        ]
        for (const [i, [t, s, style, bt, bl]] of (slides).entries()) { await run("INSERT INTO homepage_sliders (title, subtitle, image_path, button_text, button_link, display_order) VALUES (?, ?, ?, ?, ?, ?)", t, s, await prodImg(style), bt, bl, i) }
        const content = [
            ["banner", "Buyer portal now open", null, "Approved buyers can configure colours, fabrics and size breakdowns and submit orders online.", null, "/register", "Request access"],
            ["new_collections", "Spring / Summer 2027", "New development styles", "Lighter denim weights, recycled shells and garment-dyed jersey.", null, "/portal/catalog?sort=newest", "See new styles"],
            ["about", "About Ananta", null, "Ananta Companies is a garment manufacturing group serving international brands and retailers. Replace this text with your company story from the admin panel (Content → About Us).", null, null, null],
            ["company_info", "Company information", null, "Head office address, registration details and certifications. Edit in Content → Company Information.", null, null, null],
            ["business_units", "Denim", null, "Denim development and production for jeans, shorts and jackets.", null, "/portal/catalog/denim", "View denim"],
            ["business_units", "Woven", null, "Shirts, chinos, cargos and tailored bottoms.", null, "/portal/catalog/woven", "View woven"],
            ["business_units", "Knit", null, "Jersey, piqué and fleece programmes.", null, "/portal/catalog/knit", "View knit"],
            ["services", "Product development", null, "Tech packs, pattern making and sampling for your designs or ours.", null, null, null],
            ["services", "Fabric sourcing", null, "A managed fabric library with certified and recycled options.", null, null, null],
            ["services", "Production planning", null, "Size-wise order breakdowns, capacity booking and status tracking.", null, null, null],
            ["services", "Compliance", null, "Social and environmental compliance documentation on request.", null, null, null],
            ["sustainability", "Responsible fibres", null, "BCI, organic and recycled fibre options are flagged on every fabric.", null, null, null],
            ["sustainability", "Lower-impact processes", null, "Describe water, energy and chemical programmes here.", null, null, null],
            ["sustainability", "Transparency", null, "Fabric composition and sourcing data travel with every style sheet.", null, null, null],
            ["buyer_showcase", "Northline Apparel", "United Kingdom", "Example buyer. Replace with real partners you are allowed to name.", null, null, null],
            ["buyer_showcase", "Rhein Mode", "Germany", "Example buyer. Replace with real partners you are allowed to name.", null, null, null],
            ["contact", "Contact sourcing", null, "Email: edit in Content → Contact Information\nPhone: +000 0000 0000\nAddress: edit in Content → Contact Information", null, "/contact", "Contact us"],
            ["footer", "Ananta Companies", null, "B2B garment sourcing and buyer ordering portal.", null, null, null],
        ]
        for (const [i, [section, title, subtitle, body, img, link, linkText]] of (content).entries()) { await run("INSERT INTO website_contents (section, title, subtitle, body, image_path, link, link_text, display_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", section, title, subtitle, body, img, link, linkText, i) }

        // ---- style sheet template ----
        const tid = (await run(
            "INSERT INTO style_sheet_templates (name, is_default, company_name, header_text, footer_text, accent_color) VALUES (?, 1, ?, ?, ?, ?)",
            "Standard style sheet", "Ananta Companies", "Product Specification Sheet", "Confidential. Specifications subject to final sampling approval.", "#1B2A41"
        )).lastInsertRowid
        for (const [i, [key]] of (STYLE_SHEET_FIELDS).entries()) { await run("INSERT INTO style_sheet_configurations (template_id, field_key, display_order) VALUES (?, ?, ?)", tid, key, i) }

        // ---- demo wishlist, collection and orders ----
        for (const s of ["AN-DNM-001", "AN-WVN-002", "AN-KNT-003"])
            await run("INSERT INTO buyer_wishlists (buyer_id, product_id) SELECT CAST(? AS integer), id FROM products WHERE style_number = ?", b1, s)
        const col = (await run("INSERT INTO buyer_collections (buyer_id, name, description) VALUES (?, ?, ?)", b1, "Spring / Summer 2027", "Shortlist for the SS27 denim and knit drop.")).lastInsertRowid
        ;for (const [i, s] of (["AN-DNM-002", "AN-DNM-004", "AN-KNT-001", "AN-KNT-002"]).entries()) { await run("INSERT INTO buyer_collection_items (collection_id, product_id, display_order) SELECT CAST(? AS integer), id, CAST(? AS integer) FROM products WHERE style_number = ?", col, i, s) }
        await run("INSERT INTO buyer_collections (buyer_id, name, description) VALUES (?, ?, ?)", b2, "AW27 outerwear", "Private board of another buyer.")

        const buyerUser = async (bid: number): Promise<number> => (await one("SELECT user_id FROM buyers WHERE id = ?", bid))!.user_id
        const config = async (style: string, entries: OrderLineSeed[]): Promise<StyleConfig> => {
            const p = (await one("SELECT id FROM products WHERE style_number = ?", style))!
            return {
                product_id: p.id,
                lines: await Promise.all(entries.map(async ([colourCode, fabricCode, qtys]) => {
                    const pc = (await one("SELECT pc.id FROM product_colours pc JOIN colours c ON c.id = pc.colour_id WHERE pc.product_id = ? AND c.code = ?", p.id, colourCode))!
                    const pf = await one("SELECT pf.id FROM product_fabrics pf JOIN fabrics f ON f.id = pf.fabric_id WHERE pf.product_id = ? AND f.code = ?", p.id, fabricCode)
                    const sizes: Record<string, number> = {}
                    for (const [label, q] of Object.entries(qtys))
                        sizes[(await one("SELECT s.id FROM sizes s JOIN products p ON p.size_set_id = s.size_set_id WHERE p.id = ? AND s.label = ?", p.id, label))!.id] = q
                    return { product_colour_id: pc.id, product_fabric_id: pf?.id, sizes }
                })),
            }
        }
        const placeOrder = async (bid: number, configs: StyleConfig[], remarks: string | null, finalStatus: string | null, note: string | null): Promise<number> => {
            const cart = await getCart(bid)
            for (const c of configs) await addItem(cart, c)
            await submitOrder((await one("SELECT * FROM orders WHERE id = ?", cart.id))!, { buyerRemarks: remarks, userId: await buyerUser(bid) })
            if (finalStatus) {
                await run("UPDATE orders SET status = ? WHERE id = ?", finalStatus, cart.id)
                await run("INSERT INTO order_status_history (order_id, from_status, to_status, note, changed_by) VALUES (?, 'submitted', ?, ?, ?)", cart.id, finalStatus, note || null, ids.order_manager)
                if (note) await run("INSERT INTO order_notes (order_id, author_id, visibility, body) VALUES (?, ?, 'buyer', ?)", cart.id, ids.order_manager, note)
            }
            return cart.id
        }
        await placeOrder(b1, [
            await config("AN-DNM-001", [["DIN", "FD-002", { 28: 100, 30: 150, 32: 200, 34: 150, 36: 100 }], ["BLK", "FD-001", { 30: 100, 32: 150, 34: 100 }]]),
            await config("AN-KNT-001", [["WHT", "FK-002", { S: 100, M: 200, L: 200, XL: 100 }]]),
        ], "Please confirm lead time for indigo shades.", "approved", "Approved. Lab dips will follow within 10 days.")
        await placeOrder(b1, [await config("AN-WVN-002", [["KHK", "FW-003", { 30: 120, 32: 200, 34: 150, 36: 80 }]])], "Sample required before bulk.", "modification_required", "Please increase size 36 to at least 100 pcs and confirm stretch twill.")
        await placeOrder(b2, [await config("AN-OTW-001", [["OLV", "FW-005", { M: 150, L: 150, XL: 100 }]])], null, "under_review", null)
        // Leave something in the demo buyer's cart.
        await addItem(await getCart(b1), await config("AN-KNT-003", [["GRY", "FK-004", { S: 50, M: 120, L: 120, XL: 60 }]]))
    })
    const file = writeDemoAccountsFile()
    console.log(`Seed complete in ${((Date.now() - started) / 1000).toFixed(1)}s.`)
    console.log(`Demo sign-in details were written to ${file}`)
    return true
}

export const STYLE_SHEET_FIELDS: [key: string, label: string][] = [
    ["main_image", "Main product image"],
    ["style_info", "Style number, name, category and subcategory"],
    ["description", "Product description"],
    ["specifications", "Product specifications"],
    ["colours", "Available colours with swatches"],
    ["colour_images", "Product images by colour"],
    ["fabrics", "Fabric options (composition, weight, stretch)"],
    ["sizes", "Available sizes"],
    ["moq", "Minimum order quantity"],
]

if (process.argv[1] && /seed\.[jt]s$/.test(process.argv[1])) {
    await syncRolesAndPermissions()
    const did = await seedDemoData()
    if (!did) console.log("Database already has data; nothing seeded. Run npm run db:reset to start over.")
    await db.close()
}
