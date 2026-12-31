// Ananta B2B Buyer Portal — API server.
import express from "express"
import type { Request, Response, NextFunction } from "express"
import "./lib/asyncRoutes.ts"
import path from "node:path"
import fs from "node:fs"
import { fileURLToPath } from "node:url"
import { UPLOAD_DIR } from "./db.ts"
import { loadUser, HttpError } from "./lib/auth.ts"
import { syncRolesAndPermissions, seedDemoData } from "./seed.ts"
import authRoutes from "./routes/auth.ts"
import publicRoutes from "./routes/public.ts"
import catalogRoutes from "./routes/catalog.ts"
import buyerRoutes from "./routes/buyer.ts"
import accountRoutes from "./routes/account.ts"
import pdfRoutes from "./routes/pdf.ts"
import adminRoutes from "./routes/admin/index.ts"
import { APP_PORTS } from "./lib/apps.ts"
import type { AppKind } from "./types.ts"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
await syncRolesAndPermissions()
if (process.env.SEED_DEMO !== "false") await seedDemoData()

const app = express()
app.disable("x-powered-by")
app.set("trust proxy", process.env.TRUST_PROXY === "true")
app.use(express.json({ limit: "1mb" }))
app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Referrer-Policy", "same-origin")
    res.setHeader("X-Frame-Options", "SAMEORIGIN")
    next()
})
app.use(loadUser)

// CSRF defence: state-changing API calls must carry a custom header, which browsers
// only allow cross-origin after a CORS preflight (which this server never grants).
app.use("/api", (req, _res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next()
    if (req.get("X-Requested-With") !== "fetch") return next(new HttpError(403, "Missing request header."))
    next()
})

app.use("/uploads", express.static(UPLOAD_DIR, { maxAge: "7d", fallthrough: false }))
app.use("/api/auth", authRoutes)
app.use("/api/public", publicRoutes)
app.use("/api/catalog", catalogRoutes)
app.use("/api/buyer", buyerRoutes)
app.use("/api/account", accountRoutes)
app.use("/api/pdf", pdfRoutes)
app.use("/api/admin", adminRoutes)
app.use("/api", (_req, _res, next) => next(new HttpError(404, "Unknown API route.")))

// Production, single-port fallback: `vite build` without a mode puts every page in dist/all.
const distAll = path.join(__dirname, "..", "dist", "all")
if (fs.existsSync(distAll)) {
    app.use(express.static(distAll, { index: false, maxAge: "1h" }))
    app.get("*", (_req, res) => res.sendFile(path.join(distAll, "index.html")))
}

/** Anything thrown by a route: HttpError, pg errors (code/constraint/detail), body-parser errors (type). */
interface ServerError {
    code?: string
    type?: string
    constraint?: string
    detail?: string
    status?: number
    message?: string
    details?: unknown
}

// eslint-disable-next-line no-unused-vars
app.use((err: ServerError, req: Request, res: Response, _next: NextFunction) => {
    if (err.code === "LIMIT_FILE_SIZE") err = new HttpError(413, "File is too large.")
    if (err.code === "ENOENT" && req.path.startsWith("/uploads")) return res.status(404).end()
    if (err.type === "entity.parse.failed") err = new HttpError(400, "Invalid JSON body.")
    // PostgreSQL: 23505 unique violation, 23503 foreign key violation
    if (err.code === "23505") err = new HttpError(409, uniqueMessage(`${err.constraint || ""} ${err.detail || ""}`))
    else if (err.code === "23503") err = new HttpError(409, "This record is still in use by other records.")
    const status = err.status || 500
    if (status >= 500) console.error(err)
    res.status(status).json({ error: status >= 500 ? "Something went wrong on the server." : err.message, details: err.details })
})

function uniqueMessage(msg: string): string {
    if (msg.includes("style_number")) return "That style number is already used by another product."
    if (msg.includes("users_email")) return "An account with that email already exists."
    if (msg.includes("(code)")) return "That code is already in use."
    if (msg.includes("(slug)") || msg.includes("(name)") || msg.includes("(label)")) return "That name is already in use."
    return "That record already exists."
}

// --api-port wins over PORT (some launchers set PORT to the web app's port).
const argPort = process.argv.find((a) => a.startsWith("--api-port="))?.split("=")[1]
const PORT = Number(argPort || process.env.API_PORT || process.env.PORT || 4000)
app.listen(PORT, () => console.log(`Ananta portal API listening on http://localhost:${PORT}`))

// Production: each built app (npm run build) gets its own port, with the API and uploads on the same
// origin. Requests are tagged with the app, so the admin panel keeps its own sign-in.
const NAMES = { site: "Website", portal: "Buyer portal", admin: "Admin panel" }
const SERVE_APPS = process.argv.includes("--serve-apps") || process.env.NODE_ENV === "production"
for (const [kind, port] of SERVE_APPS ? (Object.entries(APP_PORTS) as [AppKind, number][]) : []) {
    const dir = path.join(__dirname, "..", "dist", kind)
    if (!fs.existsSync(path.join(dir, "index.html"))) continue
    const front = express()
    front.disable("x-powered-by")
    front.set("trust proxy", process.env.TRUST_PROXY === "true")
    front.use((req, _res, next) => {
        req.appKind = kind
        next()
    })
    front.use(app)
    front.use(express.static(dir, { index: false, maxAge: "1h" }))
    front.get("*", (_req, res) => res.sendFile(path.join(dir, "index.html")))
    front.listen(port, () => console.log(`${NAMES[kind]} on http://localhost:${port}`))
}
