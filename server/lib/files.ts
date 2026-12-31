// Image upload handling: size/type limits, magic-byte checks, safe storage paths.
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import multer from "multer"
import { UPLOAD_DIR } from "../db.ts"
import { bad } from "./auth.ts"

const MAX_MB = Number(process.env.MAX_UPLOAD_MB || 10)

// JPEG and PNG only: both are embedded as-is in generated PDF style sheets.
function sniff(buf: Buffer): "jpg" | "png" | null {
    if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg"
    if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png"
    return null
}

export const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_MB * 1024 * 1024, files: 20 },
})

/** Saves a buffer under uploads/<folder>/ and returns its public path (/uploads/...). */
export function saveBuffer(folder: string, buf: Buffer | Uint8Array, ext: string): string {
    const safeFolder = folder.replace(/[^a-z0-9/_-]/gi, "")
    const dir = path.join(UPLOAD_DIR, safeFolder)
    fs.mkdirSync(dir, { recursive: true })
    const name = `${Date.now().toString(36)}-${crypto.randomBytes(6).toString("hex")}.${ext}`
    fs.writeFileSync(path.join(dir, name), buf)
    return `/uploads/${safeFolder}/${name}`
}

/** Validates an uploaded multer file and stores it. Throws 400 on a bad file. */
export function storeUpload(file: Express.Multer.File | undefined, folder: string): string {
    if (!file) throw bad("No file uploaded.")
    const ext = sniff(file.buffer)
    if (!ext) throw bad(`"${file.originalname}" is not a JPEG or PNG image.`)
    return saveBuffer(folder, file.buffer, ext)
}

export function absPath(publicPath: string | null | undefined): string | null {
    if (!publicPath || !publicPath.startsWith("/uploads/")) return null
    const p = path.normalize(path.join(UPLOAD_DIR, publicPath.slice("/uploads/".length)))
    return p.startsWith(path.normalize(UPLOAD_DIR)) ? p : null
}

/** Deletes an uploaded file unless another record still uses it. */
export function removeUpload(publicPath: string | null | undefined, stillUsed = false): void {
    if (stillUsed) return
    const p = absPath(publicPath)
    if (p && fs.existsSync(p)) {
        try {
            fs.unlinkSync(p)
        } catch {
            /* ignore */
        }
    }
}
