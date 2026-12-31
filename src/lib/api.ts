// Fetch wrapper for the portal API. All requests are same-origin with the session cookie.
import type { Json } from "../types.ts"

type Params = Record<string, unknown>
export class ApiError extends Error {
    status: number
    details?: Json
    constructor(status: number, message: string, details?: Json) {
        super(message)
        this.status = status
        this.details = details
    }
}

async function request<T = Json>(method: string, url: string, body?: unknown, { isForm = false } = {}): Promise<T> {
    const headers: Record<string, string> = { "X-Requested-With": "fetch" }
    let payload: BodyInit | undefined
    if (body !== undefined) {
        if (isForm) payload = body as FormData
        else {
            headers["Content-Type"] = "application/json"
            payload = JSON.stringify(body)
        }
    }
    const res = await fetch(url.startsWith("/api") ? url : `/api${url}`, { method, headers, body: payload, credentials: "same-origin" })
    const text = await res.text()
    let data: Json = null
    try {
        data = text ? JSON.parse(text) : null
    } catch {
        data = { error: text }
    }
    // The session ended or changed (signed out, or another tab signed in as someone else):
    // tell the auth context to reload the current user so route guards can redirect.
    if ((res.status === 401 || (res.status === 403 && data?.error === "Staff access only.")) && !url.includes("/auth/"))
        window.dispatchEvent(new Event("ananta:session-changed"))
    if (!res.ok) throw new ApiError(res.status, data?.error || `Request failed (${res.status})`, data?.details)
    return data
}

/** Builds a query string from an object, skipping empty values. Arrays become comma lists. */
export function qs(params: Params = {}): string {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
        if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) continue
        p.set(k, Array.isArray(v) ? v.join(",") : String(v))
    }
    const s = p.toString()
    return s ? `?${s}` : ""
}

export const api = {
    get: <T = Json>(url: string, params?: Params) => request<T>("GET", url + qs(params)),
    post: <T = Json>(url: string, body: unknown = {}) => request<T>("POST", url, body),
    put: <T = Json>(url: string, body: unknown = {}) => request<T>("PUT", url, body),
    del: <T = Json>(url: string) => request<T>("DELETE", url),
    /** Upload files with multipart/form-data. files: File | File[]; fields: extra form fields. */
    upload: <T = Json>(url: string, files: File | File[], field = "image", fields: Record<string, string | string[]> = {}) => {
        const fd = new FormData()
        for (const f of ([] as File[]).concat(files)) fd.append(field, f)
        for (const [k, v] of Object.entries(fields)) for (const x of ([] as string[]).concat(v)) fd.append(k, x)
        return request<T>("POST", url, fd, { isForm: true })
    },
}

/** Opens a PDF endpoint in a new tab (the session cookie authorises it). */
export const openPdf = (path: string) => window.open(path.startsWith("/api") ? path : `/api/pdf${path}`, "_blank", "noopener")

/** Error message helper that includes server-side problem lists. */
export function errorText(err: unknown): string {
    if (!err) return ""
    const e = err as { message?: string; details?: { problems?: string[] } }
    const problems = e.details?.problems
    return problems?.length ? `${e.message}\n• ${problems.join("\n• ")}` : e.message || String(err)
}
