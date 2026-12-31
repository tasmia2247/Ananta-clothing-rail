// Small helpers shared by admin routes.
import { bad } from "../../lib/auth.ts"
import type { Row, SqlValue } from "../../types.ts"

export const bool = (v: unknown): 0 | 1 => (v === true || v === 1 || v === "1" || v === "true" ? 1 : 0)
export const str = (v: unknown): string | null => (v === undefined || v === null ? null : String(v).trim() || null)
export const num = (v: unknown): number | null => (v === undefined || v === null || v === "" ? null : Number(v))
export const slugify = (s: unknown): string => String(s).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")
export function required(body: Row, fields: string[]) {
    const missing = fields.filter((f) => body[f] === undefined || body[f] === null || String(body[f]).trim() === "")
    if (missing.length) throw bad(`Required: ${missing.join(", ").replace(/_/g, " ")}.`, { fields: missing })
}
export function nonNegInt(v: unknown, name: string): number {
    const n = Number(v)
    if (!Number.isInteger(n) || n < 0) throw bad(`${name} must be a whole number of zero or more.`)
    return n
}
export const HEX_RE = /^#[0-9a-fA-F]{6}$/
/** Builds "SET a = ?, b = ?" for the given fields present in body, via a converter map. */
export function updateSet(body: Row, conv: Record<string, (v: unknown) => SqlValue>) {
    const sets: string[] = []
    const args: SqlValue[] = []
    for (const [field, fn] of Object.entries(conv)) {
        if (body[field] === undefined) continue
        sets.push(`${field} = ?`)
        args.push(fn(body[field]))
    }
    return { sets, args }
}
