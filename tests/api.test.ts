// End-to-end API tests. Starts the real server on a throw-away database (seeded with the demo data),
// then walks through the main buyer, admin and security scenarios from the specification.
// Each run uses its own throw-away PostgreSQL schema (DATABASE_URL from .env), dropped afterwards.
// Run with: npm test   (seeding the fresh schema takes about a minute)
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import type { ChildProcess } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import crypto from "node:crypto"
import pg from "pg"
import type { Row } from "../server/types.ts"

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const PORT = 4600 + Math.floor(Math.random() * 300)
const BASE = `http://127.0.0.1:${PORT}/api`
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ananta-test-"))
if (fs.existsSync(path.join(ROOT, ".env"))) process.loadEnvFile(path.join(ROOT, ".env"))
const DB_SCHEMA = `test_${crypto.randomBytes(5).toString("hex")}`
let server: ChildProcess | undefined

// Fresh random passwords for the throw-away test database: passed to the seed via env, never stored.
const pw = () => `T${crypto.randomBytes(9).toString("base64url")}9`
// Sign-in names are random per run too, so no login name appears in the code.
const LOGIN_SUFFIX = crypto.randomBytes(4).toString("hex")
const login = (key: string): string => `${key}.${LOGIN_SUFFIX}@example.invalid`
const SEED_ENV = { SEED_ADMIN_PASSWORD: pw(), SEED_STAFF_PASSWORD: pw(), SEED_BUYER_PASSWORD: pw(), SEED_LOGIN_SUFFIX: LOGIN_SUFFIX, SEED_LOGIN_DOMAIN: "example.invalid" }
const FLOW_PASSWORD = pw()
const ADMIN = { email: login("admin"), password: SEED_ENV.SEED_ADMIN_PASSWORD }
const PRODUCT_MANAGER = { email: login("products"), password: SEED_ENV.SEED_STAFF_PASSWORD }
const BUYER1 = { email: login("buyer1"), password: SEED_ENV.SEED_BUYER_PASSWORD }
const BUYER2 = { email: login("buyer2"), password: SEED_ENV.SEED_BUYER_PASSWORD }

/** Minimal client that keeps the session cookie. */
function client() {
    let cookie = ""
    const call = async (method: string, url: string, body?: unknown) => {
        const res = await fetch(BASE + url, {
            method,
            headers: { "X-Requested-With": "fetch", ...(body ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) },
            body: body ? JSON.stringify(body) : undefined,
        })
        const set = res.headers.get("set-cookie")
        if (set) cookie = set.split(";")[0]
        const type = res.headers.get("content-type") || ""
        // Parsed JSON (or raw bytes for PDFs); the tests read fields freely, so it is typed loosely.
        const data = (type.includes("json") ? await res.json() : await res.arrayBuffer()) as Row
        return { status: res.status, data, type }
    }
    return {
        get: (u: string) => call("GET", u),
        post: (u: string, b: unknown = {}) => call("POST", u, b),
        put: (u: string, b: unknown = {}) => call("PUT", u, b),
        del: (u: string) => call("DELETE", u),
        async login(cred: { email: string; password: string }) {
            const r = await call("POST", "/auth/login", cred)
            assert.equal(r.status, 200, `login ${cred.email}: ${JSON.stringify(r.data)}`)
            return this
        },
    }
}

async function waitForServer(ms: number) {
    const until = Date.now() + ms
    while (Date.now() < until) {
        try {
            const r = await fetch(`${BASE}/auth/me`)
            if (r.ok) return
        } catch {}
        await new Promise((r) => setTimeout(r, 500))
    }
    throw new Error("server did not start")
}

/** Reads the latest email sent to an address from the outbox (dev mail log). */
async function lastMailToken(admin: ReturnType<typeof client>, to: string, kind: string) {
    const { data } = await admin.get("/admin/outbox")
    const mail = data.items.find((m: Row) => m.to_address === to && m.body.includes(kind))
    return mail?.body.match(/token=([\w-]+)/)?.[1]
}

before(async () => {
    server = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
        cwd: ROOT,
        env: { ...process.env, ...SEED_ENV, PORT: String(PORT), DATA_DIR, DB_SCHEMA, NODE_ENV: "test" },
        stdio: ["ignore", "ignore", "inherit"],
    })
    await waitForServer(240_000)
})
after(async () => {
    server?.kill()
    try {
        fs.rmSync(DATA_DIR, { recursive: true, force: true })
    } catch {}
    const c = new pg.Client({ connectionString: process.env.DATABASE_URL })
    await c.connect()
    await c.query(`DROP SCHEMA IF EXISTS ${DB_SCHEMA} CASCADE`)
    await c.end()
})

test("buyer registration needs email verification and admin approval", async () => {
    const anon = client()
    const email = login("flow")
    let r = await anon.post("/auth/register", { email, password: FLOW_PASSWORD, company_name: "Flow Test Ltd", contact_name: "Flo Test", country: "Ireland" })
    assert.equal(r.status, 201)
    r = await anon.post("/auth/login", { email, password: FLOW_PASSWORD })
    assert.equal(r.status, 403)
    assert.equal(r.data.details.code, "unverified")

    const admin = await client().login(ADMIN)
    const token = await lastMailToken(admin, email, "verify-email")
    assert.ok(token, "verification email in outbox")
    r = await anon.post("/auth/verify-email", { token })
    assert.equal(r.data.status, "pending")
    r = await anon.post("/auth/verify-email", { token })
    assert.equal(r.status, 400, "verification links are single-use")
    r = await anon.post("/auth/login", { email, password: FLOW_PASSWORD })
    assert.equal(r.data.details.code, "pending")

    const { data } = await admin.get("/admin/buyers?status=pending&q=Flow")
    const buyer = data.items.find((b: Row) => b.email === email)
    r = await admin.post(`/admin/buyers/${buyer.id}/status`, { action: "approve" })
    assert.equal(r.data.status, "active")
    r = await anon.post("/auth/login", { email, password: FLOW_PASSWORD })
    assert.equal(r.status, 200)

    r = await admin.post(`/admin/buyers/${buyer.id}/status`, { action: "suspend", reason: "test" })
    r = await client().post("/auth/login", { email, password: FLOW_PASSWORD })
    assert.equal(r.status, 403, "suspended buyers cannot sign in")
})

test("role and buyer isolation", async () => {
    const b1 = await client().login(BUYER1)
    const b2 = await client().login(BUYER2)
    const pm = await client().login(PRODUCT_MANAGER)
    assert.equal((await b1.get("/admin/dashboard")).status, 403, "buyers cannot open admin APIs")
    assert.equal((await pm.post("/admin/buyers/1/status", { action: "approve" })).status, 403, "product manager cannot manage buyers")
    assert.equal((await pm.get("/admin/products?page_size=1")).status, 200)

    const own = (await b1.get("/buyer/orders")).data.orders[0]
    assert.ok(own)
    assert.equal((await b2.get(`/buyer/orders/${own.id}`)).status, 404, "other buyer's order is hidden")
    assert.equal((await b2.get(`/pdf/order/${own.id}`)).status, 404, "other buyer's order PDF is hidden")
    const col = (await b1.get("/buyer/collections")).data.collections[0]
    assert.equal((await b2.get(`/buyer/collections/${col.id}`)).status, 404, "collections are private")
    assert.equal((await client().get("/catalog/products")).status, 401, "catalogue needs sign-in")
})

test("search, filters and unique style numbers", async () => {
    const b1 = await client().login(BUYER1)
    let r = await b1.get("/catalog/products?q=indigo")
    assert.ok(r.data.items.length > 0 && r.data.items.every((p: Row) => p.style_number.startsWith("AN-")))
    r = await b1.get("/catalog/products?q=AN-DNM-001")
    assert.equal(r.data.items[0].style_number, "AN-DNM-001")
    r = await b1.get("/catalog/products?category=denim&sort=style")
    const styles = r.data.items.map((p: Row) => p.style_number)
    assert.deepEqual(styles, [...styles].sort())

    const admin = await client().login(ADMIN)
    const cat = (await admin.get("/public/categories")).data.categories[0]
    r = await admin.post("/admin/products", { style_number: "an-dnm-001", name: "Duplicate", category_id: cat.id })
    assert.equal(r.status, 409, "style numbers are unique (case-insensitive)")
})

test("colour restrictions, MOQ validation, submission and snapshots", async () => {
    const b1 = await client().login(BUYER1)
    const { product } = (await b1.get("/catalog/products/AN-DNM-001")).data
    const pink = product.colours.find((c: Row) => c.name === "Pink")
    const indigo = product.colours.find((c: Row) => c.name === "Dark Indigo")
    const fab = (code: string) => product.fabrics.find((f: Row) => f.code === code).id
    const size = (label: string) => product.sizes.find((s: Row) => s.label === label).id

    // park the demo cart as a draft so this test starts from an empty cart
    let r = await b1.post("/buyer/cart/save-draft", { title: "Parked demo cart" })
    assert.equal(r.status, 200, JSON.stringify(r.data))
    await b1.post("/buyer/cart/add-products", { product_ids: [product.id] })
    const cart = (await b1.get("/buyer/cart")).data.order
    const item = cart.items.find((i: Row) => i.product_id === product.id)
    const put = (lines: Row[]) =>
 b1.put(`/buyer/orders/${cart.id}/items/${item.id}`, { product_id: product.id, lines })

    r = await put([{ product_colour_id: pink.id, product_fabric_id: fab("FD-001"), sizes: { [size("30")]: 100 } }])
    assert.equal(r.status, 400, "fabric not allowed for this colour")
    r = await put([{ product_colour_id: pink.id, product_fabric_id: fab("FD-002"), sizes: { [size("36")]: 100 } }])
    assert.equal(r.status, 400, "size not offered in this colour")
    r = await put([{ product_colour_id: indigo.id, product_fabric_id: fab("FD-001"), sizes: { [size("30")]: -5 } }])
    assert.equal(r.status, 400, "negative quantities rejected")
    r = await put([{ product_colour_id: indigo.id, product_fabric_id: fab("FD-001"), sizes: { [size("30")]: 2.5 } }])
    assert.equal(r.status, 400, "fractional quantities rejected")

    r = await put([{ product_colour_id: indigo.id, product_fabric_id: fab("FD-001"), sizes: { [size("30")]: 100 } }])
    assert.equal(r.status, 200)
    r = await b1.post(`/buyer/orders/${cart.id}/submit`, {})
    assert.equal(r.status, 422, "below MOQ cannot be submitted")
    assert.ok(r.data.details.problems.length > 0)

    r = await put([
        { product_colour_id: indigo.id, product_fabric_id: fab("FD-001"), sizes: { [size("30")]: 200, [size("32")]: 200 } },
        { product_colour_id: pink.id, product_fabric_id: fab("FD-002"), sizes: { [size("30")]: 100, [size("32")]: 100 } },
    ])
    assert.equal(r.status, 200)
    r = await b1.post(`/buyer/orders/${cart.id}/submit`, { buyer_remarks: "Test order" })
    assert.equal(r.status, 200, JSON.stringify(r.data))
    const orderId = cart.id
    let detail = (await b1.get(`/buyer/orders/${orderId}`)).data.order
    assert.match(detail.order_number, /^PO-\d{4}-\d{5}$/)
    assert.equal(detail.status, "submitted")
    assert.equal(detail.total_quantity, 600)

    // admin renames the product and the colour: the order keeps what was ordered
    const admin = await client().login(ADMIN)
    await admin.put(`/admin/products/${product.id}`, { name: "Renamed after ordering" })
    const colourMaster = (await admin.get("/admin/colours?q=Pink")).data.items.find((c: Row) => c.name === "Pink")
    await admin.put(`/admin/colours/${colourMaster.id}`, { name: "Changed Pink" })
    detail = (await b1.get(`/buyer/orders/${orderId}`)).data.order
    const line = detail.items[0]
    assert.equal(line.product_name, "Men's Slim Fit 5-Pocket Jeans")
    assert.ok(line.lines.some((l: Row) => l.colour_name === "Pink"))

    // status change notifies the buyer
    r = await admin.post(`/admin/orders/${orderId}/status`, { status: "modification_required" })
    assert.equal(r.status, 400, "a note is required when asking for modifications")
    r = await admin.post(`/admin/orders/${orderId}/status`, { status: "modification_required", note: "Please split pink into two fabrics." })
    assert.equal(r.status, 200)
    const notes = (await b1.get("/account/notifications")).data
    assert.ok(notes.items.some((n: Row) => n.title.includes(detail.order_number)))

    // the PDF is built from the snapshot
    r = await b1.get(`/pdf/order/${orderId}`)
    assert.equal(r.status, 200)
    assert.match(r.type, /application\/pdf/)
})

test("wishlist, collections and secure share links", async () => {
    const b1 = await client().login(BUYER1)
    const list = (await b1.get("/catalog/products?category=knit")).data.items
    const [a, b] = list
    await b1.post("/buyer/wishlist", { product_id: a.id })
    assert.ok((await b1.get("/buyer/wishlist")).data.items.some((p: Row) => p.id === a.id))
    await b1.del(`/buyer/wishlist/${a.id}`)
    assert.ok(!(await b1.get("/buyer/wishlist")).data.items.some((p: Row) => p.id === a.id))

    const col = (await b1.post("/buyer/collections", { name: "Test board" })).data
    await b1.post(`/buyer/collections/${col.id}/items`, { product_ids: [a.id, b.id] })
    await b1.put(`/buyer/collections/${col.id}/order`, { product_ids: [b.id, a.id] })
    let detail = (await b1.get(`/buyer/collections/${col.id}`)).data
    assert.deepEqual(detail.items.map((p: Row) => p.id), [b.id, a.id], "reordering is saved")

    let r = await b1.post(`/buyer/collections/${col.id}/links`, {})
    assert.equal(r.status, 400, "sharing must be switched on first")
    await b1.put(`/buyer/collections/${col.id}`, { allow_sharing: true })
    r = await b1.post(`/buyer/collections/${col.id}/links`, {})
    const token = r.data.token
    assert.ok(token && token.length >= 32, "share tokens are long and random")
    const shared = await client().get(`/public/shared/${token}`)
    assert.equal(shared.status, 200)
    assert.equal(shared.data.items.length, 2)
    assert.ok(!("moq" in shared.data.items[0]), "shared view hides commercial data")
    await b1.del(`/buyer/collections/${col.id}/links/${r.data.id}`)
    assert.equal((await client().get(`/public/shared/${token}`)).status, 404, "revoked links stop working")

    r = await b1.get(`/pdf/collection/${col.id}`)
    assert.match(r.type, /application\/pdf/)
    await b1.del(`/buyer/collections/${col.id}`)
})

test("fabric and colour master assignment", async () => {
    const admin = await client().login(ADMIN)
    const fab = (await admin.post("/admin/fabrics", { code: "FT-001", name: "Test Twill", composition: "100% Cotton", fabric_type: "woven", weight_value: 240, weight_unit: "gsm" })).data
    const prods = (await admin.get("/admin/products?category=woven&page_size=3")).data.items
    await admin.post(`/admin/fabrics/${fab.id}/assign`, { product_ids: prods.map((p: Row) => p.id) })
    let usage = (await admin.get(`/admin/fabrics/${fab.id}`)).data.products
    assert.equal(usage.length, prods.length, "one fabric assigned to many products")
    await admin.del(`/admin/fabrics/${fab.id}/assign/${prods[0].id}`)
    usage = (await admin.get(`/admin/fabrics/${fab.id}`)).data.products
    assert.equal(usage.length, prods.length - 1, "removing from one product leaves the others")
    assert.ok([400, 409].includes((await admin.del(`/admin/fabrics/${fab.id}`)).status), "an assigned fabric cannot be deleted")
})
